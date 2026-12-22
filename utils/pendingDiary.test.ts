import { afterEach, expect, it, vi } from 'vitest';
import { enqueuePendingDiary, removePendingDiary } from './pendingDiary';

const KEY = 'os_pending_diary_writes';
const entry = { kind: 'notion' as const, charId: 'c', charName: '小明', title: '标题', content: '正文' };
afterEach(() => { localStorage.removeItem(KEY); vi.restoreAllMocks(); });

it('待写队列读不出来时不抛错、不覆盖原文，记下原因并让调用方当场写', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem(KEY, '{broken');
    expect(await enqueuePendingDiary(entry)).toBeNull();
    await removePendingDiary('any');
    await removePendingDiary(null);
    expect(localStorage.getItem(KEY)).toBe('{broken');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls.every(args => args.at(-1) instanceof Error)).toBe(true);
});

it('正常入队后按编号清掉', async () => {
    const id = await enqueuePendingDiary(entry);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject([{ id, content: '正文' }]);
    await removePendingDiary(id);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([]);
});
