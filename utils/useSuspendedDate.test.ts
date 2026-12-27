// @vitest-environment jsdom
// 挂起的见面：启动后从登记表还原、不覆盖内存里已有的、快照不在了就消失；点完成通知冷启动时先还原再打开见面。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSuspendedDate } from '../hooks/useSuspendedDate';
import { CLOUD_GEN_LOST, closeCloudGenJob, dismissCloudGenJob, markCloudGenJobFailed, purgeCloudGenJobsForChar, putCloudGenJob, updateCloudGenJob } from './cloudGen/registry';
import { setOpenMeeting } from './dateCloudScene';

vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: vi.fn(async () => ({})), clearClientStateValue: vi.fn(async () => {}) } }));

const characters = { current: [{ id: 'c', name: '小明' }, { id: 'd', name: '小红' }] as any[] };
const notify = vi.fn();
const settled = vi.fn();
let dateAppOpen: boolean;
let api: ReturnType<typeof useSuspendedDate>;
let openedWith: unknown[];
const Probe = ({ isDataLoaded }: { isDataLoaded: boolean }) => {
    api = useSuspendedDate({ isDataLoaded, charactersRef: characters, isDateAppOpen: () => dateAppOpen, notify, onRestoredReplySettled: settled,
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
    localStorage.clear(); openedWith = []; dateAppOpen = false; notify.mockClear(); settled.mockClear(); setOpenMeeting(null);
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
    await act(async () => closeCloudGenJob('j'));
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

it('判丢的失败原因已经看过：不再出现入口；之后回复到了，点完成通知仍回到那一场', async () => {
    put();
    markCloudGenJobFailed('j', CLOUD_GEN_LOST);
    dismissCloudGenJob('j');
    await render(true);
    expect(api.suspendedDate).toBeNull();
    await act(async () => { updateCloudGenJob('j', { status: 'landed', settledAt: Date.now(), error: undefined, seen: undefined }); });
    await act(async () => api.openDateReply('c'));
    expect(openedWith).toEqual(['c']);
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

// ── 还原的那场等的回复有了结论：通知一次，本地离开计时从发出那句话的时刻接着算 ──

it('回复还在生成时不通知；到了通知一次，带着发出时刻；之后登记表再变不重复', async () => {
    const sentAt = Date.now() - 60_000;
    put('c', 'j', sentAt);
    await render(true);
    expect(settled).not.toHaveBeenCalled();
    await act(async () => { updateCloudGenJob('j', { status: 'landed' }); });
    expect(settled).toHaveBeenCalledOnce();
    expect(settled.mock.calls[0][0]).toMatchObject({ charId: 'c', suspendedAt: sentAt, restoredJobId: 'j' });
    await act(async () => { updateCloudGenJob('j', { snapshotAt: 5 }); });
    expect(settled).toHaveBeenCalledOnce();
});

it('还原时回复已经到了或失败了：当场通知', async () => {
    put();
    updateCloudGenJob('j', { status: 'failed', error: { code: 'x', message: 'x' } });
    await render(true);
    expect(settled).toHaveBeenCalledOnce();
});

it('人先回到了那一场：之后回复才到、又挂回去，都不再通知', async () => {
    put();
    await render(true);
    let taken: any;
    await act(async () => { taken = api.takeSuspendedDate(); });
    await act(async () => { updateCloudGenJob('j', { status: 'landed' }); });
    await act(async () => api.suspendDate(taken));
    expect(settled).not.toHaveBeenCalled();
});

it('见面正开着时不通知', async () => {
    put();
    updateCloudGenJob('j', { status: 'landed' });
    dateAppOpen = true;
    await render(true);
    expect(settled).not.toHaveBeenCalled();
});
