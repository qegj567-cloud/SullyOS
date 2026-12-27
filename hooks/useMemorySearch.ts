import { useEffect, useState } from 'react';
import { MemoryNodeDB } from '../utils/memoryPalace/db';
import type { MemoryNode } from '../utils/memoryPalace/types';
import { matchesSearch } from '../utils/textSearch';

/**
 * 按正文、标签、情绪搜索一个角色的记忆，重要的排前面。
 * 返回全部匹配，由界面决定显示几条，总数才报得准；换词后到新结果出来之前保留上一次的列表。
 */
export function useMemorySearch(charId: string | undefined, query: string) {
    const [results, setResults] = useState<MemoryNode[]>([]);
    const [status, setStatus] = useState<'idle' | 'searching' | 'failed'>('idle');

    // 换了角色，上一位的结果不能再留着
    useEffect(() => setResults([]), [charId]);

    useEffect(() => {
        if (!charId || !query.trim()) {
            setResults([]);
            setStatus('idle');
            return;
        }
        let stale = false;
        setStatus('searching');
        const timer = setTimeout(() => {
            MemoryNodeDB.getByCharId(charId).then(nodes => {
                if (stale) return;
                setResults(nodes
                    .filter(node => matchesSearch(`${node.content} ${node.tags.join(' ')} ${node.mood}`, query))
                    .sort((a, b) => b.importance - a.importance));
                setStatus('idle');
            }).catch(error => {
                console.warn('[MemoryPalace] 搜索记忆时读取记忆库失败', error);
                if (stale) return;
                setResults([]);
                setStatus('failed');
            });
        }, 250);
        return () => {
            stale = true;
            clearTimeout(timer);
        };
    }, [charId, query]);

    return { results, setResults, status };
}

export function memorySearchSummary(status: 'idle' | 'searching' | 'failed', total: number, limit: number): string {
    if (status === 'searching') return '正在搜索…';
    if (status === 'failed') return '记忆读取失败，请稍后重试';
    if (total === 0) return '未找到匹配的记忆';
    return total > limit ? `共 ${total} 条匹配，仅显示前 ${limit} 条` : `找到 ${total} 条记忆`;
}
