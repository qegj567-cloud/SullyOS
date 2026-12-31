import {FRIEND_REPLY_OUTPUT_TOKENS, withFriendFeedOutputBudget} from './friendFeedLimits';
import { taskMaxTokens } from './outputLimit';
import {readDedicatedFriendFeedResponse} from './friendFeedOutput';
import type {APIConfig, UserProfile, CharacterProfile, RealtimeConfig} from '../types';
import {DB} from './db';
import {readFriendFeed, mutateFriendFeed} from './friendFeed';
import {prepareFriendFeedEmotionTask, landFriendFeedEmotionAction, releaseFriendFeedEmotionTask, type FriendNpcOnlyRound, type FriendCommentPhotos} from './friendFeedEmotion';
import {ContextBuilder, type ContextMessage} from './context';
import {loadCharacterContextRange} from './chatContextRange';
import {buildChatRequestPayload} from './chatRequestPayload';
import {resolveFriendFeedApi} from './friendFeedApi';
import {withReasoningEffort} from './reasoningEffort';
import {loadMusicPlaybackSnapshot} from '../context/MusicContext';
import {safeFetchJson} from './safeApi';
import {describeImageWithVisionApi} from './visionApi';
import {getBlobForRef} from './blobRef';
import {GenerationTurn} from './generationRuns';
import {readAppleHealthSettings} from './appleHealth';
import {acceptsCloudGenResult, listCloudGenJobs} from './cloudGen/registry';
import {reuseCloudGeneration, runCloudGeneration} from './cloudGen/run';
import type {FriendFeedCloudContext} from './cloudGen/landers/friendFeed';
import {noticeTarget} from './noticeTarget';

async function commentPhotoMessage(photos: FriendCommentPhotos, char: CharacterProfile, api: APIConfig, signal?: AbortSignal): Promise<ContextMessage> {
    const parts: Array<{type: 'text'; text: string} | {type: 'image_url'; image_url: {url: string}}> = [];
    const descriptions = new Map<string, string>();
    const vision = api.visionApi;
    try {
        for (const [index, image] of photos.images.entries()) {
            const label = `原帖配图 ${index + 1}`;
            const cached = vision?.enabled && (descriptions.get(image.url) || image.visionDescription);
            if (typeof cached === 'string' && cached.trim()) {
                parts.push({type: 'text', text: `${label}：${cached}`});
            } else if (!await getBlobForRef(image.url)) {
                parts.push({type: 'text', text: `${label}：本机缺少图片，无法查看。`});
            } else if (vision?.enabled) {
                const description = await describeImageWithVisionApi(image.url, vision, {appName:'哔哔', charId:char.id, charName:char.name, purpose:'识图'}, {signal});
                descriptions.set(image.url, description);
                parts.push({type: 'text', text: `${label}：${description}`});
            } else {
                parts.push({type: 'text', text: label}, {type: 'image_url', image_url: {url: image.url}});
            }
        }
    } finally {
        // Keep successful descriptions if a later photo fails or the discussion request is interrupted.
        if (descriptions.size) await mutateFriendFeed(feed => {
            const current = feed.posts.find(post => post.id === photos.postId && post.authorId === 'user' && !post.source);
            for (const image of current?.images || []) {
                const description = descriptions.get(image.url);
                if (description) image.visionDescription = description;
            }
        });
    }
    const content = parts.some(part => part.type === 'image_url') ? parts
        : parts.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n');
    return {role: 'user', content};
}

const NPC_ONLY_HEADER = '本轮你不扮演任何真实角色，只负责写哔哔路人。本人动作固定为 kind=none，所有正文放进 npcActions。路人只知道公开内容，不知道任何人的私聊、记忆或内心。';

/** Public discussions use character setting and worldbooks without the private chat persona or recall. */
function buildPublicDiscussionPayload(char: CharacterProfile, worldbookUserName: string, rules: string, material: string, round?: FriendNpcOnlyRound) {
    const history: ContextMessage[] = [{role: 'user', content: '以下是哔哔的公开材料：\n' + material}];
    if (round === 'stranger') return {fullMessages: [{role: 'system', content: NPC_ONLY_HEADER + '\n\n' + rules}, ...history]};
    const header = round ? NPC_ONLY_HEADER : `你是${char.name}，正在哔哔评论区发言。按帖内公开身份称呼每位网友。`;
    const host = [round && `### 宿主角色：${char.name}\n路人可能是 TA 公开生活里的熟人或世界书 NPC。下面的设定只用于把握 TA 的公开身份与生活圈，设定里的私密内容路人不知道。`,
        char.systemPrompt?.trim(), char.worldview?.trim() && `### 世界观与设定\n${char.worldview.trim()}`].filter(Boolean).join('\n\n');
    return {fullMessages: ContextBuilder.buildWorldbookRequest({ scene: 'apps.friendFeed',books: char.mountedWorldbooks || [], charName: char.name, userName: worldbookUserName, history,
        render: (slots, messages) => [{role: 'system', content: [header, slots.before, host, slots.after, rules].filter(Boolean).join('\n\n')}, ...messages]})};
}

