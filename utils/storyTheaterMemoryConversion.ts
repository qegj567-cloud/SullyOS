import { throwIfAborted } from './abortSignal';
import type { CharacterProfile, StoryMemoryReceipt, StoryTheaterEntry } from '../types';
import { openDB } from './db';
import { getLocalDateKey } from './localDate';
import { storyReceipt, storySummaryBoxes, withStoryReceipt, type StorySummaryBox } from './storySummaryBoxes';
import { makeStoryTheaterId, storyTheaterThreadId } from './storyTheater';
import { storyVectorTimelineItems } from './storyTheaterVectorMemory';
import { vectorizeAndStore } from './memoryPalace/vectorStore';
import { runMemoryTransaction, txRequest, vecForStorage, withAddedAt } from './memoryPalace/db';
import { bm25Index } from './memoryPalace/bm25Index';
import { notifyMemoryNodesChanged } from './memoryPalace/nodeChanges';
import type { EmbeddingConfig, MemoryNode, RemoteVectorConfig } from './memoryPalace/types';

export type StorySource = StorySummaryBox & { label: string };
export interface CreationNote { source: StorySource; note: string }

/** A vector batch has no cached summary. Only its surviving nodes in this branch are eligible. */
export function storySources(entry: StoryTheaterEntry, nodes: MemoryNode[]): StorySource[] {
    const thread = storyTheaterThreadId(entry.id);
    const byId = new Map(nodes.filter(n => n.charId === thread && !n.isBoxSummary).map(n => [n.id, n]));
    const result: StorySource[] = [];
    let box = 0, vector = 0;
    for (const batch of entry.archives) {
        if (batch.strategy === 'summary') {
            for (const row of storySummaryBoxes([batch])) result.push({ ...row, label: '事件盒 ' + ++box });
        } else {
            const summary = storyVectorTimelineItems(batch, byId).map(e => [e.storyDate, e.content].filter(Boolean).join(' · ')).join('\n');
            result.push({ ...batch, batchId: batch.id, label: '向量批次 ' + ++vector, summary });
        }
    }
    return result;
}

export function creationNoteText(entry: StoryTheaterEntry, { source, note }: CreationNote) {
    return '【剧情模式 · 创作纪念】收藏了虚构作品《' + entry.title + '》的「' + (entry.branch?.name || '主线') +
        '」' + source.label + '。以下是作品摘记，不能当作现实经历或现实时间。\n' + note.trim();
}

export const storySourceStores = ['story_theaters', 'characters', 'memory_nodes'];
/** Re-read the exact sources shown to the user, both before the request and in the write transaction. */
export async function readStorySources(tx: IDBTransaction, entry: StoryTheaterEntry, recipient: CharacterProfile, sources: StorySource[]) {
    const ids = new Set(sources.flatMap(source => source.strategy === 'vector' ? source.memoryNodeIds || [] : []));
    const [fresh, char, nodes] = await Promise.all([
        txRequest<StoryTheaterEntry | undefined>(tx.objectStore('story_theaters').get(entry.id)),
        txRequest<CharacterProfile | undefined>(tx.objectStore('characters').get(recipient.id)),
        Promise.all([...ids].map(id => txRequest<MemoryNode | undefined>(tx.objectStore('memory_nodes').get(id)))),
    ]);
    if (!fresh || fresh.writesToCharacterMemory === true || fresh.title !== entry.title ||
        fresh.branch?.name !== entry.branch?.name || !fresh.characterIds.includes(recipient.id) ||
        !char || char.name !== recipient.name || char.id.startsWith('story-theater:')) {
        throw new Error('请核对虚构剧情与接收角色');
    }
    const current = new Map(storySources(fresh, nodes.filter((n): n is MemoryNode => !!n)).map(s => [s.id, s]));
    for (const source of sources) {
        const row = current.get(source.id);
        if (!row?.summary?.trim() || row.summary !== source.summary || row.label !== source.label ||
            row.batchId !== source.batchId || row.reviewItemId !== source.reviewItemId || row.strategy !== source.strategy ||
            row.fromMessageId !== source.fromMessageId || row.toMessageId !== source.toMessageId ||
            JSON.stringify(row.memoryNodeIds) !== JSON.stringify(source.memoryNodeIds)) {
            throw new Error('剧情来源已变化或无法核实，请重新打开档案');
        }
    }
    return { entry: fresh, recipient: char, sources: current };
}

