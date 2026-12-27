import type { Message, StoryMemoryTopic, StoryTheaterEntry } from '../types';
import type { EmbeddingConfig, MemoryNode, RemoteVectorConfig } from './memoryPalace/types';
import { tokenize } from './memoryPalace/bm25';
import { MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import { getEmbeddings } from './memoryPalace/embedding';
import { hybridSearch } from './memoryPalace/hybridSearch';
import { sanitizeQuerySourceMessages } from './memoryPalace/querySanitizer';
import { canSearchRemote } from './memoryPalace/vectorSearch';
import { STORY_DEPTHS, STORY_TOPICS, storyEventSections, storyMemorySettings } from './storyMemorySettings';
import { parseStoryDisplayBlocks, storyTheaterThreadId } from './storyTheater';
import { storyVectorTimelineItems } from './storyTheaterVectorMemory';
import { storyDirectory, type DirectoryEvent } from './storyDirectory';
import { selectStoryWorld } from './storyWorld';

interface Passage {
    batch: number;
    source: string;
    topic: StoryMemoryTopic;
    text: string;
    nodeId?: string;
    date?: string;
}

export interface StoryRecall {
    text: string;
    count: number;
    fallback?: string;
    directory?: string;
    world?: string;
}

function passages(batch: number, content: string, source: string, date?: string, nodeId?: string): Passage[] {
    return storyEventSections(content).map(({ topic, body }) => ({
        batch, topic, text: body.trim().replace(/\s+/g, ' '), date, source, nodeId,
    }));
}

function branchPassages(entry: StoryTheaterEntry, nodes: MemoryNode[]) {
    const rows: Passage[] = [];
    const byId = new Map(nodes.map(node => [node.id, node]));
    const known = new Set(entry.archives.flatMap(batch => batch.memoryNodeIds || []));
    let boxNumber = 0, vectorNumber = 0;
    const legacy = entry.archives.some(batch => batch.strategy === 'vector' && !batch.memoryNodeIds);
    if (legacy) {
        // Early archives lack a node list. Their own partition is authoritative.
        for (const node of nodes.filter(n => !known.has(n.id) && !n.isBoxSummary).sort((a, b) => a.createdAt - b.createdAt)) {
            rows.push(...passages(0, node.content, '早期向量', undefined, node.id));
        }
    }
    for (const [index, batch] of entry.archives.entries()) {
        if (batch.strategy === 'summary') {
            if (batch.reviewItems?.length) {
                for (const item of batch.reviewItems) rows.push(...passages(index + 1, item.content, '事件盒 ' + ++boxNumber, item.storyDate));
            } else {
                rows.push(...passages(index + 1, batch.summary || '', '事件盒 ' + ++boxNumber));
            }
            continue;
        }
        vectorNumber++;
        for (const item of storyVectorTimelineItems(batch, byId)) {
            rows.push(...passages(index + 1, item.content, '向量批次 ' + vectorNumber, item.storyDate, item.id));
        }
    }
    return rows;
}

/** Keep the actual advance separate from the latest scene. A long chapter often
 * names the place up front but leaves the new decision in its last paragraph. */
export function storyRecallQueries(entry: StoryTheaterEntry, input: string, history: Message[]) {
    const clip = (text: string, size: number) => text.length <= size ? text :
        text.slice(0, Math.floor(size / 3)) + ' … ' + text.slice(-Math.floor(size * 2 / 3));
    const thread = storyTheaterThreadId(entry.id);
    const recent = sanitizeQuerySourceMessages(history.filter(m => m.charId === thread && !m.groupId &&
        m.metadata?.source === 'story_theater' && !m.metadata.theaterArchived && !m.metadata.theaterContinue &&
        m.role !== 'system').slice(-4));
    const scene = recent.map(row => {
        if (row.role === 'user') return clip(row.content, 180);
        const blocks = parseStoryDisplayBlocks(row.content);
        return blocks.filter(b => b.kind === 'scene' || b.kind === 'story')
            .map(b => clip(b.text, b.kind === 'scene' ? 150 : 450)).join('\n');
    }).join('\n').trim();
    const advance = input.replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+[;,]\S*/gi, ' ').trim();
    return { advance: clip(advance, 800), scene: clip(scene, 1200) };
}

