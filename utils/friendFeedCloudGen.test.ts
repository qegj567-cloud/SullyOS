// 哔哔刷新、接话接入云端代跑的回归守卫：请求与本机同一份；落地形态与本机相同、重复到达只发布一次；
// 晚到时哔哔停用、评论已有结论的丢弃，占用在别人手里的等下次；失败和停止还回占用；健康数据没同意带上云的留在本机；
// 重新发起前先问上一份：好了就用、在跑就等、确定没有才再发起；判丢后晚到的照样落地，被取代和停止的不收；
// 刷新到一半被杀留下的占用标记，打开哔哔时清掉。
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

const h = vi.hoisted(() => ({submit: vi.fn(), cancelTask: vi.fn(async () => ({alreadyGone: false})), clearValue: vi.fn(async () => {}),
    status: vi.fn(), readAttachment: vi.fn(), drain: vi.fn()}));
vi.mock('./cloudGen/submit', () => ({trySubmitCloudGeneration: h.submit}));
vi.mock('./activeMsgClient', () => ({ActiveMsgClient: {cancelTask: h.cancelTask, clearClientStateValue: h.clearValue,
    getRemoteTaskStatus: h.status, readAttachment: h.readAttachment}}));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ workerUrl: 'https://worker.invalid', enabled: true }) } }));
vi.mock('./activeMsgRuntime', () => ({drainOutboxAndFlush: h.drain}));
vi.mock('./amsg2ToolBridge', () => ({isAmsg2GlobalReady: async () => true}));
vi.mock('./safeApi', async original => ({...await original<typeof import('./safeApi')>(), safeFetchJson: vi.fn()}));
vi.mock('./appleHealth', async original => ({...await original<typeof import('./appleHealth')>(), readAppleHealthSettings: vi.fn(() => ({connected: false, shareWithCharacters: false, shareInCloud: false}))}));
vi.mock('./friendFeedWeibo', async original => ({...await original<typeof import('./friendFeedWeibo')>(), readWeiboConnection: vi.fn(() => null)}));

import {AppID, type APIConfig, type CharacterProfile, type UserProfile} from '../types';
import {readAppleHealthSettings} from './appleHealth';
import {setBuiltinAppEnabled} from './builtinAppToggle';
import {cancelCloudGenJob, CLOUD_GEN_STALE_MS, getCloudGenJobById, listCloudGenJobs, markCloudGenJobFailed, putCloudGenJob, sweepStaleCloudGenJobs, updateCloudGenJob} from './cloudGen/registry';
import {applyCloudGenResult} from './cloudGen/results';
import {lander, type FriendFeedCloudContext} from './cloudGen/landers/friendFeed';
import type {CloudGenJobRecord, CloudGenResponse, CloudGenSubmitInput} from './cloudGen/types';
import {DB} from './db';
import {writeDisabledApps} from './disabledApps';
import {commentOnFriendPost, deleteFriendComment, ensurePublicFriendFeed, mutateFriendFeed, publishFriendPost, readFriendFeed, saveFriendFeedSettings} from './friendFeed';
import {defaultFriendFeedSettings} from './friendFeedSettings';
import {dropAbandonedRefreshLease, refreshFriendFeed} from './friendFeedRefresh';
import {runImmediateFriendReplies} from './friendFeedReplies';
import {readWeiboConnection} from './friendFeedWeibo';
import {saveFriendFeedApi} from './friendFeedApi';
import {GenerationTurn, getGenerationState, runGeneration} from './generationRuns';
import {safeFetchJson} from './safeApi';
import {consumeFriendInbox} from './friendFeedInbox';
import {parseNoticeTarget} from './noticeTarget';

const a = {id: 'cloud-a', name: '阿白', systemPrompt: '设定', memories: [], mountedWorldbooks: [],
    contextRangePolicyVersion: 1, contextRangeMode: 'manual', contextLimit: 20} as unknown as CharacterProfile;
const user = {name: '小雨'} as UserProfile;
const api = {baseUrl: 'https://example.invalid/v1', model: 'test', apiKey: 'k'} as APIConfig;
let sent: CloudGenSubmitInput, seq = 0;
const response = (action: object, finish = 'stop'): CloudGenResponse =>
    ({choices: [{message: {role: 'assistant', content: JSON.stringify({friendFeedAction: action})}, finish_reason: finish}]});
