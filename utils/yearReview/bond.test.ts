import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { buildYearReviewBond, readYearReviewBond } from './bond';
import { buildYearReviewPages, yearReviewPageIds } from './copy';
import type { YearReviewNumbers } from './numbers';
import { layoutNet } from '../../components/yearReview/YearNeuralNet';
import { EventBoxDB, MemoryLinkDB, MemoryNodeDB } from '../memoryPalace/db';
import type { Anticipation, EventBox, MemoryNode } from '../memoryPalace/types';

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
const node = (id: string, createdAt: number, extra: Partial<MemoryNode> = {}): MemoryNode => ({
    id, charId: 'c1', content: `内容${id}`, room: 'bedroom', tags: [], importance: 5, mood: 'happy', embedded: false, createdAt, lastAccessedAt: createdAt, accessCount: 0, ...extra,
});
const box = (id: string, name: string, live: string[], extra: Partial<EventBox> = {}): EventBox => ({
    id, charId: 'c1', name, tags: [], summaryNodeId: null, liveMemoryIds: live, archivedMemoryIds: [], compressionCount: 0, createdAt: 0, updatedAt: 0, lastCompressedAt: null, ...extra,
});
const wish = (id: string, status: Anticipation['status'], resolvedAt: number | null = null): Anticipation => ({ id, charId: 'c1', content: `期盼${id}`, status, createdAt: 0, anchoredAt: null, resolvedAt });
const build = (src: Partial<Parameters<typeof buildYearReviewBond>[0]>) =>
    buildYearReviewBond({ year: 2026, name: 'Sully', userName: '小明', nodes: [], links: 0, boxes: [], anticipations: [], ...src });

const numbers = (bond?: YearReviewNumbers['bond']): YearReviewNumbers => ({
    year: 2026, computedAt: at(2026, 12, 28), firstDay: null,
    total: { messages: 0, chars: 0, userMessages: 0, chatDays: 0, book: null, allTimeMessages: 0, allTimeRank: null },
    topChars: [], hours: { distribution: Array(24).fill(0), peakHour: null, latestNight: null, busiestDay: null, longestStreak: 0 },
    meet: { encounters: 0, calls: 0, callSeconds: 0, encounterRank: null, callRank: null },
    memory: { newThisYear: 0, rank: null, topRoom: null }, life: { items: [], topRank: null }, everyone: null, bond,
});
const bondPages = (bond?: YearReviewNumbers['bond']) => yearReviewPageIds(numbers(bond), null).filter(id => ['neural', 'recalled', 'story', 'wishes'].includes(id));

const rich = () => build({
    links: 1234,
    nodes: [
        ...Array.from({ length: 10 }, (_, i) => node(`n${i}`, at(2026, 1 + i, 3), { tags: ['搬家', i % 2 ? '海边' : '小明'], accessCount: i })),
        node('old', at(2025, 5, 1), { accessCount: 40, content: '很久以前说的秘密' }),
    ],
    boxes: [box('b1', '搬家的故事', ['n0', 'n1']), box('b2', '后来', ['n4'], { predecessorBoxId: 'b1' }), box('b3', '未命名事件', ['n5', 'n6', 'n7', 'n8']), box('b4', '去年的事', ['old'])],
    anticipations: [wish('a', 'fulfilled', at(2026, 3, 1)), wish('b', 'fulfilled', at(2025, 3, 1)), wish('c', 'anchor'), wish('d', 'disappointed', at(2026, 4, 1))],
});

