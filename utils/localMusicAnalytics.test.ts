// @vitest-environment jsdom
/**
 * 本地音乐的统计：导入结果、删除（确认之后才计）、播放来源。
 * 上报里只能有写死的枚举，文件名、报错原文不能出门（docs/analytics.md「加新埋点的规矩」）。
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
const importFailure = vi.hoisted(() => ({ error: null as unknown }));
const music = vi.hoisted(() => ({
  current: null, playing: false, playSong: vi.fn(), togglePlay: vi.fn(), nextSong: vi.fn(), prevSong: vi.fn(),
  listeningTogetherWith: [], removeListeningPartner: vi.fn(), forgetLocalFile: vi.fn(),
}));
vi.mock('./analytics', () => ({ trackEvent }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ addToast: vi.fn(), characters: [], userProfile: {} }) }));
vi.mock('../context/MusicContext', async (orig) => ({ ...(await orig<object>()), useMusic: () => music }));
vi.mock('./localMusic', async (orig) => {
  const real = await orig<typeof import('./localMusic')>();
  return {
    ...real,
    importLocalTracks: (files: Iterable<File>) => importFailure.error ? Promise.reject(importFailure.error) : real.importLocalTracks(files),
  };
});

import LocalLibraryPage from '../apps/music/LocalLibraryPage';
import { deleteLocalTrack, importLocalTracks, listLocalTracks } from './localMusic';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const SECRET = '秘密歌名-小明的录音';
let root: Root;
let host: HTMLDivElement;
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(LocalLibraryPage, { onBack: () => {}, onOpenPlayer: () => {} })));
  await flush();
};

const pick = async (files: File[]) => {
  const input = host.querySelector('input[type=file]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await flush();
};

const buttonByText = (text: string) =>
  [...document.body.querySelectorAll('button')].find(b => b.textContent?.trim() === text) as HTMLButtonElement;
const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); await flush(); };

beforeEach(() => { trackEvent.mockClear(); importFailure.error = null; });
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  for (const t of await listLocalTracks()) await deleteLocalTrack(t.id);
});

const reported = () => JSON.stringify(trackEvent.mock.calls);

describe('本地音乐统计', () => {
  it('导入成功才计成功，没有音频计空，都不带文件名', async () => {
    await mount();
    await pick([new File(['a'], `${SECRET}.mp3`, { type: 'audio/mpeg' })]);
    // 真导入要写库，负载高时一次 flush 等不完；先等它上报，免得和下一次导入的顺序颠倒。
    await vi.waitFor(() => expect(trackEvent).toHaveBeenCalledTimes(1));
    await pick([new File(['x'], `${SECRET}.jpg`, { type: 'image/jpeg' })]);
    await vi.waitFor(() => expect(trackEvent).toHaveBeenCalledTimes(2));
    expect(trackEvent.mock.calls).toEqual([
      ['导入本地音乐', { result: 'success' }],
      ['导入本地音乐', { result: 'empty' }],
    ]);
    expect(reported()).not.toContain(SECRET);
  });

  it('导入失败只报写死的原因，不带报错原文', async () => {
    await mount();
    importFailure.error = Object.assign(new Error(`${SECRET} 写不下`), { name: 'QuotaExceededError' });
    await pick([new File(['a'], `${SECRET}.mp3`, { type: 'audio/mpeg' })]);
    importFailure.error = Object.assign(new Error(SECRET), { name: SECRET });
    await pick([new File(['a'], `${SECRET}.mp3`, { type: 'audio/mpeg' })]);
    expect(trackEvent.mock.calls).toEqual([
      ['导入本地音乐', { result: 'failed', reason: 'quota' }],
      ['导入本地音乐', { result: 'failed', reason: 'other' }],
    ]);
    expect(reported()).not.toContain(SECRET);
  });

  it('删除确认之后才计，取消不计；播放报本地音源', async () => {
    await importLocalTracks([new File(['a'], `${SECRET}.mp3`, { type: 'audio/mpeg' })]);
    await mount();

    await click(host.querySelector('button[title="删除"]') as HTMLButtonElement);
    await click(buttonByText('取消'));
    expect(trackEvent).not.toHaveBeenCalled();

    await click(buttonByText(SECRET));
    expect(trackEvent.mock.calls).toEqual([['播放「我的」页列表里的一首歌', { source: 'imported' }]]);
    trackEvent.mockClear();

    await click(host.querySelector('button[title="删除"]') as HTMLButtonElement);
    await click(buttonByText('删除'));
    // 真删除要写库，负载高时一次 flush 等不完
    await vi.waitFor(() => expect(trackEvent).toHaveBeenCalled());
    expect(trackEvent.mock.calls).toEqual([['删除一首本地音乐']]);
    expect(await listLocalTracks()).toEqual([]);
    expect(reported()).not.toContain(SECRET);
  });
});
