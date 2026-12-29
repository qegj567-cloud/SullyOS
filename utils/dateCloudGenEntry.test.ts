// @vitest-environment jsdom
// 见面页接云端生成的接线：哪几条路会交、交出去的请求和本机一致、落地后页面补做的事、离开和换场时不取消、挂起后接着等、
// 发起新的一轮之前先等上一份、判丢后回复晚到换下失败提示。
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DialogueApiConfig } from '../types';

const mocks = vi.hoisted(() => ({
    toast: vi.fn(), fetch: vi.fn(async () => {}), submit: vi.fn(), track: vi.fn(), dirty: vi.fn(), cancelTask: vi.fn(async () => ({})),
    taskStatus: vi.fn(), drain: vi.fn(),
    session: null as any, rows: [] as any[], suspended: null as any, suspendDate: vi.fn(),
    characters: [{ id: 'c', name: '测试角色', avatar: '', dialogueApi: undefined as DialogueApiConfig | undefined }], activeId: 'c',
    globalApi: { baseUrl: 'https://example.invalid', apiKey: 'k', model: 'm', stream: true, temperature: 0.7, maxTokens: undefined as number | undefined },
}));
vi.mock('../context/OSContext', async () => {
    const React = await import('react');
    return { useOS: () => {
        const [activeCharacterId, setActiveCharacterId] = React.useState(mocks.activeId);
        return {
            activeCharacterId, setActiveCharacterId, characters: mocks.characters,
            closeApp: vi.fn(), openApp: vi.fn(), addToast: mocks.toast, updateCharacter: vi.fn(), updateUserProfile: vi.fn(),
            userProfile: { name: '用户' }, groups: [], characterGroups: [], virtualTime: { hours: 12, minutes: 0, day: 'Thu' },
            apiConfig: mocks.globalApi,
            dateAutoStartCharId: null, consumeDateAutoStart: vi.fn(), suspendedDate: mocks.suspended, suspendDate: mocks.suspendDate,
            takeSuspendedDate: () => { const taken = mocks.suspended; mocks.suspended = null; return taken; },
        };
    } };
});
vi.mock('../components/date/DateSession', async original => ({
    ...await original<typeof import('../components/date/DateSession')>(),
    default: (props: any) => {
        mocks.session = props;
        if (props.snapshotRef) props.snapshotRef.current = { currentText: '画面上这一句', isNovelMode: true, currentSpriteKey: 'happy' };
        return React.createElement('button', { onClick: props.onExit }, '退出见面');
    },
}));
vi.mock('../components/date/DateSettings', () => ({ default: () => null }));
vi.mock('../components/date/story/StoryTheater', () => ({ default: () => null }));
vi.mock('./analytics', () => ({ trackEvent: mocks.track }));
vi.mock('./dateLeaveReminder', () => ({ armDateLeaveReminder: vi.fn(async () => {}), startLocalDateLeaveTimer: vi.fn(async () => {}) }));
vi.mock('./amsgStateSync', () => ({ markAmsgStateDirty: mocks.dirty }));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: mocks.cancelTask, clearClientStateValue: vi.fn(async () => {}), getRemoteTaskStatus: mocks.taskStatus } }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ workerUrl: 'https://worker.invalid', enabled: true }) } }));
vi.mock('./activeMsgRuntime', () => ({ drainOutboxAndFlush: mocks.drain }));
vi.mock('./amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));
vi.mock('./cloudGen/landers', () => ({ loadCloudGenLander: async () => ({}) }));
vi.mock('./cloudGen/submit', () => ({ trySubmitCloudGeneration: mocks.submit }));
vi.mock('./chatContextRange', async original => ({
    ...await original<typeof import('./chatContextRange')>(), loadCharacterContextMessages: vi.fn(async () => mocks.rows.slice().sort((a, b) => a.timestamp - b.timestamp)),
}));
vi.mock('./visionApi', () => ({ materializeVisionDescriptions: vi.fn(async messages => messages) }));
vi.mock('./safeApi', () => ({ safeFetchJson: mocks.fetch, extractContent: vi.fn(() => '本机生成的正文') }));
vi.mock('./db', () => ({ DB: {
    getAsset: vi.fn(async () => undefined), getEmojis: vi.fn(async () => []), deleteMessage: vi.fn(async (id: number) => { mocks.rows = mocks.rows.filter(row => row.id !== id); }),
    getRecentMessagesByCharIdAndSource: vi.fn(async (...args: any[]) => recentRows(...args)),
    getMessageById: vi.fn(async (id: number) => mocks.rows.find(row => row.id === id) ?? null),
    getMessagesFromId: vi.fn(async (_charId: string, fromId: number) => ({ messages: mocks.rows.filter(row => row.id >= fromId) })),
    updateMessage: vi.fn(async (id: number, content: string) => { mocks.rows = mocks.rows.map(row => row.id === id ? { ...row, content } : row); }),
    saveMessage: vi.fn(async message => addRow(message)),
} }));
import DateApp from '../apps/DateApp';
import { CLOUD_GEN_LOST, closeCloudGenJob, getCloudGenJobById, isCloudGenJobClosed, markCloudGenJobFailed, putCloudGenJob, updateCloudGenJob } from './cloudGen/registry';
import { findRestorableDate, getOpenMeeting, hasDateCloudScene } from './dateCloudScene';
import { MeetingStoppedError } from './meetingGeneration';

const recentRows = (_charId?: string, _source?: string, limit = 50, beforeId = Infinity) => mocks.rows.filter(row => row.id < beforeId).slice(-limit);
const addRow = (message: any): number => {
    const id = (mocks.rows.at(-1)?.id ?? 0) + 1;
    mocks.rows.push({ timestamp: id, ...message, id });
    return id;
};
let root: Root;
let container: HTMLDivElement;
let accepted: any;

const put = (jobId: string, context: any) => putCloudGenJob({
    subject: context.kind === 'reroll' ? `reroll:${context.replacesMessageId}` : `send:${context.userMessageId}`,
    jobId, purpose: 'date', charId: 'c', charName: '测试角色', uuid: `uuid-${jobId}`, submittedAt: Date.now(), snapshotAt: Date.now(),
    status: 'running', notify: true, context,
});
/** 替落地函数和 results.ts 做它们那一份：占住、把回复按时间放回那一轮、标 landed。 */
const landJob = (content: string, metadata: Record<string, unknown> = {}, truncated = false, jobId = 'job') => {
    const context = getCloudGenJobById(jobId)!.context as any;
    updateCloudGenJob(jobId, { saving: Date.now() });
    const asked = mocks.rows.find(row => row.id === context.userMessageId);
    const replyMessageId = addRow({ charId: 'c', role: 'assistant', content, ...(asked ? { timestamp: asked.timestamp + 0.5 } : {}), metadata: { source: 'date', dateEncounterId: context.encounterId, ...metadata } });
    if (context.replacesMessageId) mocks.rows = mocks.rows.filter(row => row.id !== context.replacesMessageId);
    updateCloudGenJob(jobId, { status: 'landed', settledAt: Date.now(), error: undefined, seen: undefined, context: { ...context, replyMessageId, truncated } });
};
const clickText = async (text: string) => {
    const element = Array.from(container.querySelectorAll('button, span')).find(el => el.textContent === text);
    expect(element, text).toBeTruthy();
    await act(async () => { element!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
const enter = async () => {
    await act(async () => root.render(React.createElement(DateApp)));
    await clickText('测试角色'); await clickText('直接见面'); await clickText('确认进入');
};
const outcomes = () => mocks.track.mock.calls.filter(([name]) => name === '见面生成结果' || name === '重掷见面回复');

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('sully-date-entry-guide-v1', 'seen');
    mocks.rows = []; mocks.session = null; mocks.suspended = null; mocks.activeId = 'c'; accepted = null;
    mocks.globalApi.maxTokens = undefined;
    mocks.characters[0].dialogueApi = undefined;
    mocks.taskStatus.mockReset().mockResolvedValue({ state: 'pending' });
    mocks.drain.mockReset().mockResolvedValue([]);
    mocks.submit.mockReset().mockImplementation(async (input: any) => { accepted = input; put('job', input.context); return { route: 'cloud', jobId: 'job' }; });
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

it('发送：交给云端的请求与本机同参，本机不再请求；落地后刷新记录、返回正文，页面不重复记埋点', async () => {
    await enter();
    let turn!: Promise<string>;
    await act(async () => { turn = mocks.session.onSendMessage('你好'); });
    await settle();
    expect(accepted).toMatchObject({
        purpose: 'date', char: { id: 'c' }, api: { baseUrl: 'https://example.invalid', apiKey: 'k', model: 'm' },
        params: { temperature: 0.7, max_tokens: 8000, stream: true },
        apiMeta: { appId: 'date', appName: '见面', charId: 'c', charName: '测试角色', purpose: '见面对话' },
        notifyCopy: { title: '测试角色', body: '见面回复已生成', target: 'app:date:c' },
        context: {
            kind: 'send', encounterId: mocks.session.encounterId, userMessageId: mocks.rows[0].id, actionChoices: false,
            scene: { cameFromChat: false, isNovelMode: true, currentSpriteKey: 'happy', experience: { sceneSeed: '' } },
        },
    });
    expect(JSON.stringify(accepted.messages)).toContain('你好');
    expect(accepted.dateRerollReplaces).toBeUndefined();
    for (const text of ['你好', '画面上这一句']) expect(JSON.stringify(accepted.context)).not.toContain(text);
    mocks.dirty.mockClear();
    await act(async () => { landJob('云端的回复', { sarModuleSurface: { surface: '外显' } }, true); });
    expect(await turn).toBe('外显');
    await settle();
    expect(mocks.session.messages.map((m: any) => m.content)).toEqual(['你好', '云端的回复']);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.dirty).toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('回复被截断'), 'info');
    expect(outcomes()).toEqual([]);
    expect(getCloudGenJobById('job')).toBeNull();
});

it.each([
    { globalLimit: undefined, roleLimit: undefined, expected: 8000 },
    { globalLimit: 16000, roleLimit: undefined, expected: 16000 },
    { globalLimit: 16000, roleLimit: 24001, expected: 24001 },
])('云端与本机请求都按角色实际对话配置发出：全局 $globalLimit、角色 $roleLimit、实际 $expected', async ({ globalLimit, roleLimit, expected }) => {
    mocks.globalApi.maxTokens = globalLimit;
    mocks.characters[0].dialogueApi = { baseUrl: 'https://role.invalid', apiKey: 'rk', model: 'role-model', maxTokens: roleLimit };
    mocks.submit.mockImplementation(async (input: any) => { accepted = input; return { route: 'local', reason: 'feature-off' }; });
    await enter();
    let text = '';
    await act(async () => { text = await mocks.session.onSendMessage('你好'); });
    expect(text).toBe('本机生成的正文');
    const body = JSON.parse((mocks.fetch.mock.calls as any)[0][1].body);
    expect(accepted.api.model).toBe('role-model');
    expect(accepted.params.max_tokens).toBe(expected);
    expect(body).toEqual({ model: 'role-model', messages: accepted.messages, ...accepted.params });
    expect((mocks.fetch.mock.calls as any)[0][1].__sullyFixedOutputLimit).not.toBe(true);
    expect(outcomes()).toEqual([['见面生成结果', { 阶段: '回复', 结果: '成功' }]]);
});

it('重掷普通回复交云端；感知开场和重掷开场白留在本机', async () => {
    await act(async () => root.render(React.createElement(DateApp)));
    await clickText('测试角色'); await clickText('靠近 TA'); await clickText('确认进入');
    await clickText('走过去');
    await settle();
    await act(async () => { await mocks.session.onReroll(); });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.submit).not.toHaveBeenCalled();

    const userMessageId = addRow({ charId: 'c', role: 'user', content: '你好', metadata: { source: 'date', dateEncounterId: mocks.session.encounterId } });
    const oldId = addRow({ charId: 'c', role: 'assistant', content: '旧回复', metadata: { source: 'date', dateEncounterId: mocks.session.encounterId } });
    await clickText('退出见面');
    mocks.suspended = { charId: 'c', charName: '测试角色', encounterId: mocks.rows.at(-1).metadata.dateEncounterId, peekStatus: '', cameFromChat: false, state: null, suspendedAt: 1 };
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(React.createElement(DateApp)));
    await settle();
    let turn!: Promise<string>;
    await act(async () => { turn = mocks.session.onReroll(); });
    await settle();
    expect(accepted).toMatchObject({
        params: { temperature: 0.9, max_tokens: 8000 }, apiMeta: { purpose: '重随见面回复' },
        context: { kind: 'reroll', userMessageId, replacesMessageId: oldId },
        dateRerollReplaces: '旧回复',
    });
    expect(JSON.stringify(accepted.context)).not.toContain('旧回复');
    await act(async () => { landJob('新回复'); });
    expect(await turn).toBe('新回复');
    expect(mocks.track).not.toHaveBeenCalledWith('重掷见面回复', { 目标: '回复' });
});

