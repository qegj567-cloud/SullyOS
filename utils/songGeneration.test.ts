// @vitest-environment jsdom
// 写歌：等模型期间手改的其他句子、换到的另一首歌都不受影响。
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SongSheet } from '../types';

const { os } = vi.hoisted(() => ({ os: { current: {} as any } }));
vi.mock('../context/OSContext', () => ({ useOS: () => os.current }));
vi.mock('../context/MusicContext', () => ({ useMusic: () => ({ songs: [], localAlbumSongs: [] }) }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: vi.fn(async () => []) }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: vi.fn(async (_: unknown, messages: unknown) => messages), buildCoreContext: vi.fn(async () => '') } }));

import SongwritingApp from '../apps/SongwritingApp';
import { DB } from './db';
import { dismissGeneration } from './generationRuns';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const song = (id: string, title: string): SongSheet => ({
    id, title, genre: 'pop', mood: 'happy', collaboratorId: 'c1', comments: [], status: 'draft', coverStyle: 'dawn-blush', createdAt: 1, lastActiveAt: 1, lyricTemplate: 'free',
    lines: [0, 1].map(slotIndex => ({ id: `${id}-${slotIndex}`, authorId: 'user', content: `${title}第${slotIndex + 1}句`, section: 'verse', slotIndex, timestamp: slotIndex })),
} as any);
let host: HTMLDivElement, root: Root, stored: SongSheet[];
let answer: (response: Response) => void;
const addToast = vi.fn();
const settle = () => act(async () => { await settleTurns(20); });
const reply = async (content: unknown) => { answer(Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] })); await settle(); };
const click = async (node: Element | null | undefined) => { expect(node).toBeTruthy(); await act(async () => (node as HTMLElement).click()); await settle(); };
const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.trim().startsWith(text));
const openSong = (title: string) => click([...host.querySelectorAll('h3')].find(item => item.textContent === title)?.closest('.cursor-pointer'));
const line = (index: number) => host.querySelector(`textarea[aria-label="第 ${index} 句歌词"]`) as HTMLTextAreaElement;
const edit = async (node: HTMLTextAreaElement, value: string) => {
    await act(async () => { node.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(node, value); node.dispatchEvent(new Event('input', { bubbles: true })); });
};
const blur = async (node: HTMLTextAreaElement) => { await act(async () => node.blur()); await settle(); };
const contents = (id: string) => stored.find(s => s.id === id)!.lines.map(l => l.content);

beforeEach(async () => {
    addToast.mockClear();
    stored = [song('s1', '甲'), song('s2', '乙')];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => new Promise<Response>((resolve, reject) => { answer = resolve; init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); })));
    vi.spyOn(DB, 'getAllSongs').mockImplementation(async () => stored);
    function App() {
        const [songs, setSongs] = React.useState(stored);
        os.current = {
            songs, addToast, closeApp: vi.fn(), openApp: vi.fn(), addSong: vi.fn(), deleteSong: vi.fn(), characterGroups: [],
            characters: [{ id: 'c1', name: '角色', avatar: '', systemPrompt: '' }], userProfile: { name: '小明' }, apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' },
            updateSong: async (id: string, updates: any) => {
                stored = stored.map(s => s.id === id ? { ...s, ...(typeof updates === 'function' ? updates(s) : updates) } : s);
                setSongs(stored);
            },
        };
        return React.createElement(SongwritingApp);
    }
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root.render(React.createElement(App))); await settle();
});
afterEach(async () => { for (const kind of ['discuss', 'line', 'review', 'prompt']) dismissGeneration(`song:${kind}:s1`); await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const generateFirstLine = async () => { await click(host.querySelector('button[aria-label="刷新此句"]')); await click(button('重写')); await settle(); };

it('生成一句时手改的另一句还在', async () => {
    await openSong('甲');
    await generateFirstLine();
    await edit(line(2), '我手改的第二句'); await blur(line(2));
    expect(contents('s1')).toEqual(['甲第1句', '我手改的第二句']);
    await reply({ type: 'inspiration', example_lines: ['风吹过旧街口'] });
    expect(contents('s1')).toEqual(['风吹过旧街口', '我手改的第二句']);
    expect(line(2).value).toBe('我手改的第二句');
});

it('生成途中换到另一首歌，结果只写回原来那首', async () => {
    await openSong('甲');
    await generateFirstLine();
    await click(host.querySelector('button'));
    await openSong('乙');
    await reply({ type: 'inspiration', example_lines: ['风吹过旧街口'] });
    expect(contents('s1')[0]).toBe('风吹过旧街口');
    expect(contents('s2')).toEqual(['乙第1句', '乙第2句']);
    expect(line(1).value).toBe('乙第1句');
});

it('讨论回复返回时不把歌词退回发起那一刻', async () => {
    await openSong('甲');
    await click(button('讨论'));
    const input = [...host.querySelectorAll('textarea')].at(-1)!;
    await edit(input, '下一步怎么写？');
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))); await settle();
    await click(button('写歌词'));
    await edit(line(2), '我手改的第二句'); await blur(line(2));
    await reply({ type: 'discussion', content: '先写副歌' });
    await edit(line(1), '再改第一句'); await blur(line(1));
    expect(contents('s1')).toEqual(['再改第一句', '我手改的第二句']);
    expect(stored[0].comments.map(c => c.content)).toEqual(['下一步怎么写？', '先写副歌']);
});

