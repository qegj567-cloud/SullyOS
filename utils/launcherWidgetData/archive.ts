/**
 * 桌面组件「档案」一组（记忆便利贴、哔哔新动态、学习进度、冒险进度、攻略进度、API 用量）的纯计算和静态预览示例数据。
 * 不碰数据库；读法在 utils/launcherWidgetReads/archive.ts，取数 Hook 在 components/launcher/widgetData/archive.ts。
 */
import type { GuidebookSession } from '../../types';
import type { MemoryNode } from '../memoryPalace/types';
import type { ApiUsageDay, CourseWidgetDigest, GameWidgetDigest } from '../db';
import type { FriendFeedState } from '../friendFeed';
import { friendUserInbox } from '../friendFeedInbox';
import { syncedPostEnabled } from '../friendFeedActivity';
import { resolveFriendFeedSettings } from '../friendFeedSettings';
import { friendPostImages, friendPostText, isLocalFriendImage } from '../friendFeedImages';

// ─── 记忆便利贴 ──────────────────────────────────────────

export interface MemoryNoteView {
    content: string;
    /** 置顶（便利贴）的记忆；false = 随机翻出来的一条回忆 */
    pinned: boolean;
    createdAt: number;
    /** 置顶还剩几天，未置顶为 0 */
    pinnedDaysLeft: number;
}

/** 被压进事件盒总结的记忆不再参与召回，也不翻出来给人看。 */
export const isShowableMemory = (node: MemoryNode | undefined | null): node is MemoryNode =>
    !!node && !node.archived && typeof node.content === 'string' && !!node.content.trim();

/** 同一个角色在同一个小时里得到同一个种子，换小时才换一条。 */
export function memoryHourSeed(charId: string, now: number): number {
    const text = `${charId}:${Math.floor(now / 3_600_000)}`;
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash;
}

export const seededOffset = (seed: number, count: number) => count > 0 ? seed % count : 0;

export function memoryNoteView(node: MemoryNode, now: number): MemoryNoteView {
    const pinned = typeof node.pinnedUntil === 'number' && node.pinnedUntil > now;
    return {
        content: node.content.trim(),
        pinned,
        createdAt: node.createdAt,
        pinnedDaysLeft: pinned ? Math.ceil((node.pinnedUntil! - now) / 86_400_000) : 0,
    };
}

// ─── 哔哔新动态 ──────────────────────────────────────────

export interface FriendFeedWidgetPost {
    author: string;
    text: string;
    /** 第一张本机图片的令牌；远程图片（微博）不放，桌面不联网 */
    image: string;
    createdAt: number;
}
/**
 * 跟哔哔整份数据存在同一行（assets 的 friend_feed_v1 的 widgetDigest 字段），写哔哔的事务里顺手算。
 * 桌面只读这一份，省掉整份 JSON 的解析校验和读全部角色。改字段时把 v 加一，旧摘要会被当成缺失重算。
 */
export interface FriendFeedWidgetDigest {
    v: 1;
    /** 给你的回复里还没看的条数，与哔哔收件箱同一口径 */
    unread: number;
    /** 最新的至多 4 条，新的在前 */
    posts: FriendFeedWidgetPost[];
}
export const FRIEND_FEED_WIDGET_POSTS = 4;

/** 与哔哔主页同一套可见规则：停用的同步来源不显示，开了「隐藏真实动态」时不显示同步和外部的帖子。 */
export function friendFeedWidgetDigest(feed: FriendFeedState): FriendFeedWidgetDigest {
    const hideReal = resolveFriendFeedSettings(feed.settings).hideRealPosts;
    const posts = feed.posts
        .filter(post => syncedPostEnabled(feed, post) && (!hideReal || !(post.synced || post.authorKind === 'external')))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, FRIEND_FEED_WIDGET_POSTS)
        .map(post => ({
            author: post.authorName,
            text: friendPostText(post).replace(/\s+/g, ' ').trim().slice(0, 140),
            image: friendPostImages(post).map(image => image.url).find(isLocalFriendImage) || '',
            createdAt: post.createdAt,
        }));
    return { v: 1, unread: friendUserInbox(feed).filter(row => !row.notice.read).length, posts };
}

export function isFriendFeedWidgetDigest(value: unknown): value is FriendFeedWidgetDigest {
    const digest = value as FriendFeedWidgetDigest | undefined;
    return !!digest && digest.v === 1 && Number.isInteger(digest.unread) && Array.isArray(digest.posts)
        && digest.posts.every(p => p && typeof p.author === 'string' && typeof p.text === 'string' && typeof p.image === 'string' && Number.isFinite(p.createdAt));
}