it('落地时判定现场变了：安静收尾，这一轮结束之后才刷新记录', async () => {
    await enter();
    let stopped: unknown;
    let readsWhenSettled = -1;
    const { DB } = await import('./db');
    const reads = () => vi.mocked(DB.getRecentMessagesByCharIdAndSource).mock.calls.length;
    await act(async () => { mocks.session.onSendMessage('你好').catch((error: unknown) => { stopped = error; readsWhenSettled = reads(); }); });
    await settle();
    const before = reads();
    await act(async () => { closeCloudGenJob('job'); });
    await settle();
    expect(stopped).toBeInstanceOf(MeetingStoppedError);
    expect(readsWhenSettled).toBe(before);
    expect(reads()).toBeGreaterThan(before);
    expect(outcomes()).toEqual([]);
});

it('离开这一场：已经交给云端的不取消，也不记「退出」；回复到了照样在那一场的记录里', async () => {
    await enter();
    await act(async () => { mocks.session.onSendMessage('你好').catch(() => {}); });
    await settle();
    await clickText('退出见面');
    await settle();
    expect(getCloudGenJobById('job')?.status).toBe('running');
    expect(mocks.cancelTask).not.toHaveBeenCalled();
    expect(outcomes()).toEqual([]);
    expect(findRestorableDate(mocks.characters)).toBeNull();
});

