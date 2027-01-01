import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from './db';
import { favoriteFailureText } from './favoritesIndex';
import { restoreVoiceMessageBlobs } from './voiceMessageBackup';
import {
    VOICE_FAVORITES_INDEX_ASSET_ID,
    getVoiceFavoriteBlob,
    listVoiceFavorites,
    makeVoiceFavoriteId,
    removeVoiceFavorite,
    saveVoiceFavorite,
    sortVoiceFavorites,
    voiceFavoriteAudioAssetId,
    type VoiceFavorite,
} from './voiceFavorites';
import { externalizeVoiceMessageBlobs } from '../test/fixtures/legacyBackupWriter';

const base = {
    source: 'chat' as const,
    sourceKey: 'char-1:message-1',
    charId: 'char-1',
    charName: 'Sully',
    sourceTimestamp: 100,
    originalText: '你好',
};

beforeEach(async () => {
    const prior = await listVoiceFavorites();
    await Promise.all(prior.map(item => DB.deleteAsset(voiceFavoriteAudioAssetId(item.id))));
    await DB.deleteAsset(VOICE_FAVORITES_INDEX_ASSET_ID);
});
afterEach(() => { vi.useRealTimers(); });

describe('voice favorites repository', () => {
    it('名单读取失败时拒绝收藏和取消收藏，不写库，原有收藏仍在', async () => {
        await saveVoiceFavorite({ ...base, blob: new Blob(['a']) });
        const cause = new Error('Internal error opening backing store');
        const read = vi.spyOn(DB, 'getAssetRaw').mockRejectedValue(cause);
        const save = vi.spyOn(DB, 'saveAssetRaw');
        const blocked = { message: '无法读取收藏，请稍后重试', cause };
        await expect(saveVoiceFavorite({ ...base, sourceKey: 'char-1:message-2', blob: new Blob(['b']) })).rejects.toMatchObject(blocked);
        await expect(removeVoiceFavorite('chat', base.sourceKey)).rejects.toMatchObject(blocked);
        await expect(listVoiceFavorites()).rejects.toMatchObject(blocked);
        expect(save).not.toHaveBeenCalled();
        // 提示说真实原因：读不到名单、空间不足、其他
        const failure = await removeVoiceFavorite('chat', base.sourceKey).catch(error => error);
        expect(favoriteFailureText(failure, '取消收藏')).toBe('无法读取收藏，请稍后重试');
        expect(favoriteFailureText(new DOMException('full', 'QuotaExceededError'), '收藏')).toBe('收藏失败，存储空间不足');
        expect(favoriteFailureText(new Error('aborted'), '取消收藏')).toBe('取消收藏失败，请稍后重试');
        read.mockRestore();
        save.mockRestore();
        expect((await listVoiceFavorites()).map(item => item.sourceKey)).toEqual([base.sourceKey]);
    });

    it('uses a stable id and keeps metadata newest-first without loading audio', async () => {
        expect(makeVoiceFavoriteId('chat', base.sourceKey)).toBe(makeVoiceFavoriteId('chat', base.sourceKey));
        expect(makeVoiceFavoriteId('chat', base.sourceKey)).not.toBe(makeVoiceFavoriteId('call', base.sourceKey));

        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(1000);
        await saveVoiceFavorite({ ...base, blob: new Blob(['a'], { type: 'audio/mpeg' }) });
        vi.setSystemTime(2000);
        await saveVoiceFavorite({ ...base, source: 'date', sourceKey: 'date-1', blob: new Blob(['b'], { type: 'audio/ogg' }) });

        const items = await listVoiceFavorites();
        expect(items.map(item => item.source)).toEqual(['date', 'chat']);
        expect(items[0]).not.toHaveProperty('blob');
        expect((await getVoiceFavoriteBlob(items[0].id))?.type).toBe('audio/ogg');
    });

    it('restores a bilingual companion favorite and its original audio from a serialized backup', async () => {
        const saved = await saveVoiceFavorite({ ...base, source: 'companion', sourceKey: 'c:100:2', language: 'en',
            translation: 'Hello!', blob: new Blob(['original take'], { type: 'audio/wav' }) });
        const rows = await Promise.all([VOICE_FAVORITES_INDEX_ASSET_ID, voiceFavoriteAudioAssetId(saved.id)]
            .map(async id => ({ id, data: await DB.getAssetRaw(id) })));
        const files = new Map<string, Uint8Array>();
        expect(await externalizeVoiceMessageBlobs(rows, (path, bytes) => { files.set(path, bytes); })).toBe(1);
        const imported = JSON.parse(JSON.stringify(rows));
        await removeVoiceFavorite('companion', 'c:100:2');
        expect(await listVoiceFavorites()).toEqual([]);
        expect(await restoreVoiceMessageBlobs(imported, async path => files.get(path) || null)).toBe(1);
        for (const row of imported) await DB.saveAssetRaw(row.id, row.data);
        expect(await listVoiceFavorites()).toEqual([expect.objectContaining({ source: 'companion', language: 'en', translation: 'Hello!' })]);
        expect(await (await getVoiceFavoriteBlob(saved.id))!.text()).toBe('original take');
    });

    it('upserts one source item and removes its separate audio asset', async () => {
        await saveVoiceFavorite({ ...base, blob: new Blob(['old']) });
        const updated = await saveVoiceFavorite({ ...base, originalText: '更新', blob: new Blob(['new']) });

        expect((await listVoiceFavorites())).toHaveLength(1);
        expect((await listVoiceFavorites())[0].originalText).toBe('更新');
        expect(await (await getVoiceFavoriteBlob(updated.id))?.text()).toBe('new');

        expect(await removeVoiceFavorite('chat', base.sourceKey)).toBe(true);
        expect(await listVoiceFavorites()).toEqual([]);
        expect(await getVoiceFavoriteBlob(updated.id)).toBeNull();
    });

    it('sorts by the source message time', () => {
        const favorite = (id: string, sourceTimestamp: number): VoiceFavorite => ({
            ...base,
            id,
            favoritedAt: id === 'old' ? 100 : 1,
            sourceTimestamp,
        });
        expect(sortVoiceFavorites([favorite('old', 1), favorite('new', 2)]).map(item => item.id)).toEqual(['new', 'old']);
    });
});
