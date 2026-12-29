import type { APIConfig, Message, StoryArchiveReviewDraft, StoryArchiveReviewItem, StoryTheaterArchive, StoryTheaterEntry } from '../types';
import { DB, openDB } from './db';
import { crc32 } from './crc32';
import { makeStoryTheaterId, selectStoryArchiveBatch, storyTheaterThreadId } from './storyTheater';
import { runStoryTask, type StoryTask } from './storyTasks';
import { generateStoryArchiveSummary, resolveTheaterEntryCharMeta } from './storyTheaterArchive';
import { runMemoryTransaction, txRequest, vecForStorage, withAddedAt } from './memoryPalace/db';
import type { EmbeddingConfig, MemoryNode, MemoryVector, RemoteVectorConfig } from './memoryPalace/types';
import { vectorizeAndStore } from './memoryPalace/vectorStore';
import { notifyStoryVectorsSaved, storyVectorReviewContent } from './storyTheaterVectorMemory';
import { datedStoryEvent } from './storySummaryBoxes';
import { checkStoryRecording, sameStoryRecording, storyEventSections } from './storyMemorySettings';
import { storyArchiveTimeContext } from './storyChronology';
import { hasRunnableMemoryPalaceLlm } from './memoryPalace/pipeline';

type ReviewApi = Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model'>;
type VectorEntry = { node: MemoryNode; vector: MemoryVector };

function storyRows(rows: Message[], entryId: string): Message[] {
    return rows.filter(row => row.charId === storyTheaterThreadId(entryId) && !row.groupId
        && row.metadata?.source === 'story_theater').sort((a, b) => a.id - b.id);
}

function sourceDigest(rows: Message[], time: ReturnType<typeof storyArchiveTimeContext>): string {
    // The range endpoints are stored separately, so a user-space import can remap the IDs.
    const signatures = rows.map(row => {
        const bytes = new TextEncoder().encode(JSON.stringify([row.role, row.content, row.metadata?.theaterStoryDate,
            row.metadata?.theaterInheritedFloor, row.metadata?.theaterFollowingAnchor]));
        return bytes.length + '-' + crc32(bytes).toString(16);
    }).join('.');
    return JSON.stringify([time.previous, time.fork, signatures]);
}

function verifySource(entry: StoryTheaterEntry, rows: Message[], draft: StoryArchiveReviewDraft): Message[] {
    const batch = rows.filter(row => !row.metadata?.theaterArchived).slice(0, draft.messageCount);
    if (!batch.length || batch.length !== draft.messageCount || batch[0].id !== draft.fromMessageId
        || batch[batch.length - 1].id !== draft.toMessageId || sourceDigest(batch, storyArchiveTimeContext(entry, rows, batch)) !== draft.sourceDigest) {
        throw new Error('草稿对应的剧情原文已变更，请放弃旧草稿并重新提取');
    }
    return batch;
}