it('页面重开后留下的任务，开始新的一场时不取消，回复到了照样落库', async () => {
    put('left', { kind: 'send', encounterId: 'old', userMessageId: 1, actionChoices: false });
    await act(async () => root.render(React.createElement(DateApp)));
    await clickText('测试角色');
    expect(getCloudGenJobById('left')?.status).toBe('running');
    expect(mocks.cancelTask).not.toHaveBeenCalled();
});

it('挂起后落地：同一轮接着等，回到见面能看到回复；停止函数仍然有效', async () => {
    await enter();
    await act(async () => { mocks.session.onSendMessage('你好').catch(() => {}); });
    await settle();
    await act(async () => root.unmount());
    expect(getCloudGenJobById('job')?.status).toBe('running');
    mocks.suspended = mocks.suspendDate.mock.calls[0][0];
    const pending = mocks.suspended.pendingTurn;
    root = createRoot(container);
    await act(async () => root.render(React.createElement(DateApp)));
    expect(mocks.session.pendingTurn).toBe(pending);
    await act(async () => { landJob('云端的回复'); });
    await expect(pending).resolves.toBe('云端的回复');
    await settle();
    expect(mocks.session.messages.map((m: any) => m.content)).toEqual(['你好', '云端的回复']);

    await act(async () => { mocks.session.onSendMessage('再说一句').catch(() => {}); });
    await settle();
    await act(async () => root.unmount());
    expect(mocks.suspendDate.mock.calls[1][0].stopPendingTurn('停止')).toBe(true);
    expect(getCloudGenJobById('job')).toBeNull();
    root = createRoot(container);
});

