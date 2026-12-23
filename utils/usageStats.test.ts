import { beforeEach, describe, expect, it } from 'vitest';
import { DB, openDB } from './db';
import { countYearReviewRows, readCachedUsageStats, readFeatureCounts, refreshUsageStats, summarizeUsage } from './usageStats';

// fake-indexeddb 已通过 test-setup.ts 注入。消息直接按指定编号写进表，好控制落在哪一段。

async function write(store: string, put: unknown[], remove: IDBValidKey[] = []) {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        for (const row of put) tx.objectStore(store).put(row);
        for (const key of remove) tx.objectStore(store).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function clear(...stores: string[]) {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite');
        for (const store of stores) tx.objectStore(store).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const msg = (id: number, charId: string, role: string, timestamp: number, extra: Record<string, unknown> = {}) =>
    ({ id, charId, role, type: 'text', content: '好', timestamp, ...extra });

beforeEach(() => clear('messages', 'assets', 'diaries', 'gallery', 'memory_nodes', 'anniversaries'));

describe('消息累加与汇总', () => {
    const fixture = [
        msg(1, 'a', 'user', at(2025, 12, 30, 10), { content: '你好呀' }),
        // 双语只数原文
        msg(2, 'a', 'assistant', at(2025, 12, 30, 10, 1), { content: '早上好%%BILINGUAL%%Good morning' }),
        msg(3, 'a', 'user', at(2025, 12, 31, 23), { type: 'image', content: 'blobref:abc' }),
        // 文字消息里的图片正文不算字数
        msg(4, 'a', 'user', at(2026, 1, 1, 3, 30), { content: 'data:image/png;base64,AAAA' }),
        msg(5, 'a', 'user', at(2026, 1, 1, 1, 0), { content: '嗯' }),
        msg(6, 'a', 'user', at(2026, 1, 2, 9), { groupId: 'g1', content: '大家好' }),
        msg(7, 'a', 'assistant', at(2026, 1, 2, 10), { metadata: { source: 'date', dateEncounterId: 'e1', isOpening: true } }),
        msg(8, 'a', 'user', at(2026, 1, 2, 10, 5), { metadata: { source: 'date', dateEncounterId: 'e1' } }),
        msg(9, 'a', 'assistant', at(2026, 1, 5, 10), { metadata: { source: 'date', isOpening: true } }),
        msg(10, 'a', 'system', at(2026, 1, 2, 20), { type: 'system', metadata: { source: 'call-end-popup', durationSec: 125 } }),
        msg(11, 'a', 'user', at(2026, 1, 2, 19), { metadata: { source: 'call' } }),
        msg(12, 'b', 'user', at(2026, 1, 4, 8), { type: 'vr_card' }),
        msg(13, 'b', 'user', at(2026, 1, 4, 8, 1), { type: 'secret_note' }),
        msg(14, 'b', 'assistant', at(2026, 1, 4, 8, 2), { metadata: { source: 'home' } }),
        msg(15, 'b', 'assistant', at(2026, 1, 4, 8, 3), { metadata: { source: 'story_theater_memory' } }),
        msg(16, 'b', 'user', at(2026, 1, 4, 8, 4), { type: 'emoji', content: 'https://x/1.png' }),
        msg(17, 'b', 'assistant', at(2026, 1, 4, 8, 5), { type: 'voice', content: '语音' }),
        // 已删除的角色照常按自己的编号统计
        msg(18, 'gone', 'assistant', at(2026, 1, 4, 9), { content: '再见' }),
    ];

    it('分类、字数、通话、见面、天数和按年筛选', async () => {
        await write('messages', fixture);
        const { stats, rowsRead } = await refreshUsageStats();
        expect(rowsRead).toBe(18);

        const all = summarizeUsage(stats, 'all');
        expect(all.years).toEqual([2025, 2026]);
        expect(all.messages).toBe(18);
        expect(all.categories).toEqual({ private: 8, group: 1, date: 3, call: 2, vrWorld: 1, home: 2, other: 1 });
        expect(all.userChars).toBe(3 + 1 + 3 + 1 + 1); // 你好呀、嗯、大家好，8 和 11 的「好」；4 是图片正文，13/12/16 不是文字
        expect(all.assistantChars).toBe(3 + 1 + 1 + 1 + 1 + 2); // 早上好，7、9、14、15 各一个「好」，再见
        expect([all.images, all.emojis, all.voices]).toEqual([1, 1, 1]);
        // 用户发言日：12-30、12-31、01-01、01-02、01-04
        expect(all.chatDays).toBe(5);
        expect(all.longestStreak).toBe(4);
        expect(all.busiestDay).toEqual({ date: '2026-01-04', messages: 7 });
        expect(all.months).toBeNull();
        expect(all.firstUserMessageAt).toBe(at(2025, 12, 30, 10));

        const y2026 = summarizeUsage(stats, 2026);
        expect(y2026.messages).toBe(15);
        expect(y2026.chatDays).toBe(3);
        expect(y2026.longestStreak).toBe(2);
        expect(y2026.months![0]).toBe(15);
        expect(y2026.months!.slice(1).every(n => n === 0)).toBe(true);
        expect(y2026.firstUserMessageAt).toBe(at(2026, 1, 1, 1));
        expect(y2026.latestNight).toEqual({ timestamp: at(2026, 1, 1, 3, 30), kind: 'character', id: 'a' });
        expect(y2026.hours[3]).toBe(1);
        expect(y2026.hours[1]).toBe(1);
        expect(summarizeUsage(stats, 2025).latestNight).toBeNull();

        const [a, b, gone, g1] = ['a', 'b', 'gone', 'g1'].map(id => y2026.objects.find(o => o.id === id)!);
        expect(y2026.objects.map(o => o.id)).toEqual(['a', 'b', 'g1', 'gone']);
        expect(a).toMatchObject({ kind: 'character', messages: 7, userMessages: 4, calls: 1, callSeconds: 125, encounters: 2, chatDays: 2 });
        // 第一条私聊不受时间范围影响
        expect(a.firstPrivateAt).toBe(at(2025, 12, 30, 10));
        expect(b).toMatchObject({ messages: 6, chatDays: 1, encounters: 0 });
        expect(g1).toMatchObject({ kind: 'group', messages: 1, chars: 3, firstPrivateAt: null });
        expect(gone).toMatchObject({ kind: 'character', messages: 1, chars: 2 });
    });

    it('旧版主动消息的隐藏提示记在用户名下，不算说过话', async () => {
        await write('messages', [
            msg(1, 'a', 'user', at(2026, 3, 1, 21)),
            msg(2, 'a', 'user', at(2026, 3, 2, 4, 50), { content: '[系统提示]', metadata: { proactiveHint: true, hidden: true } }),
            msg(3, 'a', 'assistant', at(2026, 3, 2, 4, 51)),
        ]);
        const summary = summarizeUsage((await refreshUsageStats()).stats, 2026);
        expect(summary).toMatchObject({ messages: 2, userMessages: 1, userChars: 1, chatDays: 1, latestNight: null });
    });

    it('一段超过一页时分页读全', async () => {
        await write('messages', Array.from({ length: 4500 }, (_, i) => msg(i + 1, 'a', 'user', at(2026, 3, 1))));
        const { stats, rowsRead } = await refreshUsageStats();
        expect(rowsRead).toBe(4500);
        expect(summarizeUsage(stats, 2026).months![2]).toBe(4500);
    });
});

describe('分段缓存', () => {
    const seedSegments = () => write('messages', [
        msg(1, 'a', 'user', at(2026, 2, 1)), msg(2, 'a', 'user', at(2026, 2, 1)), msg(3, 'a', 'user', at(2026, 2, 1)),
        msg(5001, 'a', 'user', at(2026, 2, 2)), msg(5002, 'a', 'user', at(2026, 2, 2)),
        msg(10001, 'a', 'user', at(2026, 2, 3)),
    ]);

    it('没有缓存时读不到；什么都没变时刷新读 0 行，结果与上次一致', async () => {
        expect(await readCachedUsageStats()).toBeNull();
        await seedSegments();
        const first = await refreshUsageStats();
        expect(first.rowsRead).toBe(6);
        const second = await refreshUsageStats();
        expect(second.rowsRead).toBe(0);
        expect(summarizeUsage(second.stats, 'all')).toEqual(summarizeUsage(first.stats, 'all'));
        expect(summarizeUsage((await readCachedUsageStats())!, 'all').messages).toBe(6);
    });

    it('追加新消息只重读最后一段，删掉旧段里的一条只重读那一段', async () => {
        await seedSegments();
        await refreshUsageStats();
        await write('messages', [msg(10002, 'a', 'user', at(2026, 2, 3))]);
        const appended = await refreshUsageStats();
        expect(appended.rowsRead).toBe(2);
        expect(summarizeUsage(appended.stats, 'all').messages).toBe(7);

        await write('messages', [], [2]);
        const removed = await refreshUsageStats();
        expect(removed.rowsRead).toBe(2);
        expect(summarizeUsage(removed.stats, 'all').busiestDay).toEqual({ date: '2026-02-01', messages: 2 });

        // 整段删空的段从结果里消失
        await write('messages', [], [5001, 5002]);
        const emptied = await refreshUsageStats();
        expect(emptied.rowsRead).toBe(0);
        expect(summarizeUsage(emptied.stats, 'all').messages).toBe(4);
    });

    it('时区变了或强制重算都整表重读', async () => {
        await seedSegments();
        await refreshUsageStats();
        const cache = JSON.parse((await DB.getAsset('usage_stats_v1'))!);
        await DB.saveAsset('usage_stats_v1', JSON.stringify({ ...cache, timeZone: 'Mars/Olympus' }));
        expect((await refreshUsageStats()).rowsRead).toBe(6);
        expect((await refreshUsageStats()).rowsRead).toBe(0);
        expect((await refreshUsageStats({ force: true })).rowsRead).toBe(6);
    });

    it('以前的版本存下的缓存整表重读', async () => {
        await write('messages', [msg(1, 'a', 'user', at(2026, 3, 1))]);
        await refreshUsageStats();
        const { version: _, ...old } = JSON.parse((await DB.getAsset('usage_stats_v1'))!);
        await DB.saveAsset('usage_stats_v1', JSON.stringify(old));
        expect((await refreshUsageStats()).rowsRead).toBe(1);
    });

    it('进度回调报已读行数', async () => {
        await seedSegments();
        const progress: { read: number; total: number }[] = [];
        await refreshUsageStats({ onProgress: p => progress.push(p) });
        expect(progress.at(-1)).toEqual({ read: 6, total: 6 });
    });
});

describe('规模计数与其余几张表', () => {
    it('countYearReviewRows 用整表和索引计数', async () => {
        await write('messages', [
            msg(1, 'a', 'user', at(2026, 1, 1)),
            msg(2, 'a', 'user', at(2026, 1, 1), { groupId: 'g1' }),
            msg(3, 'a', 'user', at(2026, 1, 1), { metadata: { source: 'date' } }),
            msg(4, 'b', 'system', at(2026, 1, 1), { metadata: { source: 'call-end-popup' } }),
        ]);
        const counts = await countYearReviewRows([{ id: 'a' }, { id: 'b' }]);
        expect(counts).toMatchObject({ totalMessages: 4, groupMessages: 1, dateMessages: 1, calls: 1, diaries: 0 });
    });

    it('能分年的按年给，相册和纪念日只给总数', async () => {
        await write('diaries', [
            { id: 'd1', charId: 'a', timestamp: at(2025, 6, 1) },
            { id: 'd2', charId: 'a', timestamp: at(2026, 6, 1) },
            { id: 'd3', charId: 'a', timestamp: at(2026, 7, 1) },
        ]);
        await write('memory_nodes', [{ id: 'm1', charId: 'a', room: 'living_room', embedded: false, createdAt: at(2026, 1, 1) }]);
        await write('gallery', [{ id: 'p1', charId: 'a', url: 'data:image/png;base64,AAAA', timestamp: at(2026, 1, 1) }]);
        await write('anniversaries', [{ id: 'n1', charId: 'a', title: '生日', date: '2000-01-01' }]);
        await DB.saveAsset('friend_feed_v1', JSON.stringify({
            version: 1, circles: [],
            posts: [{ id: 'p', authorId: 'u', authorName: '小明', text: '今天', createdAt: at(2026, 2, 1), circleId: 'c', audienceIds: [], comments: [] }],
        }));
        const counts = await readFeatureCounts();
        expect(counts.diaries).toEqual({ total: 3, byYear: { 2025: 1, 2026: 2 } });
        expect(counts.palaceMemories).toEqual({ total: 1, byYear: { 2026: 1 } });
        expect(counts.gallery).toEqual({ total: 1, byYear: null });
        expect(counts.anniversaries).toEqual({ total: 1, byYear: null });
        expect(counts.friendFeedPosts).toEqual({ total: 1, byYear: { 2026: 1 } });
        expect(counts.bankTransactions).toEqual({ total: 0, byYear: {} });
    });
});
