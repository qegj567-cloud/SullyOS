/**
 * Spark 推荐流的刷新：调用户的主 API（设置 → API 配置里的对话 API，即 OSContext 的 apiConfig）现场生成一批新帖子，
 * 存进 social_posts。Spark App 里点「刷新推荐流」和桌面「Spark 热帖」组件共用这一份，也共用同一把锁：
 * 同一时间只有一次生成在跑，App 和多个组件实例谁先来谁跑，后来的直接拿到 null。
 *
 * 新帖子落库后派发 SPARK_POSTS_ADDED_EVENT，打开着的 Spark 和桌面组件据此更新，不用回库重读。
 * 存完新帖再按帖子保留设置清一次旧帖（utils/sparkRetention.ts）。
 */
import { useSyncExternalStore } from 'react';
import { taskMaxTokens } from './outputLimit';
import type { APIConfig, CharacterProfile, SocialAppProfile, SocialComment, SocialPost, SubAccount, UserProfile } from '../types';
import { ContextBuilder } from './context';
import { loadCharacterContextMessages } from './chatContextRange';
import { buildSparkGenerationContext, resolveSparkAuthor } from './socialGeneration';
import { extractContent, safeFetchJson } from './safeApi';
import { mergeSocialComments } from './socialFeedMerge';
import { trackEvent } from './analytics';
import { DB } from './db';
import { relayLlmRetryNotice } from './llmRetryNotice';
import { isShownInPlace } from './requestFailure';
import { loadSparkRetention, pruneSparkPosts } from './sparkRetention';

export type SparkHandles = Record<string, SubAccount[]>;
/** 谁触发的刷新：Spark App 自己，还是桌面组件。也是埋点「来源」属性的取值依据。 */
export type SparkRefreshSource = 'app' | 'widget';

/** 新帖子已经落库。detail 是这批帖子。 */
export const SPARK_POSTS_ADDED_EVENT = 'sully-spark-posts-added';
/** 生成的评论已经落库。 */
export const SPARK_COMMENTS_ADDED_EVENT = 'sully-spark-comments-added';
export interface SparkCommentsAdded { postId: string; comments: SocialComment[] }

/** Spark 里和桌面组件手动刷新推荐流共用的生成状态 key（utils/generationRuns.ts）。 */
export const SPARK_REFRESH_KEY = 'spark:refresh';

/** 把生成的评论并进库里最新的那份帖子，再通知开着的 Spark。帖子已删返回 false。发起的页面可能已经关掉，不能用它手里的旧列表写回。 */
export async function addSparkComments(postId: string, comments: SocialComment[]): Promise<boolean> {
    if (!await DB.updateSocialPost(postId, post => ({ ...post, comments: mergeSocialComments(post.comments || [], comments) }))) return false;
    window.dispatchEvent(new CustomEvent<SparkCommentsAdded>(SPARK_COMMENTS_ADDED_EVENT, { detail: { postId, comments } }));
    return true;
}

// Convert a twemoji codepoint string (eg "1f388", "1f3d6-fe0f") to the actual emoji character.
// Falls back to the input if conversion fails, or to ✨ if input itself looks broken.
export const codepointToEmoji = (code: string): string => {
    if (!code) return '✨';
    // If it already contains non-hex (likely already a real emoji char), return as-is.
    if (!/^[0-9a-fA-F-]+$/.test(code)) return code;
    try {
        const points = code.split('-').map(c => parseInt(c, 16)).filter(n => Number.isFinite(n));
        if (points.length === 0) return '✨';
        return String.fromCodePoint(...points);
    } catch {
        return '✨';
    }
};

