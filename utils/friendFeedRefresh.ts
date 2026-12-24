import {FRIEND_FEED_OUTPUT_TOKENS, FRIEND_REPLY_OUTPUT_TOKENS, withFriendFeedOutputBudget} from './friendFeedLimits';
import {readDedicatedFriendFeedResponse} from './friendFeedOutput';
import type {APIConfig, RealtimeConfig, UserProfile} from '../types';
import {DB} from './db';
import {createLocalId} from './localId.js';
import {mutateFriendFeed, readFriendFeed, PUBLIC_FRIEND_FEED, friendPostsForCharacter} from './friendFeed';
import {friendCommentPool, weightedFriendPick} from './friendFeedCommunity';
export {weightedFriendPick} from './friendFeedCommunity';
import {resolveFriendFeedSettings, type FriendRefreshKind} from './friendFeedSettings';
import {syncWeibo,syncWeiboHome,readWeiboConnection,weiboSyncMessage,type WeiboSyncResult} from './friendFeedWeibo';
import {prepareFriendFeedEmotionTask, landFriendFeedEmotionAction, releaseFriendFeedEmotionTask} from './friendFeedEmotion';
import {awaitsLateFriendResult, buildFriendFeedReplyPayload, friendPayloadStaysLocal} from './friendFeedReplies';
import {resolveFriendFeedApi} from './friendFeedApi';
import {safeFetchJson} from './safeApi';
import {packageHas} from './iosPackage';
import {throwIfAborted} from './abortSignal';
import {GenerationTurn} from './generationRuns';
import {reuseCloudGeneration, runCloudGeneration} from './cloudGen/run';
import {giveUpLostCloudGenJobs, listCloudGenJobs} from './cloudGen/registry';
import type {FriendFeedCloudContext} from './cloudGen/landers/friendFeed';
import {heldLockNames, runExclusive} from './webLock';
import {noticeTarget} from './noticeTarget';

/** Independent from model configuration and the AI generation lease. */
export async function refreshFriendWeibo(onStatus:(status:string)=>void=()=>{}) {
    // iOS 安装包不带微博接入（docs/ios-package.md）：导入的绑定和关注流不刷新、不报「请先连接」。
    if(!packageHas('weibo'))return {warnings:[] as string[],message:'',attempted:0,completed:0};
    const feed=await readFriendFeed(),warnings:string[]=[];
    const owners=(feed.weiboBindings||[]).filter(b=>b.enabled&&(b.ownerId==='user'||feed.circles.some(c=>c.memberIds.includes(b.ownerId)))).map(b=>b.ownerId);
    if(feed.weiboStreams?.some(s=>s.enabled&&s.circleId===PUBLIC_FRIEND_FEED))owners.push('following');
    const summary:WeiboSyncResult={received:0,added:0,existing:0,hidden:0};let completed=0;
    // Upgrade existing scanned connections on the next explicit refresh; respect an explicit off switch.
    const initializeHome=!!readWeiboConnection()&&!feed.weiboStreams?.some(s=>s.circleId===PUBLIC_FRIEND_FEED);
    const attempted=owners.length+(initializeHome?1:0);
    if(attempted)onStatus('正在刷新微博…');
    if(initializeHome){try{const result=await syncWeiboHome(PUBLIC_FRIEND_FEED);completed++;
        for(const key of ['received','added','existing','hidden'] as const)summary[key]+=result[key];
        if(result.profileError)warnings.push('账号资料：'+result.profileError);
    }catch(e){warnings.push(e instanceof Error?e.message:'微博刷新失败');}}
    for(const owner of owners){
        try{const result=await syncWeibo(PUBLIC_FRIEND_FEED,owner);completed++;
            for(const key of ['received','added','existing','hidden'] as const)summary[key]+=result[key];}
        catch(e){warnings.push(e instanceof Error?e.message:'微博刷新失败');}
    }
    const message=completed?weiboSyncMessage(summary):attempted?'微博读取失败，已有内容已保留':'';
    if(message)onStatus(message);
    return {warnings,message,attempted,completed};
}

/** 页面活着才持有的锁：占用标记写在库里，页面被杀时没人清，靠它分辨主人还在不在。 */
const leaseLock = (lease: string) => 'friend-feed-refresh:' + lease;

/**
 * 刷新到一半页面被杀，占用标记会一直留到 10 分钟期满，期间刷新不了。打开哔哔时清掉没有主人的：
 * 没有页面持着它的锁，也没有交给云端、还在跑的那一份。浏览器不支持锁时分辨不出来，等它过期。
 */
