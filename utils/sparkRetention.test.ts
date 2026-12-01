// @vitest-environment jsdom
/**
 * Spark 帖子保留（docs/spark-retention.md）：挑帖子的规则、默认值判定、改严时的删除条数、清理执行与备份归属。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { SocialPost } from '../types';
import { DB, openSpaceDB } from './db';
import { isSharedSpaceKey, readSpaceLocal, saveUserSpaces } from './userSpaces';
import { commitSpaceRows } from './userSpaceData';
import { exportUserSpaces, importUserSpaces, privateLocalExcluded } from './userSpaceBackup';
import { canMigrateLocalKey } from './independentUserRemap';
import { openBackupZip } from './backupZipReader';
import { importLegacyAsIndependentUser } from './legacyIndependentUserImport';
import {
    defaultSparkRetention, isKeptSparkPost, loadSparkRetention, pruneSparkPosts, readSparkRetention, saveSparkRetention,
    selectSparkPostsToPrune, SPARK_KEEP_DAYS_OPTIONS, SPARK_MAX_POSTS_OPTIONS, SPARK_POSTS_REMOVED_EVENT, SPARK_RETENTION_KEY,
    type SparkRetention,
} from './sparkRetention';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

/** n 条模型生成的帖子，第 i 条是 i 天前发的（i 越大越旧）。 */
const generated = (n: number, startDay = 0): SocialPost[] => Array.from({ length: n }, (_, i) => post(`p${startDay + i}`, startDay + i));
function post(id: string, daysAgo: number, extra: Partial<SocialPost> = {}): SocialPost {
    return {
        id, authorName: '路人', authorAvatar: '', title: '', content: '正文', images: [], likes: 0, isCollected: false, isLiked: false,
        comments: [{ id: `${id}-c`, authorName: '路人', authorAvatar: '', content: '评论', likes: 0 } as any],
        timestamp: NOW - daysAgo * DAY, tags: [], authorType: 'stranger', ...extra,
    };
}
const prune = (posts: SocialPost[], retention: SparkRetention, userName?: string) => selectSparkPostsToPrune(posts, retention, NOW, userName);

beforeEach(async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '小明' }]);
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).filter(n => n !== 'blob_assets').map(n => [n, []])), true);
});

describe('挑要删的帖子', () => {
    it('不限 + 一直留时任何帖子都不删（回归守卫）', () => {
        const posts = [...generated(5000), post('ancient', 10_000), post('no-time', 0, { timestamp: undefined as any })];
        expect(prune(posts, { maxPosts: 0, keepDays: 0 })).toEqual([]);
    });

    it('只按条数：留最新的 N 条，更早的删', () => {
        const posts = generated(105);
        expect(prune(posts, { maxPosts: 100, keepDays: 0 })).toEqual(['p100', 'p101', 'p102', 'p103', 'p104']);
        expect(prune(posts, { maxPosts: 300, keepDays: 0 })).toEqual([]);
    });

    it('只按天数：超过天数的删', () => {
        const posts = generated(40);
        expect(prune(posts, { maxPosts: 0, keepDays: 30 })).toEqual(['p31', 'p32', 'p33', 'p34', 'p35', 'p36', 'p37', 'p38', 'p39']);
        expect(prune(posts, { maxPosts: 0, keepDays: 90 })).toEqual([]);
    });

    it('两条规则哪条先到按哪条', () => {
        // 天数先到：150 条里 8 天前及更早的都删，剩下 8 条没到 100 条上限
        expect(prune(generated(150), { maxPosts: 100, keepDays: 7 })).toHaveLength(142);
        // 条数先到：一天内 150 条，7 天的规则一条都不删，条数删掉最旧的 50 条
        const sameDay = Array.from({ length: 150 }, (_, i) => post(`s${i}`, i / 1000));
        const removed = prune(sameDay, { maxPosts: 100, keepDays: 7 });
        expect(removed).toHaveLength(50);
        expect(removed[0]).toBe('s100');
    });

    it('各档组合都只删可删的帖子，不会多删', () => {
        const posts = generated(1200);
        for (const maxPosts of SPARK_MAX_POSTS_OPTIONS) for (const keepDays of SPARK_KEEP_DAYS_OPTIONS) {
            const removed = new Set(prune(posts, { maxPosts, keepDays }));
            const kept = posts.filter(p => !removed.has(p.id));
            if (maxPosts) expect(kept.length).toBeLessThanOrEqual(maxPosts);
            if (keepDays) expect(kept.every(p => p.timestamp >= NOW - keepDays * DAY)).toBe(true);
            // 留下的永远是最新的一段
            expect(kept.map(p => p.id)).toEqual(posts.slice(0, kept.length).map(p => p.id));
        }
    });

    it('收藏的和自己发的永不删，也不占条数', () => {
        const posts = [
            post('fav', 500, { isCollected: true }),
            post('mine', 500, { authorType: 'user', authorName: '小明' }),
            post('user-post-legacy', 500, { authorType: undefined, authorName: '改过名' }),
            post('legacy-by-name', 500, { authorType: undefined, authorName: '小明' }),
            post('char', 500, { authorType: 'character', authorName: '小明' }),
            ...generated(3),
        ];
        expect(prune(posts, { maxPosts: 100, keepDays: 7 }, '小明')).toEqual(['char']);
        // 收藏几百条也不会把新帖删光：名额只算可删的
        const manyFavs = [...Array.from({ length: 400 }, (_, i) => post(`f${i}`, 0, { isCollected: true })), ...generated(5)];
        expect(prune(manyFavs, { maxPosts: 100, keepDays: 0 })).toEqual([]);
        expect(isKeptSparkPost(post('x', 0, { authorType: undefined, authorName: '小明' }))).toBe(false);
    });
});

