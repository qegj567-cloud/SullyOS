import type { MemoryFragment } from '../types';

export type MemoryArchiveTree = Record<string, Record<string, MemoryFragment[]>>;

/**
 * 单日强制归档会替换掉的旧条目：同一天 mood 为 'archive' 或没有 mood 的。
 * 自动归档的 'palace' 和别的来源（交换日记、自定义 App 写入等带了自己 mood 的）都留着。
 */
export const isReplacedByForceArchive = (memory: MemoryFragment, date: string): boolean =>
    memory.date === date && (memory.mood === 'archive' || !memory.mood);

/**
 * 单日强制归档写回：在最新的记忆里换掉当天那几条旧归档。
 * 等待期间被改过或新写入的当天归档留着，与新结果并存，不当成旧内容替换掉。
 */
export function replaceForceArchived(latest: MemoryFragment[], fresh: MemoryFragment, atStart: MemoryFragment[]): MemoryFragment[] {
    const seen = new Map(atStart.map(item => [item.id, item.summary]));
    return [...latest.filter(item => !(isReplacedByForceArchive(item, fresh.date) && seen.get(item.id) === item.summary)), fresh];
}

function ensureArchiveMonth(tree: MemoryArchiveTree, monthKey: string): void {
    const match = monthKey.match(/^(\d{4})[-/年](\d{1,2})(?:月)?$/);
    if (!match) return;
    const year = match[1];
    const month = match[2].padStart(2, '0');
    if (!tree[year]) tree[year] = {};
    if (!tree[year][month]) tree[year][month] = [];
}

/**
 * 月份目录必须同时覆盖日度记录、月度核心摘要和已激活月份。
 * 否则删掉某月最后一条日度记录后，仍会进入 Memory Bank 的月度摘要会从 UI 消失。
 */
export function buildMemoryArchiveIndex(
    memories: MemoryFragment[] | undefined,
    refinedMemories: Record<string, string> | undefined,
    activeMemoryMonths: string[] | undefined,
): { tree: MemoryArchiveTree; stats: { totalChars: number; count: number } } {
    const tree: MemoryArchiveTree = {};
    let totalChars = 0;
    const safeMemories = Array.isArray(memories) ? memories : [];

    safeMemories.forEach(m => {
        totalChars += m.summary.length;
        let year = '未知年份', month = '未知';
        const dateMatch = m.date.match(/(\d{4})[-/年](\d{1,2})/);
        if (dateMatch) {
            year = dateMatch[1];
            month = dateMatch[2].padStart(2, '0');
        } else if (m.date.includes('unknown')) year = '未归档';
        if (!tree[year]) tree[year] = {};
        if (!tree[year][month]) tree[year][month] = [];
        tree[year][month].push(m);
    });

    Object.keys(refinedMemories || {}).forEach(monthKey => ensureArchiveMonth(tree, monthKey));
    (activeMemoryMonths || []).forEach(monthKey => ensureArchiveMonth(tree, monthKey));

    const sortedTree: MemoryArchiveTree = {};
    Object.keys(tree).sort((a, b) => b.localeCompare(a)).forEach(year => {
        sortedTree[year] = {};
        Object.keys(tree[year]).sort((a, b) => b.localeCompare(a)).forEach(month => {
            sortedTree[year][month] = [...tree[year][month]].sort((a, b) => b.date.localeCompare(a.date));
        });
    });

    return { tree: sortedTree, stats: { totalChars, count: safeMemories.length } };
}
