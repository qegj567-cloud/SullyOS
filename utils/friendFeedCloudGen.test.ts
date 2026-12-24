// 哔哔刷新、接话接入云端代跑的回归守卫：请求与本机同一份；落地形态与本机相同、重复到达只发布一次；
// 晚到时占用被顶掉、哔哔停用、评论已有结论的丢弃；失败和停止还回占用；健康数据没同意带上云的留在本机；
// 刷新到一半被杀留下的占用标记，打开哔哔时清掉。
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

const h = vi.hoisted(() => ({submit: vi.fn(), cancelTask: vi.fn(async () => ({alreadyGone: false})), clearValue: vi.fn(async () => {})}));
vi.mock('./cloudGen/submit', () => ({trySubmitCloudGeneration: h.submit}));
vi.mock('./activeMsgClient', () => ({ActiveMsgClient: {cancelTask: h.cancelTask, clearClientStateValue: h.clearValue}}));
vi.mock('./safeApi', async original => ({...await original<typeof import('./safeApi')>(), safeFetchJson: vi.fn()}));
vi.mock('./appleHealth', async original => ({...await original<typeof import('./appleHealth')>(), readAppleHealthSettings: vi.fn(() => ({connected: false, shareWithCharacters: false, shareInCloud: false}))}));
vi.mock('./friendFeedWeibo', async original => ({...await original<typeof import('./friendFeedWeibo')>(), readWeiboConnection: vi.fn(() => null)}));

import {AppID, type APIConfig, type CharacterProfile, type UserProfile} from '../types';
import {readAppleHealthSettings} from './appleHealth';
import {setBuiltinAppEnabled} from './builtinAppToggle';
import {cancelCloudGenJob, getCloudGenJobById, markCloudGenJobFailed, putCloudGenJob, updateCloudGenJob} from './cloudGen/registry';
import {lander, type FriendFeedCloudContext} from './cloudGen/landers/friendFeed';
import type {CloudGenJobRecord, CloudGenResponse, CloudGenSubmitInput} from './cloudGen/types';
import {DB} from './db';
import {writeDisabledApps} from './disabledApps';
import {commentOnFriendPost, ensurePublicFriendFeed, mutateFriendFeed, publishFriendPost, readFriendFeed, saveFriendFeedSettings} from './friendFeed';
import {defaultFriendFeedSettings} from './friendFeedSettings';
import {dropAbandonedRefreshLease, refreshFriendFeed} from './friendFeedRefresh';
import {runImmediateFriendReplies} from './friendFeedReplies';
import {readWeiboConnection} from './friendFeedWeibo';
import {GenerationTurn} from './generationRuns';
import {safeFetchJson} from './safeApi';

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
        submittedAt: Date.now(), snapshotAt: Date.now(), acceptedAt: Date.now(), status: 'running', notify: true, context: input.context});
    return {route: 'cloud', jobId};
});
const job = () => getCloudGenJobById(`job-${seq}`)!;
const context = (record = job()) => record.context as FriendFeedCloudContext;
/** 与 results.ts 同样的收尾。 */
const settle = async (action: object, record = job(), finish?: string) => {
    const outcome = await lander.land(response(action, finish), record, {jobId: record.jobId, purpose: record.purpose, charId: record.charId});
    if (outcome === 'landed') updateCloudGenJob(record.jobId, {status: 'landed', settledAt: Date.now()});
    if (typeof outcome === 'object') {const failed = markCloudGenJobFailed(record.jobId, outcome.failed); if (failed) await lander.onFailed!(failed, outcome.failed);}
    return outcome;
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
    vi.clearAllMocks(); h.submit.mockReset(); vi.mocked(safeFetchJson).mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await DB.deleteDB(); localStorage.clear();
    await DB.saveCharacter(a); await DB.saveUserProfile(user);
    await ensurePublicFriendFeed();
    await saveFriendFeedSettings({...defaultFriendFeedSettings(), characterWeights: {[a.id]: 10}, contentWeights: {self: 100, related: 0, stranger: 0}});
});
afterEach(() => {vi.unstubAllGlobals();});

describe('刷新动态', () => {
    it('交云端的消息与参数与本机一致；落地后的动态、记忆卡与本机生成一致', async () => {
        h.submit.mockResolvedValueOnce({route: 'local', reason: 'worker-unsupported'});
        vi.mocked(safeFetchJson).mockImplementationOnce(async (_url, init) => {
            const id = /\\"requestId\\":\\"([^"\\]+)\\"/.exec(JSON.stringify(JSON.parse(String(init!.body)).messages))![1];
            return response({requestId: id, kind: 'post', text: '本机写的一条'});
        });
        expect((await refreshFriendFeed(user, api, undefined, undefined, () => 0)).message).toBe('新动态已送达');
        const [, init, , , meta] = vi.mocked(safeFetchJson).mock.calls[0];
        const body = JSON.parse(String(init!.body)), local = h.submit.mock.calls[0][0] as CloudGenSubmitInput;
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

    it('页面关着：过了 10 分钟占用期，没被顶掉的照样发布并还回占用；同一份再到不重复发布', async () => {
        await start();
        await mutateFriendFeed(f => {f.refreshLease!.until = Date.now() - 1;});
        const record = job(), action = {requestId: context().taskId, kind: 'post', text: '晚到的一条'};
        expect(await settle(action, record)).toBe('landed');
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
        expect(await settle(action, record)).toBe('landed');
        // 发布完、还没记下就被杀：占用标记和登记都停在写库那一刻。认得出已经发布过，不报失败
        updateCloudGenJob(record.jobId, {status: 'running', context: {...record.context as object, saving: true}});
        await mutateFriendFeed(f => {f.refreshLease = {id: context(record).leaseId!, until: Date.now() + 60000};});
        expect(await settle(action, record)).toBe('landed');
        expect(context()).toMatchObject({message: '新动态已送达'});
        expect(await readFriendFeed()).toMatchObject({posts: [{text: '晚到的一条'}]});
        expect((await readFriendFeed()).refreshLease).toBeUndefined();
    });

    it('等待期间被别的刷新顶掉：丢弃，不动新的占用', async () => {
        const {turn} = await start();
        await mutateFriendFeed(f => {f.refreshLease = {id: 'other', until: Date.now() + 60000};});
        expect(await settle({requestId: context().taskId, kind: 'post', text: '旧的'})).toBe('discarded');
        expect(await readFriendFeed()).toMatchObject({posts: [], refreshLease: {id: 'other'}});
        turn.catch(() => {});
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
        expect(await settle({requestId: taskId, kind: 'post', text: '迟到'}, record)).toBe('discarded');
        expect((await readFriendFeed()).posts).toHaveLength(0);
        writeDisabledApps([]);
        await start();
        await setBuiltinAppEnabled(AppID.FriendFeed, false);
        await flush(() => h.cancelTask.mock.calls.length);
        expect(getCloudGenJobById(`job-${seq}`)).toBeNull();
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
