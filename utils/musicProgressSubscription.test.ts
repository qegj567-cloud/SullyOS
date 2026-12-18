// @vitest-environment jsdom
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { MusicProvider, useMusic, useMusicProgress } from '../context/MusicContext';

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
