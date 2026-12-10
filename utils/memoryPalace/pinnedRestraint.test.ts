import { describe, expect, it, vi } from 'vitest';

import type { Anticipation, MemoryNode } from './types';
import { EventBoxDB, MemoryNodeDB } from './db';
import { expandAndFormat } from './formatter';

// 便利贴不占召回名额、每轮全量注入，置顶最长 30 天；窗台期盼里的 anchor 更是长期挂着。
// 两处以前都是裸注入——只把事情摆出来，没说该怎么对待它。结果就是角色一旦记下一件事，
// 之后每段结尾都在追问进展、催对方快去办。
//
// 同仓库里 Notion 笔记块（chatPrompts 的「不要每次都提」）和用药提醒（lifeRecords 的
// 「别反复催」）早就配了同类措辞，这两处补齐后别再退回去。

const charId = 'char-pinned-restraint';

const pinnedNode = (id: string, content: string): MemoryNode => ({
    id,
    charId,
    content,
    room: 'user_room',
    tags: [],
    importance: 6,
    mood: 'neutral',
    embedded: true,
    createdAt: Date.now() - 24 * 60 * 60 * 1000,
    lastAccessedAt: Date.now(),
    accessCount: 0,
    eventBoxId: null,
    pinnedUntil: Date.now() + 3 * 24 * 60 * 60 * 1000,
});

const anticipation = (id: string, content: string, status: Anticipation['status']): Anticipation => ({
    id,
    charId,
    content,
    status,
    createdAt: Date.now() - 24 * 60 * 60 * 1000,
} as Anticipation);

describe('便利贴与窗台期盼的分寸措辞', () => {
    it('便利贴摆出来的同时说清「记着不等于要一直说」', async () => {
        await MemoryNodeDB.save(pinnedNode('pin-1', '小明后天要考试'));
        const out = await expandAndFormat([], charId, [], '小明');

        expect(out).toContain('便利贴（近期重要事项）');
        expect(out).toContain('小明后天要考试');
        // 对症的三件事：别每轮都说、别追问进展、别替对方安排时间
        expect(out).toContain('记着不等于要一直说');
        expect(out).toContain('不必每次聊天都追问进展');
        expect(out).toContain('不必替 ta 安排什么时候去做');
    });

    it('窗台期盼同样带分寸，别被当成待办清单', async () => {
        const out = await expandAndFormat(
            [], charId, [anticipation('ant-1', '想一起去看海', 'active')], '小明',
        );

        expect(out).toContain('窗台期盼');
        expect(out).toContain('想一起去看海');
        expect(out).toContain('不是待办清单');
        expect(out).toContain('不必每次都提起来');
    });

    it('没有便利贴也没有期盼时，这两句都不该凭空出现', async () => {
        const out = await expandAndFormat([], 'char-empty-restraint', [], '小明');
        expect(out).toBe('');
    });

    it('omitDates=true 时隐去便利贴、独立记忆与事件盒的现实日期和剩余天数标注', async () => {
        const noDateCharId = 'char-omit-dates';
        const createdAt = new Date('2026-10-20T12:00:00Z').getTime();
        await MemoryNodeDB.save({
            ...pinnedNode('pin-nodate', '明天去车站接人'),
            charId: noDateCharId,
            createdAt,
        });
        const standalone: MemoryNode = {
            ...pinnedNode('mem-standalone', '昨晚在天台吹风'),
            charId: noDateCharId,
            createdAt,
            pinnedUntil: undefined,
        };
        const summaryNode: MemoryNode = {
            ...standalone,
            id: 'mem-box-summary',
            content: '两人在雨夜车站初次相遇',
            eventBoxId: 'box-nodate',
        };
        const liveNode: MemoryNode = {
            ...standalone,
            id: 'mem-box-live',
            content: '今天把借来的伞还给了对方',
            eventBoxId: 'box-nodate',
        };
        await MemoryNodeDB.save(standalone);
        await MemoryNodeDB.save(summaryNode);
        await MemoryNodeDB.save(liveNode);
        await EventBoxDB.save({
            id: 'box-nodate',
            charId: noDateCharId,
            name: '雨夜车站',
            tags: ['雨夜'],
            summaryNodeId: summaryNode.id,
            liveMemoryIds: [liveNode.id],
            archivedMemoryIds: [],
            compressionCount: 1,
            createdAt,
            updatedAt: createdAt,
        });

        const out = await expandAndFormat(
            [
                { node: standalone, finalScore: 0.9, similarity: 0.9, bm25Score: 0, roomScore: 0.9 },
                { node: liveNode, finalScore: 0.85, similarity: 0.85, bm25Score: 0, roomScore: 0.85 },
            ],
            noDateCharId,
            [],
            '小明',
            15,
            { omitDates: true },
        );

        expect(out).toContain('明天去车站接人');
        expect(out).toContain('昨晚在天台吹风');
        expect(out).toContain('两人在雨夜车站初次相遇');
        expect(out).toContain('今天把借来的伞还给了对方');
        expect(out).not.toContain('2026年');
        expect(out).not.toContain('对应日期');
        expect(out).not.toContain('剩余');
    });

    it('事件盒摘要按归档原始片段显示事件日期范围，而不是整理当天', async () => {
        const boxCharId = 'char-box-summary-range';
        const d7 = new Date(2026, 11, 7, 12).getTime();
        const d9 = new Date(2026, 11, 9, 12).getTime();
        const d10 = new Date(2026, 11, 10, 12).getTime();
        const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(d10);
        try {
            const archivedA: MemoryNode = {
                ...pinnedNode('box-range-a', '雨夜在车站借了伞'),
                charId: boxCharId,
                createdAt: d7,
                pinnedUntil: undefined,
                eventBoxId: 'box-range',
                archived: true,
            };
            const archivedB: MemoryNode = {
                ...archivedA,
                id: 'box-range-b',
                content: '在车站把伞还给了对方',
                createdAt: d9,
            };
            const summaryNode: MemoryNode = {
                ...archivedA,
                id: 'box-range-summary',
                content: '两人在雨夜车站借伞并归还。',
                createdAt: d10,
                archived: false,
                isBoxSummary: true,
            };
            await MemoryNodeDB.saveMany([archivedA, archivedB, summaryNode]);
            await EventBoxDB.save({
                id: 'box-range',
                charId: boxCharId,
                name: '雨夜车站',
                tags: ['车站'],
                summaryNodeId: summaryNode.id,
                liveMemoryIds: [],
                archivedMemoryIds: [archivedB.id, archivedA.id],
                compressionCount: 1,
                createdAt: d9,
                updatedAt: d10,
                lastCompressedAt: d10,
            });

            const out = await expandAndFormat(
                [{ node: summaryNode, finalScore: 0.9, similarity: 0.9, bm25Score: 0, roomScore: 0.9 }],
                boxCharId,
                [],
                '小明',
            );
            expect(out).toContain('- [2026年12月7日至9日（距今约1～3天）] 两人在雨夜车站借伞并归还。');
            expect(out).not.toContain('2026年12月10日');
            expect(out).not.toContain('（今天）');
        } finally {
            nowSpy.mockRestore();
        }
    });
});