const flush = async (until: () => unknown) => {for (let i = 0; i < 200 && !until(); i++) await new Promise(r => setTimeout(r, 5)); expect(until()).toBeTruthy();};
/** 交出去：登记一条 running。 */
const accept = () => h.submit.mockImplementationOnce(async (input: CloudGenSubmitInput) => {
    sent = input;
    const jobId = `job-${++seq}`;
    putCloudGenJob({jobId, purpose: input.purpose, charId: input.char.id, charName: input.char.name, uuid: `uuid-${jobId}`,
        submittedAt: Date.now(), snapshotAt: Date.now(), acceptedAt: Date.now(), status: 'running', notify: true, subject: input.subject, context: input.context});
    return {route: 'cloud', jobId};
});
const job = () => getCloudGenJobById(`job-${seq}`)!;
const context = (record = job()) => record.context as FriendFeedCloudContext;
/** 顶部小条的「已完成 · 进入」：打开哔哔，返回让它停在哪。 */
const enterFrom = (record: CloudGenJobRecord) => {
    const openApp = vi.fn();
    vi.stubGlobal('window', new EventTarget());
    lander.open!(record, openApp);
    vi.unstubAllGlobals();
    expect(openApp.mock.calls).toEqual([[AppID.FriendFeed]]);
    return consumeFriendInbox();
};
/** 与 results.ts 同样的收尾。 */
const settle = async (action: object, record = job(), finish?: string) => {
    const outcome = await lander.land(response(action, finish), record, {});
    if (outcome === 'landed') updateCloudGenJob(record.jobId, {status: 'landed', settledAt: Date.now()});
    if (typeof outcome === 'object') {const failed = markCloudGenJobFailed(record.jobId, outcome.failed); if (failed) await lander.onFailed!(failed, outcome.failed);}
    return outcome;
};
/** 结果真的送到：走与线上相同的收件路。返回能不能销账。 */
const arrive = (action: object, {jobId, purpose, charId}: CloudGenJobRecord) => {
    h.readAttachment.mockResolvedValue(JSON.stringify({v: 1, content: JSON.stringify({friendFeedAction: action}), reasoning: '', finishReason: 'stop'}));
    return applyCloudGenResult({resultKind: 'cloud-gen', v: 1, jobId, purpose, charId, ok: true,
        attachment: {version: 1, namespace: 'amsg:attachments', key: 'k', taskUuid: 'tu', occurrenceMs: 1, expiresAt: 2}});
};
/** 云端查不到这份了，账本上也没有：判丢。 */
const lose = async () => {
    h.status.mockResolvedValue({state: 'gone'}); h.drain.mockResolvedValue([]);
    await sweepStaleCloudGenJobs(Date.now() + CLOUD_GEN_STALE_MS + 1);
};
/** 下一次去问时，结果正躺在账本上。 */
const readyOnAsk = (action: object, record: CloudGenJobRecord) => {
    h.status.mockResolvedValue({state: 'gone'});
    h.drain.mockImplementationOnce(async () => {await arrive(action, record); return [{push: {jobId: record.jobId}}];});
};
/** 发起一次刷新，等到已经交出去。turn 包在对象里：直接返回会被 await 掉。 */
const start = async (gen?: GenerationTurn) => {
    accept();
    const before = seq, turn = refreshFriendFeed(user, api, undefined, undefined, () => 0, undefined, gen);
    turn.catch(() => {});
    await flush(() => seq > before);
    return {turn};
};

beforeEach(async () => {
    vi.clearAllMocks(); h.submit.mockReset(); h.status.mockReset(); h.readAttachment.mockReset(); h.drain.mockReset().mockResolvedValue([]); vi.mocked(safeFetchJson).mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await DB.deleteDB(); localStorage.clear();
    await DB.saveCharacter(a); await DB.saveUserProfile(user);
    await ensurePublicFriendFeed();
    await saveFriendFeedSettings({...defaultFriendFeedSettings(), characterWeights: {[a.id]: 10}, contentWeights: {self: 100, related: 0, stranger: 0}});
});
afterEach(() => {vi.unstubAllGlobals();});