export async function dropAbandonedRefreshLease() {
    const lease = (await readFriendFeed()).refreshLease;
    if (!lease || typeof navigator === 'undefined' || !navigator.locks?.query) return;
    if (listCloudGenJobs().some(job => job.status === 'running' && (job.context as FriendFeedCloudContext | null)?.leaseId === lease.id)) return;
    if ((await heldLockNames()).has(leaseLock(lease.id))) return;
    await mutateFriendFeed(feed => {if (feed.refreshLease?.id === lease.id) delete feed.refreshLease;});
}

/** 还回这次刷新占着的占用标记和浏览任务（不给 taskId 就留着：结果还可能晚到，落地要靠它）。重复调用无害。 */
export async function releaseFriendRefresh(charId: string, taskId: string | undefined, lease: string) {
    try {if (taskId) await releaseFriendFeedEmotionTask(charId, taskId);}
    finally {await mutateFriendFeed(feed => {if (feed.refreshLease?.id === lease) delete feed.refreshLease;});}
}

/** 解析模型回复并发布，返回给用户看的结果。本机和云端代跑共用；beforeSave 在写库前一刻调用。 */
export async function landFriendRefresh(data: unknown, charId: string, taskId: string, source: 'refresh' | 'comments', beforeSave: () => unknown): Promise<string> {
    const result = readDedicatedFriendFeedResponse(data);
    if (result === undefined) throw Error('动态生成格式不完整，请重试');
    const action = result === null ? {requestId: taskId, kind: 'none'} : result;
    if (!action || typeof action !== 'object' || (action as {requestId?: string}).requestId !== taskId)
        throw Error('动态生成任务不匹配，请重试');
    await beforeSave();
    let rejection='模型返回的动作不符合本轮要求，内容未保存', landing={selfKind:'none',npcCount:0,skipped:0};
    if (!await landFriendFeedEmotionAction(charId, action, source,reason=>{rejection=reason;},result=>{landing=result;})) throw Error('内容未发布：'+rejection);
    const skipped=landing.skipped?`（${landing.skipped} 条不符合本轮要求，已略过）`:'';
    return (landing.selfKind === 'none' && !landing.npcCount ? '刷新完成，本次朋友们暂无新回应' : source==='comments'?'新评论已送达':'新动态已送达')+skipped;
}

