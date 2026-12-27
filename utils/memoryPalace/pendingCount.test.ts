import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../../types';
import { DB, openDB } from '../db';
import { isMessageSemanticallyRelevant } from '../messageFormat';
import * as pages from '../privateMessagePages';
import { commitSpaceRows } from '../userSpaceData';
import { countOneShotPendingMessages, countUnprocessedBufferMessages } from './bufferCount';
import { advanceProcessedWaterline } from './highWaterMark';
import { getMemoryPalaceOneShotPendingCount, getMemoryPalaceUnprocessedBufferCount } from './pipeline';

// 群聊、另一角色和时间戳倒序混在同一段主键内，尾部包含系统记录与纯媒体。
async function seed(charId: string, base: number, length: number) {
    const rows = Array.from({ length }, (_, i): Message => {
        const message: Message = {
            id: base + i, charId, role: 'user', type: 'text', content: '文字', timestamp: length - i,
        };
        switch (i % 10) {
            case 0: return { ...message, groupId: 'group' };
            case 1: return { ...message, charId: 'another' };
            case 2: return { ...message, type: 'voice', content: '文字转写' };
            case 3: return { ...message, type: 'voice', content: 'blob:voice' };
            case 4: return { ...message, type: 'xhs_card', content: '', metadata: { xhsNote: { title: '笔记' } } };
            case 7: return { ...message, role: 'system', type: 'system', content: '系统事件' };
            case 8: return { ...message, type: 'emoji', content: 'blob:emoji' };
            case 9: return { ...message, type: 'image', content: 'data:image/png;base64,AAAA' };
            default: return message;
        }
    });
    await commitSpaceRows(await openDB(), { messages: rows });
    return rows.filter(message => message.charId === charId && !message.groupId);
}

describe('记忆宫殿待处理条数的分页统计', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('与全量算法一致，热区按语义消息，保留条数按原文，使用镜像水位', async () => {
        const charId = 'pending-mix';
        const rows = await seed(charId, 1000, 340);
        const semantic = rows.filter(isMessageSemanticallyRelevant);
        const readAll = vi.spyOn(DB, 'getMessagesByCharId');
        for (const waterline of [0, 1055, 1336, 1339]) {
            if (waterline) await advanceProcessedWaterline(charId, waterline);
            localStorage.removeItem('mp_lastMsgId_' + charId);
            for (const retained of [0, 10]) {
                expect(await getMemoryPalaceOneShotPendingCount(charId, retained))
                    .toBe(countOneShotPendingMessages(semantic, rows, waterline, retained));
            }
            for (const hotZoneSize of [20, 50, 200]) {
                expect(await getMemoryPalaceUnprocessedBufferCount(charId, { preset: 'custom', hotZoneSize, bufferThreshold: 20 }))
                    .toBe(countUnprocessedBufferMessages(semantic, waterline, hotZoneSize));
            }
        }
        expect(readAll).not.toHaveBeenCalled();
    });

    it('统计期间后台推进了水位时，以最新水位重新统计', async () => {
        const charId = 'pending-advance';
        const rows = await seed(charId, 2000, 80);
        const visit = pages.visitPrivateMessages;
        const scan = vi.spyOn(pages, 'visitPrivateMessages').mockImplementationOnce(async (...args) => {
            await visit(...args);
            await advanceProcessedWaterline(charId, 2042);
        });
        expect(await getMemoryPalaceOneShotPendingCount(charId, 10))
            .toBe(countOneShotPendingMessages(rows.filter(isMessageSemanticallyRelevant), rows, 2042, 10));
        expect(scan.mock.calls.map(call => call[2])).toEqual([0, 2042]);
    });

    it('提前取消不开始读，途中取消不返回部分计数', async () => {
        const charId = 'pending-cancel';
        await seed(charId, 3000, 40);
        const controller = new AbortController();
        const visit = pages.visitPrivateMessages;
        const scan = vi.spyOn(pages, 'visitPrivateMessages').mockImplementationOnce(async (db, id, mark, consume, signal) => {
            expect(signal).toBe(controller.signal);
            await visit(db, id, mark, message => {
                consume(message);
                if (isMessageSemanticallyRelevant(message)) controller.abort();
            }, signal);
        });
        expect(await getMemoryPalaceOneShotPendingCount(charId, 0, controller.signal)).toBe(0);
        expect(controller.signal.aborted).toBe(true);
        expect(await getMemoryPalaceOneShotPendingCount(charId, 0, controller.signal)).toBe(0);
        expect(scan).toHaveBeenCalledTimes(1);
    });
});
