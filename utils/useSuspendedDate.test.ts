// @vitest-environment jsdom
// 挂起的见面：启动后从登记表还原、不覆盖内存里已有的、快照不在了就消失；点完成通知冷启动时先还原再打开见面。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSuspendedDate } from '../hooks/useSuspendedDate';
import { purgeCloudGenJobsForChar, putCloudGenJob, removeCloudGenJob } from './cloudGen/registry';
import { setOpenMeeting } from './dateCloudScene';

vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: vi.fn(async () => ({})), clearClientStateValue: vi.fn(async () => {}) } }));

const characters = { current: [{ id: 'c', name: '小明' }, { id: 'd', name: '小红' }] as any[] };
const notify = vi.fn();
let dateAppOpen: boolean;
let api: ReturnType<typeof useSuspendedDate>;
let openedWith: unknown[];
const Probe = ({ isDataLoaded }: { isDataLoaded: boolean }) => {
    api = useSuspendedDate({ isDataLoaded, charactersRef: characters, isDateAppOpen: () => dateAppOpen, notify,
        openDate: () => { openedWith.push(api.suspendedDateRef.current?.charId); } });
    return null;
};
let root: Root;
const render = (isDataLoaded: boolean) => act(async () => root.render(React.createElement(Probe, { isDataLoaded })));
const put = (charId = 'c', jobId = 'j', submittedAt = Date.now()) => putCloudGenJob({
    jobId, purpose: 'date', charId, charName: '小明', uuid: 'u', submittedAt, snapshotAt: Date.now(), status: 'running', notify: true,
    context: { kind: 'send', encounterId: 'enc', userMessageId: 1, actionChoices: false, scene: { cameFromChat: false, openingMode: 'approach', isNovelMode: false } },
});

beforeEach(() => {
    localStorage.clear(); openedWith = []; dateAppOpen = false; notify.mockClear(); setOpenMeeting(null);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.createElement('div'));
});
afterEach(async () => { await act(async () => root.unmount()); });

it('数据就绪后还原，不自动打开见面', async () => {
    put();
    await render(false);
    expect(api.suspendedDate).toBeNull();
    await render(true);
    expect(api.suspendedDate).toMatchObject({ encounterId: 'enc', restoredJobId: 'j' });
    expect(openedWith).toEqual([]);
});

it('内存里已经挂着一场时不覆盖', async () => {
    put();
    await render(false);
    await act(async () => api.suspendDate({ charId: 'c', charName: '小明', encounterId: '内存里的', peekStatus: '', cameFromChat: false, state: null, suspendedAt: 1 }));
    await render(true);
    expect(api.suspendedDate?.encounterId).toBe('内存里的');
    // 不是还原出来的，登记表的变化与它无关
    await act(async () => removeCloudGenJob('j'));
    expect(api.suspendedDate?.encounterId).toBe('内存里的');
});

it('角色被删、记录没了：还原出来的入口随之消失', async () => {
    put();
    await render(true);
    await act(async () => { await purgeCloudGenJobsForChar('c'); });
    expect(api.suspendedDate).toBeNull();
});

it('记录过期没有事件，回到前台时收掉入口', async () => {
    put();
    await render(true);
    vi.useFakeTimers({ now: Date.now() + 25 * 60 * 60_000, toFake: ['Date'] });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    vi.useRealTimers();
    expect(api.suspendedDate).toBeNull();
});

it('点完成通知：数据没就绪先记着，还原之后打开一次；之后再点照样打开', async () => {
    put();
    await render(false);
    await act(async () => api.openDateReply('c'));
    expect(openedWith).toEqual([]);
    await render(true);
    expect(openedWith).toEqual(['c']);
    await act(async () => api.openDateReply('c'));
    expect(openedWith).toEqual(['c', 'c']);
    expect(notify).not.toHaveBeenCalled();
});

const suspend = (charId: string) => act(async () => api.suspendDate({ charId, charName: '', encounterId: `${charId} 的一场`, peekStatus: '', cameFromChat: false, state: null, suspendedAt: 1 }));

it('点的是小明的通知，挂着的是小红的见面：不打开小红那场，只提示', async () => {
    await render(true);
    await suspend('d');
    await act(async () => api.openDateReply('c'));
    expect(openedWith).toEqual([]);
    expect(api.suspendedDate?.charId).toBe('d');
    expect(notify.mock.calls).toEqual([['小明的回复已存入见面记录']]);
    await act(async () => api.openDateReply('d'));
    expect(openedWith).toEqual(['d']);
});

it('正在小红的见面里点小明的通知：不打断，只提示；点小红自己的不动', async () => {
    await render(true);
    dateAppOpen = true;
    setOpenMeeting('d');
    await act(async () => api.openDateReply('c'));
    expect(notify.mock.calls).toEqual([['小明的回复已存入见面记录']]);
    await act(async () => api.openDateReply('d'));
    expect(notify).toHaveBeenCalledOnce();
    expect(openedWith).toEqual([]);
});

it('没有可恢复的场次、也没有别的见面：进见面的选人页', async () => {
    await render(true);
    await act(async () => api.openDateReply('c'));
    expect(openedWith).toEqual([undefined]);
    expect(notify).not.toHaveBeenCalled();
});

it('启动时还原的是更近的另一场，那场结束后点通知仍回到自己那场', async () => {
    put('c', 'older', Date.now() - 1000);
    put('d', 'newer');
    await render(true);
    expect(api.suspendedDate?.charId).toBe('d');
    await act(async () => { api.takeSuspendedDate(); });
    await act(async () => api.openDateReply('c'));
    expect(openedWith).toEqual(['c']);
});