// ── 页面重开后回到等云端回复的那场（挂起的场次由 hooks/useSuspendedDate 从登记表还原） ──

const ENC = 'before-reload';
const context = () => ({
    kind: 'send', encounterId: ENC, userMessageId: mocks.rows.at(-1).id, actionChoices: false,
    scene: { cameFromChat: false, openingMode: 'invite', isNovelMode: false, experience: { style: 'plain', tone: 'character', digDeeper: false, sceneSeed: '雨夜' } },
});
/** 页面关掉之前：聊到用户那句，任务已经交出去。 */
const leaveBehind = () => {
    addRow({ charId: 'c', role: 'assistant', content: '上一条回复', metadata: { source: 'date', dateEncounterId: ENC } });
    addRow({ charId: 'c', role: 'user', content: '你好', metadata: { source: 'date', dateEncounterId: ENC } });
    accepted = { context: context() };
    put('job', accepted.context);
};
/** 点「见面中」条回到见面。 */
const reopen = async () => {
    mocks.suspended = findRestorableDate(mocks.characters);
    expect(mocks.suspended).toMatchObject({ encounterId: ENC, restoredJobId: 'job' });
    await act(async () => root.render(React.createElement(DateApp)));
    await settle();
};
const contents = () => mocks.session.messages.map((m: any) => m.content);