// Advanced Gradients for "Image" backgrounds
const POST_STYLES = [
    { name: 'Sunset', bg: 'linear-gradient(135deg, #FF9A9E 0%, #FECFEF 99%, #FECFEF 100%)', text: '#fff' },
    { name: 'Ocean', bg: 'linear-gradient(120deg, #89f7fe 0%, #66a6ff 100%)', text: '#fff' },
    { name: 'Peach', bg: 'linear-gradient(to top, #fff1eb 0%, #ace0f9 100%)', text: '#555' },
    { name: 'Night', bg: 'linear-gradient(to top, #30cfd0 0%, #330867 100%)', text: '#fff' },
    { name: 'Love', bg: 'linear-gradient(to top, #f43b47 0%, #453a94 100%)', text: '#fff' },
    { name: 'Fresh', bg: 'linear-gradient(120deg, #d4fc79 0%, #96e6a1 100%)', text: '#444' },
    { name: 'Lemon', bg: 'linear-gradient(135deg, #f6d365 0%, #fda085 100%)', text: '#fff' },
    { name: 'Plum', bg: 'linear-gradient(135deg, #e0c3fc 0%, #8ec5fc 100%)', text: '#fff' },
];

export const getRandomStyle = () => POST_STYLES[Math.floor(Math.random() * POST_STYLES.length)];

// --- Robust JSON Parser ---
export const safeParseJSON = (input: string) => {
    const clean = input.replace(/```json/g, '').replace(/```/g, '').trim();
    try {
        const parsed = JSON.parse(clean);
        if (!Array.isArray(parsed) && typeof parsed === 'object' && parsed !== null) {
            const keys = Object.keys(parsed);
            if (keys.length === 1 && Array.isArray(parsed[keys[0]])) {
                return parsed[keys[0]];
            }
        }
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        try {
            const start = clean.indexOf('[');
            if (start === -1) return [];
            let end = clean.lastIndexOf('}');
            while (end > start) {
                const attempt = clean.substring(start, end + 1) + ']';
                try {
                    const result = JSON.parse(attempt);
                    if (Array.isArray(result)) return result;
                } catch (err) {}
                end = clean.lastIndexOf('}', end - 1);
            }
            return [];
        } catch (e2) {
            return [];
        }
    }
};

/** 用户在 Spark 里的身份：主页资料和各角色的马甲。 */
export interface SparkIdentity {
    socialProfile: SocialAppProfile;
    characterHandles: SparkHandles;
}

/**
 * 不打开 Spark 时读出它用的身份（桌面组件刷新用），读法和 Spark 挂载时一致：主页资料在 assets 表，
 * 没有就看旧的 localStorage，再没有用全局用户资料；马甲在 localStorage，缺的由 getSparkHandles 补主账号。
 */
export async function loadSparkIdentity(userProfile: UserProfile): Promise<SparkIdentity> {
    let socialProfile: SocialAppProfile | null = null;
    try {
        const raw = (await DB.getAsset('spark_social_profile')) || localStorage.getItem('spark_social_profile');
        if (raw) socialProfile = JSON.parse(raw);
    } catch { /* 读不出就用全局资料 */ }
    let characterHandles: SparkHandles = {};
    try { characterHandles = JSON.parse(localStorage.getItem('spark_char_handles') || '{}') || {}; } catch { /* 缺的马甲按主账号算 */ }
    return {
        socialProfile: socialProfile || { name: userProfile.name, avatar: userProfile.avatar, bio: userProfile.bio || '这个人很懒，什么都没写。' },
        characterHandles,
    };
}

/** 生成用的角色上下文（发帖、评论、回复三条路共用）。 */
export async function buildSparkContext(participants: CharacterProfile[], userProfile: UserProfile, identity: SparkIdentity): Promise<string> {
    const recent = await Promise.all(participants.map(async char =>
        [char.id, await loadCharacterContextMessages(char)] as const));
    return buildSparkGenerationContext(participants.map(char => ({ ...char, mountedWorldbooks: [] })), userProfile, identity.socialProfile, identity.characterHandles, Object.fromEntries(recent));
}

export function buildSparkMessages(members: CharacterProfile[], userProfile: UserProfile, context: string, prompt: string) {
    const history = [{ role: 'user', content: prompt }];
    return ContextBuilder.buildGroupWorldbookRequest({ scene: 'apps.spark', members, user: userProfile, history,
        render: (slots, turns) => [{ role: 'system', content: slots.before + context + slots.after }, ...turns],
    });
}

