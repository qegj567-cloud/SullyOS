import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { musicApi, MUSIC_DEFAULT_CFG, type Song } from '../context/MusicContext';
import { getCharLyricSnippet } from './charLyricCache';
import * as documents from './localDocuments';
import { cachedCall, clearAll, invalidate } from './musicCache';
import {
  changeMusicAlbum, compactMusicQueue, expandMusicQueue, readMusicAlbum, readMusicQueue,
  LS_LOCAL_ALBUM_KEY as album, LS_STATE_KEY as state,
} from './musicStorage';
import { clearMusicCovers, listMusicCovers } from './spaceManagerMusic';

const song: Song = {
  id: -1000123, name: '蓝色信封', artists: '合唱', album: '一起写的歌', duration: 120, fee: 0,
  local: true, localAssetKey: 'song-audio-1', localLyrics: '歌词', albumPic: 'data:image/jpeg;base64,YWJj',
};
const remote: Song = { id: 23, name: '云', artists: '', album: '', albumPic: 'https://example.org/a', duration: 60, fee: 0 };
const legacy = { queue: [remote, song], idx: 0, mode: 'shuffle' };
const native = localStorage;
const options = {
  space: 'default', prefix: 'sully_space:', isShared: (key: string) => key === 'sully_music_cfg_v1',
  mirrored: new Set<string>(), change: vi.fn(), failure: vi.fn(),
};
async function boot() {
  const db = new documents.LocalDocuments(native);
  await db.initialize(options);
  vi.stubGlobal('localStorage', db.storage());
  vi.spyOn(documents, 'flushLocalDocuments').mockImplementation(() => db.flush());
}

beforeEach(() => {
  native.clear();
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => {
  clearAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('音乐专辑、播放队列迁入 IndexedDB', () => {
  it('旧版原串先原样迁移，下次保存时共享封面和歌词；移出专辑后重启仍可独立播放', async () => {
    native.setItem(album, JSON.stringify([song]));
    native.setItem(state, JSON.stringify(legacy));
    await boot();
    expect(native.getItem(album)).toBeNull();
    expect(native.getItem(state)).toBeNull();
    expect(localStorage.getItem(state)).toBe(JSON.stringify(legacy));
    vi.spyOn(native, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    const updated = { ...song, lyricLineTimings: [1, 3], albumPic: 'data:image/png;base64,' + 'a'.repeat(5 * 1024 * 1024) };
    await changeMusicAlbum(updated, true);
    await boot();
    const packed = localStorage.getItem(state)!;
    expect(packed.length).toBeLessThan(1024);
    expect(packed).not.toContain(updated.localLyrics);
    expect(readMusicQueue(readMusicAlbum())).toEqual({ ...legacy, queue: [remote, updated], idx: 1 });
    await changeMusicAlbum(song.id);
    await boot();
    expect(readMusicAlbum()).toEqual([]);
    expect(readMusicQueue([])).toEqual({ ...legacy, queue: [remote, updated], idx: 1 });
    expect(native.setItem).not.toHaveBeenCalled();
  });

  it('只共享同一录音中一致的字段，保留独立封面、不同录音、导入文件和网易云歌曲', () => {
    const rows = [
      { ...song, albumPic: 'blobref:other' },
      { ...song, localLyrics: '不同的歌词' },
      { ...song, localAssetKey: 'another-recording' },
      { ...song, localAssetKey: undefined, localFileId: 99 },
      remote,
    ];
    const packed = compactMusicQueue(rows, [song]);
    expect(packed[0].albumFields).toEqual(['localLyrics']);
    expect(packed[1].albumFields).toEqual(['albumPic']);
    expect(packed.slice(2)).toEqual(rows.slice(2));
    expect(expandMusicQueue(packed, [song])).toEqual(rows);
    expect(expandMusicQueue(packed, [])).toEqual(packed);
  });

  it('队列写入失败时专辑同步回滚，新会话读取到旧队列和旧专辑', async () => {
    await boot();
    await changeMusicAlbum(song, true);
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, row, key) {
      if (row.key === state) throw new DOMException('full', 'QuotaExceededError');
      return put.call(this, row, key);
    });
    await expect(changeMusicAlbum({ ...song, name: '重录' })).rejects.toThrow();
    expect(readMusicAlbum()).toEqual([song]);
    await boot();
    expect(readMusicAlbum()).toEqual([song]);
    expect(readMusicQueue(readMusicAlbum())).toEqual({ queue: [song], idx: 0 });
  });

  it('原队列损坏时中止修改，避免用空队列覆盖', async () => {
    native.setItem(album, JSON.stringify([song]));
    native.setItem(state, '{');
    await boot();
    await expect(changeMusicAlbum(song.id)).rejects.toThrow();
    expect(readMusicAlbum()).toEqual([song]);
    expect(localStorage.getItem(state)).toBe('{');
  });

  it('空间管家只展示一份共享封面，清理不影响歌词和音频引用', async () => {
    await boot();
    await changeMusicAlbum(song, true);
    const covers = await listMusicCovers();
    expect(covers).toHaveLength(1);
    expect(await clearMusicCovers(covers)).toBe(1);
    await boot();
    expect(readMusicQueue(readMusicAlbum()).queue).toEqual([{ ...song, albumPic: '' }]);
  });
});

describe('可重建的音乐缓存', () => {
  it('两个账号凭据末尾相同也不复用请求，迟到的响应和失效通知不影响新账号', async () => {
    const a = 'first-same-suffix';
    const b = 'next-same-suffix';
    const old = cachedCall('/likelist', {}, a, async () => ({ ids: [1] }));
    const load = vi.fn(async () => ({ ids: [2] }));
    expect(await cachedCall('/likelist', {}, b, load)).toEqual({ ids: [2] });
    await old;
    invalidate('/likelist', a);
    expect(await cachedCall('/likelist', {}, b, load)).toEqual({ ids: [2] });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('角色和播放器合并同一请求，清缓存后重新请求，不在存储里留下歌词或账号', async () => {
    const raw = vi.spyOn(musicApi, '_raw').mockResolvedValue({ code: 200, lrc: { lyric: '[00:01]第一行\n[00:02]第二行' } });
    const cfg = { ...MUSIC_DEFAULT_CFG, cookie: 'test-cookie' };
    const [lines] = await Promise.all([getCharLyricSnippet(cfg, 123, 'seed'), musicApi.lyric(cfg, 123)]);
    expect(lines).toEqual(['第一行', '第二行']);
    expect(raw).toHaveBeenCalledTimes(1);
    invalidate('/lyric', cfg.cookie);
    await getCharLyricSnippet(cfg, 123, 'seed');
    expect(raw).toHaveBeenCalledTimes(2);
    expect(native.length).toBe(0);
  });

  it('单项过大不留存，累计超限淘汰最久未使用的响应', async () => {
    const raw = vi.fn(async () => ({ code: 200, value: 'x'.repeat(450_000) }));
    const read = (id: number) => cachedCall('/lyric', { id }, '', raw);
    for (const id of [1, 2, 3, 4, 1, 5, 1, 2]) await read(id);
    expect(raw).toHaveBeenCalledTimes(6);
    raw.mockResolvedValue({ code: 200, value: 'x'.repeat(600_000) });
    await read(6);
    await read(6);
    expect(raw).toHaveBeenCalledTimes(8);
    expect(native.length).toBe(0);
  });
});
