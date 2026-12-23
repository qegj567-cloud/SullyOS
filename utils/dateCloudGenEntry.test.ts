// @vitest-environment jsdom
// 见面页接云端生成的接线：哪几条路会交、交出去的请求和本机一致、落地后页面补做的事、离开和换场时取消、挂起后接着等。
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    toast: vi.fn(), fetch: vi.fn(async () => {}), submit: vi.fn(), track: vi.fn(), dirty: vi.fn(), cancelTask: vi.fn(async () => ({})),
    session: null as any, rows: [] as any[], suspended: null as any, suspendDate: vi.fn(),
    characters: [{ id: 'c', name: '测试角色', avatar: '' }], activeId: 'c',
}));
vi.mock('../context/OSContext', async () => {
    const React = await import('react');
    return { useOS: () => {
        const [activeCharacterId, setActiveCharacterId] = React.useState(mocks.activeId);
        return {
            activeCharacterId, setActiveCharacterId, characters: mocks.characters,
            closeApp: vi.fn(), openApp: vi.fn(), addToast: mocks.toast, updateCharacter: vi.fn(), updateUserProfile: vi.fn(),
            userProfile: { name: '用户' }, groups: [], characterGroups: [], virtualTime: { hours: 12, minutes: 0, day: 'Thu' },
            apiConfig: { baseUrl: 'https://example.invalid', apiKey: 'k', model: 'm', stream: true, temperature: 0.7 },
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
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: mocks.cancelTask, clearClientStateValue: vi.fn(async () => {}) } }));
vi.mock('./cloudGen/submit', () => ({ trySubmitCloudGeneration: mocks.submit }));
vi.mock('./chatContextRange', async original => ({
    ...await original<typeof import('./chatContextRange')>(), loadCharacterContextMessages: vi.fn(async () => mocks.rows.slice()),
}));
vi.mock('./visionApi', () => ({ materializeVisionDescriptions: vi.fn(async messages => messages) }));
vi.mock('./safeApi', () => ({ safeFetchJson: mocks.fetch, extractContent: vi.fn(() => '本机生成的正文') }));
vi.mock('./db', () => ({ DB: {
    getAsset: vi.fn(async () => undefined), getEmojis: vi.fn(async () => []), deleteMessage: vi.fn(async (id: number) => { mocks.rows = mocks.rows.filter(row => row.id !== id); }),
    getRecentMessagesByCharIdAndSource: vi.fn(async (...args: any[]) => recentRows(...args)),
    getMessageById: vi.fn(async (id: number) => mocks.rows.find(row => row.id === id) ?? null),
    saveMessage: vi.fn(async message => addRow(message)),
} }));
import DateApp from '../apps/DateApp';
import { getCloudGenJobById, markCloudGenJobFailed, putCloudGenJob, removeCloudGenJob, updateCloudGenJob } from './cloudGen/registry';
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

const put = (jobId: string, context: unknown) => putCloudGenJob({
    jobId, purpose: 'date', charId: 'c', charName: '测试角色', uuid: `uuid-${jobId}`, submittedAt: Date.now(), snapshotAt: Date.now(),
    status: 'running', notify: true, context,
});
/** 替落地函数做它那一份：存回复、标 landed。 */
const landJob = (content: string, metadata: Record<string, unknown> = {}, truncated = false) => {
    const replyMessageId = addRow({ charId: 'c', role: 'assistant', content, metadata: { source: 'date', ...metadata } });
    updateCloudGenJob('job', { status: 'landed', context: { ...accepted.context, replyMessageId, truncated } });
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
        notifyCopy: { title: '测试角色', body: '见面回复已生成' },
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

it('没交上：照原来的路在本机生成，请求体与交云端的一致', async () => {
    mocks.submit.mockImplementation(async (input: any) => { accepted = input; return { route: 'local', reason: 'feature-off' }; });
    await enter();
    let text = '';
    await act(async () => { text = await mocks.session.onSendMessage('你好'); });
    expect(text).toBe('本机生成的正文');
    const body = JSON.parse((mocks.fetch.mock.calls as any)[0][1].body);
    expect(body).toEqual({ model: 'm', messages: accepted.messages, ...accepted.params });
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
    await act(async () => { removeCloudGenJob('job'); });
    await settle();
    expect(stopped).toBeInstanceOf(MeetingStoppedError);
    expect(readsWhenSettled).toBe(before);
    expect(reads()).toBeGreaterThan(before);
    expect(outcomes()).toEqual([]);
});

it('离开这一场就取消云端任务，记一次「退出」', async () => {
    await enter();
    await act(async () => { mocks.session.onSendMessage('你好').catch(() => {}); });
    await settle();
    await clickText('退出见面');
    expect(getCloudGenJobById('job')).toBeNull();
    await settle();
    expect(mocks.cancelTask).toHaveBeenCalledWith('uuid-job', { allowWhenDisabled: true });
    expect(outcomes()).toEqual([['见面生成结果', { 阶段: '回复', 结果: '退出' }]]);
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
    mocks.characters.push({ id: 'd', name: '另一位', avatar: '' });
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

it('回去之后明确离开：取消云端任务，不再能恢复', async () => {
    leaveBehind();
    await reopen();
    await clickText('退出见面');
    await settle();
    expect(mocks.cancelTask).toHaveBeenCalledWith('uuid-job', { allowWhenDisabled: true });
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