it('重开后回去：还在跑的接着等，画面是上一条回复；到了照页面开着时那样收尾', async () => {
    leaveBehind();
    await reopen();
    expect(mocks.session).toMatchObject({ encounterId: ENC, restoredTurn: 'send', initialState: { currentText: '上一条回复', isNovelMode: false }, experience: { sceneSeed: '雨夜' } });
    const pending = mocks.session.pendingTurn;
    mocks.dirty.mockClear();
    await act(async () => { landJob('云端的回复', { dateEncounterId: ENC }, true); });
    await expect(pending).resolves.toBe('云端的回复');
    await settle();
    expect(contents()).toEqual(['上一条回复', '你好', '云端的回复']);
    expect(mocks.dirty).toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('回复被截断'), 'info');
    expect(getCloudGenJobById('job')).toBeNull();
    expect(mocks.submit).not.toHaveBeenCalled();
});

it('重开后回去：能停止，照样取消云端任务，记一次「停止」', async () => {
    leaveBehind();
    await reopen();
    const pending = mocks.session.pendingTurn;
    pending.catch(() => {});
    await act(async () => { expect(mocks.session.onStopGeneration()).toBe(true); });
    await expect(pending).rejects.toBeInstanceOf(MeetingStoppedError);
    await settle();
    expect(mocks.cancelTask).toHaveBeenCalledWith('uuid-job', { allowWhenDisabled: true });
    expect(getCloudGenJobById('job')).toBeNull();
    expect(outcomes()).toEqual([['见面生成结果', { 阶段: '回复', 结果: '停止' }]]);
});

it('重开后回去：已经落地的读进记录，画面仍从上一条回复接，随后收走记录', async () => {
    leaveBehind();
    landJob('云端的回复', { dateEncounterId: ENC });
    await reopen();
    expect(mocks.session.initialState).toMatchObject({ currentText: '上一条回复', lastAssistantContent: '上一条回复' });
    await expect(mocks.session.pendingTurn).resolves.toBe('云端的回复');
    expect(contents()).toEqual(['上一条回复', '你好', '云端的回复']);
    expect(mocks.dirty).toHaveBeenCalled();
    expect(getCloudGenJobById('job')).toBeNull();
});