function parseItems(raw: string): StoryArchiveReviewItem[] {
    let result: unknown;
    try {
        result = JSON.parse(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
    } catch { /* use the same actionable message for malformed replies */ }
    if (!Array.isArray(result) || !result.length || result.some(row => !row || typeof row.content !== 'string'
        || !row.content.trim() || typeof row.storyDate !== 'string')) {
        throw new Error('模型未返回完整的逐条事件与剧情时间，原文仍未归档');
    }
    return result.map(row => ({ id: makeStoryTheaterId(), content: row.content.trim(), storyDate: row.storyDate.trim() }));
}

async function freshEntry(id: string): Promise<StoryTheaterEntry> {
    const db = await openDB();
    const entry: StoryTheaterEntry | undefined = await txRequest(db.transaction('story_theaters').objectStore('story_theaters').get(id));
    if (!entry || entry.writesToCharacterMemory) throw new Error('只能校对本条虚构剧情的归档');
    return entry;
}

function requireDraft(entry: StoryTheaterEntry, id: string, revision: number): StoryArchiveReviewDraft {
    const draft = entry.pendingArchiveReview;
    if (!draft || draft.id !== id || draft.revision !== revision) throw new Error('草稿已变更或已处理，请重新打开');
    return draft;
}

async function changeEntry(entryId: string, stores: string[],
    change: (entry: StoryTheaterEntry, tx: IDBTransaction) => Promise<StoryTheaterEntry> | StoryTheaterEntry): Promise<StoryTheaterEntry> {
    let saved!: StoryTheaterEntry;
    await runMemoryTransaction(['story_theaters', ...stores], async tx => {
        const stories = tx.objectStore('story_theaters');
        const entry: StoryTheaterEntry | undefined = await txRequest(stories.get(entryId));
        if (!entry || entry.writesToCharacterMemory) throw new Error('此虚构剧情已不存在');
        saved = { ...await change(entry, tx), updatedAt: Date.now() };
        stories.put(saved);
    });
    return saved;
}

async function readHistory(tx: IDBTransaction, entryId: string): Promise<Message[]> {
    return storyRows(await txRequest(tx.objectStore('messages').index('charId').getAll(storyTheaterThreadId(entryId))), entryId);
}

async function withReviewLock<T>(entryId: string, task: StoryTask, work: () => Promise<T>): Promise<T> {
    return runStoryTask(entryId, task, async () => {
        if (typeof navigator !== 'undefined' && navigator.locks) {
            return await navigator.locks.request('sully-story-review:' + entryId, { ifAvailable: true }, lock => {
                if (!lock) throw new Error('本分支正在另一窗口整理归档');
                return work();
            });
        }
        return await work();
    });
}

/** Extract once. Until confirmation only the editable draft exists, and original floors remain visible. */
export function prepareStoryArchiveReview(entryId: string, api: ReviewApi, trigger: 'auto' | 'manual', signal?: AbortSignal): Promise<StoryTheaterEntry | null> {
    return withReviewLock(entryId, { kind: 'archive', label: '提取归档草稿', signal }, async () => {
        const entry = await freshEntry(entryId);
        if (entry.pendingArchiveReview) return entry;
        if (!entry.archiveReviewEnabled) throw new Error('请先开启归档前确认');
        if ((entry.archiveMode ?? 'auto') !== trigger) return null;
        const history = storyRows(await DB.getMessagesByCharId(storyTheaterThreadId(entryId), true), entryId);
        const rows = history.filter(row => !row.metadata?.theaterArchived);
        const batch = trigger === 'auto' ? selectStoryArchiveBatch(rows, entry.archiveAfter, entry.archiveKeepRecent ?? 5) : rows;
        if (!batch.length) return null;
        if (trigger === 'manual' && batch[batch.length - 1].role !== 'assistant') throw new Error('请等本轮回复完成后再总结');
        if (trigger === 'auto' && entry.archiveStrategy === 'vector' && !hasRunnableMemoryPalaceLlm(api)) {
            throw new Error('请在记忆宫殿设置补全提取用的副 API，或配置可用的主 API。原文仍未归档');
        }
        const time = storyArchiveTimeContext(entry, history, batch);
        const draft: StoryArchiveReviewDraft = {
            id: makeStoryTheaterId(), revision: 0, strategy: trigger === 'manual' ? 'summary' : entry.archiveStrategy,
            items: parseItems(await generateStoryArchiveSummary(entry.title, batch, api, resolveTheaterEntryCharMeta(entry), true, time.fork, time.previous, entry.storyMemory, signal)),
            fromMessageId: batch[0].id, toMessageId: batch[batch.length - 1].id,
            messageCount: batch.length, sourceDigest: sourceDigest(batch, time),
        };
        for (const item of draft.items) checkStoryRecording(item.content, entry.storyMemory);
        return changeEntry(entryId, ['messages'], async (fresh, tx) => {
            if (fresh.pendingArchiveReview) return fresh;
            if (!fresh.archiveReviewEnabled || (fresh.archiveMode ?? 'auto') !== trigger || fresh.archiveStrategy !== entry.archiveStrategy
                || fresh.title !== entry.title || fresh.archiveAfter !== entry.archiveAfter || fresh.archiveKeepRecent !== entry.archiveKeepRecent
                || !sameStoryRecording(fresh.storyMemory, entry.storyMemory)) {
                throw new Error('剧情归档设置已变更，草稿未保存');
            }
            verifySource(fresh, await readHistory(tx, entryId), draft);
            return { ...fresh, pendingArchiveReview: draft };
        });
    });
}

/** Keep unfinished edits (including blank rows); only confirmation validates content. */
export function saveStoryArchiveReview(entryId: string, draftId: string, revision: number, items: StoryArchiveReviewItem[]) {
    return changeEntry(entryId, [], entry => {
        const draft = requireDraft(entry, draftId, revision);
        return { ...entry, pendingArchiveReview: { ...draft, revision: draft.revision + 1, items } };
    });
}

export function discardStoryArchiveReview(entryId: string, draftId: string, revision: number) {
    return changeEntry(entryId, [], entry => {
        requireDraft(entry, draftId, revision);
        return { ...entry, pendingArchiveReview: undefined };
    });
}

/** Only acknowledge a replay if the currently stored events match the edits being confirmed. */
async function matchesArchivedItems(archive: StoryTheaterArchive, threadId: string, items: StoryArchiveReviewItem[]) {
    if (archive.strategy === 'summary') {
        const stored = archive.reviewItems ?? [];
        return stored.length === items.length && stored.every((row, index) => row.id === items[index].id
            && row.content === items[index].content && row.storyDate === items[index].storyDate);
    }
    const ids = archive.memoryNodeIds ?? [];
    if (!archive.reviewedVector || ids.length !== items.length) return false;
    const db = await openDB();
    const nodes = db.transaction('memory_nodes').objectStore('memory_nodes');
    const stored = await Promise.all(ids.map(id => txRequest<MemoryNode | undefined>(nodes.get(id))));
    return stored.every((node, index) => node?.charId === threadId && node.content === storyVectorReviewContent(items[index]));
}

export function confirmStoryArchiveReview(entryId: string, draftId: string, revision: number, edited: StoryArchiveReviewItem[],
    embedding?: EmbeddingConfig, remote?: RemoteVectorConfig): Promise<StoryTheaterEntry> {
    return withReviewLock(entryId, { kind: 'archive', label: '保存归档' }, async () => {
        const entry = await freshEntry(entryId);
        const items = edited.map(item => ({ id: item.id, content: item.content.trim(), storyDate: item.storyDate.trim() }));
        const threadId = storyTheaterThreadId(entryId);
        const archived = entry.archives.find(box => box.id === draftId);
        if (archived) {
            if (await matchesArchivedItems(archived, threadId, items)) return entry;
            throw new Error('这份草稿已归档，已存内容与本页不同。本页修改未写入，请重新读取本机记录');
        }
        const draft = requireDraft(entry, draftId, revision);
        if (!items.length || items.some(item => !item.id || !storyEventSections(item.content).length) || new Set(items.map(item => item.id)).size !== items.length) {
            throw new Error('请保留至少一条事件，并填写每一条的正文');
        }
        verifySource(entry, storyRows(await DB.getMessagesByCharId(threadId, true), entryId), draft);
        const now = Date.now();
        const commit = (vectors: VectorEntry[]) => changeEntry(entryId, ['messages', ...(vectors.length ? ['memory_nodes', 'memory_vectors'] : [])], async (fresh, tx) => {
            requireDraft(fresh, draftId, revision);
            const batch = verifySource(fresh, await readHistory(tx, entryId), draft);
            for (const row of batch) {
                tx.objectStore('messages').put({ ...row, metadata: { ...row.metadata, theaterArchived: true, theaterArchiveStrategy: draft.strategy } });
            }
            for (const { node, vector } of vectors) {
                tx.objectStore('memory_nodes').add(withAddedAt(node));
                tx.objectStore('memory_vectors').add({ ...vector, vector: vecForStorage(vector.vector) });
            }
            return { ...fresh, pendingArchiveReview: undefined, archives: [...fresh.archives, {
                id: draft.id, createdAt: now, strategy: draft.strategy,
                fromMessageId: draft.fromMessageId, toMessageId: draft.toMessageId, messageCount: draft.messageCount,
                ...(draft.strategy === 'summary' ? { reviewItems: items, summary: items.map(datedStoryEvent).join('\n\n') }
                    : { reviewedVector: true, memoryNodeIds: vectors.map(({ node }) => node.id) }),
            }] };
        });
        if (draft.strategy === 'summary') return commit([]);
        if (!embedding?.apiKey?.trim() || !embedding.model?.trim() || !embedding.baseUrl?.trim()) throw new Error('请先完成独立向量配置，草稿已保留');
        if (items.some(item => storyVectorReviewContent(item).length > 4000)) throw new Error('单条向量记忆超过 4000 字，请拆成多条后确认');
        const nodes: MemoryNode[] = items.map(item => ({
            id: makeStoryTheaterId(), charId: threadId, content: storyVectorReviewContent(item), room: 'living_room', importance: 6,
            mood: 'neutral', tags: [], origin: 'extraction', embedded: false, createdAt: now, lastAccessedAt: now, accessCount: 0,
        }));
        let saved!: StoryTheaterEntry;
        await vectorizeAndStore(nodes, embedding, remote, { skipDedup: true, commit: async vectors => { saved = await commit(vectors); } });
        notifyStoryVectorsSaved(threadId, nodes);
        return saved;
    });
}
