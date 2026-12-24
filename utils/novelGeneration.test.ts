// @vitest-environment jsdom
// 小说：重新生成先拿到新内容再换掉旧段落；章节总结失败时报错不进正文、不能归档。
import { settleTurns } from './testSettle';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NovelSegment } from '../types';

const os = vi.hoisted(() => ({ addToast: vi.fn(), characterGroups: [] }));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: vi.fn(async (_: unknown, messages: unknown) => messages) } }));

import NovelWriter from '../components/novel/NovelWriter';
import { dismissGeneration } from './generationRuns';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const segment = (id: string, authorId: string, content: string): NovelSegment => ({ id, authorId, content, role: 'writer', type: 'story', timestamp: 1 });
const char = { id: 'c1', name: '角色', avatar: '', memories: [] } as any;
let host: HTMLDivElement, root: Root, segments: NovelSegment[], updateCharacter: ReturnType<typeof vi.fn>;
let answer: (response: Response) => void;
const settle = () => act(async () => { await settleTurns(20); });
const ok = (content: string) => Response.json({ choices: [{ message: { content } }] });
const reply = async (response: Response) => { answer(response); await settle(); };

const render = () => act(async () => root.render(createElement(NovelWriter, {
    activeBook: { id: 'b1', title: '旧书', worldSetting: '', coverStyle: 'midnight', collaboratorIds: ['c1'], protagonists: [], segments } as any,
    updateNovel: async (_id: string, updates: any) => { segments = updates({ segments }).segments; },
    characters: [char], userProfile: { name: '小明' } as any, apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' },
    onBack: () => {}, updateCharacter: updateCharacter as any, collaborators: [char], targetCharId: 'c1', setTargetCharId: () => {}, onOpenSettings: () => {},
})));
const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === text) as HTMLButtonElement;
const click = async (node: Element | null | undefined) => { expect(node).toBeTruthy(); await act(async () => (node as HTMLElement).click()); await settle(); };
const reroll = async () => { await click([...host.querySelectorAll('button')].find(item => item.className.includes('w-11 h-11') && item.className.includes('bg-slate-100'))); await click(button('重新生成')); };

