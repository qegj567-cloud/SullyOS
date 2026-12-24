// @vitest-environment jsdom
// 小小窝「更新今日房间」：失败不动当天已有的房间，也不为了补一句问候再花一次额度。
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ characters: [] as any[], toast: vi.fn(), closeApp: vi.fn(), active: 'c', write: Promise.resolve() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({
    characters: mocks.characters, characterGroups: [], activeCharacterId: mocks.active, setActiveCharacterId: (id: string) => { mocks.active = id; },
    apiConfig: { baseUrl: 'https://api.test', apiKey: 'k', model: 'm' }, userProfile: { name: '用户' }, theme: {},
    addToast: mocks.toast, closeApp: mocks.closeApp, openApp: vi.fn(),
    updateCharacter: (id: string, updates: any) => {
        mocks.characters = mocks.characters.map(c => c.id === id ? { ...c, ...(typeof updates === 'function' ? updates(c) : updates) } : c);
    },
}) }));
vi.mock('../apps/WorldHomeApp', () => ({ default: () => null }));
vi.mock('../apps/DreamTheater', async () => {
    const { createElement, useState } = await import('react');
    // 记住挂载时是谁的剧场：换了角色还留着上一位的画面就看得出来
    return { default: ({ char, onExit }: any) => { const [first] = useState(char.name); return createElement('button', { onClick: onExit }, `${first}的梦境剧场`); } };
});
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_context: any, messages: any) => messages } }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: async () => [] }));
vi.mock('./dailySchedule', () => ({ getDailyScheduleForChar: async () => null }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./db', async importOriginal => {
    const actual = await importOriginal<typeof import('./db')>();
    return { ...actual, DB: { ...actual.DB,
        getAsset: async () => null, getRoomTodo: vi.fn(async () => null), getRoomNotes: async () => [],
        getCharacter: async (id: string) => mocks.characters.find(c => c.id === id),
        saveRoomTodo: vi.fn(async () => undefined), saveMessage: vi.fn(async () => 1), saveRoomNote: vi.fn(async () => undefined),
    } };
});
import RoomApp from '../apps/RoomApp';
import { DB } from './db';
import { getVirtualDayKey } from './localDate';
import { nowInTimeZone } from './timezone';
import { roomLaunch } from './roomLaunch';
import { openNoticeTarget } from './openNotice';
import { dismissGeneration, stopGeneration } from './generationRuns';

const today = getVirtualDayKey(nowInTimeZone(undefined));
const desk = { id: 'desk', name: '书桌', type: 'furniture', image: '', x: 40, y: 80, scale: 1, rotation: 0, isInteractive: true };
const complete = { actorStatus: '看书', welcomeMessage: '你来了', items: { desk: { description: '摊着一本书', reaction: '别弄乱' } }, actorAction: 'idle' };
const reply = (content: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 });
let root: Root, host: HTMLDivElement, request: ReturnType<typeof vi.fn>;

const mount = async (saved?: typeof complete) => {
    mocks.characters = [{ id: 'c', name: '小明', avatar: '', roomConfig: { items: [desk] }, ...(saved ? { lastRoomDate: today, savedRoomState: saved } : {}) }];
    roomLaunch.request({ charId: 'c', tab: 'room' });
    await act(async () => root.render(React.createElement(RoomApp)));
};
const click = async (find: (button: HTMLButtonElement) => boolean) => {
    const button = [...document.querySelectorAll('button')].find(find)!;
    expect(button).toBeDefined();
    await act(async () => { button.click(); await settleTurns(20); });
};
const forceRefresh = async () => {
    await click(button => button.title === '强制刷新今日');
    await click(button => button.textContent === '少管我!');
};

beforeEach(() => {
    vi.clearAllMocks(); mocks.active = 'c'; dismissGeneration('room:c');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    request = vi.fn(); vi.stubGlobal('fetch', request);
    host = document.body.appendChild(document.createElement('div')); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('当天已有完整房间时，重新生成失败保留原样，不再发简化请求', async () => {
    request.mockResolvedValue(new Response('{}', { status: 504 }));
    await mount(complete);
    await forceRefresh();
    expect(request).toHaveBeenCalledTimes(1);
    expect(mocks.characters[0].savedRoomState).toEqual(complete);
    // 原因和重试留在原处，不另弹提示条
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('今天已有的房间内容仍保留');
    expect(mocks.toast).not.toHaveBeenCalledWith(expect.anything(), 'error');
    request.mockResolvedValue(reply({ ...complete, welcomeMessage: '又来了' }));
    await click(button => button.textContent === '重试');
    expect(mocks.characters[0].savedRoomState.welcomeMessage).toBe('又来了');
    expect(host.querySelector('[role="alert"]')).toBeNull();
});

it('房间已生成、计划写入失败时保留新房间，不再发第二次请求', async () => {
    const next = { ...complete, welcomeMessage: '又来了', todoList: ['读书'], notebookEntry: { content: '今天有风', type: 'thought' } };
    request.mockResolvedValue(reply(next));
    vi.mocked(DB.saveRoomTodo).mockRejectedValueOnce(new Error('写入中断'));
    await mount(complete);
    await forceRefresh();
    expect(request).toHaveBeenCalledTimes(1);
    expect(mocks.characters[0].savedRoomState).toMatchObject({ welcomeMessage: '又来了', items: next.items });
    expect(DB.saveRoomNote).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: '写入中断' }));
});

