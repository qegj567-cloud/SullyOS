import { beforeEach, describe, expect, it } from 'vitest';
import { openDB } from '../db';
import { countYearReviewRows, refreshUsageStats, summarizeUsage, type FeatureCounts, type YearReviewCounts } from '../usageStats';
import { addCharacterNumbers, buildYearReviewNumbers, collectYearReviewNumbers, sortCharactersByYearMessages } from './numbers';
import type { YearReviewPercentiles } from './percentiles';

// fake-indexeddb 已通过 test-setup.ts 注入。

async function write(store: string, rows: unknown[]) {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        for (const row of rows) tx.objectStore(store).put(row);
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

const characters = [{ id: 'c1', name: 'Sully' }, { id: 'c2', name: '阿澈' }];
const groups = [{ id: 'g1', name: '周末小队' }];
const now = at(2026, 12, 29);

beforeEach(() => clear('messages', 'assets', 'diaries', 'gallery', 'memory_nodes', 'anniversaries', 'emojis', 'bank_transactions', 'songs'));

describe('典型数据', () => {
    const fixture = [
        msg(1, 'c1', 'user', at(2025, 9, 1, 10)),
        msg(2, 'c1', 'user', at(2026, 2, 9, 22)), msg(3, 'c1', 'assistant', at(2026, 2, 9, 22, 1)),
        msg(4, 'c1', 'user', at(2026, 2, 9, 22, 2)), msg(5, 'c1', 'assistant', at(2026, 2, 9, 22, 3)),
        msg(6, 'c1', 'user', at(2026, 2, 9, 22, 4)), msg(7, 'c1', 'assistant', at(2026, 2, 9, 22, 5)),
        msg(8, 'c1', 'user', at(2026, 2, 10, 22)),
        msg(9, 'c2', 'user', at(2026, 8, 27, 4, 59)),
        msg(10, 'c1', 'user', at(2026, 3, 1), { groupId: 'g1' }),
        msg(11, 'c1', 'user', at(2026, 5, 1), { metadata: { source: 'date', dateEncounterId: 'e1' } }),
        msg(12, 'c1', 'system', at(2026, 6, 1), { type: 'system', metadata: { source: 'call-end-popup', durationSec: 300 } }),
        msg(13, 'gone', 'user', at(2026, 4, 1)),
    ];
    const counts: YearReviewCounts = {
        totalMessages: 13, groupMessages: 1, dateMessages: 1, calls: 1, palaceMemories: 9,
        diaries: 7, galleryImages: 0, emojis: 4, bankTransactions: 3, songs: 0,
    };
    const features: FeatureCounts = {
        palaceMemories: { total: 9, byYear: { 2025: 4, 2026: 5 } },
        diaries: { total: 7, byYear: { 2026: 2, 2025: 5 } },
        gallery: { total: 0, byYear: null },
        bankTransactions: { total: 3, byYear: { 2025: 3 } },
        songs: { total: 0, byYear: {} },
        friendFeedPosts: { total: 1, byYear: { 2026: 1 } },
        anniversaries: { total: 0, byYear: null },
    };
    const percentiles: YearReviewPercentiles = {
        cutoff: '2026-12-26',
        counts: {
            totalMessages: { edges: [1, 5, 20], cumulative: [10, 30, 60, 90, 100] },
            calls: { edges: [1], cumulative: [80, 95, 100] },
            diaries: { edges: [1, 10], cumulative: [70, 85, 95, 100] },
        },
        features: { apps: [{ name: '消息', share: 96 }], peakHours: Array.from({ length: 24 }, (_, h) => (h === 22 ? 9 : 3)) },
    };

    it('排名用的计数和埋点同一种数法', async () => {
        await write('messages', fixture);
        const real = await countYearReviewRows(characters);
        expect(real).toMatchObject({ totalMessages: 13, groupMessages: 1, dateMessages: 1, calls: 1 });
    });

    it('组出每一页要的数', async () => {
        await write('messages', fixture);
        const { stats } = await refreshUsageStats({ force: true });
        const n = buildYearReviewNumbers({
            year: 2026, now, stats, features, counts, percentiles, characters, groups, userName: '小明',
            roomCounts: { bedroom: 3, living_room: 2, user_room: 4, attic: 0 },
            random: () => 0,
        });

        expect(n.firstDay).toEqual({ at: at(2025, 9, 1, 10), daysAgo: 484 });
        expect(n.total).toEqual({
            messages: 12, chars: 11, userMessages: 8, chatDays: 6, book: null, allTimeMessages: 13, allTimeRank: 80,
        });
        expect(n.topChars[0]).toEqual({ id: 'c1', kind: 'character', name: 'Sully', messages: 9, chatDays: 3 });
        expect(n.topChars).toHaveLength(3);
        expect(n.hours.peakHour).toBe(22);
        expect(n.hours.latestNight).toMatchObject({ at: at(2026, 8, 27, 4, 59), name: '阿澈', kind: 'character' });
        expect(n.hours.busiestDay).toEqual({ date: '2026-02-09', messages: 6 });
        expect(n.hours.longestStreak).toBe(2);
        // 一天一位，亮着的天数和聊天天数一致，最忙的那天最亮
        expect(n.lights).toHaveLength(365);
        expect(n.lights!.replace(/0/g, '')).toHaveLength(6);
        expect(n.lights![31 + 8]).toBe('3');
        expect(n.meet).toEqual({ encounters: 1, calls: 1, callSeconds: 300, encounterRank: null, callRank: 95 });
        expect(n.memory).toEqual({ newThisYear: 5, rank: null, topRoom: { room: 'user_room', name: '小明的房间', count: 4 } });
        // 记账当年是 0，不出；相册总数 0 不出；表情包是总数
        expect(n.life.items).toEqual([
            { key: 'diaries', count: 2, allTime: false },
            { key: 'friendFeedPosts', count: 1, allTime: false },
            { key: 'emojis', count: 4, allTime: true },
        ]);
        expect(n.life.topRank).toEqual({ key: 'diaries', percent: 93 });
        expect(n.everyone).toEqual({ cutoff: '2026-12-26', apps: [{ name: '消息', share: 96 }], peakHours: percentiles.features!.peakHours });
        // 能原样存进历史
        expect(JSON.parse(JSON.stringify(n))).toEqual(n);
    });

    it('已删除的角色合成一行，不带编号和天数', async () => {
        await write('messages', [msg(1, 'gone', 'user', at(2026, 1, 1)), msg(2, 'gone2', 'user', at(2026, 1, 2))]);
        const { stats } = await refreshUsageStats({ force: true });
        const n = buildYearReviewNumbers({ year: 2026, now, stats, features, counts, percentiles: null, characters, groups, userName: '', roomCounts: null });
        expect(n.topChars).toEqual([{ id: null, kind: 'character', name: '已删除的角色', messages: 2, chatDays: null }]);
        expect(n.everyone).toBeNull();
    });

    it('点评角色按当年条数排', async () => {
        await write('messages', fixture);
        const { stats } = await refreshUsageStats({ force: true });
        expect(sortCharactersByYearMessages(stats, [{ id: 'c3' }, { id: 'c2' }, { id: 'c1' }], 2026).map(c => c.id)).toEqual(['c1', 'c2', 'c3']);
    });
});

it('什么都没用过：0 和空明确分开，不出排名和书', async () => {
    const n = await collectYearReviewNumbers({ characters, groups, userName: '小明', now });
    expect(n.year).toBe(2026);
    expect(n.firstDay).toBeNull();
    expect(n.total).toEqual({ messages: 0, chars: 0, userMessages: 0, chatDays: 0, book: null, allTimeMessages: 0, allTimeRank: null });
    expect(n.topChars).toEqual([]);
    expect(n.hours).toMatchObject({ peakHour: null, latestNight: null, busiestDay: null, longestStreak: 0 });
    expect(n.meet).toEqual({ encounters: 0, calls: 0, callSeconds: 0, encounterRank: null, callRank: null });
    expect(n.memory).toEqual({ newThisYear: 0, rank: null, topRoom: null });
    expect(n.life).toEqual({ items: [], topRank: null });
    // 全体的数来自打进构建的表，和自己用没用过无关
    expect(n.everyone?.apps.length).toBeGreaterThan(0);
});

describe('只算和一个角色的部分', () => {
    beforeEach(() => clear('messages', 'assets'));
    const base = { year: 2026, computedAt: at(2026, 12, 29) } as Parameters<typeof addCharacterNumbers>[0];

    it('条数天数和总表同口径，不算群聊和别人，连续天数跨月、给出起止日', async () => {
        await write('messages', [
            msg(1, 'a', 'assistant', at(2025, 12, 31), { content: '你好呀' }),
            msg(2, 'a', 'user', at(2026, 1, 30), { content: '早' }),
            msg(3, 'a', 'user', at(2026, 1, 31), { content: '早上' }),
            msg(4, 'a', 'user', at(2026, 2, 1), { content: '早上好' }),
            msg(5, 'a', 'assistant', at(2026, 2, 1), { content: '起这么早' }),
            // 只有 TA 说话的一天不算你们聊过，连续到此为止
            msg(6, 'a', 'assistant', at(2026, 2, 2), { content: '在吗' }),
            msg(7, 'a', 'user', at(2026, 2, 3), { content: '在' }),
            msg(8, 'a', 'user', at(2026, 2, 3), { groupId: 'g1', content: '群里说的' }),
            msg(9, 'b', 'user', at(2026, 2, 2), { content: '和别人说的' }),
        ]);
        const { stats } = await refreshUsageStats();
        const mine = addCharacterNumbers(base, stats, { id: 'a', name: 'Sully' }).withChar!;
        const total = summarizeUsage(stats, 2026).objects.find(o => o.kind === 'character' && o.id === 'a')!;
        expect(mine).toMatchObject({ name: 'Sully', messages: total.messages, chatDays: total.chatDays, userChars: 7, charChars: 6 });
        expect(mine.userChars + mine.charChars).toBe(total.chars);
        expect(mine.months.slice(0, 3)).toEqual([2, 4, 0]);
        expect(mine.streak).toEqual({ days: 3, from: '2026-01-30', to: '2026-02-01' });
        expect(mine.first).toEqual({ at: at(2025, 12, 31), daysAgo: 363 });
    });

    it('今年没聊过就不补', async () => {
        await write('messages', [msg(1, 'a', 'user', at(2025, 5, 1))]);
        const { stats } = await refreshUsageStats();
        expect(addCharacterNumbers(base, stats, { id: 'a', name: 'Sully' })).toBe(base);
    });
});