const discuss = async (text: string) => {
    await click(button('讨论'));
    const input = [...host.querySelectorAll('textarea')].at(-1)!;
    await edit(input, text);
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))); await settle();
};
const fail = async () => { answer(new Response('{}', { status: 504 })); await settle(); };
const stop = async (node: Element | null | undefined) => { vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000); await click(node); vi.mocked(Date.now).mockRestore(); };

it('讨论失败后重试用原来那条，不重复写入', async () => {
    await openSong('甲');
    await discuss('下一步怎么写？');
    await fail();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('请求失败');
    expect(addToast).not.toHaveBeenCalled();
    await click(button('重试'));
    await reply({ type: 'discussion', content: '先写副歌' });
    expect(stored[0].comments.map(c => c.content)).toEqual(['下一步怎么写？', '先写副歌']);
});

it('写一句可以停止，请求中断，旧句子不动；失败在该行显示，可直接重试', async () => {
    await openSong('甲');
    await generateFirstLine();
    await stop(host.querySelector('button[aria-label="停止生成此句"]'));
    expect((fetch as any).mock.calls[0][1].signal.aborted).toBe(true);
    expect(contents('s1')).toEqual(['甲第1句', '甲第2句']);
    await generateFirstLine();
    await fail();
    await click(button('重试'));
    await reply({ type: 'inspiration', example_lines: ['风吹过旧街口'] });
    expect(contents('s1')[0]).toBe('风吹过旧街口');
});

it('评语生成期间离开，结果随歌保存；再点收录不重复请求，也能直接收录', async () => {
    await openSong('甲');
    await click(button('收录'));
    await click(button('收录'));
    expect(fetch).toHaveBeenCalledOnce();
    await click(host.querySelector('button'));
    answer(Response.json({ choices: [{ message: { content: '很有画面感' } }] })); await settle();
    expect((stored[0] as any).completionReview).toBe('很有画面感');
    await openSong('甲'); await click(button('收录'));
    expect(document.body.textContent).toContain('很有画面感');
    expect(fetch).toHaveBeenCalledOnce();
    expect(button('完成并收录')).toBeTruthy();
});

it('写一句失败后用户自己写好了该句，重试前仍先确认', async () => {
    await openSong('甲');
    await generateFirstLine(); await fail();
    await edit(line(1), '我自己写好的'); await blur(line(1));
    await click(button('重试'));
    expect(fetch).toHaveBeenCalledOnce();
    expect(button('重写')).toBeTruthy();
    expect(contents('s1')[0]).toBe('我自己写好的');
});

it('讨论失败后删掉那条，重试一起收起，不会写回', async () => {
    await openSong('甲');
    await discuss('不问了');
    await fail();
    await click(button('删除')); await click([...document.querySelectorAll('button')].filter(item => item.textContent?.trim() === '删除').at(-1));
    expect(stored[0].comments).toEqual([]);
    expect(button('重试')).toBeFalsy();
});