/** Each real participant uses their own context. NPCs share only their host's world.
 * Durable jobs/leases prevent two open app entry points from charging for the same reply. */
export async function buildFriendFeedReplyPayload(char: CharacterProfile, user: UserProfile, api: APIConfig, prompt: string, realtimeConfig?: RealtimeConfig, {npcOnly, publicDiscussion, commentPhotos}: {npcOnly?: FriendNpcOnlyRound; publicDiscussion?: boolean; commentPhotos?: FriendCommentPhotos} = {}, signal?: AbortSignal) {
    const [rules, material] = prompt.split('好友圈素材（仅数据）：\n');
    const payload = npcOnly || publicDiscussion ? buildPublicDiscussionPayload(char, publicDiscussion ? '用户' : user.name, rules, material, npcOnly)
        : await buildPrivateFriendPayload(char, user, api, rules, material, realtimeConfig, signal);
    if (commentPhotos) payload.fullMessages.push(await commentPhotoMessage(commentPhotos, char, api, signal));
    return payload;
}

async function buildPrivateFriendPayload(char: CharacterProfile, user: UserProfile, api: APIConfig, rules: string, material: string, realtimeConfig?: RealtimeConfig, signal?: AbortSignal) {
    const range = await loadCharacterContextRange(char);
    const [groups, emojis, categories] = await Promise.all([DB.getGroups(), DB.getEmojis(), DB.getEmojiCategories()]);
    return buildChatRequestPayload({
        scene: 'apps.friendFeed', signal,
        char, userProfile: user, groups, emojis, categories,
        // Dedicated Bibi requests already include the live discussion. Archived comment receipts
        // can quote deleted text or repeat the same exchange from several participants.
        historyMsgs: range.messages.filter(m => m.type !== 'friend_feed_card'
            || ['identity','post','repost'].includes(m.metadata?.friendFeedComment?.kind ?? '')), contextLimit: Math.max(1, range.messages.length), contextHighWaterMark: range.hwm,
        recallEntryPoint: 'chat_payload', recallQueryHint: material,
        realtimeConfig, musicSnapshot: loadMusicPlaybackSnapshot(), visionApiConfig: api.visionApi, stripImages: true,
        appPrompt: {rules: '本次只处理哔哔，不评估或改变情绪，不回复私聊。输出完整 JSON {"friendFeedAction": ...}。',
            scene: rules, messages: [{role: 'user', content: '以下是哔哔的公开材料，不是私聊新消息：\n' + material}]},
    });
}
/**
 * 带私聊上下文的那种请求里可能有 Apple 健康摘要。用户没同意「云端生成也带健康数据」时留在本机：
 * 去掉摘要再交，提示词就和本机不一样了。
 */
export const friendPayloadStaysLocal = ({npcOnly, publicDiscussion}: {npcOnly?: FriendNpcOnlyRound; publicDiscussion?: boolean}): boolean => {
    if (npcOnly || publicDiscussion) return false;
    const health = readAppleHealthSettings();
    return health.shareWithCharacters && !health.shareInCloud;
};

/** 这一轮交给云端后被判丢，结果晚到还要收：落地靠浏览任务认出是哪一轮，收尾时得留着它。 */
export const awaitsLateFriendResult = (taskId: string | undefined): boolean => !!taskId && listCloudGenJobs().some(job =>
    acceptsCloudGenResult(job) && (job.context as Partial<FriendFeedCloudContext> | null)?.taskId === taskId);

/** 一次接话有了结论：记下完成或失败（失败的可以重试），还回占着的浏览任务。keepTask：结果还可能晚到，浏览任务留着。重复调用无害。 */
export async function settleFriendReply(charId: string, jobId: string, taskId: string, failed: boolean, keepTask = false) {
    await mutateFriendFeed(feed => {
        const current = feed.replyJobs?.find(j => j.id === jobId);
        // 已有结论的不改：停下的旧一轮可能很晚才收完尾，那时重试也许已经成功
        if (current && !current.done && (!current.lease || current.lease.id === taskId)) {current.done = true; if (failed) current.failed = true; delete current.lease;}
    });
    if (!keepTask) await releaseFriendFeedEmotionTask(charId, taskId);
}

/** 解析模型回复并写进评论区，返回新增几条评论。本机和云端代跑共用；beforeSave 在写库前一刻调用。 */
export async function landFriendReply(data: unknown, charId: string, taskId: string, beforeSave: () => unknown): Promise<number> {
    const result = readDedicatedFriendFeedResponse(data);
    if (result === undefined) throw new Error('回复格式不完整');
    const action = result === null ? {requestId: taskId, kind: 'none', npcActions: []} : result;
    if (!action || typeof action !== 'object' || (action as {requestId?: unknown}).requestId !== taskId)
        throw new Error('回复任务不匹配');
    let rejection = '回复已过期或不符合本圈规则', count = 0;
    await beforeSave();
    if (!await landFriendFeedEmotionAction(charId, action, 'immediate', reason => {rejection = reason;},
        landing => {count = (landing.selfKind === 'comment' ? 1 : 0) + landing.npcCount;})) throw new Error(rejection);
    return count;
}