describe('刷新动态', () => {
    it('刷新评论：完成通知带上这条动态的去处，顶部小条进的也是它；刷新动态的进列表', async () => {
        const postId = await publishFriendPost('public', user.name, '今天的云很好看');
        accept();
        refreshFriendFeed(user, api, undefined, undefined, () => 0, postId).catch(() => {});
        await flush(() => listCloudGenJobs().length);
        expect(parseNoticeTarget(sent.notifyCopy!.target!)).toEqual({kind: 'friend-feed', charId: a.id, postId});
        expect(enterFrom(job())).toEqual({postId});
        expect(enterFrom({...job(), context: {...context(), kind: 'refresh', postId: undefined}})).toEqual({list: true});
    });
    it('交云端的消息与参数与本机一致；落地后的动态、记忆卡与本机生成一致', async () => {
        h.submit.mockResolvedValueOnce({route: 'local', reason: 'worker-unsupported'});
        vi.mocked(safeFetchJson).mockImplementationOnce(async (_url, init) => {
            const id = /\\"requestId\\":\\"([^"\\]+)\\"/.exec(JSON.stringify(JSON.parse(String(init!.body)).messages))![1];
            return response({requestId: id, kind: 'post', text: '本机写的一条'});
        });
        expect((await refreshFriendFeed(user, api, undefined, undefined, () => 0)).message).toBe('新动态已送达');
        const [, init, , , meta] = vi.mocked(safeFetchJson).mock.calls[0];
        const body = JSON.parse(String(init!.body)), local = h.submit.mock.calls[0][0] as CloudGenSubmitInput;
        expect(local.notifyCopy?.target).toBe('app:friend-feed:cloud-a');
        expect(local).toMatchObject({purpose: 'friend-feed', messages: body.messages, params: {temperature: body.temperature, max_tokens: body.max_tokens}, apiMeta: meta});
        const {turn} = await start();
        expect(await settle({requestId: context().taskId, kind: 'post', text: '云端写的一条'})).toBe('landed');
        expect((await turn).message).toBe('新动态已送达');
        expect(safeFetchJson).toHaveBeenCalledTimes(1);
        const feed = await readFriendFeed(), shape = (text: string) => {const p = feed.posts.find(p => p.text === text)!; return {...p, id: '', text: '', createdAt: 0};};
        expect(shape('云端写的一条')).toEqual(shape('本机写的一条'));
        expect((await DB.getMessagesByCharId(a.id, true)).filter(m => m.type === 'friend_feed_card')).toHaveLength(2);
        expect(feed.refreshLease).toBeUndefined();
    });

    it('推理强度：哔哔自己的 API 配了才带，本机与云端是同一份；跟随主 API 时不带', async () => {
        const requests = async () => {
            h.submit.mockReset().mockResolvedValueOnce({route: 'local', reason: 'worker-unsupported'});
            vi.mocked(safeFetchJson).mockReset().mockRejectedValueOnce(new Error('断网'));
            await refreshFriendFeed(user, {...api, reasoningEffort: 'high'}, undefined, undefined, () => 0).catch(() => {});
            const {messages: _messages, stream: _stream, ...local} = JSON.parse(String(vi.mocked(safeFetchJson).mock.calls[0][1]!.body));
            const {messages: _sent, ...cloud} = (h.submit.mock.calls[0][0] as CloudGenSubmitInput).params;
            expect(cloud).toEqual(local);
            return local;
        };
        expect(Object.keys(await requests())).toEqual(['model', 'temperature', 'max_tokens']);
        await saveFriendFeedApi({baseUrl: 'https://feed.invalid/v1', apiKey: 'k', model: 'some-model', reasoningEffort: 'low'});
        expect(await requests()).toMatchObject({model: 'some-model', reasoning_effort: 'low'});
    });

    it('页面关着：过了 10 分钟占用期，没被顶掉的照样发布并还回占用；同一份再到不重复发布', async () => {
        await start();
        await mutateFriendFeed(f => {f.refreshLease!.until = Date.now() - 1;});
        const record = job(), action = {requestId: context().taskId, kind: 'post', text: '晚到的一条'};
        expect(await settle(action, record)).toBe('landed');
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
        expect(await settle(action, record)).toBe('landed');
        // 发布完、还没记下就被杀：占用标记和登记都停在写库那一刻。认得出已经发布过，不报失败
        updateCloudGenJob(record.jobId, {status: 'running', saving: Date.now(), context: record.context});
        await mutateFriendFeed(f => {f.refreshLease = {id: context(record).leaseId!, until: Date.now() + 60000};});
        expect(await settle(action, record)).toBe('landed');
        expect(context()).toMatchObject({message: '新动态已送达'});
        expect(await readFriendFeed()).toMatchObject({posts: [{text: '晚到的一条'}]});
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
    });

    it('占用正在别的刷新手里：这次不落、不动它的占用，结果留着；它还回之后照样落地', async () => {
        const {turn} = await start();
        const record = job(), action = {requestId: context().taskId, kind: 'post', text: '先交的那条'};
        await mutateFriendFeed(f => {f.refreshLease = {id: 'other', until: Date.now() + 60000};});
        expect(await arrive(action, record)).toBe(false);
        expect(await readFriendFeed()).toMatchObject({posts: [], refreshLease: {id: 'other'}});
        expect(job()).toMatchObject({status: 'running'});
        expect(job().saving).toBeUndefined(); // 等的时候还能停
        await mutateFriendFeed(f => {delete f.refreshLease;});
        expect(await arrive(action, record)).toBe(true);
        expect((await turn).message).toBe('新动态已送达');
        expect((await readFriendFeed()).posts.map(p => p.text)).toEqual(['先交的那条']);
    });

    it('等待期间账号设置变了、回复格式不对：不发布，写明原因，占用还回，可以马上再刷新', async () => {
        const first = await start();
        await saveFriendFeedSettings({...(await readFriendFeed()).settings!, userNickname: '新网名'});
        expect(await settle({requestId: context().taskId, kind: 'post', text: '旧身份下写的'})).toMatchObject({failed: {message: expect.stringContaining('账号或关系设置发生变化')}});
        await expect(first.turn).rejects.toThrow('账号或关系设置发生变化');
        const second = await start();
        expect(await settle({requestId: context().taskId, kind: 'post', text: '半截'}, job(), 'length')).toMatchObject({failed: {message: expect.stringContaining('截断')}});
        await expect(second.turn).rejects.toThrow('截断');
        expect(await readFriendFeed()).toMatchObject({posts: []});
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
    });

    it('停止：立刻结束，占用还回，之后到的结果不发布', async () => {
        const gen = new GenerationTurn();
        const {turn} = await start(gen);
        const record = job(), {taskId} = context();
        gen.abort();
        await expect(turn).rejects.toMatchObject({name: 'AbortError'});
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
        expect(getCloudGenJobById(record.jobId)).toBeNull();
        expect(await settle({requestId: taskId, kind: 'post', text: '迟到'}, record)).toBe('discarded');
        expect((await readFriendFeed()).posts).toHaveLength(0);
    });

    it('页面重开后停止（发起它的那一轮已经不在了）：占用一样还回', async () => {
        await start();
        expect((await readFriendFeed()).refreshLease).toBeDefined();
        const record = job();
        await cancelCloudGenJob(record.jobId);
        // 发起的那一轮也会还一次；把它的那次排除掉，只看停止本身做没做
        await mutateFriendFeed(f => {f.refreshLease = {id: context(record).leaseId!, until: Date.now() + 60000};});
        await lander.onStopped!(record);
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
    });

    it('停用哔哔：取消在跑的，晚到的丢弃', async () => {
        await start();
        const record = job(), {taskId} = context();
        writeDisabledApps([AppID.FriendFeed]);
        expect(await arrive({requestId: taskId, kind: 'post', text: '迟到'}, record)).toBe(true);
        expect((await readFriendFeed()).posts).toHaveLength(0);
        writeDisabledApps([]);
        await start();
        await setBuiltinAppEnabled(AppID.FriendFeed, false);
        await flush(() => h.cancelTask.mock.calls.length);
        expect(getCloudGenJobById(`job-${seq}`)).toBeNull();
        // 判丢的也一并收掉：重新启用之后才到的不会又冒出来
        writeDisabledApps([]);
        await vi.waitFor(async () => expect((await readFriendFeed()).refreshLease).toBeUndefined());
        await start();
        const lost = job(), action = {requestId: context().taskId, kind: 'post', text: '迟到'};
        await lose();
        await setBuiltinAppEnabled(AppID.FriendFeed, false);
        await setBuiltinAppEnabled(AppID.FriendFeed, true);
        expect(await arrive(action, lost)).toBe(true);
        expect((await readFriendFeed()).posts).toHaveLength(0);
    });

    it('没同意「云端生成也带健康数据」时，带私聊上下文的那种不交云端', async () => {
        vi.mocked(safeFetchJson).mockResolvedValue({choices: [{message: {content: '{"friendFeedAction":null}'}}]});
        vi.mocked(readAppleHealthSettings).mockReturnValue({connected: true, shareWithCharacters: true, shareInCloud: false});
        await refreshFriendFeed(user, api, undefined, undefined, () => 0);
        expect(h.submit).not.toHaveBeenCalled(); expect(safeFetchJson).toHaveBeenCalledTimes(1);
        vi.mocked(readAppleHealthSettings).mockReturnValue({connected: true, shareWithCharacters: true, shareInCloud: true});
        h.submit.mockResolvedValueOnce({route: 'local', reason: 'amsg2-off'});
        await refreshFriendFeed(user, api, undefined, undefined, () => 0);
        expect(h.submit).toHaveBeenCalledTimes(1);
    });
});

