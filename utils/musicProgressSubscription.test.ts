// @vitest-environment jsdom
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { loadMusicPlaybackSnapshot, musicApi, MusicProvider, useMusic, useMusicProgress } from '../context/MusicContext';

// 播放进度每秒约 4 次。只关心「当前播哪首」的组件（彼方房间等）不该跟着每次进度刷新重渲染，
// 只有订阅了进度的组件才刷新。

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.restoreAllMocks());

it('进度更新只刷新订阅进度的组件', async () => {
  const listened: HTMLMediaElement[] = [];
  const addListener = HTMLMediaElement.prototype.addEventListener;
  vi.spyOn(HTMLMediaElement.prototype, 'addEventListener').mockImplementation(function (this: HTMLMediaElement, type: string, ...rest: any[]) {
    if (type === 'timeupdate') listened.push(this);
    return (addListener as any).call(this, type, ...rest);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});

  let trackOnlyRenders = 0;
  let latestProgress = -1;
  function TrackOnly() { useMusic(); trackOnlyRenders += 1; return null; }
  function ProgressBar() { latestProgress = useMusicProgress().progress; return null; }

  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(createElement(MusicProvider, {
    children: createElement(Fragment, null, createElement(TrackOnly), createElement(ProgressBar)),
  })));
  const audio = listened[listened.length - 1];
  expect(audio).toBeTruthy();
  const rendersBefore = trackOnlyRenders;

  for (const seconds of [1, 1.25, 1.5]) {
    Object.defineProperty(audio, 'currentTime', { value: seconds, configurable: true, writable: true });
    await act(async () => { audio.dispatchEvent(new Event('timeupdate')); });
  }

  expect(latestProgress).toBe(1.5);
  expect(trackOnlyRenders).toBe(rendersBefore);
  await act(async () => root.unmount());
});

// 聊天在发送那一刻取快照，之后隔着几次 await 才读歌词行；那时歌已经往后放了也不能变
it('播放快照的当前歌词行定在取快照那一刻', async () => {
  const listened: HTMLMediaElement[] = [];
  const addListener = HTMLMediaElement.prototype.addEventListener;
  vi.spyOn(HTMLMediaElement.prototype, 'addEventListener').mockImplementation(function (this: HTMLMediaElement, type: string, ...rest: any[]) {
    if (type === 'timeupdate') listened.push(this);
    return (addListener as any).call(this, type, ...rest);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(musicApi, 'songUrl').mockResolvedValue({ data: [{ url: 'https://example.invalid/a.mp3' }] });
  vi.spyOn(musicApi, 'lyric').mockResolvedValue({ lrc: { lyric: '[00:01.00]第一句\n[00:05.00]第二句' } });

  let music: ReturnType<typeof useMusic> | null = null;
  function Grab() { music = useMusic(); return null; }
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(createElement(MusicProvider, { children: createElement(Grab) })));
  await act(async () => { await music!.playSong({ id: 1, name: '歌', artists: '人', album: '', albumPic: '', duration: 0 } as any); });

  const audio = listened[listened.length - 1];
  const seek = async (seconds: number) => {
    Object.defineProperty(audio, 'currentTime', { value: seconds, configurable: true, writable: true });
    await act(async () => { audio.dispatchEvent(new Event('timeupdate')); });
  };
  await seek(2);
  const snapshot = loadMusicPlaybackSnapshot();
  expect(snapshot?.lyric.length).toBe(2);
  expect(snapshot?.activeLyricIdx).toBe(0);
  await seek(6);
  expect(snapshot?.activeLyricIdx).toBe(0);
  expect(loadMusicPlaybackSnapshot()?.activeLyricIdx).toBe(1);
  await act(async () => root.unmount());
});
