import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from './db';
import { CONTENT_FAVORITES_INDEX_ASSET_ID, imageFingerprint } from './contentFavorites';
import { clearMusicCovers, listMusicCovers } from './spaceManagerMusic';
import { createSpaceStorage } from './userSpaces';

const album = 'sully_music_local_album_v1';
const state = 'sully_music_state_v1';
const mirror = 'ls_mirror_v1';
const song = {
    id: -1000123, name: '蓝色信封', customAuthorCharIds: ['char-1'], local: true,
    localAssetKey: 'song-audio-1', localLyrics: '歌词', albumPic: 'blobref:b_missing',
};
const remote = { id: 451, name: '云端曲目', albumPic: 'https://example.org/cover.png' };
const cleared = { ...song, albumPic: '' };
const queue = (rows: unknown[]) => ({ idx: 1, queue: rows, mode: 'shuffle' });
const payload = (data: Record<string, string>) => ({ savedAt: 12, data: { ...data, os_theme: 'original' } });

describe('空间管家 · 音乐封面', () => {
    beforeEach(async () => {
        localStorage.clear();
        await DB.deleteAsset(mirror);
        await DB.deleteAsset(CONTENT_FAVORITES_INDEX_ASSET_ID);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('合并主记录与相同的镜像，只清所选的专辑封面，保留同图的队列与音频', async () => {
        const data = { [album]: JSON.stringify([song]), [state]: JSON.stringify(queue([remote, song])) };
        for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
        await DB.saveAssetRaw(mirror, payload(data));
        await DB.saveAssetRaw(song.localAssetKey, { audio: 'unchanged' });
        const items = await listMusicCovers();
        expect(items.map(item => item.source)).toEqual(['一起写的歌', '播放队列']);
        expect(items[0]).toMatchObject({ title: song.name, charId: 'char-1', value: song.albumPic });
        expect(await clearMusicCovers([items[0], items[0]])).toBe(1);
        expect(JSON.parse(localStorage.getItem(album)!)).toEqual([cleared]);
        expect(localStorage.getItem(state)).toBe(data[state]);
        expect(await DB.getAssetRaw(mirror)).toEqual(payload({ ...data, [album]: JSON.stringify([cleared]) }));
        expect(await DB.getAssetRaw(song.localAssetKey)).toEqual({ audio: 'unchanged' });
        expect(await listMusicCovers()).toEqual([items[1]]);
    });

    it('扫描后新增收藏，写入前按最新索引复核，保留专辑、队列和镜像', async () => {
        const data = { [album]: JSON.stringify([song]), [state]: JSON.stringify(queue([remote, song])) };
        for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
        await DB.saveAssetRaw(mirror, payload(data));
        const items = await listMusicCovers();
        expect(items).toHaveLength(2);
        const index = { version: 1, items: [{ kind: 'image', fingerprint: imageFingerprint(song.albumPic) }] };
        await DB.saveAssetRaw(CONTENT_FAVORITES_INDEX_ASSET_ID, index);
        const guard = vi.fn((latest: unknown) => latest == null);
        expect(await clearMusicCovers(items, guard)).toBe(0);
        expect(guard).toHaveBeenCalledWith(index);
        expect(localStorage.getItem(album)).toBe(data[album]);
        expect(localStorage.getItem(state)).toBe(data[state]);
        expect(await DB.getAssetRaw(mirror)).toEqual(payload(data));
        expect(await DB.getAssetRaw(CONTENT_FAVORITES_INDEX_ASSET_ID)).toEqual(index);
        await DB.deleteAsset(CONTENT_FAVORITES_INDEX_ASSET_ID);
        expect(await clearMusicCovers(items, guard)).toBe(2);
    });

    it('歌曲已移出专辑或原键丢失时，仍能只移除镜像内的旧封面', async () => {
        const old = { ...song, albumPic: 'data:image/png;base64,YWJj' };
        const current = JSON.stringify([song]);
        localStorage.setItem(album, current);
        await DB.saveAssetRaw(mirror, payload({
            [album]: JSON.stringify([old]), [state]: JSON.stringify(queue([remote, old])),
        }));
        const all = await listMusicCovers();
        expect(all).toHaveLength(3);
        expect(all.every(item => !item.key.includes(item.value))).toBe(true);
        expect(await clearMusicCovers(all.filter(item => item.source.includes('镜像')))).toBe(2);
        expect(localStorage.getItem(album)).toBe(current);
        expect(localStorage.getItem(state)).toBeNull();
        expect(await DB.getAssetRaw(mirror)).toEqual(payload({
            [album]: JSON.stringify([cleared]), [state]: JSON.stringify(queue([remote, cleared])),
        }));
    });

    it('从最新队列重新核对原值和曲目，保留新增项与已换封面的项，不动另一空间', async () => {
        const other = createSpaceStorage(localStorage, 'u_second');
        const original = JSON.stringify(queue([remote, song, song]));
        other.setItem(state, original);
        localStorage.setItem(state, original);
        const entries = await listMusicCovers();
        expect(entries).toHaveLength(2);
        const replaced = { ...song, albumPic: 'blobref:b_new' };
        localStorage.setItem(state, JSON.stringify(queue([remote, replaced, song, song])));
        expect(await clearMusicCovers(entries)).toBe(1);
        expect(JSON.parse(localStorage.getItem(state)!)).toEqual(queue([remote, replaced, cleared, song]));
        expect(other.getItem(state)).toBe(original);
        expect(await DB.getAssetRaw(mirror)).toBeNull();
    });

    it('键已损坏时保持原样，镜像的选择不能误清随后出现的主记录', async () => {
        const data = JSON.stringify([song]);
        await DB.saveAssetRaw(mirror, payload({ [album]: data }));
        localStorage.setItem(state, '{');
        const items = await listMusicCovers();
        localStorage.setItem(album, data);
        expect(await clearMusicCovers(items)).toBe(0);
        expect(localStorage.getItem(album)).toBe(data);
        expect(localStorage.getItem(state)).toBe('{');
    });

    it('第二次写入失败会回滚第一次写入，不改镜像', async () => {
        const data = { [album]: JSON.stringify([song]), [state]: JSON.stringify(queue([song])) };
        for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
        await DB.saveAssetRaw(mirror, payload(data));
        const entries = await listMusicCovers();
        const storage = localStorage;
        vi.stubGlobal('localStorage', {
            getItem: storage.getItem.bind(storage),
            setItem: (key: string, value: string) => {
                if (key === state) throw new Error('不可写');
                storage.setItem(key, value);
            },
        });
        await expect(clearMusicCovers(entries)).rejects.toThrow('不可写');
        expect(storage.getItem(album)).toBe(data[album]);
        expect(storage.getItem(state)).toBe(data[state]);
        expect(await DB.getAssetRaw(mirror)).toEqual(payload(data));
    });
});