/** Manual refresh: imported content becomes visible before a single character request begins. */
export async function refreshFriendFeed(user: UserProfile, globalApi: APIConfig, realtimeConfig?: RealtimeConfig,
    onStatus: (status: string) => void = () => {}, random = Math.random, commentPostId?: string, gen = new GenerationTurn()):
    /** error：微博已同步但角色那一步失败，微博结果照常返回 */
    Promise<{warnings: string[]; message: string; error?: unknown}> {
    const source=commentPostId?'comments':'refresh';
    const lease = createLocalId(), warnings: string[] = [];
    const weibo=commentPostId?undefined:await refreshFriendWeibo(onStatus);
    if(weibo)warnings.push(...weibo.warnings);
    throwIfAborted(gen.signal);
    /** 微博已经同步的，角色那一步没成也照常返回微博结果。 */
    const failed=(error:unknown)=>{
        if(!weibo?.attempted||gen.signal.aborted)throw error;
        return {warnings,message:weibo.message,error};
    };
    // 每次刷新都随机抽角色、先占标记，所以在那之前问：上一份不论抽的是谁，好了就用它，还在跑就接着等
    const subject=commentPostId?'comments:'+commentPostId:'refresh';
    let previous:FriendFeedCloudContext|null;
    try{previous=await reuseCloudGeneration<FriendFeedCloudContext>({purpose:'friend-feed',subject},gen);}
    catch(e){return failed(e);}
    if(previous)return {warnings,message:previous.message??''};
    return runExclusive(leaseLock(lease), async () => {
        let acquired=false;
        await mutateFriendFeed(feed => {
            if (feed.refreshLease && feed.refreshLease.until > Date.now()) {
                if(weibo?.attempted)return;
                throw Error('正在刷新，请等待本次刷新完成');
            }
            feed.refreshLease = {id: lease, until: Date.now() + 10 * 60 * 1000};
            acquired=true;
        });
        if(!acquired)return {warnings:[...warnings,'角色 API 仍在处理，本次只刷新微博'],message:weibo!.message};
        let task: Awaited<ReturnType<typeof prepareFriendFeedEmotionTask>>, charId = '';
        try {
            onStatus(commentPostId?'朋友们正在翻看评论…':(weibo?.message?weibo.message+'；':'')+'朋友们正在赶来发动态…');
            const current = await readFriendFeed(), settings = resolveFriendFeedSettings(current.settings);
            const characters = await DB.getAllCharacters();
            const post=commentPostId?current.posts.find(p=>p.id===commentPostId):undefined;
            if(commentPostId&&!post)throw Error('该动态已不存在');
            const pool=post?friendCommentPool(characters.filter(c=>friendPostsForCharacter(current,c.id).some(p=>p.id===post.id)),post,settings,current):characters;
            let char = weightedFriendPick(pool.map(c => ({value: c, weight: settings.characterWeights[c.id] ?? 10})), random);
            const kind = weightedFriendPick((['self', 'related', 'stranger'] as FriendRefreshKind[]).map(value => ({value,
                weight: value !== 'self' && (!settings.npcEnabled||char?.phoneState?.allowFictionalContacts===false) ? 0 : settings.contentWeights[value]})), random);
            if (!char || !kind) return {warnings, message: weibo?.message||(post?.source&&!settings.realContentEnabled?'尚未允许角色阅读真实内容，可在设置中开启':'暂无可抽取的角色或内容类型，请在设置中调整权重')};
            // A self round must not pay for a reply that landing will reject as a monologue.
            // NPC rounds still use the original host; zero weights remain excluded.
            if (post && kind === 'self' && post.comments.at(-1)?.authorId === char.id) {
                const eligibleSettings = {...settings,characterWeights:{...settings.characterWeights,[char.id]:0}};
                const alternatives = friendCommentPool(characters.filter(c =>
                    friendPostsForCharacter(current,c.id).some(p => p.id === post.id)),post,eligibleSettings,current);
                char = weightedFriendPick(alternatives.map(c => ({value:c,weight:settings.characterWeights[c.id]??10})),random);
                if (!char) return {warnings,message:'最后一条评论已由该角色发布，本次未调用 API。请先回复该评论，或在设置中允许其他角色参与评论。'};
            }
            charId = char.id;
            const api = await resolveFriendFeedApi(globalApi, char);
            if (!api?.baseUrl || !api.model) throw Error('请在哔哔的 API 设置中配置独立 API，或检查角色 / 全局 API；已有内容已保留');
            task = await prepareFriendFeedEmotionTask(charId, random, undefined, source, kind, commentPostId);
            if (!task) return {warnings, message: '已刷新，该角色刚刚参与过，请稍后再试'};
            const maxTokens = commentPostId ? FRIEND_REPLY_OUTPUT_TOKENS : FRIEND_FEED_OUTPUT_TOKENS;
            const prompt = withFriendFeedOutputBudget(task.prompt, maxTokens);
            const messages = (await buildFriendFeedReplyPayload(char, user, globalApi, prompt, realtimeConfig, task, gen.signal)).fullMessages;
            const temperature = api.temperature ?? .85;
            // 上一份确定没等到，由这一次取代。这次抽到别的角色也算，免得两次刷新的内容都发出来
            for (const {charId: owner} of listCloudGenJobs()) giveUpLostCloudGenJobs(owner, 'friend-feed', subject);
            const meta = {appName: '哔哔', charId, charName: char.name, purpose: commentPostId?'刷新评论':'刷新动态', ...(task.callSource ? {initiatedBy: task.callSource} : {})};
            if (!friendPayloadStaysLocal(task)) {
                // 交上了就等落地函数写完（cloudGen/landers/friendFeed.ts），页面关掉也不断；没交上照旧在本机生成
                const cloud = await runCloudGeneration<FriendFeedCloudContext>({
                    purpose: 'friend-feed', char, subject, messages, api, params: {temperature, max_tokens: maxTokens}, apiMeta: meta,
                    context: {kind: source, taskId: task.id, leaseId: lease, postId: commentPostId} satisfies FriendFeedCloudContext,
                    notifyCopy: {title: '哔哔', body: commentPostId ? '评论区刷新已完成' : '动态刷新已完成', target: noticeTarget({kind: 'friend-feed', charId, postId: commentPostId})},
                }, gen);
                if (cloud.route === 'cloud') return {warnings, message: cloud.context.message ?? ''};
            }
            const data = await safeFetchJson(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                // readDedicatedFriendFeedResponse 自己认「达到输出上限」并给了专门的提示
                __sullyAllowEmptyOutput: true,
                signal: gen.signal,
                method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey || 'sk-none'}`},
                body: JSON.stringify({model: api.model, messages, temperature, max_tokens: maxTokens, stream: api.stream ?? false,
                    ...(api.stream ? {stream_options: {include_usage: true}} : {})}),
            }, 0, 0, meta);
            return {warnings, message: await landFriendRefresh(data, charId, task.id, source, () => gen.commit())};
        } catch(e) {
            return failed(e);
        } finally {
            await releaseFriendRefresh(charId, awaitsLateFriendResult(task?.id) ? undefined : task?.id, lease);
        }
    });
}