it('重开后回去：失败的把原因交给画面；重试发原话，不重复落库', async () => {
    leaveBehind();
    markCloudGenJobFailed('job', { code: 'x', message: '云端超时' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await reopen();
    await expect(mocks.session.pendingTurn).rejects.toThrow('云端超时');
    expect(getCloudGenJobById('job')).toBeNull();
    const userMessageId = mocks.rows.at(-1).id;
    await act(async () => { mocks.session.onSendMessage('你好').catch(() => {}); });
    await settle();
    expect(mocks.rows).toHaveLength(2);
    expect(accepted.context).toMatchObject({ userMessageId, encounterId: ENC, scene: { openingMode: 'invite', experience: { sceneSeed: '雨夜' } } });
});

it('还没点那个条就另开一场：入口消失，在跑的不取消，回复照样能落地', async () => {
    leaveBehind();
    // 从聊天和另一个角色开见面：挂着的那场对不上，扔掉
    mocks.suspended = findRestorableDate(mocks.characters);
    mocks.characters.push({ id: 'd', name: '另一位', avatar: '', dialogueApi: undefined });
    mocks.activeId = 'd';
    await act(async () => root.render(React.createElement(DateApp)));
    await settle();
    mocks.characters.pop();
    expect(mocks.suspended).toBeNull();
    expect(hasDateCloudScene('job')).toBe(false);
    expect(findRestorableDate(mocks.characters)).toBeNull();
    expect(getCloudGenJobById('job')?.status).toBe('running');
    expect(mocks.cancelTask).not.toHaveBeenCalled();
});

it('和同一个角色另开一场：同样只去掉入口，不取消', async () => {
    leaveBehind();
    await act(async () => root.render(React.createElement(DateApp)));
    await clickText('测试角色');
    expect(findRestorableDate(mocks.characters)).toBeNull();
    expect(getCloudGenJobById('job')?.status).toBe('running');
    expect(mocks.cancelTask).not.toHaveBeenCalled();
});

it('回去之后明确离开：不取消，只是不再能恢复', async () => {
    leaveBehind();
    await reopen();
    await clickText('退出见面');
    await settle();
    expect(getCloudGenJobById('job')?.status).toBe('running');
    expect(mocks.cancelTask).not.toHaveBeenCalled();
    expect(findRestorableDate(mocks.characters)).toBeNull();
});

it('画面还没接好就又走开：原样挂回去，下次还能接', async () => {
    leaveBehind();
    mocks.suspended = findRestorableDate(mocks.characters);
    const scene = mocks.suspended;
    const { DB } = await import('./db');
    let release!: () => void;
    vi.mocked(DB.getRecentMessagesByCharIdAndSource).mockImplementation(async () => { await new Promise<void>(resolve => { release = resolve; }); return []; });
    await act(async () => root.render(React.createElement(DateApp)));
    expect(mocks.session).toBeNull();
    await act(async () => root.unmount());
    expect(mocks.suspendDate).toHaveBeenCalledWith(scene);
    await act(async () => release());
    expect(getCloudGenJobById('job')?.status).toBe('running');
    vi.mocked(DB.getRecentMessagesByCharIdAndSource).mockImplementation(async (...args: any[]) => recentRows(...args));
    root = createRoot(container);
});

it('挂起期间回复到了还没看，页面又被关掉：重开后仍能回去看', async () => {
    await enter();
    await act(async () => { mocks.session.onSendMessage('你好').catch(() => {}); });
    await settle();
    await act(async () => root.unmount());
    await act(async () => { landJob('云端的回复'); });
    await settle();
    expect(findRestorableDate(mocks.characters)).toMatchObject({ restoredJobId: 'job' });
    // 页面没关、直接回来看到了：收走，不会再出现恢复入口
    mocks.suspended = mocks.suspendDate.mock.calls[0][0];
    root = createRoot(container);
    await act(async () => root.render(React.createElement(DateApp)));
    await settle();
    expect(findRestorableDate(mocks.characters)).toBeNull();
});

// ── 发起新的一轮之前，先等这个角色没落地的上一份 ──

/** 上一轮判丢了，画面上写着失败原因。 */
const sendAndLose = async (text = '你好') => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => { mocks.session.onSendMessage(text).catch(() => {}); });
    await settle();
    await act(async () => { markCloudGenJobFailed('job', CLOUD_GEN_LOST); });
    await settle();
};
const drainLands = (jobId = 'job') => {
    mocks.taskStatus.mockResolvedValue({ state: 'missing' });
    mocks.drain.mockImplementation(async () => { if (getCloudGenJobById(jobId)?.status !== 'landed') landJob('晚到的回复', {}, false, jobId); return []; });
};
const secondJob = () => mocks.submit.mockImplementation(async (input: any) => { accepted = input; put('job-2', input.context); return { route: 'cloud', jobId: 'job-2' }; });