describe('重新发起前先问上一份，判丢之后晚到的照收', () => {
    const b = {...a, id: 'cloud-b', name: '阿蓝'} as CharacterProfile;
    /** 照界面那样发起一轮刷新，等到已经交出去。 */
    const run = () => runGeneration('friendfeed:refresh', '正在刷新…', async gen => {
        const result = await refreshFriendFeed(user, api, undefined, undefined, () => 0, undefined, gen);
        if (result.error) throw result.error;
        return result.message;
    });
    const submitted = async () => {accept(); const before = seq, turn = run(); await flush(() => seq > before); return turn;};
    const state = () => getGenerationState('friendfeed:refresh').status;
    const texts = async () => (await readFriendFeed()).posts.map(p => p.text);
    /** 之后抽到的是另一位角色。 */
    const nextIsAnother = async () => {
        await DB.saveCharacter(b);
        await saveFriendFeedSettings({...(await readFriendFeed()).settings!, characterWeights: {[a.id]: 0, [b.id]: 10}});
    };

    it('判丢之后晚到：占用当时已经还了，照样发布，原处的失败提示撤掉', async () => {
        const first = submitted(); await flush(() => listCloudGenJobs().length);
        const record = job(), action = {requestId: context().taskId, kind: 'post', text: '晚到的一条'};
        await lose(); await first;
        expect(state()).toBe('failed');
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
        expect(await arrive(action, record)).toBe(true);
        expect(await texts()).toEqual(['晚到的一条']);
        expect(state()).toBe('idle');
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
        expect(await arrive(action, record)).toBe(true);
        expect(await texts()).toHaveLength(1);
    });

    it('再点刷新时上一份已经好了：直接用它，不抽新的角色、不再交', async () => {
        const first = submitted(); await flush(() => listCloudGenJobs().length);
        const record = job(), action = {requestId: context().taskId, kind: 'post', text: '上一份'};
        await lose(); await first;
        readyOnAsk(action, record);
        expect(await run()).toBe('新动态已送达');
        expect(await texts()).toEqual(['上一份']);
        expect(h.submit).toHaveBeenCalledTimes(1);
        expect(safeFetchJson).not.toHaveBeenCalled();
    });

    it('上一份还在跑，或这一刻问不到：接着等，不再交、不撤它', async () => {
        for (const ask of [() => h.status.mockResolvedValue({state: 'pending'}), () => h.status.mockRejectedValue(new Error('offline'))]) {
            const before = seq, first = submitted(); await flush(() => seq > before);
            const record = job(), action = {requestId: context().taskId, kind: 'post', text: `第 ${seq} 份`};
            await lose(); await first;
            ask();
            const second = run();
            await flush(() => job().status === 'running');
            expect(state()).toBe('running');
            expect(await arrive(action, record)).toBe(true);
            expect(await second).toBe('新动态已送达');
        }
        expect(h.submit).toHaveBeenCalledTimes(2);
        expect(h.cancelTask).not.toHaveBeenCalled();
    });

    it('等上一份时停止：连它一起停，之后到的不发布，马上可以另起一份', async () => {
        const first = submitted(); await flush(() => listCloudGenJobs().length);
        const record = job(), action = {requestId: context().taskId, kind: 'post', text: '迟到'};
        await lose(); await first;
        h.status.mockResolvedValue({state: 'pending'});
        const gen = new GenerationTurn(), waiting = refreshFriendFeed(user, api, undefined, undefined, () => 0, undefined, gen);
        waiting.catch(() => {});
        await flush(() => job().status === 'running');
        gen.abort();
        await expect(waiting).rejects.toMatchObject({name: 'AbortError'});
        await flush(() => h.cancelTask.mock.calls.length);
        expect(await arrive(action, record)).toBe(true);
        expect(await texts()).toEqual([]);
        await start();
        expect(h.submit).toHaveBeenCalledTimes(2);
    });

    it('上一份确定没有了：重新发起。抽到别的角色也算取代，旧的再到不收', async () => {
        const first = submitted(); await flush(() => listCloudGenJobs().length);
        const old = job(), oldAction = {requestId: context().taskId, kind: 'post', text: '被取代的'};
        await lose(); await first;
        await nextIsAnother();
        const before = seq, second = submitted(); await flush(() => seq > before);
        expect(job().charId).toBe(b.id);
        expect(await arrive(oldAction, old)).toBe(true);
        expect(await texts()).toEqual([]);
        expect(await arrive({requestId: context().taskId, kind: 'post', text: '新的'}, job())).toBe(true);
        expect(await second).toBe('新动态已送达');
        expect(await texts()).toEqual(['新的']);
    });
});