it('当天没有房间时仍用简化版', async () => {
    request.mockResolvedValueOnce(new Response('{}', { status: 504 })).mockResolvedValueOnce(reply({ welcomeMessage: '你好' }));
    await mount();
    await click(button => button.textContent?.trim() === '更新今日房间');
    expect(request).toHaveBeenCalledTimes(2);
    expect(mocks.characters[0]).toMatchObject({ lastRoomDate: today, savedRoomState: { welcomeMessage: '你好', items: {} } });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('暂时只有一句问候');
});

it('等待期间角色已删除，不写计划、随笔和消息', async () => {
    request.mockImplementation(async () => { mocks.characters = []; return reply({ ...complete, todoList: ['读书'], notebookEntry: { content: '今天有风' } }); });
    await mount(complete);
    await forceRefresh();
    expect(DB.saveRoomTodo).not.toHaveBeenCalled();
    expect(DB.saveMessage).not.toHaveBeenCalled();
    expect(DB.saveRoomNote).not.toHaveBeenCalled();
});

it('生成中能停止：请求中断，不写入，也不改发简化请求；离开再回来仍显示生成中', async () => {
    let signal: AbortSignal | undefined;
    request.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
        signal = init.signal; signal!.addEventListener('abort', () => reject(signal!.reason));
    }));
    await mount();
    await click(button => button.textContent?.trim() === '更新今日房间');
    await click(button => button.getAttribute('aria-label') === '返回');
    await act(async () => root.unmount());
    root = createRoot(host);
    roomLaunch.request({ charId: 'c', tab: 'room' });
    await act(async () => root.render(React.createElement(RoomApp)));
    expect(host.textContent).toContain('正在打扫小明的房间');
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await click(button => button.textContent === '停止');
    expect(signal?.aborted).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(mocks.characters[0].savedRoomState).toBeUndefined();
    expect(host.querySelector('[role="alert"]')).toBeNull();
});

it('进屋时提示已恢复当天的房间；正在重新生成时不提示', async () => {
    const restored = () => mocks.toast.mock.calls.filter(([message]) => message === '已恢复今日房间状态');
    request.mockImplementation(() => new Promise(() => {}));
    await mount(complete);
    expect(restored()).toHaveLength(1);
    await forceRefresh();
    await act(async () => root.unmount());
    root = createRoot(host);
    roomLaunch.request({ charId: 'c', tab: 'room' });
    await act(async () => root.render(React.createElement(RoomApp)));
    expect(host.textContent).toContain('正在打扫小明的房间');
    expect(restored()).toHaveLength(1);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    stopGeneration('room:c');
});

it('点梦境的完成通知：进那个角色的剧场，小屋开着别人的剧场也换过去；关掉剧场留在房间；角色不在时停在选人页', async () => {
    mocks.characters = [{ id: 'c', name: '小明', avatar: '', roomConfig: { items: [desk] } }, { id: 'd', name: '小红', avatar: '', roomConfig: { items: [desk] } }];
    const tapNotice = (charId: string) => act(async () => { openNoticeTarget({ kind: 'dream', charId }, () => {}); await settleTurns(20); });
    await tapNotice('c');
    await act(async () => { root.render(React.createElement(RoomApp)); await settleTurns(20); });
    expect(host.textContent).toContain('小明的梦境剧场');
    await tapNotice('d');
    expect(host.textContent).toContain('小红的梦境剧场');

    await tapNotice('gone');
    expect(host.textContent).not.toContain('梦境剧场');

    // 直接从床头梦境进来的，关掉剧场回桌面；从通知进来的留在房间
    await act(async () => { roomLaunch.request({ charId: 'd', openDream: true }); await settleTurns(20); });
    await click(button => button.textContent === '小红的梦境剧场');
    expect(mocks.closeApp).toHaveBeenCalledOnce();
    await tapNotice('d');
    await click(button => button.textContent === '小红的梦境剧场');
    expect(mocks.closeApp).toHaveBeenCalledOnce();
    expect(host.textContent).not.toContain('梦境剧场');
});