it('旧回复已经好了：先存进它自己那一轮，再处理新的这一句；次序在界面和模型上下文里都对', async () => {
    await enter();
    await sendAndLose();
    drainLands();
    secondJob();
    let turn!: Promise<string>;
    await act(async () => { turn = mocks.session.onSendMessage('再说一句'); });
    await settle();
    expect(contents()).toEqual(['你好', '晚到的回复', '再说一句']);
    const sent = JSON.stringify(accepted.messages);
    expect(sent.indexOf('你好')).toBeGreaterThan(-1);
    expect(sent.indexOf('晚到的回复')).toBeGreaterThan(sent.indexOf('你好'));
    expect(sent.lastIndexOf('再说一句')).toBeGreaterThan(sent.indexOf('晚到的回复'));
    await act(async () => { landJob('第二条回复', {}, false, 'job-2'); });
    await expect(turn).resolves.toBe('第二条回复');
    await settle();
    expect(contents()).toEqual(['你好', '晚到的回复', '再说一句', '第二条回复']);
});

it('旧的还在跑（另一场留下的）：接着等，不撤、不交新的；有结论后才交', async () => {
    const asked = addRow({ charId: 'c', role: 'user', content: '上一场的话', metadata: { source: 'date', dateEncounterId: 'old' } });
    put('left', { kind: 'send', encounterId: 'old', userMessageId: asked, actionChoices: false });
    await enter();
    secondJob();
    await act(async () => { mocks.session.onSendMessage('新的一场').catch(() => {}); });
    await settle();
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(contents()).toEqual(['上一场的话', '新的一场']); // 用户的话已经存库
    await act(async () => { landJob('上一场的回复', {}, false, 'left'); });
    await settle();
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.cancelTask).not.toHaveBeenCalled();
    expect(contents()).toEqual(['上一场的话', '上一场的回复', '新的一场']);
});

it('等上一份时停止：停的是那一份，新打的话留在记录里；重试不再存一遍', async () => {
    const asked = addRow({ charId: 'c', role: 'user', content: '上一场的话', metadata: { source: 'date', dateEncounterId: 'old' } });
    put('left', { kind: 'send', encounterId: 'old', userMessageId: asked, actionChoices: false });
    await enter();
    let stopped: unknown;
    await act(async () => { mocks.session.onSendMessage('新的一场').catch((error: unknown) => { stopped = error; }); });
    await settle();
    await act(async () => { expect(mocks.session.onStopGeneration()).toBe(true); });
    await settle();
    expect(stopped).toBeInstanceOf(MeetingStoppedError);
    expect(isCloudGenJobClosed('left')).toBe(true);
    expect(mocks.submit).not.toHaveBeenCalled();
    secondJob();
    await act(async () => { mocks.session.onSendMessage('新的一场').catch(() => {}); });
    await settle();
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(contents()).toEqual(['上一场的话', '新的一场']);
});

it('旧回复插进来之后编号最大，重试仍认得出那句话已经存过', async () => {
    await enter();
    await sendAndLose('第一句');
    drainLands();
    mocks.submit.mockRejectedValue(new Error('交不上'));
    mocks.fetch.mockRejectedValueOnce(new Error('断网'));
    await act(async () => { await mocks.session.onSendMessage('第二句').catch(() => {}); });
    expect(mocks.rows.at(-1).content).toBe('晚到的回复');
    await act(async () => { await mocks.session.onSendMessage('第二句'); });
    expect(contents()).toEqual(['第一句', '晚到的回复', '第二句', '本机生成的正文']);
});

it('同一句话失败后重试：上一份已经好了就直接用，不再生成', async () => {
    await enter();
    await sendAndLose();
    drainLands();
    mocks.submit.mockClear();
    await act(async () => { await expect(mocks.session.onSendMessage('你好')).resolves.toBe('晚到的回复'); });
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(contents()).toEqual(['你好', '晚到的回复']);
});