describe('刷新到一半被杀留下的占用', () => {
    const stub = (held: string[]) => vi.stubGlobal('navigator', {locks: {request: (_n: string, run: () => unknown) => run(), query: async () => ({held: held.map(name => ({name}))})}});
    it('没有主人的清掉，之后马上能刷新同一位角色；有页面持着锁、或还在云端跑的不动', async () => {
        await start(); // 当作页面随后被杀：没有收尾
        const lease = (await readFriendFeed()).refreshLease!;
        stub([]);
        await dropAbandonedRefreshLease();
        expect((await readFriendFeed()).refreshLease?.id).toBe(lease.id);
        localStorage.clear();
        stub([`friend-feed-refresh:${lease.id}`]);
        await dropAbandonedRefreshLease();
        expect((await readFriendFeed()).refreshLease?.id).toBe(lease.id);
        stub([]);
        await dropAbandonedRefreshLease();
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
        await start();
        expect(await settle({requestId: context().taskId, kind: 'post', text: '重新刷新的'})).toBe('landed');
    });
});

describe('评论接话', () => {
    const comment = async () => {
        const postId = await publishFriendPost('public', user.name, '今天的云很好看');
        return {postId, trigger: await commentOnFriendPost(postId, user.name, '你们看到了吗', undefined, () => 0)};
    };
    const reply = async (gen?: GenerationTurn) => {
        const target = await comment(); accept(); const before = seq;
        const turn = runImmediateFriendReplies(target.postId, user, api, undefined, target.trigger, {gen}); turn.catch(() => {});
        await flush(() => seq > before);
        return {...target, turn};
    };

    it('落地后评论写进这条动态，任务完成；再到一份不重复写', async () => {
        const {postId, turn} = await reply();
        expect(sent).toMatchObject({purpose: 'friend-reply', context: {kind: 'reply', postId}});
        expect(parseNoticeTarget(sent.notifyCopy!.target!)).toEqual({kind: 'friend-feed', charId: a.id, postId});
        expect(enterFrom(job())).toEqual({postId});
        const record = job(), action = {requestId: context().taskId, kind: 'comment', postId, comment: '看到了'};
        expect(await settle(action, record)).toBe('landed');
        expect(await turn).toEqual({commentCount: 1});
        updateCloudGenJob(record.jobId, {status: 'running', context: record.context});
        expect(await settle(action, record)).toBe('landed');
        expect(context().commentCount).toBe(1);
        await lander.onStopped!(record); // 停下的旧一轮很晚才收尾，不能把已完成的改成失败
        const feed = await readFriendFeed();
        expect(feed.posts[0].comments.filter(c => c.text === '看到了')).toHaveLength(1);
        expect(feed.replyJobs!.at(-1)).toMatchObject({done: true});
        expect(feed.replyJobs!.at(-1)!.failed).toBeUndefined();
    });

    it('页面关着时失败：任务记成失败，打开后可以重试；触发评论被删掉时不发布', async () => {
        const {postId} = await reply();
        const failed = markCloudGenJobFailed(job().jobId, {code: 'LLM_CALL_FAILED', message: '429'}) as CloudGenJobRecord;
        await lander.onFailed!(failed, failed.error!);
        expect((await readFriendFeed()).replyJobs!.at(-1)).toMatchObject({done: true, failed: true});
        accept(); const before = seq;
        const turn = runImmediateFriendReplies(postId, user, api, undefined, undefined, {retry: true}); turn.catch(() => {});
        await flush(() => seq > before);
        await mutateFriendFeed(f => {f.posts[0].comments = [];});
        expect(await settle({requestId: context().taskId, kind: 'comment', postId, comment: '接一句'})).not.toBe('landed');
        expect((await readFriendFeed()).posts[0].comments).toHaveLength(0);
    });

    /** 发一条评论、交出去、页面在等，然后判丢。 */
    const lostReply = async () => {
        const sentReply = await reply(), record = job();
        await lose();
        await expect(sentReply.turn).rejects.toThrow('未收到结果');
        const action = {requestId: context(record).taskId, kind: 'comment', postId: sentReply.postId, comment: '看到了'};
        return {...sentReply, record, action};
    };
    const said = async (postId: string) => (await readFriendFeed()).posts.find(p => p.id === postId)!.comments.filter(c => c.authorId === a.id).map(c => c.text);

    it('判丢后晚到：重新打开这次接话再写进去，中间在别处发过评论也一样；评论已删的不收', async () => {
        const {postId, record, action} = await lostReply();
        expect((await readFriendFeed()).replyJobs!.at(-1)).toMatchObject({done: true, failed: true});
        await comment();
        expect(await arrive(action, record)).toBe(true);
        expect(await said(postId)).toEqual(['看到了']);
        const settled = (await readFriendFeed()).replyJobs!.find(j => j.id === record.subject)!;
        expect(settled).toMatchObject({done: true}); expect(settled.failed).toBeUndefined(); expect(settled.lease).toBeUndefined();

        const gone = await lostReply();
        await deleteFriendComment(gone.postId, gone.trigger, '你们看到了吗');
        expect(await arrive(gone.action, gone.record)).toBe(true);
        expect(await said(gone.postId)).toEqual([]);
    });

    it('重试前先问：上一份好了就用它，不再交；确定没有了才重新发起，旧的再到不收', async () => {
        const ready = await lostReply();
        readyOnAsk(ready.action, ready.record);
        expect(await runImmediateFriendReplies(ready.postId, user, api, undefined, undefined, {retry: true})).toEqual({commentCount: 1});
        expect(await said(ready.postId)).toEqual(['看到了']);
        expect(h.submit).toHaveBeenCalledTimes(1);

        const {postId, record, action} = await lostReply();
        accept(); const before = seq;
        const retried = runImmediateFriendReplies(postId, user, api, undefined, undefined, {retry: true}); retried.catch(() => {});
        await flush(() => seq > before); // 判丢的那一轮留着的浏览任务不挡重试
        expect(await arrive(action, record)).toBe(true);
        expect(await said(postId)).toEqual([]);
        expect(await arrive({requestId: context().taskId, kind: 'comment', postId, comment: '重试写的'}, job())).toBe(true);
        expect(await retried).toEqual({commentCount: 1});
        expect(await said(postId)).toEqual(['重试写的']);
    });

    it('停下后马上重试，旧一轮这时才收完尾：不影响重试，照样接上话', async () => {
        const gen = new GenerationTurn(), {postId, turn} = await reply(gen);
        const old = job();
        gen.abort(); await turn.catch(() => {});
        await flush(() => !getCloudGenJobById(old.jobId));
        expect((await readFriendFeed()).replyJobs!.at(-1)).toMatchObject({done: true, failed: true});
        // 重试已经重新打开这次接话、还没占上（绑了微博时要先同步评论），旧一轮的收尾恰好落在这一刻
        let late: Promise<void> | undefined;
        vi.mocked(readWeiboConnection).mockImplementationOnce(() => {late = lander.onStopped!(old); return null;});
        accept(); const before = seq;
        const retried = runImmediateFriendReplies(postId, user, api, undefined, undefined, {retry: true}); retried.catch(() => {});
        await flush(() => seq > before);
        await late; expect(late).toBeDefined();
        expect(await settle({requestId: context().taskId, kind: 'comment', postId, comment: '接一句'})).toBe('landed');
        expect(await retried).toEqual({commentCount: 1});
    });
});