// ---- 共用的锁 ----

let running: AbortController | null = null;
const listeners = new Set<() => void>();
const setRunning = (next: AbortController | null) => {
    running = next;
    listeners.forEach(listener => listener());
};
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};
const getRunning = () => running !== null;

/** 现在有没有一次 Spark 刷新在跑（不管是谁发起的）。 */
export const isSparkRefreshing = getRunning;
/** 同上，React 里订阅用。 */
export function useSparkRefreshing(): boolean {
    return useSyncExternalStore(subscribe, getRunning, () => false);
}
/** 停掉正在跑的刷新（清空推荐流时用，不管是谁发起的）。 */
export function abortSparkRefresh() {
    running?.abort();
}

export interface SparkRefreshInput {
    apiConfig: APIConfig;
    characters: CharacterProfile[];
    userProfile: UserProfile;
    identity: SparkIdentity;
    source: SparkRefreshSource;
    /** 用户点停止时中断请求 */
    signal?: AbortSignal;
    /** 结果到手、开始存帖前调用，之后不能再停 */
    onCommit?: () => void;
}

/**
 * 生成一批新帖子并落库。返回新帖子；已经有一次在跑或中途被取消时返回 null。失败抛错，报错原文给 Spark 的提示用。
 */
export async function refreshSparkFeed({ apiConfig, characters, userProfile, identity, source, signal, onCommit }: SparkRefreshInput): Promise<SocialPost[] | null> {
    if (!apiConfig.apiKey) throw new Error('尚未配置 API。请在设置中填写后重试。');
    if (running) return null;
    const controller = new AbortController();
    if (signal?.aborted) return null;
    const forwardAbort = () => controller.abort();
    signal?.addEventListener('abort', forwardAbort);
    if (signal) relayLlmRetryNotice(controller.signal, signal);
    setRunning(controller);
    trackEvent('刷新 Spark 推荐流', { 来源: source === 'widget' ? '桌面组件' : 'Spark' });
    const { socialProfile, characterHandles } = identity;
    try {
        // 保留设置要在存新帖之前定下来：第一次刷新的新用户库还是空的，存完再判会被当成老用户
        await loadSparkRetention();
        const shuffledChars = [...characters].sort(() => 0.5 - Math.random());
        const selectedChars = shuffledChars.slice(0, Math.min(3, characters.length));

        const context = await buildSparkContext(selectedChars, userProfile, identity);
        if (controller.signal.aborted) return null;

        const prompt = `### 任务: 模拟社交APP "Spark" 的推荐流
你需要生成 6-8 条新的社交媒体帖子。

### 🎭 内容构成 (混合模式)
1. **角色发帖 (30%)**:
   - 选中的角色: ${selectedChars.map(c => c.name).join(', ')}
   - **关键规则**: 每个角色有多个马甲(账号)。请根据内容需要，选择最合适的账号身份发帖。
   - 例如：如果是吐槽，可能用小号；如果是发美照，用大号。请务必使用 **Configured Handle (网名)**。
   - **内容方向**: 公开发言，生活日常、吐槽、或者暗戳戳的记录。

2. **路人/网友发帖 (70%)**:
   - 模拟真实的互联网生态：吃瓜群众、技术宅、美妆博主、情感树洞。

### 🚫 绝对禁令
1. **禁止扮演用户**: 用户的网名是 "${socialProfile.name}"。绝对禁止生成 \`authorName\` 等于或近似 "${socialProfile.name}" 的帖子（无论是角色帖还是路人帖）。如果你想用类似的名字，请改成完全不同的网名。
2. **路人不得冒用身份**: 路人的 \`authorName\` 必须是全新的网名，绝对不能与上方【角色身份表】中列出的任何【网名】重合。
3. **禁止上帝视角**。

### 输出格式 (JSON Array)
[
  {
    "isCharacter": true/false,
    "charId": "如果是角色填ID, 否则null",
    "authorName": "必须填身份表中定义的【网名】",
    "title": "简短吸睛的标题",
    "content": "正文内容...",
    "emojis": ["🎈", "✨"],
    "likes": 随机数 (0 - 10000)
  },
  ...
]`;
        const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
            body: JSON.stringify({ model: apiConfig.model, messages: buildSparkMessages(selectedChars, userProfile, context, prompt), temperature: 0.8, max_tokens: taskMaxTokens(apiConfig, 8000) }),
            signal: controller.signal,
            // 从 Spark 或手动刷新发起的，原因写在推荐流顶部
            __sullyShownInPlace: isShownInPlace({ signal }),
        }, 0, 0, { appId: 'social', appName: 'Spark', purpose: source === 'widget' ? '刷新推荐流（桌面组件）' : '刷新推荐流' });
        if (controller.signal.aborted) return null;
        const json = safeParseJSON(extractContent(data));
        if (!json.length) throw new Error('模型返回的内容格式有误。请重试。');

        const newPosts: SocialPost[] = json
            .flatMap((item: any) => {
            const author = resolveSparkAuthor(item, selectedChars, characters, characterHandles, [socialProfile.name, userProfile.name]);
            if (!author || typeof item.content !== 'string' || !item.content.trim()) return [];
            item = { ...item, authorName: author.name };
            let avatar = `https://api.dicebear.com/7.x/notionists/svg?seed=${item.authorName}`;
            const matchedChar = author.character;
            if (matchedChar) avatar = matchedChar.avatar;
            const isCharacterPost = !!matchedChar;
            if (!isCharacterPost) {
                const seeds = ['micah', 'avataaars', 'bottts', 'notionists'];
                avatar = `https://api.dicebear.com/7.x/${seeds[Math.floor(Math.random() * seeds.length)]}/svg?seed=${item.authorName + Math.random()}`;
            }
            // Normalize emoji content. AI usually returns real emoji chars; fall back to a ✨ char (not codepoint) for safety.
            const rawEmojis = Array.isArray(item.emojis) && item.emojis.length > 0 ? item.emojis : ['✨'];
            const images = rawEmojis.map((e: any) => codepointToEmoji(String(e ?? '✨')));
            return [{
                id: `post-${Date.now()}-${Math.random()}`,
                authorName: item.authorName || 'Unknown',
                authorAvatar: avatar,
                title: typeof item.title === 'string' ? item.title : '无标题',
                content: item.content || '...',
                images,
                likes: item.likes || 0,
                isCollected: false,
                isLiked: false,
                comments: [],
                timestamp: Date.now(),
                tags: ['Life', 'Vlog'],
                bgStyle: getRandomStyle().bg,
                authorType: isCharacterPost ? 'character' as const : 'stranger' as const,
                authorCharId: matchedChar?.id,
            }];
        });
        if (!newPosts.length) throw new Error('模型返回的作者身份不匹配，未添加帖子。请重试。');
        // Only persist the new batch. Re-saving a stale feed snapshot could erase comments or user posts that arrived while it was running.
        // 桌面组件的刷新多是后台自动跑的，存帖失败只记警告；Spark 里手动刷新的失败要让用户看到
        onCommit?.();
        try {
            await Promise.all(newPosts.map(p => DB.saveSocialPost(p)));
        } catch (error) {
            (source === 'widget' ? console.warn : console.error)('[Spark] 新帖存库失败', error);
            throw error;
        }
        void pruneSparkPosts(socialProfile.name).catch(error => console.warn('[Spark] 清理旧帖失败', error));
        // 存帖期间清空了推荐流
        if (controller.signal.aborted) return null;
        window.dispatchEvent(new CustomEvent<SocialPost[]>(SPARK_POSTS_ADDED_EVENT, { detail: newPosts }));
        return newPosts;
    } catch (error: any) {
        if (error?.name === 'AbortError' || controller.signal.aborted) return null;
        throw error;
    } finally {
        signal?.removeEventListener('abort', forwardAbort);
        if (running === controller) setRunning(null);
    }
}