it('重掷失败后再重掷：上一份还在跑就接着等它', async () => {
    const asked = addRow({ charId: 'c', role: 'user', content: '你好', metadata: { source: 'date', dateEncounterId: ENC } });
    const old = addRow({ charId: 'c', role: 'assistant', content: '旧回复', metadata: { source: 'date', dateEncounterId: ENC } });
    put('job', { kind: 'reroll', encounterId: ENC, userMessageId: asked, replacesMessageId: old, actionChoices: false });
    markCloudGenJobFailed('job', CLOUD_GEN_LOST);
    mocks.suspended = { charId: 'c', charName: '测试角色', encounterId: ENC, peekStatus: '', cameFromChat: false, state: null, suspendedAt: 1 };
    await act(async () => root.render(React.createElement(DateApp)));
    await settle();
    let turn!: Promise<string>;
    await act(async () => { turn = mocks.session.onReroll(); });
    await settle();
    expect(mocks.submit).not.toHaveBeenCalled();
    await act(async () => { landJob('新回复'); });
    await expect(turn).resolves.toBe('新回复');
    expect(contents()).toEqual(['你好', '新回复']);
});

it('改过原话再重试：重新生成，不用对着旧话的那一份', async () => {
    await enter();
    await sendAndLose();
    drainLands();
    await act(async () => { mocks.session.onEditMessage(mocks.session.messages[0]); });
    const box = Array.from(document.querySelectorAll('textarea')).at(-1)!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, '改过的话');
        box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { Array.from(document.querySelectorAll('button')).find(el => el.textContent === '保存')!.click(); });
    secondJob();
    await act(async () => { mocks.session.onSendMessage('改过的话').catch(() => {}); });
    await settle();
    expect(isCloudGenJobClosed('job')).toBe(true);
    expect(accepted.context.userMessageId).toBe(mocks.rows[0].id);
    expect(mocks.rows.map(row => row.content)).toEqual(['改过的话']);
});

it('判丢之后回复又到了，人还停在这一场：接上那一轮播放，不另外请求', async () => {
    await enter();
    await sendAndLose();
    expect(mocks.session.pendingTurn).toBeUndefined();
    await act(async () => { landJob('晚到的回复', {}, true); });
    await settle();
    expect(mocks.session.restoredTurn).toBe('send');
    await expect(mocks.session.pendingTurn).resolves.toBe('晚到的回复');
    expect(contents()).toEqual(['你好', '晚到的回复']);
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('回复被截断'), 'info');
    expect(getCloudGenJobById('job')).toBeNull();
    expect(mocks.submit).toHaveBeenCalledOnce();
});

it('接着说下一句时云端确定没有上一份了：收走它的登记，不再等，下一轮照常', async () => {
    await enter();
    await sendAndLose();
    mocks.taskStatus.mockResolvedValue({ state: 'missing' });
    secondJob();
    await act(async () => { mocks.session.onSendMessage('再说一句').catch(() => {}); });
    await settle();
    expect(isCloudGenJobClosed('job')).toBe(true);
    await act(async () => { landJob('第二条回复', {}, false, 'job-2'); });
    await settle();
    expect(mocks.session.pendingTurn).toBeUndefined();
    expect(contents()).toEqual(['你好', '再说一句', '第二条回复']);
});

it('登记正和谁见面：选人页不算，选开场起算，离开后清掉', async () => {
    await act(async () => root.render(React.createElement(DateApp)));
    expect(getOpenMeeting()).toBeNull();
    await clickText('测试角色');
    expect(getOpenMeeting()).toBe('c');
    await clickText('直接见面'); await clickText('确认进入');
    expect(getOpenMeeting()).toBe('c');
    await clickText('退出见面');
    expect(getOpenMeeting()).toBeNull();
});

it('等上一份的时候来了一条私聊消息：请求只到这一句为止，这一句只出现一遍', async () => {
    const asked = addRow({ charId: 'c', role: 'user', content: '上一场的话', metadata: { source: 'date', dateEncounterId: 'old' } });
    put('left', { kind: 'send', encounterId: 'old', userMessageId: asked, actionChoices: false });
    await enter();
    secondJob();
    await act(async () => { mocks.session.onSendMessage('新的一场').catch(() => {}); });
    await settle();
    addRow({ charId: 'c', role: 'assistant', content: '私聊里的主动消息', metadata: {} });
    await act(async () => { landJob('上一场的回复', {}, false, 'left'); });
    await settle();
    const sent = JSON.stringify(accepted.messages);
    expect(sent.split('新的一场')).toHaveLength(2);
    expect(sent).toContain('上一场的回复');
    expect(sent).not.toContain('私聊里的主动消息');
});