describe('默认值', () => {
    it('库里已有帖子的老用户默认不限，新用户最多留 300 条，都一直留', () => {
        expect(defaultSparkRetention(true)).toEqual({ maxPosts: 0, keepDays: 0 });
        expect(defaultSparkRetention(false)).toEqual({ maxPosts: 300, keepDays: 0 });
    });

    it('只在第一次判定并存下来，之后库里帖子变了也不再改', async () => {
        await DB.saveSocialPost(post('old', 1));
        expect(await loadSparkRetention()).toEqual({ maxPosts: 0, keepDays: 0 });
        await DB.clearSocialPosts();
        expect(await loadSparkRetention()).toEqual({ maxPosts: 0, keepDays: 0 });
        localStorage.removeItem(SPARK_RETENTION_KEY);
        expect(await loadSparkRetention()).toEqual({ maxPosts: 300, keepDays: 0 });
        expect(readSparkRetention()).toEqual({ maxPosts: 300, keepDays: 0 });
    });

    it('存档里是坏值时当没存过，重新判定', async () => {
        localStorage.setItem(SPARK_RETENTION_KEY, JSON.stringify({ maxPosts: 42, keepDays: 'x' }));
        expect(await loadSparkRetention()).toEqual({ maxPosts: 300, keepDays: 0 });
    });
});

describe('清理执行', () => {
    it('改严时算出的条数和实际删掉的一致，评论跟着帖子一起删，并通知界面', async () => {
        const posts = [...generated(8), post('fav', 30, { isCollected: true })];
        for (const p of posts) await DB.saveSocialPost(p);
        const stricter: SparkRetention = { maxPosts: 100, keepDays: 7 };
        const preview = selectSparkPostsToPrune(await DB.getSocialPosts(), stricter, Date.now());
        expect(preview).toEqual(['p7']);
        let notified: string[] = [];
        const onRemoved = (e: Event) => { notified = (e as CustomEvent<string[]>).detail; };
        window.addEventListener(SPARK_POSTS_REMOVED_EVENT, onRemoved);
        try {
            expect(await pruneSparkPosts(undefined, stricter)).toBe(1);
        } finally { window.removeEventListener(SPARK_POSTS_REMOVED_EVENT, onRemoved); }
        expect(notified).toEqual(['p7']);
        const left = await DB.getSocialPosts();
        expect(left.map(p => p.id).sort()).toEqual(['fav', 'p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
        expect(left.flatMap(p => p.comments.map(c => c.id))).not.toContain('p7-c');
    });

    it('不传设置时按存下的设置清；老用户默认不限，什么都不删', async () => {
        for (const p of generated(400)) await DB.saveSocialPost(p);
        expect(await pruneSparkPosts()).toBe(0);
        expect(await DB.countStoreRows('social_posts')).toBe(400);
        saveSparkRetention({ maxPosts: 300, keepDays: 0 });
        expect(await pruneSparkPosts()).toBe(100);
        expect(await DB.countStoreRows('social_posts')).toBe(300);
    });
});

describe('备份归属', () => {
    it('按用户空间保存，多用户备份带上、随迁入独立用户走', () => {
        expect(isSharedSpaceKey(SPARK_RETENTION_KEY)).toBe(false);
        expect(privateLocalExcluded(SPARK_RETENTION_KEY)).toBe(false);
        expect(canMigrateLocalKey(SPARK_RETENTION_KEY)).toBe(true);
    });

    it('多用户备份恢复后设置写回；没有这一项的旧备份恢复时清掉本机的设置，下次按库重定', async () => {
        saveSparkRetention({ maxPosts: 1000, keepDays: 90 });
        const blob = await exportUserSpaces('text_only', 'all');
        const manifest = JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('user-spaces.json')!.async('string'));
        expect(JSON.parse(manifest.spaces[0].local[SPARK_RETENTION_KEY])).toEqual({ maxPosts: 1000, keepDays: 90 });
        saveSparkRetention({ maxPosts: 100, keepDays: 7 });
        let zip = await openBackupZip(blob);
        try { await importUserSpaces(zip, false); } finally { await zip.close(); }
        expect(readSparkRetention()).toEqual({ maxPosts: 1000, keepDays: 90 });

        localStorage.removeItem(SPARK_RETENTION_KEY);
        const oldBlob = await exportUserSpaces('text_only', 'all');
        saveSparkRetention({ maxPosts: 300, keepDays: 0 });
        zip = await openBackupZip(oldBlob);
        try { await importUserSpaces(zip, false); } finally { await zip.close(); }
        expect(readSparkRetention()).toBeNull();
    });

    it('旧版单用户备份迁入独立用户：有设置就带过去，没有的不凭空生成', async () => {
        const [withSetting] = await importLegacyAsIndependentUser({ characters: [{ id: 'c1', name: '阿澈' }], socialAppData: { retention: { maxPosts: 100, keepDays: 30 } } } as any, null);
        expect(JSON.parse(readSpaceLocal(withSetting.id)[SPARK_RETENTION_KEY])).toEqual({ maxPosts: 100, keepDays: 30 });
        const [old] = await importLegacyAsIndependentUser({ characters: [{ id: 'c2', name: '阿澈' }] } as any, null);
        expect(readSpaceLocal(old.id)[SPARK_RETENTION_KEY]).toBeUndefined();
    });
});