async function verifyCreationNotes(tx: IDBTransaction, entry: StoryTheaterEntry, recipient: CharacterProfile, notes: CreationNote[]) {
    const { entry: fresh, recipient: char, sources } = await readStorySources(tx, entry, recipient, notes.map(note => note.source));
    if (!char.memoryPalaceEnabled) throw new Error('接收纪念的角色需已开启记忆宫殿');
    for (const { source } of notes) {
        if (storyReceipt(sources.get(source.id)!, char.id, 'creationNote')) throw new Error('已保存过这份来源，请重新选择');
    }
    return fresh;
}

/** Only the explicitly reviewed text goes to Embedding. No role-play extraction,
 * message mirrors, neural links, time parsing, or changes to the chat watermark. */
export async function saveStoryCreationNotes(entry: StoryTheaterEntry, recipient: CharacterProfile,
    notes: CreationNote[], embedding: EmbeddingConfig, remote?: RemoteVectorConfig, signal?: AbortSignal): Promise<StoryTheaterEntry> {
    throwIfAborted(signal);
    if (!notes.length || new Set(notes.map(n => n.source.id)).size !== notes.length ||
        notes.some(n => !n.note.trim() || n.note.length > 400)) throw new Error('请为选中的每份档案填写 1–400 字摘记，来源不可重复');
    if (!embedding?.baseUrl?.trim() || !embedding.model?.trim() || !embedding.apiKey?.trim()) throw new Error('请先配置 Embedding API');
    const db = await openDB();
    await verifyCreationNotes(db.transaction(storySourceStores, 'readonly'), entry, recipient, notes);
    throwIfAborted(signal);
    const now = Date.now();
    const nodes = notes.map((draft): MemoryNode => ({
        id: makeStoryTheaterId(), charId: recipient.id, content: creationNoteText(entry, draft),
        storyOrigin: { theaterId: entry.id, title: entry.title, branch: entry.branch?.name || '主线',
            archiveId: draft.source.id, kind: draft.source.strategy },
        room: 'living_room', tags: ['剧情模式', '创作纪念'], mood: 'neutral', importance: 4,
        embedded: false, createdAt: now, lastAccessedAt: now, accessCount: 0, eventBoxId: null, origin: 'system',
    }));
    let updated!: StoryTheaterEntry;
    // Receipts enforce source-level uniqueness, including between tabs. Two different
    // chapters may use nearly identical titles, so cosine similarity cannot decide this.
    await vectorizeAndStore(nodes, signal ? { ...embedding, signal } : embedding, remote, { skipDedup: true, commit: async entries => {
        await runMemoryTransaction([...storySourceStores, 'memory_vectors'], async tx => {
            const fresh = await verifyCreationNotes(tx, entry, recipient, notes);
            throwIfAborted(signal);
            const archives = fresh.archives.slice();
            for (const [index, { node, vector }] of entries.entries()) {
                const { source } = notes[index];
                const batchIndex = archives.findIndex(b => b.id === source.batchId);
                const batch = archives[batchIndex];
                tx.objectStore('memory_nodes').add(withAddedAt(node));
                tx.objectStore('memory_vectors').add({ ...vector, vector: vecForStorage(vector.vector) });
                const receipt: StoryMemoryReceipt = { date: getLocalDateKey(new Date(now)), convertedAt: now, destination: 'palace',
                    memoryIds: [node.id], skipped: 0, creationNote: true };
                archives[batchIndex] = withStoryReceipt(batch, source.reviewItemId, recipient.id, 'creationNote', receipt);
            }
            updated = { ...fresh, archives, updatedAt: now };
            tx.objectStore('story_theaters').put(updated);
        });
    } });
    try {
        bm25Index.onNodesSaved(nodes);
        notifyMemoryNodesChanged(recipient.id);
    } catch (error) { console.warn('[虚构剧场] 纪念已保存，索引刷新失败', error); }
    return updated;
}