describe('和 TA 的记忆', () => {
    it('按今年数，次数用累计值，接着开的新盒算同一个故事', () => {
        const bond = rich();
        expect(bond).toMatchObject({
            memories: 10, links: 1234, milestone: { count: 10, at: at(2026, 10, 3) },
            words: ['搬家', '海边'], wordLinks: [[0, 1]],
            recalled: { total: 85, top: { count: 40, text: '很久以前说的秘密', at: at(2025, 5, 1) } },
            story: { name: '搬家的故事', from: at(2026, 1, 3), to: at(2026, 5, 3), pieces: 3 },
            stories: 2,
            wishes: { fulfilled: 1, items: [{ at: at(2026, 3, 1), text: '期盼a' }], waiting: 1 },
        });
        expect(bond.story!.marks[0]).toBe(0);
        expect(bond.story!.marks[2]).toBe(1);
    });

    it('整合总结不算一件事，被想起最多时显示那一组的名字', () => {
        const bond = build({
            nodes: [node('n1', at(2026, 1, 1)), node('s', at(2026, 2, 1), { isBoxSummary: true, eventBoxId: 'b1', accessCount: 9, content: '很长的总结' })],
            boxes: [box('b1', '一起看雪', ['n1'], { summaryNodeId: 's' })],
        });
        expect(bond.memories).toBe(1);
        expect(bond.recalled!.top).toEqual({ count: 9, text: '一起看雪', at: null });
    });

    it('盒子合并后留下的旧总结不算一件事，程序加的标签不上网', () => {
        const bond = build({
            nodes: [node('n1', at(2026, 1, 1), { tags: ['Minecraft', '反刍'] }), node('n2', at(2026, 1, 20)), node('s', at(2026, 12, 1), { summaryDateRange: null, accessCount: 9 })],
            boxes: [box('b1', '甲', ['n1', 'n2', 's'])],
        });
        expect(bond).toMatchObject({ memories: 2, words: ['Minecraft'], story: { pieces: 2, to: at(2026, 1, 20) }, recalled: { top: { at: null } } });
    });

    it('互相指着的盒子不会绕不出来', () => {
        const bond = build({
            nodes: [node('n1', at(2026, 1, 1)), node('n2', at(2026, 1, 9))],
            boxes: [box('b1', '甲', ['n1'], { predecessorBoxId: 'b2' }), box('b2', '乙', ['n2'], { predecessorBoxId: 'b1' })],
        });
        expect(bond.stories).toBeGreaterThan(0);
    });

    it('一条记忆都没有时只留一页说明，缺哪项就少哪页，旧报告没有这几页', () => {
        expect(bondPages(rich())).toEqual(['neural', 'recalled', 'story', 'wishes']);
        expect(bondPages(build({ anticipations: [wish('c', 'active')] }))).toEqual(['neural']);
        expect(buildYearReviewPages(numbers(build({})), null, { userName: '小明', charName: null }).find(p => p.id === 'neural')!.plainText).toContain('还没有开启神经链接');
        expect(bondPages(build({ nodes: [node('n', at(2026, 1, 1))] }))).toEqual(['neural']);
        expect(bondPages()).toEqual([]);
    });

    it('具体内容默认不写进页面和文字版，打开才有', () => {
        const text = (open: boolean) => buildYearReviewPages(numbers(rich()), null, { userName: '小明', charName: null, open }).map(p => p.plainText).join('\n');
        for (const secret of ['很久以前说的秘密', '搬家的故事', '期盼a', '海边']) {
            expect(text(false)).not.toContain(secret);
            expect(text(true)).toContain(secret);
        }
    });

    it('从数据库里数，只算这个角色今年的线', async () => {
        await MemoryNodeDB.saveMany([node('x1', at(2026, 1, 1)), node('x0', at(2025, 1, 1)), { ...node('y1', at(2026, 1, 1)), charId: 'c2' }]);
        const link = (id: string, sourceId: string) => ({ id, sourceId, targetId: 'x0', type: 'temporal' as const, strength: .3 });
        await MemoryLinkDB.saveMany([link('l1', 'x1'), link('l2', 'x1'), link('l3', 'x0'), link('l4', 'y1')]);
        await EventBoxDB.saveMany([]);
        expect(await readYearReviewBond({ id: 'c1', name: 'Sully' }, 2026, '小明')).toMatchObject({ memories: 1, links: 2 });
        expect(await readYearReviewBond({ id: 'nobody', name: 'TA' }, 2026, '小明')).toMatchObject({ memories: 0, links: 0 });
    });
});

describe('神经网的摆法', () => {
    it('词都在框里、互不压着、没有落单的，信号走出去再走回来', () => {
        const words = Array.from({ length: 16 }, (_, i) => `词语${'长'.repeat(i % 4)}${i}`);
        const net = layoutNet(words, [[0, 1], [1, 2], [2, 3]], 300);
        const placed = net.cells.filter(c => c.w);
        expect(placed.length).toBeGreaterThan(9);
        placed.forEach((a, i) => {
            expect(a.x - a.w / 2).toBeGreaterThanOrEqual(0);
            expect(a.x + a.w / 2).toBeLessThanOrEqual(342);
            placed.slice(i + 1).forEach(b => expect(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2).toBe(true));
        });
        net.cells.forEach((c, i) => { if (c.w) expect(net.edges.some(edge => edge.includes(i))).toBe(true); });
        net.walks.forEach(walk => expect(walk[0]).toBe(walk[walk.length - 1]));
    });
    it('只有一个词或没有词也能画', () => {
        expect(layoutNet(['搬家'], [], 1)).toMatchObject({ edges: [], walks: [] });
        expect(layoutNet([], [], 5)).toMatchObject({ cells: [], dots: [] });
    });
});