async function semanticScores(thread: string, nodes: MemoryNode[], queries: string[], config: EmbeddingConfig, remote?: RemoteVectorConfig) {
    const useRemote = await canSearchRemote(remote, thread);
    const [vectors, allVectors] = await Promise.all([
        getEmbeddings(queries, config),
        useRemote ? undefined : MemoryVectorDB.getAllByCharId(thread),
    ]);
    if (vectors.length !== queries.length) throw new Error('剧情查询向量返回不完整');
    const hits = await Promise.all(queries.map((query, i) => hybridSearch(query, thread, config, 60, remote, {
        queryVector: vectors[i], allNodes: nodes, allVectors,
    })));
    const scores = new Map<string, number>();
    hits.forEach((group, i) => {
        for (const hit of group) {
            // Ignore private-chat room weights, real time and familiarity.
            const score = (hit.similarity + 0.2 * hit.bm25Score) * (i === 0 ? 1 : 0.7);
            scores.set(hit.node.id, Math.max(scores.get(hit.node.id) || 0, score));
        }
    });
    return scores;
}

function rank(rows: Passage[], queries: ReturnType<typeof storyRecallQueries>, scores: Map<string, number>) {
    const words = (s: string) => new Set(tokenize(s).filter(word => word.length > 1));
    const direct = words(queries.advance), context = words(queries.scene);
    const frequency = new Map<string, number>();
    const matches = rows.map(row => {
        const found = [...words((row.date || '') + ' ' + row.text)].filter(word => direct.has(word) || context.has(word));
        for (const word of found) frequency.set(word, (frequency.get(word) || 0) + 1);
        return found;
    });
    return rows.map((row, order) => {
        // Repeated names and stock phrases count less than rare objects or clues.
        let lexical = 0, explicit = 0, best = 0, anchor = -1;
        for (const word of matches[order]) {
            const weight = (direct.has(word) ? 1 : direct.size ? 0.22 : 0.55)
                * Math.log(1 + rows.length / frequency.get(word)!);
            lexical += weight;
            if (direct.has(word)) explicit += weight;
            if (weight > best) {
                const index = row.text.toLowerCase().indexOf(word);
                if (index >= 0) { best = weight; anchor = index; }
            }
        }
        const lengthPenalty = Math.sqrt(1 + Math.min(row.text.length, 800) / 180);
        const relevance = lexical / lengthPenalty + 4 * (scores.get(row.nodeId || '') || 0);
        const label = STORY_TOPICS.find(t => t.id === row.topic)!.label;
        return { ...row, order, relevance, explicit: explicit / lengthPenalty, anchor, prefix: row.source + '【' + label + '】' + (row.date ? '〔' + row.date + '〕' : '') };
    });
}

