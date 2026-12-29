// @vitest-environment jsdom
/**
 * iOS 安装包里网易云音源不生效（docs/ios-package.md）：
 * 带着从网页版备份带来的登录凭据和网易云队列，也不发任何网易云请求、不给模型「收进歌单」的能力。
 * 网页版的同一条路径作对照，确保闸只在 iOS 包里落下。
 */
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const flags = vi.hoisted(() => ({ netease: false }));
vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => flags.netease }));
const os = { characters: [], userProfile: {}, addToast: vi.fn(), closeApp: vi.fn() };
vi.mock('../context/OSContext', () => ({ useOS: () => os }));

import MusicApp from '../apps/MusicApp';
import { musicApi, MUSIC_DEFAULT_CFG, MusicProvider, useMusic, canAddSongToCharPlaylist, loadMusicHooks, type Song } from '../context/MusicContext';
import { getCharLyricSnippet } from './charLyricCache';
import { ContextBuilder } from './context';
import { clearAll } from './musicCache';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const loggedIn = { ...MUSIC_DEFAULT_CFG, workerUrl: 'https://proxy.test', cookie: 'MUSIC_U=from-web-backup' };
const neteaseSong: Song = { id: 186016, name: '晴天', artists: '周杰伦', album: '叶惠美', albumPic: '', duration: 269, fee: 0 };
const storedQueue = JSON.stringify({ idx: 0, queue: [neteaseSong] });

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchSpy = vi.fn(async () => new Response(JSON.stringify({ code: 200, lrc: { lyric: '[00:01.00]故事的小黄花' } })));
  vi.stubGlobal('fetch', fetchSpy);
  localStorage.setItem('sully_music_cfg_v1', JSON.stringify(loggedIn));
  localStorage.setItem('sully_music_state_v1', storedQueue);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  clearAll();
});

describe('iOS 包', () => {
  beforeEach(() => { flags.netease = false; });

  it('网易云请求出口直接拒绝，不发请求也不读缓存', async () => {
    await expect(musicApi.search(loggedIn, '晴天')).rejects.toThrow();
    await expect(musicApi.loginStatus(loggedIn)).rejects.toThrow();
    await expect(musicApi._raw(loggedIn, '/song/url', { ids: [1] })).rejects.toThrow();
    expect(await getCharLyricSnippet(loggedIn, neteaseSong.id, 'seed')).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('提示词里只有一起听，没有收进歌单', () => {
    expect(canAddSongToCharPlaylist(neteaseSong)).toBe(false);
    expect(canAddSongToCharPlaylist(null)).toBe(false);
    const guide = ContextBuilder.buildMusicActionGuide(false, canAddSongToCharPlaylist(neteaseSong));
    expect(guide).toContain('[[MUSIC_ACTION:join]]');
    expect(guide).not.toMatch(/MUSIC_ACTION:(add|join_and_add)/);
    expect(ContextBuilder.buildMusicActionGuide(true, false)).toBe('');
  });

  it('打开音乐是本地音乐页：不查登录态、不续播网易云队列，存着的凭据和队列原样保留', async () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    let music!: ReturnType<typeof useMusic>;
    function Observer() { music = useMusic(); return null; }
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    try {
      await act(async () => root.render(createElement(MusicProvider, {
        children: createElement(Fragment, null, createElement(Observer), createElement(MusicApp)),
      })));
      expect(host.textContent).toContain('本地音乐');
      expect(host.textContent).not.toContain('网易云');
      expect(music.profile).toBeNull();
      expect(music.profileLoading).toBe(false);
      expect(music.current).toBeNull();
      await act(async () => { music.togglePlay(); });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(JSON.parse(localStorage.getItem('sully_music_cfg_v1')!).cookie).toBe(loggedIn.cookie);
      expect(localStorage.getItem('sully_music_state_v1')).toBe(storedQueue);
    } finally {
      await act(async () => root.unmount());
    }
  });
  it('在 iOS 包里换队列、收到存储同步后，存着的队列里网易云歌原位保留', async () => {
    const localSong: Song = { id: -7, name: '本地一', artists: '', album: '', albumPic: '', duration: 10, fee: 0, local: true, localFileId: 7 };
    const imported: Song = { id: -8, name: '本地二', artists: '', album: '', albumPic: '', duration: 10, fee: 0, local: true, localFileId: 8 };
    const removed: Song = { id: -9, name: '本地三', artists: '', album: '', albumPic: '', duration: 10, fee: 0, local: true, localFileId: 9 };
    const original = JSON.stringify({ queue: [neteaseSong, localSong, removed], idx: 0 });
    localStorage.setItem('sully_music_state_v1', original);
    const host = document.createElement('div');
    const root = createRoot(host);
    let music!: ReturnType<typeof useMusic>;
    function Observer() { music = useMusic(); return null; }
    try {
      await act(async () => root.render(createElement(MusicProvider, { children: createElement(Observer) })));
      expect(music.queue.map(s => s.id)).toEqual([localSong.id, removed.id]);
      // lsMirror 自愈 / 跨标签页同步会派发 storage 事件，读进来再写回不能改掉存着的那份。
      await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'sully_music_state_v1' })); });
      expect(JSON.parse(localStorage.getItem('sully_music_state_v1')!)).toEqual(JSON.parse(original));
      // 没在放歌时改队列，仍指向存着的那首网易云歌
      await act(async () => { music.forgetLocalFile(removed.localFileId!); });
      expect(JSON.parse(localStorage.getItem('sully_music_state_v1')!)).toEqual({ queue: [neteaseSong, localSong], idx: 0 });
      await act(async () => { await music.playSong(imported); });
      expect(JSON.parse(localStorage.getItem('sully_music_state_v1')!)).toEqual({ queue: [neteaseSong, localSong, imported], idx: 2 });
    } finally {
      await act(async () => root.unmount());
    }
  });
});

describe('网页版对照', () => {
  beforeEach(() => { flags.netease = true; });

  it('网易云歌可以收进歌单，本地导入的文件不行', () => {
    expect(canAddSongToCharPlaylist(neteaseSong)).toBe(true);
    expect(canAddSongToCharPlaylist(null)).toBe(true);
    expect(canAddSongToCharPlaylist({ ...neteaseSong, id: -1, local: true, localFileId: -1 })).toBe(false);
    expect(ContextBuilder.buildMusicActionGuide(false, true)).toContain('[[MUSIC_ACTION:add|歌单标题]]');
  });

  it('放着本地导入的歌时，角色收歌单的指令被拒并标明是本地文件', async () => {
    const localSong: Song = { id: -7, name: '本地一', artists: '', album: '', albumPic: '', duration: 10, fee: 0, local: true, localFileId: -7 };
    localStorage.setItem('sully_music_state_v1', JSON.stringify({ queue: [localSong], idx: 0 }));
    const root = createRoot(document.createElement('div'));
    try {
      await act(async () => root.render(createElement(MusicProvider, null)));
      const result = await loadMusicHooks()!.addSongToCharPlaylist('c1', { id: localSong.id, name: localSong.name });
      expect(result).toEqual({ refused: 'local-file' });
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('歌词片段照常走网易云', async () => {
    expect(await getCharLyricSnippet(loggedIn, neteaseSong.id, 'seed')).toEqual(['故事的小黄花']);
    expect(fetchSpy).toHaveBeenCalledWith('https://proxy.test/netease/lyric', expect.anything());
  });
});
