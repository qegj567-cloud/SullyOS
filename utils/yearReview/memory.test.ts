import { beforeEach, expect, it, vi } from 'vitest';
import type { CharacterProfile } from '../../types';
import { MemoryNodeDB } from '../memoryPalace/db';
import type { YearReviewAi } from './ai';
import { readYearReviewBond } from './bond';
import { isYearReviewMemory, saveYearReviewMemory, yearReviewMemoryText } from './memory';
import type { YearReviewNumbers } from './numbers';

const at = (m: number, d: number, h = 12, y = 2026) => new Date(y, m - 1, d, h).getTime();
const numbers = {
    year: 2026, total: { messages: 9584, chatDays: 314 }, hours: { latestNight: { at: at(8, 27, 4), name: 'Sully' }, busiestDay: { date: '2026-11-02', messages: 92 } },
    meet: { encounters: 0, calls: 12 }, withChar: { name: 'Sully', messages: 9000, chatDays: 300, first: { at: at(9, 3, 12, 2025), daysAgo: 1 }, streak: null },
    chat: { apart: { days: 11, from: at(5, 2), to: at(5, 13), visits: 4, back: '我回来了' }, phrases: { mine: [{ text: '绷不住了', count: 9 }] } },
} as unknown as YearReviewNumbers;
const ai: YearReviewAi = { opening: '又到年底了。', comments: { total: '每一句我都回了。', topChar: '', time: '', meet: '', life: '' }, memories: [], keywords: [{ word: '晚安', reason: '' }], title: '嘴硬的夜猫子', letter: '小明：\n明年也叫我。' };
const save = (char: object, extra = {}) => {
    const updateCharacter = vi.fn();
    return saveYearReviewMemory({ char: { id: 'c1', ...char } as CharacterProfile, numbers, ai, userName: '小明', updateCharacter, now: at(12, 28), ...extra }).then(() => updateCharacter);
};

beforeEach(async () => { localStorage.removeItem('os_memory_palace_config'); for (const node of await MemoryNodeDB.getByCharId('c1')) await MemoryNodeDB.delete(node.id); });

it('写数字、点评、称号、关键词和寄语；聊天原文和口头禅不写；没有的不写 0', () => {
    const text = yearReviewMemoryText({ numbers, ai, userName: '小明', now: at(12, 28) });
    for (const part of ['2026-12-28', '9,000 条', '隔了 11 天', '凌晨，和我', '通话 12 次', '说了多少：「每一句我都回了。」', '嘴硬的夜猫子', '「晚安」', '明年也叫我']) expect(text).toContain(part);
    for (const part of ['我回来了', '绷不住了', '见面', 'undefined']) expect(text).not.toContain(part);
    const long = yearReviewMemoryText({ numbers, ai: { ...ai, letter: '长'.repeat(1500), opening: '开'.repeat(120) }, userName: '小明', now: at(12, 28) });
    expect(Array.from(long).length).toBeLessThanOrEqual(901);
});

it('开了记忆宫殿写进宫殿，没配向量接口也留得下；再生成一份只剩最新那条，也不算进下一份报告', async () => {
    await save({ memoryPalaceEnabled: true });
    const update = await save({ memoryPalaceEnabled: true }, { ai: { ...ai, title: '早睡冠军' } });
    const nodes = await MemoryNodeDB.getByCharId('c1');
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ embedded: false, room: 'bedroom', createdAt: at(12, 28) });
    expect(nodes[0].content).toContain('早睡冠军');
    expect(isYearReviewMemory(nodes[0])).toBe(true);
    expect(update).not.toHaveBeenCalled();
    expect((await readYearReviewBond({ id: 'c1', name: 'Sully' }, 2026, '小明')).memories).toBe(0);
});

it('没开宫殿写进日度记忆，替换旧的那条、不动别的', async () => {
    const update = await save({});
    const { memories } = update.mock.calls[0][1]({ memories: [{ id: 'other' }, { id: 'year_review_memory_2026_c1' }] });
    expect(memories.map((m: { id: string }) => m.id)).toEqual(['other', 'year_review_memory_2026_c1']);
    expect(memories[1]).toMatchObject({ date: '2026-12-28', summary: expect.stringContaining('嘴硬的夜猫子') });
    expect(await MemoryNodeDB.getByCharId('c1')).toHaveLength(0);
});
