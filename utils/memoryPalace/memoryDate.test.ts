import { describe, expect, it } from 'vitest';
import {
    computeBoxArchivedDateRange,
    formatMemoryDateRange,
    formatMemoryDateWithDistance,
    formatMemoryNodeDate,
} from './memoryDate';
import type { EventBox, MemoryNode } from './types';

describe('记忆日期与距今时间', () => {
    const now = new Date(2026, 6, 28, 9, 0, 0).getTime();

    it('旧记忆标注距今天数', () => {
        const memoryDate = new Date(2026, 6, 1, 23, 30, 0).getTime();
        expect(formatMemoryDateWithDistance(memoryDate, now))
            .toBe('2026年7月1日（距今约27天）');
    });

    it('同一日不受时分影响', () => {
        const memoryDate = new Date(2026, 6, 28, 0, 1, 0).getTime();
        expect(formatMemoryDateWithDistance(memoryDate, now))
            .toBe('2026年7月28日（今天）');
    });

    it('早于 1970 年的真实往事能合盒，公元 99 年跨到 100 年仍按两个日历日算', () => {
        const start = new Date('0099-12-31T12:00:00').getTime();
        const end = new Date('0100-01-01T12:00:00').getTime();
        const today = new Date('0100-01-02T12:00:00').getTime();
        expect(formatMemoryDateWithDistance(start, today)).toBe('99年12月31日（距今约2天）');
        expect(formatMemoryDateRange(start, end, today)).toBe('99年12月31日至100年1月1日（距今约1～2天）');
        expect(formatMemoryDateRange(0, end, today)).toBe('日期不详');
    });

    it('未来日期明确写成多少天后', () => {
        const memoryDate = new Date(2026, 7, 2, 12, 0, 0).getTime();
        expect(formatMemoryDateWithDistance(memoryDate, now))
            .toBe('2026年8月2日（约5天后）');
    });

    it('事件区间按同日、同月、跨月、跨年与跨今天格式化', () => {
        const dec = (d: number, h = 12) => new Date(2026, 11, d, h).getTime();
        const decNow = dec(10, 12);

        expect(formatMemoryDateRange(dec(9, 8), dec(9, 22), decNow))
            .toBe('2026年12月9日（距今约1天）');
        expect(formatMemoryDateRange(dec(7), dec(9), decNow))
            .toBe('2026年12月7日至9日（距今约1～3天）');
        expect(formatMemoryDateRange(dec(9), dec(7), decNow))
            .toBe('2026年12月7日至9日（距今约1～3天）');
        expect(formatMemoryDateRange(new Date(2026, 10, 28, 12).getTime(), dec(2), decNow))
            .toBe('2026年11月28日至12月2日（距今约8～12天）');
        expect(formatMemoryDateRange(new Date(2025, 11, 29, 12).getTime(), new Date(2026, 0, 2, 12).getTime(), new Date(2026, 0, 5, 12).getTime()))
            .toBe('2025年12月29日至2026年1月2日（距今约3～7天）');
        expect(formatMemoryDateRange(dec(7), dec(10), decNow))
            .toBe('2026年12月7日至10日（3天前至今天）');
        expect(formatMemoryDateRange(dec(10), dec(12), decNow))
            .toBe('2026年12月10日至12日（今天至2天后）');
        expect(formatMemoryDateRange(dec(11), dec(13), decNow))
            .toBe('2026年12月11日至13日（约1～3天后）');
    });

    it('盒摘要与降级摘要缺源时返回 null，绝不退回整理日', () => {
        const dec = (d: number) => new Date(2026, 11, d, 12).getTime();
        const decNow = dec(10);
        const makeNode = (id: string, createdAt: number, extra: Partial<MemoryNode> = {}): MemoryNode => ({
            id, charId: 'c1', content: id, room: 'living_room', tags: [], importance: 6, mood: 'neutral',
            embedded: true, createdAt, lastAccessedAt: createdAt, accessCount: 0, ...extra,
        });
        const a = makeNode('a', dec(7), { archived: true });
        const b = makeNode('b', dec(9), { archived: true });
        const summary = makeNode('sum', dec(10), { isBoxSummary: true });
        const box: EventBox = {
            id: 'box-1', charId: 'c1', name: '伞', tags: [], summaryNodeId: 'sum',
            liveMemoryIds: [], archivedMemoryIds: ['a', 'b'], compressionCount: 1,
            createdAt: dec(9), updatedAt: dec(10), lastCompressedAt: dec(10),
        };
        const fullMap = new Map([['a', a], ['b', b], ['sum', summary]]);
        expect(computeBoxArchivedDateRange(box, id => fullMap.get(id))).toEqual({ start: dec(7), end: dec(9) });
        expect(formatMemoryNodeDate(summary, decNow, box, id => fullMap.get(id)))
            .toBe('2026年12月7日至9日（距今约1～3天）');

        const missingMap = new Map([['a', a], ['sum', summary]]);
        expect(computeBoxArchivedDateRange(box, id => missingMap.get(id))).toBeNull();
        expect(formatMemoryNodeDate(summary, decNow, box, id => missingMap.get(id))).toBeNull();

        const demotedKnown = makeNode('demoted-ok', dec(10), { summaryDateRange: { start: dec(7), end: dec(9) } });
        const demotedUnknown = makeNode('demoted-null', dec(10), { summaryDateRange: null });
        expect(formatMemoryNodeDate(demotedKnown, decNow)).toBe('2026年12月7日至9日（距今约1～3天）');
        expect(formatMemoryNodeDate(demotedUnknown, decNow)).toBeNull();
    });
});