/** 2×2 一条，4×2 两条，4×4 四条。 */
export const friendFeedPostsForSize = (w: number, h: number) => (h >= 4 ? 4 : w >= 4 ? 2 : 1);

// ─── 学习进度 ────────────────────────────────────────────

export interface StudyProgressView {
    title: string;
    chapterTitle: string;
    /** 0–100 */
    progress: number;
    /** 从 1 数 */
    chapterNumber: number;
    chapterCount: number;
}

export function studyProgressView(digest: CourseWidgetDigest): StudyProgressView {
    const [, title, chapterTitle, progress, chapterIndex, chapterCount] = digest;
    return { title, chapterTitle, progress, chapterNumber: chapterCount ? chapterIndex + 1 : 0, chapterCount };
}

// ─── 冒险进度 ────────────────────────────────────────────

const GAME_THEME_LABELS: Record<string, string> = { fantasy: '奇幻', cyber: '赛博', horror: '恐怖', modern: '现代' };

export interface TrpgProgressView {
    title: string;
    themeLabel: string;
    health: number;
    sanity: number;
    gold: number;
    location: string;
    gmLine: string;
}

export function trpgProgressView(digest: GameWidgetDigest): TrpgProgressView {
    const [, title, theme, health, sanity, gold, location, gmLine] = digest;
    return { title, themeLabel: GAME_THEME_LABELS[theme] || '', health, sanity, gold, location, gmLine };
}

// ─── 攻略进度 ────────────────────────────────────────────

export interface GuidebookProgressView {
    initialAffinity: number;
    currentAffinity: number;
    round: number;
    maxRounds: number;
    /** 结束了才有：结局卡标题 */
    endTitle: string;
    ended: boolean;
}

export function guidebookProgressView(session: GuidebookSession): GuidebookProgressView {
    const ended = session.status === 'ended';
    return {
        initialAffinity: Math.round(session.initialAffinity || 0),
        currentAffinity: Math.round(session.endCard?.finalAffinity ?? session.currentAffinity ?? 0),
        round: Math.max(0, session.currentRound || 0),
        maxRounds: Math.max(0, session.maxRounds || 0),
        endTitle: ended ? (session.endCard?.title || '').trim() : '',
        ended,
    };
}

// ─── API 用量 ────────────────────────────────────────────

export const EMPTY_API_USAGE: ApiUsageDay = { calls: 0, failures: 0, tokens: 0 };

/** Token 太长时缩成「12.3万」这种写法。 */
export function formatWidgetTokens(tokens: number): string {
    if (tokens >= 100_000_000) return `${(tokens / 100_000_000).toFixed(1)}亿`;
    if (tokens >= 10_000) return `${(tokens / 10_000).toFixed(1)}万`;
    return String(tokens);
}

// ─── 静态预览的示例数据（美化分享预览不跑 effect，同步排出这些） ───

export const PREVIEW_MEMORY_NOTE: MemoryNoteView = {
    content: '下雨那天一起躲在便利店门口，分着吃了一个热乎乎的肉包。',
    pinned: true,
    createdAt: Date.UTC(2026, 9, 12),
    pinnedDaysLeft: 3,
};

export const PREVIEW_FRIEND_FEED: FriendFeedWidgetDigest = {
    v: 1,
    unread: 2,
    posts: [
        { author: '小明', text: '今天的晚霞像橘子汽水，拍了好多张还是没拍出来。', image: '', createdAt: Date.now() - 12 * 60_000 },
        { author: '阿树', text: '新买的咖啡豆有一点莓果味，明早试试冷萃。', image: '', createdAt: Date.now() - 2 * 3_600_000 },
        { author: '小明', text: '图书馆三楼靠窗的位置今天居然空着。', image: '', createdAt: Date.now() - 5 * 3_600_000 },
        { author: '橙子', text: '周末去海边吗？带上相机和野餐垫。', image: '', createdAt: Date.now() - 26 * 3_600_000 },
    ],
};

export const PREVIEW_STUDY: StudyProgressView = { title: '认知心理学导论', chapterTitle: '注意与知觉', progress: 45, chapterNumber: 4, chapterCount: 9 };

export const PREVIEW_TRPG: TrpgProgressView = {
    title: '雾港的失踪案', themeLabel: '恐怖', health: 72, sanity: 58, gold: 120,
    location: '旧码头仓库', gmLine: '潮湿的木门在你身后吱呀一声合上了。',
};

export const PREVIEW_GUIDEBOOK: GuidebookProgressView = { initialAffinity: 30, currentAffinity: 64, round: 6, maxRounds: 10, endTitle: '', ended: false };

export const PREVIEW_API_USAGE: ApiUsageDay = { calls: 128, failures: 3, tokens: 412_300 };
