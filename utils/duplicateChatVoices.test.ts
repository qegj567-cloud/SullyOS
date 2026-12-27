import { beforeEach, expect, it } from 'vitest';
import { DB, openDB } from './db';
import { scanDuplicateChatVoices, mergeDuplicateChatVoices } from './duplicateChatVoices';
import { openBackupZip } from './backupZipReader';
import { readSpaceArchive } from '../test/helpers/spaceArchive';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { getVoiceFavoriteBlob, saveVoiceFavorite, VOICE_FAVORITE_AUDIO_PREFIX } from './voiceFavorites';
import { hashTtsParams } from './ttsCache';

const audio = (text: string) => new Blob([text], { type: 'audio/mpeg' });
async function clearAssets() {
    const tx = (await openDB()).transaction('assets', 'readwrite');
    tx.objectStore('assets').clear();
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); });
}
beforeEach(clearAssets);

it('previews without writes and shares exact audio while keeping each message’s timing and independent cross-app cache', async () => {
    const key = hashTtsParams('cached');
    await DB.saveAssetRaw(key, { blob: audio('first'), createdAt: 2 });
    const recording = { blob: audio('first'), cues: [{ text: '一' }], duration: 2 };
    await DB.saveAssetRaw('voice_msg_1', { originalText: '字幕', blob: audio('first'), recording });
    await DB.saveAssetRaw('voice_msg_2', { originalText: '字幕', blob: audio('other') });
    await DB.saveAssetRaw('voice_msg_3', { blob: audio('first'), recording: { ...recording, blob: audio('other') } });
    const scan = await scanDuplicateChatVoices();
    expect(scan.duplicates.map(d => d.id)).toEqual(['voice_msg_1']);
    expect(scan.bytes).toBe(5);
    expect((await DB.getAssetRaw('voice_msg_1')).blob).toBeInstanceOf(Blob);
    expect(await mergeDuplicateChatVoices(scan)).toEqual({ count: 1, bytes: 5 });
    const voice = await DB.getMessageVoice(1);
    expect(voice?.originalText).toBe('字幕');
    expect(voice?.recording?.cues).toEqual(recording.cues);
    expect(await voice?.recording?.blob.text()).toBe('first');
    expect(await (await DB.getMessageVoice(2))?.blob?.text()).toBe('other');
    await DB.deleteAsset('voice_msg_1');
    expect(await (await DB.getAssetRaw(key)).blob.text()).toBe('first');
});

it('handles retries, concurrent cleanup and a same-size replacement after the preview', async () => {
    for (const id of [1, 2, 3, 4]) await DB.saveAssetRaw(`voice_msg_${id}`, { blob: audio('same') });
    const scan = await scanDuplicateChatVoices();
    await DB.saveAssetRaw('voice_msg_3', { blob: audio('redo') });
    const results = await Promise.all([mergeDuplicateChatVoices(scan), mergeDuplicateChatVoices(scan)]);
    expect(results.reduce((sum, r) => sum + r.count, 0)).toBe(2);
    expect(await (await DB.getMessageVoice(3))?.blob?.text()).toBe('redo');
    const shared = (await DB.getAssetRaw('voice_msg_1')).audioKey;
    expect(shared).toMatch(/^tts_[a-f0-9]{16}$/);
    expect(shared).toBe((await DB.getAssetRaw('voice_msg_4')).audioKey);
    expect((await scanDuplicateChatVoices()).bytes).toBe(0);
    for (const id of [1, 2]) await DB.deleteAsset(`voice_msg_${id}`);
    expect(await (await DB.getMessageVoice(4))?.blob?.text()).toBe('same');
    await DB.deleteAsset('voice_msg_4');
    expect(await DB.getAssetRaw(shared)).toBeNull();
});

it('round-trips old and new favorites through the media ZIP after merging ordinary local copies', async () => {
    for (const id of [1, 2, 3]) await DB.saveAssetRaw(`voice_msg_${id}`, { blob: audio('favorite'), favorite: id === 3 });
    await mergeDuplicateChatVoices(await scanDuplicateChatVoices());
    const voice = await DB.getMessageVoice(2);
    const favorite = await saveVoiceFavorite({ source: 'chat', sourceKey: '2', charId: 'test', charName: '测试',
        sourceTimestamp: 1, originalText: '收藏', blob: voice!.blob! });
    const file = await exportUserSpaces('media_only', 'current'), rows = (await readSpaceArchive(file)).rows('assets');
    expect(rows.some(row => row.id === VOICE_FAVORITE_AUDIO_PREFIX + favorite.id)).toBe(true);
    expect(rows.some(row => row.id === 'voice_msg_2')).toBe(false);
    await clearAssets();
    const zip = await openBackupZip(file);
    await importUserSpaces(zip).finally(() => zip.close());
    expect(await (await DB.getMessageVoice(3))?.blob?.text()).toBe('favorite');
    expect(await (await getVoiceFavoriteBlob(favorite.id))?.text()).toBe('favorite');
});
