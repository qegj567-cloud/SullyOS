// @vitest-environment jsdom
// 交换日记：等角色回信、归档时翻到别的日记，写完后列表和原来那篇都是最新的。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import JournalApp from '../apps/JournalApp';
import { DB } from './db';
import { settleTurns } from './testSettle';

const os = vi.hoisted(() => {
    const char = { id: 'c1', name: '角色', avatar: '', memories: [] as any[] };
    return {
        characters: [char], characterGroups: [], activeCharacterId: 'c1', userProfile: { name: '小明' }, theme: {}, memoryPalaceConfig: {},
        apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' }, addToast: vi.fn(), closeApp: vi.fn(), updateCharacter: vi.fn(async () => {}), registerBackHandler: () => () => {},
    };
});
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: vi.fn(async () => []) }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: vi.fn(async (_: unknown, messages: unknown) => messages), buildCoreContext: vi.fn(async () => '') } }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
let answer: (response: Response) => void;
const settle = () => act(settleTurns);
const reply = async (content: string) => { answer(Response.json({ choices: [{ message: { content } }] })); await settle(); };
const click = async (node: Element | null | undefined, name = '') => { expect(node, name).toBeTruthy(); await act(async () => (node as HTMLElement).click()); await settle(); };
const button = (text: string) => [...document.querySelectorAll('button')].filter(item => (item.getAttribute('aria-label') || item.textContent || '').includes(text)).at(-1);
const press = (text: string) => click(button(text), text);
const entry = (name: 'A' | 'B') => [...host.querySelectorAll('.sully-journal-entry')].find(item => item.textContent?.includes(name === 'A' ? '甲的正文' : '乙的正文'));
const page = (text: string) => ({ text, paperStyle: 'grid', stickers: [] });
const diary = (id: string, date: string, text: string, extra: any = {}) => ({ id, charId: 'c1', date, userPage: page(text), timestamp: 1, isArchived: false, autoSync: true, ...extra }) as any;
const stored = async (id: string) => (await DB.getDiariesByCharId('c1')).find(item => item.id === id)!;
const setup = async (extra: any = {}) => {
    await DB.saveCharacter(os.characters[0] as any);
    await DB.saveDiary(diary('a', '2026-12-01', '甲的正文', extra));
    await DB.saveDiary(diary('b', '2026-12-02', '乙的正文'));
    await act(async () => root.render(createElement(JournalApp))); await settle();
};

beforeEach(() => {
    os.addToast.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => new Promise<Response>((resolve, reject) => { answer = resolve; init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); })));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    for (const item of await DB.getDiariesByCharId('c1')) await DB.deleteDiary(item.id);
});

it('回信期间打开另一篇，写完后再点开原来那篇能看到回信', async () => {
    await setup();
    await click(entry('A')); await click(host.querySelectorAll('.sully-journal-tab')[1]); await press('邀请 TA 交换日记');
    await press('返回日记列表'); await click(entry('B'));
    await reply(JSON.stringify({ text: '第一份回信', paperStyle: 'plain', stickers: [] }));
    await press('返回日记列表');
    expect(entry('A')!.textContent).toContain('已回复');
    await click(entry('A'));
    expect(host.textContent).toContain('第一份回信');
    expect(fetch).toHaveBeenCalledOnce();
});

it('重写期间打开另一篇，写完后回来保存不会改回旧回信', async () => {
    await setup({ charPage: page('旧回信') });
    await click(entry('A')); await click(host.querySelector('[data-testid=journal-rewrite-character-page]')); await press('重新写');
    await press('返回日记列表'); await click(entry('B'));
    await reply(JSON.stringify({ text: '新回信', paperStyle: 'plain', stickers: [] }));
    await press('返回日记列表'); await click(entry('A'));
    await press('保存');
    expect((await stored('a')).charPage!.text).toBe('新回信');
});

it('归档期间打开另一篇，写完后原来那篇标记为已归档', async () => {
    await setup({ charPage: page('回信'), autoSync: undefined });
    await click(entry('A')); await press('归档');
    await press('返回日记列表'); await click(entry('B'));
    await reply('那天我们写了日记。');
    expect((await stored('a')).isArchived).toBe(true);
    await press('返回日记列表'); await click(entry('A'));
    expect(button('归档')).toBeUndefined();
});