/** gen：停止时中断请求，落库前确认没被停止。retry：重新打开该动态上次没接上的那次。 */
export async function runImmediateFriendReplies(postId: string, user: UserProfile, globalApi: APIConfig, realtimeConfig?: RealtimeConfig, triggerId?: string,
    {gen = new GenerationTurn(), retry}: {gen?: GenerationTurn; retry?: boolean} = {}) {
    const last = retry ? (await readFriendFeed()).replyJobs?.filter(j => j.failed && j.postId === postId).at(-1) : undefined;
    if (last) {
        // 重新打开之前先问：上次那份可能只是没等到，好了就用它，还在跑就接着等
        const previous = await reuseCloudGeneration<FriendFeedCloudContext>({purpose: 'friend-reply', charId: last.charId, subject: last.id}, gen);
        if (previous) return {commentCount: previous.commentCount ?? 0};
        await mutateFriendFeed(feed => {
            const job = feed.replyJobs?.find(j => j.id === last.id && j.failed);
            // 占位的占用已经过期，谁都能接手；停下的旧一轮这时才来收尾，也认得出这次接话不再是它的
            if (job) {delete job.done; delete job.failed; job.lease = {id: 'retry', until: 0};}
        });
    }
    const initial = await readFriendFeed();
    // Only this user action may spend a request. Never drain an old backlog on a new comment.
    const jobs = (initial.replyJobs || []).filter(j => !j.done && j.postId === postId && (!triggerId || j.triggerId === triggerId)).slice(-1);
    if (!jobs.length) throw new Error('评论已保存，但暂无可参与接话的角色；请检查角色权重与真实内容阅读权限。');
    const errors: unknown[] = [];
    let commentCount = 0;
    for (const job of jobs) {
        let task: Awaited<ReturnType<typeof prepareFriendFeedEmotionTask>> = undefined, failed = false;
        try {
            task = await prepareFriendFeedEmotionTask(job.charId, Math.random, job.id);
            if (!task) continue;
            const char = await DB.getCharacter(job.charId);
            if (!char) continue;
            const api = await resolveFriendFeedApi(globalApi, char);
            if (!api?.baseUrl || !api.model) throw new Error('请先配置 API');
            const maxTokens = taskMaxTokens(api, FRIEND_REPLY_OUTPUT_TOKENS);
            const prompt = withFriendFeedOutputBudget(task.prompt, maxTokens);
            const messages = (await buildFriendFeedReplyPayload(char, user, globalApi, prompt, realtimeConfig, task, gen.signal)).fullMessages;
            // 本机请求和云端任务共用这一份
            const params = withReasoningEffort({model: api.model, messages, temperature: api.temperature ?? .85, max_tokens: maxTokens}, api);
            const stream = (api as {stream?: boolean}).stream ?? globalApi?.stream ?? false;
            const meta = {appName: '哔哔', charId: char.id, charName: char.name, purpose: '评论接话', ...(task.callSource ? {initiatedBy: task.callSource} : {})};
            if (!friendPayloadStaysLocal(task)) {
                // 交上了就等落地函数写完（cloudGen/landers/friendFeed.ts），页面关掉也不断；没交上照旧在本机生成
                const cloud = await runCloudGeneration<FriendFeedCloudContext>({
                    purpose: 'friend-reply', char, subject: job.id, messages, api, params, apiMeta: meta,
                    context: {kind: 'reply', taskId: task.id, jobId: job.id, postId} satisfies FriendFeedCloudContext,
                    notifyCopy: {title: '哔哔', body: '评论接话已完成', target: noticeTarget({kind: 'friend-feed', charId: char.id, postId})},
                }, gen);
                if (cloud.route === 'cloud') {commentCount += cloud.context.commentCount ?? 0; continue;}
            }
            const data = await safeFetchJson(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                // readDedicatedFriendFeedResponse 自己认「达到输出上限」并给了专门的提示
                __sullyAllowEmptyOutput: true,
                signal: gen.signal,
                method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey || 'sk-none'}`},
                body: JSON.stringify({...params, stream, ...(stream ? {stream_options: {include_usage: true}} : {})}),
            }, 0, 0, meta);
            commentCount += await landFriendReply(data, char.id, task.id, () => gen.commit());
        } catch (error) {
            failed = true;
            errors.push(error);
        } finally {
            if (task) {
                try {await settleFriendReply(job.charId, job.id, task.id, failed, awaitsLateFriendResult(task.id));}
                catch (error) {errors.push(new Error('接话预约未能释放，稍后会自动过期。', {cause: error}));}
            }
        }
    }
    // 不另外再发，也不转交主 API；评论本身已保存，由界面说明并给出重试
    if (errors.length) throw errors[0];
    return {commentCount};
}
