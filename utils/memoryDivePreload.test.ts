// @vitest-environment jsdom
// 记忆潜行：预载与正式进房共用一次请求；结束或离开后不再预载；情绪结算不盖掉期间的改动。
import React, { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ plans: [] as Array<{ room: string; resolve: (value: any) => void; reject: (error: Error) => void; signal: AbortSignal }>, advance: null as null | (() => void) }));
vi.mock('../apps/pixelHome/memoryDiveEngine', async importOriginal => ({
    ...await importOriginal<typeof import('../apps/pixelHome/memoryDiveEngine')>(),
    planRoomVisit: (params: any, _api: any, _context: any, _remote: any, signal: AbortSignal) => new Promise((resolve, reject) => {
        mocks.plans.push({ room: params.room, resolve, reject, signal });
        signal.addEventListener('abort', () => reject(signal.reason));
    }),
}));
vi.mock('../apps/pixelHome/MemoryDiveRoom', () => ({ default: () => null }));
vi.mock('../apps/pixelHome/MemoryDiveDialogue', () => ({ default: ({ current, onAdvance }: any) => {
    useEffect(() => { mocks.advance = current ? onAdvance : null; });
    return null;
} }));
import MemoryDiveMode from '../apps/pixelHome/MemoryDiveMode';
import { emitDiveEmotion } from '../apps/pixelHome/memoryDiveEngine';
import { DB } from './db';

const script = { beats: [], closingNarrator: '离开', introNarrator: '到了' };
let root: Root, host: HTMLDivElement;
// 状态更新要等 act 结束才渲染，长等待拆成小步
const wait = async (ms: number) => { for (let left = ms; left > 0; left -= 50) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(50, left)); }); };
/** 把当前这段旁白点完。 */
const readAll = async () => { for (let i = 0; i < 12 && mocks.advance; i++) { await act(async () => mocks.advance!()); await wait(1); } };
const start = async () => {
    await act(async () => root.render(React.createElement(MemoryDiveMode, {
        charId: 'c', charName: '小明', charProfile: { id: 'c', name: '小明' } as any, userProfile: { name: '用户' } as any,
        userName: '用户', homeState: { rooms: [] } as any, assets: [], apiConfig: {} as any, onExit: () => {},
    })));
    await wait(1); await readAll(); await wait(400);
    expect(mocks.plans).toHaveLength(1);
    await act(async () => mocks.plans[0].resolve({ script, memoryTexts: [] }));
};
beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    mocks.plans = []; mocks.advance = null;
    host = document.body.appendChild(document.createElement('div')); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** 走完第一间，进到预载还没回来的下一间。 */
const enterNextRoomEarly = async () => {
    await start();
    await wait(1800);
    expect(mocks.plans).toHaveLength(2);
    await readAll(); await wait(400); await readAll(); await wait(400); await wait(1000);
};

it('预载没回来就进房，等那一份，不另发同样的请求', async () => {
    await enterNextRoomEarly();
    expect(host.textContent).toContain('走向');
    expect(mocks.plans).toHaveLength(2);
    await act(async () => mocks.plans[1].resolve({ script: { ...script, introNarrator: '第二间' }, memoryTexts: [] }));
    await wait(1);
    expect(mocks.advance).not.toBeNull();
    expect(mocks.plans).toHaveLength(2);
});

it('等着的那份预载失败时显示重试，点了才再发', async () => {
    await enterNextRoomEarly();
    await act(async () => mocks.plans[1].reject(new Error('API Error 500: x')));
    await wait(1);
    expect(host.textContent).toContain('API 请求失败');
    expect(mocks.plans).toHaveLength(2);
    await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.includes('重新召回'))!.click());
    expect(mocks.plans).toHaveLength(3);
});

it.each(['结束', '离开'])('%s后不再预载下一间', async how => {
    await start();
    if (how === '结束') await act(async () => (host.querySelector('[aria-label="结束潜行"]') as HTMLButtonElement).click());
    else await act(async () => root.render(null));
    await wait(5000);
    expect(mocks.plans).toHaveLength(1);
});

it('情绪结算只写情绪，等待期间写入的记忆仍在；角色已删除时不写回', async () => {
    vi.useRealTimers();
    const char: any = { id: 'dive-c', name: '小明', avatar: '', emotionConfig: { enabled: true }, memories: [] };
    const run = (during: () => Promise<void>) => {
        vi.stubGlobal('fetch', async () => {
            await during();
            return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ changed: true, buffs: [{ name: 'warm', label: '暖意', intensity: 1 }], injection: '有点暖' }) } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        });
        return emitDiveEmotion({ charProfile: char, diveDialogues: [], diveBuffs: {} as any, visitedRooms: [], api: { baseUrl: 'https://api.test', apiKey: 'k', model: 'm' } as any });
    };
    await DB.saveCharacter(char);
    await run(() => DB.saveCharacter({ ...char, memories: [{ id: 'm', content: '等待期间写入' }] }));
    expect(await DB.getCharacter('dive-c')).toMatchObject({ memories: [{ id: 'm' }], buffInjection: '有点暖', activeBuffs: [{ label: '暖意' }] });
    await run(() => DB.deleteCharacter('dive-c'));
    expect(await DB.getCharacter('dive-c')).toBeUndefined();
});

it('等待时能停止：请求中断，留在原处可重新召回；离开时在飞的预载一并中断', async () => {
    await enterNextRoomEarly();
    await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === '停止')!.click());
    expect(mocks.plans[1].signal.aborted).toBe(true);
    expect(host.textContent).toContain('已停止召回');
    await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.includes('重新召回'))!.click());
    expect(mocks.plans).toHaveLength(3);
    await act(async () => root.render(null));
    expect(mocks.plans[2].signal.aborted).toBe(true);
});
