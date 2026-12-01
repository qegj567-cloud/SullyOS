/**
 * Spark 帖子保留：「最多留几条」和「保存多久」两条规则，哪条先到按哪条清。
 * 只在两个时机清：每次刷新推荐流存完新帖之后（utils/sparkRefresh.ts），以及用户在 Spark 里把设置改严、确认之后。
 * 取舍见 docs/spark-retention.md。
 *
 * 设置存在 localStorage 的 SPARK_RETENTION_KEY，按用户空间各存一份；多用户备份默认带上，单用户备份走
 * socialAppData.retention。帖子里的图片令牌不在这里删，留给图片池的孤儿清理（social_posts 在 blobGc 的引用面里）。
 */
import type { SocialPost } from '../types';
import { DB } from './db';
import { withSharedAssetLock } from './sharedAssetLock';

export const SPARK_RETENTION_KEY = 'spark_post_retention_v1';
/** 最多留几条，0 = 不限 */
export const SPARK_MAX_POSTS_OPTIONS = [100, 300, 1000, 0] as const;
/** 保存几天，0 = 一直留 */
export const SPARK_KEEP_DAYS_OPTIONS = [7, 30, 90, 0] as const;
export type SparkMaxPosts = typeof SPARK_MAX_POSTS_OPTIONS[number];
export type SparkKeepDays = typeof SPARK_KEEP_DAYS_OPTIONS[number];
export interface SparkRetention { maxPosts: SparkMaxPosts; keepDays: SparkKeepDays }

export const SPARK_KEEP_ALL: SparkRetention = { maxPosts: 0, keepDays: 0 };
/** 清理删掉了帖子。detail 是删掉的帖子 id。 */
export const SPARK_POSTS_REMOVED_EVENT = 'sully-spark-posts-removed';

const DAY_MS = 24 * 60 * 60 * 1000;

export const sparkMaxPostsLabel = (maxPosts: SparkMaxPosts) => maxPosts ? `${maxPosts}条` : '不限';
export const sparkKeepDaysLabel = (keepDays: SparkKeepDays) => keepDays ? `${keepDays}天` : '一直留';

export function parseSparkRetention(raw: string | null | undefined): SparkRetention | null {
    if (!raw) return null;
    try {
        const value = JSON.parse(raw);
        if ((SPARK_MAX_POSTS_OPTIONS as readonly unknown[]).includes(value?.maxPosts)
            && (SPARK_KEEP_DAYS_OPTIONS as readonly unknown[]).includes(value?.keepDays)) {
            return { maxPosts: value.maxPosts, keepDays: value.keepDays };
        }
    } catch { /* 坏值当没存过 */ }
    return null;
}

/**
 * 设置第一次落地时的默认值。库里已经有帖子的老用户「不限」：更新前他们的帖子从来不删，
 * 默认就按条数砍掉会让人一更新就丢东西，所以什么都不删，等他们自己来改。新用户最多留 300 条。都一直留。
 */
export const defaultSparkRetention = (hasPosts: boolean): SparkRetention => ({ maxPosts: hasPosts ? 0 : 300, keepDays: 0 });

export const readSparkRetention = (): SparkRetention | null => {
    try { return parseSparkRetention(localStorage.getItem(SPARK_RETENTION_KEY)); } catch { return null; }
};

export function saveSparkRetention(retention: SparkRetention) {
    localStorage.setItem(SPARK_RETENTION_KEY, JSON.stringify(retention));
}

/**
 * 读设置；还没存过就按「库里有没有帖子」定一次默认值并存下来，之后不再判断。
 * 刷新要在存新帖之前调它，否则新用户的第一批帖子会让他被当成老用户。
 */
export async function loadSparkRetention(): Promise<SparkRetention> {
    const saved = readSparkRetention();
    if (saved) return saved;
    try {
        const retention = defaultSparkRetention(await DB.countStoreRows('social_posts') > 0);
        saveSparkRetention(retention);
        return retention;
    } catch {
        // 判断不了新老用户就这次先不删，也不存，下次再判
        return SPARK_KEEP_ALL;
    }
}

/**
 * 永远不删的帖子：收藏的、用户自己发的。这两类是用户亲手留下的东西，自动清理只管模型生成的推荐帖。
 * 自己发的帖子带 authorType 'user'；更早的帖子没有 authorType，靠 user-post- 前缀或作者名等于 Spark 昵称认
 * （和「我的主页 → 笔记」同一个判法）。用户在 Spark 里只有一个身份，马甲是给角色用的，角色帖照常清。
 */
export function isKeptSparkPost(post: SocialPost, userName?: string): boolean {
    return post.isCollected === true
        || post.authorType === 'user'
        || String(post.id).startsWith('user-post-')
        || (!post.authorType && !!userName && post.authorName === userName);
}

/**
 * 按保留设置挑出要删的帖子 id。收藏的和自己发的不删，也不占「最多留」的名额：
 * 名额只算可删的帖子，否则收藏多的人每次刷新都会把新帖删光。
 */
export function selectSparkPostsToPrune(posts: SocialPost[], retention: SparkRetention, now: number, userName?: string): string[] {
    const { maxPosts, keepDays } = retention;
    if (!maxPosts && !keepDays) return [];
    const time = (post: SocialPost) => Number(post.timestamp) || 0;
    const cutoff = keepDays ? now - keepDays * DAY_MS : -Infinity;
    return posts
        .filter(post => !isKeptSparkPost(post, userName))
        .sort((a, b) => time(b) - time(a))
        .filter((post, index) => (maxPosts > 0 && index >= maxPosts) || time(post) < cutoff)
        .map(post => post.id);
}

/**
 * 读库、按设置删帖子，返回删了几条。不传 retention 就读存下的设置。
 * 恢复备份持有图片池的排他锁，这里拿共享锁排在它后面，不会在恢复写到一半时清。
 */
export async function pruneSparkPosts(userName?: string, retention?: SparkRetention): Promise<number> {
    return withSharedAssetLock('shared', async () => {
        const rules = retention ?? await loadSparkRetention();
        if (!rules.maxPosts && !rules.keepDays) return 0;
        const ids = selectSparkPostsToPrune(await DB.getSocialPosts(), rules, Date.now(), userName);
        if (!ids.length) return 0;
        await DB.deleteSocialPosts(ids);
        window.dispatchEvent(new CustomEvent<string[]>(SPARK_POSTS_REMOVED_EVENT, { detail: ids }));
        return ids.length;
    });
}

/** 删除条数的统计档位，只报档位不报内容。 */
export const sparkPruneCountBucket = (count: number) => count <= 10 ? '1-10' : count <= 100 ? '11-100' : count <= 1000 ? '101-1000' : '1000+';

/** 冷启动快照里的一格，如「300条 一直留」。还没定过默认值（没开过 Spark、没刷新过）报「未设定」。全是字面量拼的。 */
export function sparkRetentionSnapshotValue(): string {
    const retention = readSparkRetention();
    return retention ? `${sparkMaxPostsLabel(retention.maxPosts)} ${sparkKeepDaysLabel(retention.keepDays)}` : '未设定';
}
