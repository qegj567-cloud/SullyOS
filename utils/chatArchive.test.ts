import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { archivedDayMemoryId, landArchivedDay } from './chatArchive';

const messages = Array.from({ length: 200 }, (_, index) => ({ id: index + 1 }));
const after = (id: number) => new Set(messages.filter(message => message.id > id).map(message => message.id));
const memory = (id: string) => ({ id, date: '2026-01-01', summary: '总结', mood: 'archive' });

it('每天落库都并进最新的记忆，不带回点击归档时的旧列表', () => {
    const landed = landArchivedDay({ memories: [memory('归档期间新写的')] }, memory('当天'), messages, after(30));
    expect(landed.memories.map(item => item.id)).toEqual(['归档期间新写的', '当天']);
});

it('归档边界不越过没归档成功的消息，保留最近的原文，也不后退', () => {
    expect(landArchivedDay({}, memory('a'), messages, after(30)).hideBeforeMessageId).toBe(31);
    expect(landArchivedDay({}, memory('a'), messages, new Set([5, ...after(30)])).hideBeforeMessageId).toBe(5);
    expect(landArchivedDay({}, memory('a'), messages, new Set()).hideBeforeMessageId).toBe(101);
    expect(landArchivedDay({ hideBeforeMessageId: 150 }, memory('a'), messages, new Set())).not.toHaveProperty('hideBeforeMessageId');
    expect(landArchivedDay({}, memory('a'), messages.slice(0, 50), new Set())).not.toHaveProperty('hideBeforeMessageId');
});

it('同一天归档到同一条消息的 id 不变，当天又有新消息就变', () => {
    expect(archivedDayMemoryId('2026-01-01', [{ id: 3 }, { id: 9 }])).toBe(archivedDayMemoryId('2026-01-01', [{ id: 9 }]));
    expect(archivedDayMemoryId('2026-01-01', [{ id: 9 }, { id: 10 }])).not.toBe(archivedDayMemoryId('2026-01-01', [{ id: 9 }]));
});

it('私聊的两处记忆整理都不用点击时的记忆快照写回', () => {
    const source = readFileSync('apps/Chat.tsx', 'utf8');
    const body = (name: string) => source.slice(source.indexOf(`const ${name} = async`), source.indexOf('\n    };\n', source.indexOf(`const ${name} = async`)));
    // 归档：循环里逐天落库，不是攒到最后
    const archive = body('runFullArchive');
    expect(archive.indexOf('landArchivedDay(prev,')).toBeGreaterThan(archive.indexOf('for (let idx = 0'));
    expect(archive.indexOf('landArchivedDay(prev,')).toBeLessThan(archive.indexOf('const total = datesToProcess.length;'));
    expect(body('handleForceVectorize')).toContain('mergePalaceFragmentsIntoMemories(prev.memories || []');
});
