import { hashBlob } from '@rei-standard/blob-store';
import { openDB } from './db';
import { isAudioKey, type StoredMessageVoice } from './messageVoiceStorage';
import { startStepTrace } from './taskTrace';

type VoiceRow = StoredMessageVoice & { audioKey?: string; chatOwned?: boolean };
type Candidate = { id: string; size: number; type: string };
type Duplicate = Candidate & { anchor: string; digest: string };
export type VoiceScan = { duplicates: Duplicate[]; bytes: number };
type Progress = (done: number, total: number) => void;
const isMessage = (id: string) => /^voice_msg_\d+$/.test(id);

function eligible(id: string, row?: VoiceRow): row is VoiceRow & { blob: Blob } {
    if (!(row?.blob instanceof Blob) || !row.blob.size || row.audioKey) return false;
    // Inline favorites need their own bytes for portable backups.
    if (row.recording && (!(row.recording.blob instanceof Blob) || !Array.isArray(row.recording.cues))) return false;
    return isAudioKey(id) || (isMessage(id) && !row.favorite);
}

async function digestOf(id: string, row: VoiceRow | undefined, expected: Candidate) {
    if (!eligible(id, row) || row.blob.size !== expected.size || row.blob.type !== expected.type) return null;
    const digest = await hashBlob(row.blob);
    // Some historical rows store the bytes twice inside the same message. Only
    // discard the nested Blob if it really describes the same recording.
    if (row.recording && row.recording.blob !== row.blob &&
        (row.recording.blob.type !== row.blob.type || await hashBlob(row.recording.blob) !== digest)) return null;
    return digest;
}

function readCandidates(db: IDBDatabase, prefix: string): Promise<Candidate[]> {
    return new Promise((resolve, reject) => {
        const entries: Candidate[] = [];
        const tx = db.transaction('assets');
        const req = tx.objectStore('assets').openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
        req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) return;
            const id = String(cursor.key);
            if (isMessage(id) || isAudioKey(id)) {
                const row = cursor.value.data;
                if (eligible(id, row)) entries.push({ id, type: row.blob.type, size: row.blob.size });
            }
            cursor.continue();
        };
        tx.oncomplete = () => resolve(entries);
        tx.onabort = () => reject(tx.error || new Error('读取录音目录失败'));
    });
}

export async function scanDuplicateChatVoices(progress?: Progress): Promise<VoiceScan> {
    const db = await openDB();
    const trace = startStepTrace('optimize');
    try {
        trace.step('扫描旧私聊录音');
        const messages = await readCandidates(db, 'voice_msg_');
        const result: VoiceScan = { duplicates: [], bytes: 0 };
        if (!messages.length) return result;
        const sizes = new Set(messages.map(m => m.size));
        const caches = (await readCandidates(db, 'tts_')).filter(c => sizes.has(c.size));
        const entries = [...caches, ...messages]; // Prefer an existing synthesis cache as the anchor.
        const counts = new Map<number, number>();
        for (const { size } of entries) counts.set(size, (counts.get(size) ?? 0) + 1);
        const possible = entries.filter(c => counts.get(c.size)! > 1);
        const anchors = new Map<string, string>();
        for (const [i, item] of possible.entries()) {
            trace.step('核对录音内容', i, possible.length, '条');
            progress?.(i, possible.length);
            const row = await new Promise<VoiceRow | undefined>((resolve, reject) => {
                const req = db.transaction('assets').objectStore('assets').get(item.id);
                req.onsuccess = () => resolve(req.result?.data);
                req.onerror = () => reject(req.error);
            });
            const digest = await digestOf(item.id, row, item);
            if (!digest) continue;
            const key = item.type + '/' + digest;
            const anchor = anchors.get(key);
            if (!anchor) anchors.set(key, item.id);
            else if (isMessage(item.id)) {
                result.duplicates.push({ ...item, digest, anchor });
                result.bytes += item.size;
            }
        }
        return result;
    } finally { trace.clear(); }
}

function linkMessage(store: IDBObjectStore, id: string, row: VoiceRow, audioKey: string, chatOwned: boolean) {
    const { blob, recording, ...metadata } = row;
    const timing = recording ? { ...recording, blob: undefined } : null;
    store.put({ id, data: { ...metadata, recording: timing, audioKey, chatOwned } });
    if (chatOwned) store.put({ id: `tts_ref_${audioKey}_${id.slice('voice_msg_'.length)}`, data: true });
}

/** Re-read and verify one pair under its own write lock. The next IDB success
 * callback performs the writes, because a WebCrypto completion is outside the
 * transaction's active task. Interrupted pairs roll back together. */
function mergePair(db: IDBDatabase, item: Duplicate): Promise<boolean> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('assets', 'readwrite');
        const store = tx.objectStore('assets');
        let changed = false;
        tx.oncomplete = () => resolve(changed);
        tx.onabort = () => reject(tx.error || new Error('合并录音失败，可重新扫描'));
        const message = store.get(item.id);
        const anchor = store.get(item.anchor);
        function verify(anchorId: string, audio?: VoiceRow) {
            const row: VoiceRow | undefined = message.result?.data;
            if (!eligible(item.id, row) || !eligible(anchorId, audio)) return;
            let match: boolean | undefined;
            const check = async () => await digestOf(item.id, row, item) === item.digest &&
                await digestOf(anchorId, audio, item) === item.digest;
            void check().then(ok => { match = ok; }, () => tx.abort());
            const finish = () => {
                if (match === undefined) {
                    store.getKey(item.id).onsuccess = finish;
                    return;
                }
                if (!match) return;
                let key = anchorId;
                let owned = audio.chatOwned === true;
                if (isMessage(anchorId)) {
                    // The stable channel shares this database and resolves 16-hex audio keys.
                    key = 'tts_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, '0')).join('');
                    owned = true;
                    const recording = audio.recording;
                    store.add({ id: key, data: { blob: audio.blob, chatOwned: true,
                        ...(recording && { cues: recording.cues, duration: recording.duration }) } });
                    linkMessage(store, anchorId, audio, key, owned);
                }
                linkMessage(store, item.id, row, key, owned);
                changed = true;
            };
            finish();
        }
        anchor.onsuccess = () => {
            const row = anchor.result?.data;
            if (isMessage(item.anchor) && isAudioKey(row?.audioKey)) {
                const key = row.audioKey;
                const target = store.get(key);
                target.onsuccess = () => verify(key, target.result?.data);
            } else verify(item.anchor, row);
        };
    });
}

export async function mergeDuplicateChatVoices(scan: VoiceScan, progress?: Progress) {
    const db = await openDB();
    const trace = startStepTrace('optimize');
    let count = 0, bytes = 0;
    try {
        for (const [i, item] of scan.duplicates.entries()) {
            trace.step('合并重复录音', i, scan.duplicates.length, '条');
            progress?.(i, scan.duplicates.length);
            if (await mergePair(db, item)) { count++; bytes += item.size; }
        }
        return { count, bytes };
    } finally { trace.clear(); }
}