beforeEach(async () => {
    os.addToast.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    updateCharacter = vi.fn(async () => {});
    segments = [segment('u1', 'user', '用户写的'), segment('a1', 'c1', '旧的续写')];
    vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => new Promise<Response>((resolve, reject) => { answer = resolve; init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); })));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await render();
});
afterEach(async () => { answer?.(new Response('{}', { status: 504 })); await settle(); dismissGeneration('novel:write:b1'); dismissGeneration('novel:summary:b1'); await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('重新生成失败时旧段落还在，请求里不带旧段落', async () => {
    await reroll();
    expect(segments.map(s => s.content)).toEqual(['用户写的', '旧的续写']);
    expect((fetch as any).mock.calls[0][1].body).not.toContain('旧的续写');
    await reply(new Response('{}', { status: 504 }));
    expect(segments.map(s => s.content)).toEqual(['用户写的', '旧的续写']);
});

it('发送失败后重试，用户那段只写入一次，并沿用原来的内容', async () => {
    const input = host.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '用户新写的'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    const send = [...host.querySelectorAll('button')].filter(item => item.className.includes('w-11 h-11')).at(-1)!;
    await act(async () => { send.click(); send.click(); }); await settle();
    expect(fetch).toHaveBeenCalledOnce();
    await reply(new Response('{}', { status: 504 }));
    expect(host.querySelector('[role=alert]')).toBeTruthy();
    expect(os.addToast).not.toHaveBeenCalled();
    await render(); await click(button('重试'));
    expect((fetch as any).mock.calls[1][1].body).toContain('用户新写的');
    await reply(ok(JSON.stringify({ writer: { content: '接着写' } })));
    expect(segments.map(s => s.content)).toEqual(['用户写的', '旧的续写', '用户新写的', '接着写']);
});

it('停止后请求中断、不写入', async () => {
    await reroll();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000);
    await click(button('停止')); vi.mocked(Date.now).mockRestore();
    expect((fetch as any).mock.calls[0][1].signal.aborted).toBe(true);
    expect(segments.map(s => s.content)).toEqual(['用户写的', '旧的续写']);
    expect(host.querySelector('[role=alert]')).toBeNull();
});

it('新内容到手后原位替换，期间的手动编辑保留', async () => {
    await reroll();
    segments = [segment('u1', 'user', '用户改过的'), segments[1], segment('u2', 'user', '等待时补写的')];
    await reply(ok(JSON.stringify({ writer: { content: '新的续写' } })));
    expect(segments.map(s => s.content)).toEqual(['用户改过的', '新的续写', '等待时补写的']);
});

it('返回里没有可用内容时算失败，旧段落不动', async () => {
    await reroll();
    await reply(ok('{"meta":{}}'));
    expect(segments.map(s => s.content)).toEqual(['用户写的', '旧的续写']);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('格式有误');
});

it('章节总结失败时报错不进正文，也不能归档', async () => {
    await click(host.querySelector('button[title="结束本章"]'));
    await reply(new Response('{}', { status: 504 }));
    const text = document.querySelector('textarea.h-64') as HTMLTextAreaElement;
    expect(text.value).toBe('');
    expect(document.querySelector('[role=alert]')?.textContent).toContain('请求失败');
    expect(button('确认归档并开启新章').disabled).toBe(true);
    await act(async () => button('确认归档并开启新章').click());
    expect(segments).toHaveLength(2);
});

it('总结生成后关掉弹窗或离开，再点「结束本章」仍是那份总结，不重复请求', async () => {
    await click(host.querySelector('button[title="结束本章"]'));
    await act(async () => root.unmount());
    await reply(ok('本章总结'));
    root = createRoot(host); await render();
    await click(host.querySelector('button[title="结束本章"]'));
    expect((document.querySelector('textarea.h-64') as HTMLTextAreaElement).value).toBe('本章总结');
    expect(fetch).toHaveBeenCalledOnce();
    await click(button('确认归档并开启新章'));
});

it('归档写记忆时接在角色最新的记忆后面', async () => {
    await click(host.querySelector('button[title="结束本章"]'));
    await reply(ok('本章总结'));
    await click(button('确认归档并开启新章'));
    expect(segments[2]).toMatchObject({ focus: 'chapter_summary', content: '本章总结' });
    const update = updateCharacter.mock.calls[0][1];
    expect(typeof update).toBe('function');
    expect(update({ memories: [{ id: 'other' }] }).memories).toHaveLength(2);
});

const writeAndFail = async (text: string) => {
    const input = host.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await click([...host.querySelectorAll('button')].filter(item => item.className.includes('w-11 h-11')).at(-1));
    await reply(new Response('{}', { status: 504 }));
};
const lastBody = () => (fetch as any).mock.calls.at(-1)[1].body as string;

it('续写失败后改过自己那段，重试用改后的内容', async () => {
    await writeAndFail('原来写的');
    segments = segments.map(s => s.content === '原来写的' ? { ...s, content: '改过以后的' } : s);
    await render(); await click(button('重试'));
    expect(lastBody()).toContain('改过以后的');
    expect(lastBody()).not.toContain('原来写的');
});

it('续写失败后删掉自己那段，重试不带、也不写回', async () => {
    await writeAndFail('不想要了');
    segments = segments.filter(s => s.content !== '不想要了');
    await render(); await click(button('重试'));
    expect(lastBody()).not.toContain('不想要了');
    await reply(ok(JSON.stringify({ writer: { content: '接着写' } })));
    expect(segments.map(s => s.content)).toEqual(['用户写的', '旧的续写', '接着写']);
});

it('总结生成后又写了几段，再点「结束本章」会重新总结；手动改过的总结保留并提示', async () => {
    const end = () => click(host.querySelector('button[title="结束本章"]'));
    const text = () => (document.querySelector('textarea.h-64') as HTMLTextAreaElement);
    await end(); await reply(ok('第一版总结'));
    segments = [...segments, segment('u9', 'user', '后来写的一段')]; await render();
    await end();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(lastBody()).toContain('后来写的一段');
    await reply(ok('第二版总结'));
    expect(text().value).toBe('第二版总结');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(text(), '自己改过的总结'); text().dispatchEvent(new Event('input', { bubbles: true })); });
    segments = [...segments, segment('u10', 'user', '再写一段')]; await render();
    await end();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(text().value).toBe('自己改过的总结');
    expect(document.body.textContent).toContain('本章已有改动');
    await click(button('确认归档并开启新章'));
});
