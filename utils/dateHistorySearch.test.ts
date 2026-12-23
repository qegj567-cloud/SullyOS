import { describe, expect, it } from 'vitest';
import type { Message } from '../types';
import { buildDateHistoryGroups } from './dateHistory';
import { filterDateHistoryGroups } from './dateHistorySearch';

const at = (day: number, hour: number) => new Date(2026, 9, day, hour).getTime();
const message = (id: number, timestamp: number, content: string, extra: Partial<Message> = {}): Message => ({
    id, charId: 'c1', role: 'assistant', type: 'text', content, timestamp, metadata: { source: 'date', dateEncounterId: 'e1' }, ...extra,
} as Message);

// 一次跨午夜的见面，加上另一天的一次
const messages = [
    message(1, at(1, 23), '[happy] 我们去看海'),
    message(2, at(2, 1), '海边好冷<date-voice lang="en">so cold</date-voice>'),
    message(3, at(5, 12), 'https://example.com/海.png', { type: 'image', metadata: { source: 'date', dateEncounterId: 'e2' } }),
    message(4, at(5, 12), '吃火锅', { metadata: { source: 'date', dateEncounterId: 'e2' } }),
];
const groups = buildDateHistoryGroups(messages, 'encounter', 'oldest');
const ids = (options: Parameters<typeof filterDateHistoryGroups>[1]) =>
    filterDateHistoryGroups(groups, options).map(({ hits }) => hits.map(hit => hit.id));

describe('见面记录筛选', () => {
    it('不筛选时全部列出，日期筛选照旧按组保留', () => {
        expect(filterDateHistoryGroups(groups, {})).toHaveLength(2);
        expect(filterDateHistoryGroups(groups, { day: '2026-10-02' })).toHaveLength(1);
        expect(filterDateHistoryGroups(groups, { month: '2026-09' })).toHaveLength(0);
    });
    it('搜正文，不搜图片地址、译文和方括号指令', () => {
        expect(ids({ query: '海' })).toEqual([[1, 2]]);
        expect(ids({ query: 'cold' })).toEqual([]);
        expect(ids({ query: 'happy' })).toEqual([]);
    });
    it('日期和关键词同时起作用，并落在同一句话上', () => {
        expect(ids({ query: '海', day: '2026-10-02' })).toEqual([[2]]);
        expect(ids({ query: '看海', day: '2026-10-02' })).toEqual([]);
    });
});
