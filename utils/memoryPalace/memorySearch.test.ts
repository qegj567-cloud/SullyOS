// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { memorySearchSummary, useMemorySearch } from '../../hooks/useMemorySearch';
import { MemoryNodeDB } from './db';
import type { MemoryNode } from './types';

let root: Root;
let search: ReturnType<typeof useMemorySearch>;

const node = (id: string, content: string, extra: Partial<MemoryNode> = {}) =>
    ({ id, content, tags: [], mood: '', importance: 5, ...extra }) as MemoryNode;

function Harness({ charId, query }: { charId: string; query: string }) {
    search = useMemorySearch(charId, query);
    return null;
}
const show = (query: string, charId = 'c1') => act(async () => root.render(React.createElement(Harness, { charId, query })));
const wait = (ms = 300) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const ids = () => search.results.map(item => item.id);

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    root = createRoot(document.createElement('div'));
});
afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.restoreAllMocks();
});

it('一个字也能搜，正文、标签、情绪都算，忽略大小写，多个词都要命中', async () => {
    vi.spyOn(MemoryNodeDB, 'getByCharId').mockResolvedValue([
        node('text', '一起去看 Live'), node('tag', '傍晚', { tags: ['海边'], importance: 9 }), node('mood', '海鸥', { mood: '开心' }),
    ]);
    await show('海'); await wait();
    expect(ids()).toEqual(['tag', 'mood']);
    await show('live 一起'); await wait();
    expect(ids()).toEqual(['text']);
    await show('海 开心'); await wait();
    expect(ids()).toEqual(['mood']);
});

it('先发出、后返回的读取不盖掉新词的结果，连续输入只读一次库', async () => {
    let finishOld!: (nodes: MemoryNode[]) => void;
    const nodes = [node('old', '下雨'), node('new', '晴天')];
    const read = vi.spyOn(MemoryNodeDB, 'getByCharId')
        .mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }))
        .mockResolvedValue(nodes);
    await show('下'); await wait(100);
    await show('下雨'); await wait();
    expect(read).toHaveBeenCalledTimes(1);
    await show('晴天'); await wait();
    await act(async () => finishOld(nodes));
    expect(ids()).toEqual(['new']);
});

it('换角色时立刻清掉上一位的结果', async () => {
    vi.spyOn(MemoryNodeDB, 'getByCharId').mockResolvedValue([node('a', '海')]);
    await show('海'); await wait();
    expect(ids()).toEqual(['a']);
    await show('海', 'c2');
    expect(ids()).toEqual([]);
});

it('读库失败记下原因，不说成没找到', async () => {
    const reason = new Error('read failed');
    vi.spyOn(MemoryNodeDB, 'getByCharId').mockRejectedValue(reason);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await show('海'); await wait();
    expect(search.status).toBe('failed');
    expect(warn).toHaveBeenCalledWith(expect.any(String), reason);
    expect(memorySearchSummary(search.status, 0, 20)).not.toContain('未找到');
});

it('截断时写明总数', () => {
    expect(memorySearchSummary('idle', 20, 20)).toBe('找到 20 条记忆');
    expect(memorySearchSummary('idle', 35, 20)).toBe('共 35 条匹配，仅显示前 20 条');
});
