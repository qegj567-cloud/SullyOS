import { describe, expect, it, vi } from 'vitest';
import { DB } from './db';
import { getCachedTts, hashTtsParams, saveCachedTts } from './ttsCache';
import type { TtsAudioSource } from './messageVoiceStorage';
import { saveVoiceFavorite, getVoiceFavoriteBlob } from './voiceFavorites';
import { synthesizeSpeechDetailed } from './ttsRouter';
import { streamElevenLabsSpeech } from './elevenLabsStream';
import type { APIConfig, CharacterProfile } from '../types';

async function message(charId: string) {
    const id = await DB.saveMessage({ charId, role: 'assistant', type: 'text', content: '你好', timestamp: 1 });
    return (await DB.getMessageById(id))!;
}

describe('message recording storage', () => {
    it('reads a legacy cache 24 times without a write transaction', async () => {
        const key = hashTtsParams('legacy');
        const blob = new Blob(['legacy']);
        await DB.saveAssetRaw(key, { blob, createdAt: 1, lastUsedAt: 2 });
        const transactions = vi.spyOn(IDBDatabase.prototype, 'transaction');
        try {
            for (let i = 0; i < 24; i++) expect(await (await getCachedTts(key))?.text()).toBe('legacy');
            expect(transactions.mock.calls.every(([, mode]) => mode === 'readonly')).toBe(true);
        } finally { transactions.mockRestore(); }
    });

    it('streams once, stores one WAV, and releases it after the final edit or deletion', async () => {
        const first = await message('voice-timed'), second = await message('voice-timed');
        const character = { voiceProfile: { elevenLabsVoiceId: 'voice_abcdefgh' } } as CharacterProfile;
        const config = { elevenLabsApiKey: 'test-only', elevenLabsModel: 'eleven_v4' } as APIConfig;
        const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
            audio_base64: 'AAD/fw==', alignment: { characters: ['你'], character_start_times_seconds: [0], character_end_times_seconds: [0.1] },
        })));
        let source!: TtsAudioSource;
        try {
            for (const msg of [first, second]) {
                const recording = await streamElevenLabsSpeech('你好', character, config, { messageLookup: result => { source = result; } });
                if (msg === first) expect(await DB.getAssetRaw(source.key)).toBeNull();
                await DB.saveMessageVoiceIfCurrent(msg, { blob: recording.blob, recording, originalText: '字幕' }, source);
                const metadata = await DB.getAssetRaw(`voice_msg_${msg.id}`);
                expect(metadata.audioKey).toBe(source.key);
                expect(metadata.blob).toBeUndefined();
                expect(metadata.recording).toBeUndefined();
            }
            expect(fetcher).toHaveBeenCalledTimes(1);
            await DB.updateMessage(first.id, '改写');
            expect(await DB.getMessageVoice(first.id)).toBeNull();
            const voice = await DB.getMessageVoice(second.id);
            expect(voice?.blob?.type).toBe('audio/wav');
            expect(voice?.recording?.cues).toEqual([{ text: '你', start: 0, end: 0.1 }]);
            expect(voice?.recording?.blob).toBe(voice?.blob);
            await DB.deleteMessages([first.id, second.id]);
            expect(await DB.getAssetRaw(source.key)).toBeNull();
            expect(await DB.getAssetRaw(`tts_ref_${source.key}_${second.id}`)).toBeNull();
        } finally { fetcher.mockRestore(); }
    });

    it('routes Fish chat through the message transaction and keeps a saved favorite after re-roll', async () => {
        const msg = await message('voice-fish');
        const char = { voiceProfile: { fishReferenceId: '0123456789abcdef0123456789abcdef' } } as CharacterProfile;
        const config = { ttsProvider: 'fishaudio', fishAudioApiKey: 'test-only' } as APIConfig;
        const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('fish-audio', { headers: { 'Content-Type': 'audio/mpeg' } }));
        let source!: TtsAudioSource;
        try {
            const result = await synthesizeSpeechDetailed(msg.content, char, config, { messageLookup: lookup => { source = lookup; } });
            URL.revokeObjectURL(result.url);
            expect(await DB.getAssetRaw(source.key)).toBeNull();
            await DB.saveMessageVoiceIfCurrent(msg, { blob: result.blob!, originalText: msg.content }, source);
            const voice = (await DB.getMessageVoice(msg.id))!;
            const favorite = await saveVoiceFavorite({ source: 'chat', sourceKey: String(msg.id), charId: msg.charId, charName: '测试',
                sourceTimestamp: msg.timestamp, originalText: voice.originalText, blob: voice.blob! });
            await DB.deleteMessage(msg.id);
            expect(await DB.getAssetRaw(source.key)).toBeNull();
            expect(await (await getVoiceFavoriteBlob(favorite.id))?.text()).toBe('fish-audio');
        } finally { fetcher.mockRestore(); }
    });

    it('preserves the original cross-app cache after the message is gone', async () => {
        const key = hashTtsParams('other-app'), msg = await message('voice-shared');
        await saveCachedTts(key, new Blob(['original']));
        let source!: TtsAudioSource;
        const blob = (await getCachedTts(key, result => { source = result; }))!;
        await DB.saveMessageVoiceIfCurrent(msg, { blob, originalText: '字幕' }, source);
        await saveCachedTts(key, new Blob(['competing take']));
        expect(await (await DB.getMessageVoice(msg.id))?.blob?.text()).toBe('original');
        await DB.clearMessages(msg.charId);
        expect(await (await getCachedTts(key))?.text()).toBe('original');
    });

    it('retains distinct concurrent takes and discards a result delivered after an edit', async () => {
        const key = hashTtsParams('concurrent'), a = await message('voice-race'), b = await message('voice-race');
        await Promise.all([a, b].map(msg => DB.saveMessageVoiceIfCurrent(msg, { blob: new Blob([String(msg.id)]), originalText: '字幕' }, { key })));
        for (const msg of [a, b]) expect(await (await DB.getMessageVoice(msg.id))?.blob?.text()).toBe(String(msg.id));
        await DB.updateMessage(b.id, 'edited');
        const staleKey = hashTtsParams('stale');
        expect(await DB.saveMessageVoiceIfCurrent(b, { blob: new Blob(['stale']), originalText: '' }, { key: staleKey })).toBe(false);
        expect(await DB.getAssetRaw(staleKey)).toBeNull();
    });

    it('reads existing inline audio, old timed recordings, and remote URLs', async () => {
        const msg = await message('voice-legacy');
        const blob = new Blob(['old wav']);
        await DB.saveAssetRaw(`voice_msg_${msg.id}`, { blob, recording: { blob, duration: 1, cues: [] }, favorite: true });
        expect(await (await DB.getMessageVoice(msg.id))?.recording?.blob.text()).toBe('old wav');
        await DB.saveAssetRaw(`voice_msg_${msg.id}`, { remoteUrl: 'https://audio.example/old.mp3' });
        expect((await DB.getMessageVoice(msg.id))?.remoteUrl).toBe('https://audio.example/old.mp3');
    });
});
