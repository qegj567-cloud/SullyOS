import type { StreamedVoice } from './elevenLabsStream';

/** A synthesis request may race a second take of the same line. Only link to
 * the exact cached take we read. A concurrently generated take stays inline. */
export interface TtsAudioSource {
    key: string;
    version?: string | number;
}

/** With this callback the producer defers persistence to the message transaction. */
export type MessageTtsLookup = (source: TtsAudioSource) => void;
export interface StoredMessageVoice {
    originalText: string;
    spokenText?: string;
    lang?: string;
    favorite?: boolean;
    remoteUrl?: string;
    blob?: Blob;
    recording?: StreamedVoice;
}

interface VoicePointer {
    audioKey: string;
    chatOwned: boolean;
}
export const isAudioKey = (key: unknown): key is string => typeof key === 'string' && /^tts_(?:[a-f0-9]{16}|legacy_[a-f0-9]{32})$/.test(key);
const refPrefix = (key: string) => `tts_ref_${key}_`;
const voiceId = (id: number) => `voice_msg_${id}`;

function releaseAudio(store: IDBObjectStore, id: number, old: Partial<VoicePointer> | undefined, nextKey?: string) {
    const key = old?.audioKey;
    if (!old?.chatOwned || !isAudioKey(key) || nextKey === key) return;
    // A key-only range lookup finds other messages without reading their audio.
    const prefix = refPrefix(key);
    store.delete(prefix + id);
    const remaining = store.getKey(IDBKeyRange.bound(prefix, prefix + '\uffff'));
    remaining.onsuccess = () => {
        if (remaining.result !== undefined) return;
        const audio = store.get(key);
        audio.onsuccess = () => { if (audio.result?.data?.chatOwned === true) store.delete(key); };
    };
}

export function deleteMessageVoice(store: IDBObjectStore, id: number) {
    const read = store.get(voiceId(id));
    read.onsuccess = () => {
        if (!read.result) return;
        releaseAudio(store, id, read.result.data);
        store.delete(voiceId(id));
    };
}

export function putMessageVoice(store: IDBObjectStore, id: number, data: StoredMessageVoice, source?: TtsAudioSource) {
    const previous = store.get(voiceId(id));
    previous.onsuccess = () => {
        const put = (value: StoredMessageVoice & Partial<VoicePointer>) => {
            releaseAudio(store, id, previous.result?.data, value.audioKey);
            store.put({ id: voiceId(id), data: value });
        };
        if (!source || !isAudioKey(source.key) || !(data.blob instanceof Blob)) { put(data); return; }
        const read = store.get(source.key);
        read.onsuccess = () => {
            const existing = read.result?.data;
            if (existing?.blob instanceof Blob && (source.version === undefined || source.version !== (existing.version ?? existing.createdAt))) {
                put(data);
                return;
            }
            const { blob, recording, ...metadata } = data;
            const hasAudio = existing?.blob instanceof Blob;
            const chatOwned = !hasAudio || existing.chatOwned === true;
            if (!hasAudio) {
                const audio = {
                    blob,
                    ...(recording && { cues: recording.cues, duration: recording.duration }),
                    chatOwned: true,
                    version: crypto.getRandomValues(new Uint32Array(4)).join('-'),
                    createdAt: Date.now(),
                };
                store.put({ id: source.key, data: audio });
            }
            if (chatOwned) store.put({ id: refPrefix(source.key) + id, data: true });
            put({ ...metadata, audioKey: source.key, chatOwned });
        };
    };
}

/** Resolve both rows in one read transaction, including legacy inline audio and URL-only messages. */
export function readMessageVoice(store: IDBObjectStore, id: number, done: (data: StoredMessageVoice | null) => void) {
    const read = store.get(voiceId(id));
    read.onsuccess = () => {
        const data = read.result?.data;
        if (!isAudioKey(data?.audioKey)) { done(data ?? null); return; }
        const audio = store.get(data.audioKey);
        audio.onsuccess = () => {
            const entry = audio.result?.data;
            if (!(entry?.blob instanceof Blob)) { done(null); return; }
            const { audioKey, chatOwned, recording: savedTiming, ...metadata } = data;
            // Migrated messages retain their own subtitle timing, even if another
            // message displayed different subtitles for exactly the same bytes.
            const timing = 'recording' in data ? savedTiming : entry;
            const recording = Array.isArray(timing?.cues) ? { ...savedTiming, blob: entry.blob, cues: timing.cues, duration: timing.duration } : undefined;
            done({ ...metadata, blob: entry.blob, recording });
        };
    };
}