export async function recallStory(entry: StoryTheaterEntry, input: string, history: Message[],
    embedding?: EmbeddingConfig, remote?: RemoteVectorConfig, worldHistory = history): Promise<StoryRecall> {
    const settings = storyMemorySettings(entry.storyMemory);
    if (entry.writesToCharacterMemory || !settings.recall.length) return { text: '', count: 0 };
    const thread = storyTheaterThreadId(entry.id);
    const queries = storyRecallQueries(entry, input, history);
    const world = selectStoryWorld(entry, worldHistory, queries.advance, queries.scene);
    if (!entry.archives.length) return { text: '', count: 0, world: world.text };
    if (world.hint) queries.scene = [queries.scene, world.hint].filter(Boolean).join('\n');
    const hasVector = entry.archives.some(batch => batch.strategy === 'vector');
    let fallback: string | undefined;
    let nodes: MemoryNode[] = [];
    if (hasVector) {
        try {
            nodes = (await MemoryNodeDB.getByCharId(thread)).filter(n => n.charId === thread);
        } catch (error) {
            console.warn('[虚构剧场] 读取本分支向量档案失败', error);
            fallback = '未能读取本分支的向量档案，本轮只查找已有事件盒。';
        }
    }
    const eligible = branchPassages(entry, nodes).filter(p => settings.recall.includes(p.topic));
    const covered = new Set<DirectoryEvent>();
    const directory = settings.directory === false ? '' : storyDirectory(eligible, covered);
    const candidates = eligible.filter(p => !covered.has(p));
    const paths = [...new Set([queries.advance, queries.scene].filter(Boolean))];
    let scores = new Map<string, number>();
    if (paths.length && candidates.some(p => p.nodeId)) {
        if (embedding?.baseUrl?.trim() && embedding.apiKey?.trim() && embedding.model?.trim()) {
            try {
                scores = await semanticScores(thread, nodes, paths, embedding, remote);
            } catch (error) {
                console.warn('[虚构剧场] 向量查询失败，改用本分支文字匹配', error);
                fallback = '向量查询失败，已按本分支的文字和叙述顺序查找。';
            }
        } else fallback = '向量配置不完整，已按本分支的文字和叙述顺序查找。';
    }

    const ranked = rank(candidates, queries, scores);
    const chosen = new Map<number, string>();
    const seen = new Set<string>();
    const limit = STORY_DEPTHS[settings.depth].limit;
    let remaining: number = limit;
    const take = (row: typeof ranked[number], unlimited = false) => {
        const key = JSON.stringify([row.source, row.topic, row.date || '', row.text]);
        if (seen.has(key) || (remaining <= 0 && !unlimited)) return;
        let line = row.prefix + row.text;
        // Long imported summaries can contain a crucial reference near the end.
        // Reserve room for the latest change instead of clipping off the reference.
        const space = Math.min(remaining, ranked.length > 1 ? limit / 2 : limit);
        if (!unlimited && line.length + 1 > space) {
            const width = space - row.prefix.length - 3;
            if (width < 100) return;
            const focus = row.anchor < 0 ? row.text.length : row.anchor;
            const start = Math.max(0, Math.min(row.text.length - width, focus - Math.floor(width / 2)));
            line = row.prefix + (start ? '…' : '') + row.text.slice(start, start + width)
                + (start + width < row.text.length ? '…' : '');
        }
        seen.add(key);
        chosen.set(row.order, line);
        if (!unlimited) remaining -= line.length + 1;
    };
    if (settings.depth === 'allSummaries') ranked.filter(row => !row.nodeId).forEach(row => take(row, true));
    const recent = new Map<StoryMemoryTopic, typeof ranked[number]>();
    for (const row of ranked) recent.set(row.topic, row);
    const relevant = ranked.filter(row => row.relevance > 0).sort((a, b) => b.relevance - a.relevance || b.order - a.order);
    // Protect both the explicit callback and the most recent state of each strand.
    // A long recent passage can match dozens of words verbatim. Keep a slot for
    // the user's short cue even if that passage wins the combined ranking.
    const cue = relevant.reduce<typeof ranked[number] | undefined>((best, row) =>
        row.explicit > (best?.explicit ?? 0) ? row : best, undefined);
    if (cue || relevant.length) take(cue ?? relevant[0]);
    for (const row of [...recent.values()].sort((a, b) => b.order - a.order)) take(row);
    for (const row of relevant) take(row);
    for (let i = ranked.length - 1; i >= 0 && remaining > 0; i--) {
        if (!ranked[i].nodeId) take(ranked[i]);
    }
    const text = [...chosen].sort(([a], [b]) => a - b).map(([, line]) => line).join('\n');
    return { text, count: chosen.size, fallback, directory, world: world.text };
}

/** The chronicle and current state are available even without a search hit. */
export function storyRecallContext(recall: StoryRecall) {
    return [
        recall.directory && '【前情目录 · 按归档批次】\n' + recall.directory,
        recall.text && '【相关往事 · 过去的状态可能已经改变】\n' + recall.text,
        recall.world && '【当前世界状态 · 同一对象优先以此处为准，之后的明确变化看最新正文和本轮推进】\n' + recall.world,
    ].filter(Boolean).join('\n\n');
}
