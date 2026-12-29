import type { CharacterProfile, Message, StoryMemoryReceipt, StoryTheaterEntry } from '../types';
import { throwIfAborted } from './abortSignal';
import { scheduleCharacterSafetySnapshot } from './characterSafetySnapshots';
import { openDB } from './db';
import { getLocalDayRange, parseLocalDateKey } from './localDate';
import { MEMORY_AUTO_ARCHIVE_SYNC_EVENT } from './memoryPalace/autoArchive';
import { bm25Index } from './memoryPalace/bm25Index';
import { MemoryNodeDB, runMemoryTransaction, vecForStorage, withAddedAt } from './memoryPalace/db';
import { extractMemoriesFromBuffer } from './memoryPalace/extraction';
import { notifyMemoryNodesChanged } from './memoryPalace/nodeChanges';
import { buildAutoArchiveFragments, hasRunnableMemoryPalaceLlm, mergePalaceFragmentsIntoMemories, type LightLLMConfig } from './memoryPalace/pipeline';
import type { EmbeddingConfig, MemoryNode, RemoteVectorConfig } from './memoryPalace/types';
import { vectorizeAndStore, type VectorBatchCommit } from './memoryPalace/vectorStore';
import { storyReceipt, withStoryReceipt } from './storySummaryBoxes';
import { normalizeStoryTheater } from './storyTheater';
import { readStorySources, storySourceStores, type StorySource } from './storyTheaterMemoryConversion';
import { SESSION_SPACE_ID } from './userSpaces';

interface ConversionOptions {
    entry: StoryTheaterEntry;
    source: StorySource;
    recipient: CharacterProfile;
    date: string;
    /** A new transfer is a lived memory unless the user marks it as fictional. */
    mode?: 'story' | 'real';
    userName: string;
    identityName: string;
    llm: LightLLMConfig;
    embedding?: EmbeddingConfig;
    remote?: RemoteVectorConfig;
    signal?: AbortSignal;
}

export function storyMemoryDate(date: string): number {
    const parsed = parseLocalDateKey(date);
    if (!parsed) throw new Error('请填写有效的记忆日期');
    parsed.setHours(12);
    return parsed.getTime();
}

function extractionMessages(source: StorySource, charId: string, timestamp: number): Message[] {
    // Split on code points so the normal extractor can batch even a single long archive.
    const points = Array.from(source.summary!.trim());
    const messages: Message[] = [];
    for (let start = 0; start < points.length; start += 240) {
        messages.push({
            id: -messages.length - 1, charId, role: 'system', type: 'text', timestamp,
            content: '【' + source.label + '，第 ' + (messages.length + 1) + ' 段】\n' + points.slice(start, start + 240).join(''),
        });
    }
    return messages;
}

function extractionContext({ entry, recipient, mode = 'real', date, userName, identityName }: ConversionOptions) {
    const identity = entry.mask && entry.mask.type !== 'user'
        ? '资料中玩家扮演的身份是「' + identityName + '」。保留此人的名字与行动，不能当作日常用户「' + userName + '」。'
        : '资料中玩家的身份就是日常用户「' + userName + '」。';
    return [
        '材料是《' + entry.title + '》中选定的一份叙事档案，以其中明确写出的姓名和叙述视角为准，身份不明时保持未定。',
        identity,
        '只提炼「' + recipient.name + '」亲历或明确知晓的事实。其他人物保持原名，区分听说与目睹，保留梦境、推测和未曾发生的假设。不补写未知情节。没有符合条件的事件就返回空数组。',
        mode === 'real'
            ? '本次转入作为真实往事。按角色当时的经历写进日常记忆，直接记下发生了什么，不附作品或演出标签。'
            : '这是剧情经历。保留剧情来源，不得写成现实发生的共同往事。',
        '归属日期由用户指定为 ' + date + '，适用于整份档案，不用故事内的年代覆盖。',
    ].join('\n');
}

async function readConversion(tx: IDBTransaction, options: ConversionOptions) {
    const { entry, source, recipient } = options;
    const saved = await readStorySources(tx, entry, recipient, [source]);
    const originalMask = normalizeStoryTheater(entry).mask!;
    const currentMask = normalizeStoryTheater(saved.entry).mask!;
    if (!!saved.recipient.memoryPalaceEnabled !== !!recipient.memoryPalaceEnabled ||
        currentMask.type !== originalMask.type ||
        (currentMask.type !== 'user' && originalMask.type !== 'user' && currentMask.id !== originalMask.id)) {
        throw new Error('剧情身份或角色记忆设置已变更，请重新确认');
    }
    return { ...saved, receipt: storyReceipt(saved.sources.get(source.id)!, recipient.id, 'memory') };
}

const running = new Set<string>();

/** Stop the later vector batch before it publishes uncommitted nodes to a remote index. */
class CommittedConversion extends Error {
    constructor(readonly entry: StoryTheaterEntry, readonly receipt: StoryMemoryReceipt) {
        super('这份档案已在另一窗口转化');
    }
}

/** Each selected source is committed separately, together with its neural fragments and receipt. */
export async function convertStoryArchiveToMemory(options: ConversionOptions) {
    const { entry, source, recipient, date, mode = 'real', llm, embedding, remote, signal } = options;
    throwIfAborted(signal);
    const timestamp = storyMemoryDate(date);
    const key = JSON.stringify([entry.id, source.id, recipient.id]);
    if (running.has(key)) throw new Error('这份档案正在为此角色转化，请稍候');
    running.add(key);
    try {
        const db = await openDB();
        const before = await readConversion(db.transaction(storySourceStores, 'readonly'), options);
        if (before.receipt) return { entry: before.entry, receipt: before.receipt, alreadyConverted: true };
        if (!hasRunnableMemoryPalaceLlm(llm)) throw new Error('请先配置记忆副 API 或主 API');
        if (recipient.memoryPalaceEnabled && (!embedding?.baseUrl?.trim() || !embedding.model?.trim() || !embedding.apiKey?.trim())) {
            throw new Error('该角色已开启记忆宫殿，请先配置 Embedding API');
        }
        throwIfAborted(signal);
        const { memories } = await extractMemoriesFromBuffer(extractionMessages(source, recipient.id, timestamp),
            recipient.id, recipient.name, { ...llm, signal, requireCompleteExtraction: true }, extractionContext(options), options.userName, [], []);
        throwIfAborted(signal);
        if (!memories.length || memories.some(node => !node.content?.trim())) {
            throw new Error('没有提取出该角色的可用记忆，这份档案未转化，可重新选择或重试');
        }
        const storyPrefix = '【剧情《' + entry.title + '》的经历】';
        const nodes: MemoryNode[] = memories.map(node => ({
            ...node, charId: recipient.id, origin: 'system', createdAt: timestamp, lastAccessedAt: Date.now(),
            pinnedUntil: null, relativeTimeAnchor: undefined,
            content: (mode === 'real' ? '' : storyPrefix) + node.content.trim(),
        }));
        let updated!: StoryTheaterEntry;
        let receipt!: StoryMemoryReceipt;
        let updatedChar: CharacterProfile | undefined;
        const commit: VectorBatchCommit = async entries => {
            const palace = !!recipient.memoryPalaceEnabled;
            // These are newly extracted memories, with a user-selected event date and a separate insertion time.
            for (const item of entries) item.node = withAddedAt(item.node);
            const saved = palace ? entries.map(item => item.node) : nodes;
            const links = buildAutoArchiveFragments(saved, 0, true)?.fragments ?? [];
            const fragments = palace ? links : links.map(({ palaceMemoryId, date, summary }) => ({
                id: palaceMemoryId!, date, summary, mood: mode === 'real' ? 'archive' : 'story',
            }));
            receipt = { date, convertedAt: Date.now(), destination: palace ? 'palace' : 'neural',
                memoryIds: saved.map(node => node.id), skipped: nodes.length - saved.length, ...(mode === 'real' ? { asRealPast: true } : {}) };
            await runMemoryTransaction([...storySourceStores, 'memory_vectors'], async tx => {
                const fresh = await readConversion(tx, options);
                throwIfAborted(signal);
                if (fresh.receipt) throw new CommittedConversion(fresh.entry, fresh.receipt);
                for (const { node, vector } of entries) {
                    tx.objectStore('memory_nodes').add(node);
                    tx.objectStore('memory_vectors').add({ ...vector, vector: vecForStorage(vector.vector) });
                }
                if (fragments.length) {
                    updatedChar = { ...fresh.recipient, memories: mergePalaceFragmentsIntoMemories(fresh.recipient.memories ?? [], fragments) };
                    tx.objectStore('characters').put(updatedChar);
                }
                const archives = fresh.entry.archives.map(batch => batch.id === source.batchId
                    ? withStoryReceipt(batch, source.reviewItemId, recipient.id, 'memory', receipt) : batch);
                updated = { ...fresh.entry, archives, updatedAt: receipt.convertedAt };
                tx.objectStore('story_theaters').put(updated);
            });
            // These are post-commit notifications. A listener failure cannot undo the saved memories.
            try {
                if (palace && saved.length) { bm25Index.onNodesSaved(saved); notifyMemoryNodesChanged(recipient.id); }
                if (updatedChar) scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, updatedChar);
                if (fragments.length && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(MEMORY_AUTO_ARCHIVE_SYNC_EVENT,
                    { detail: { charId: recipient.id, fragments, alreadyPersisted: true } }));
            } catch (error) { console.warn('[虚构剧场] 角色记忆已保存，刷新失败', error); }
        };
        if (recipient.memoryPalaceEnabled) {
            // A creation note or a similar event on a different date must not consume this conversion.
            const existing = await MemoryNodeDB.getByCharId(recipient.id);
            const day = getLocalDayRange(date)!;
            const candidates = existing.filter(node => !node.storyOrigin && node.createdAt >= day.start && node.createdAt < day.end
                && (mode === 'real' ? !node.content.startsWith('【剧情《') : node.content.startsWith(storyPrefix)));
            await vectorizeAndStore(nodes, { ...embedding!, signal }, remote,
                { dedupCandidateIds: new Set(candidates.map(node => node.id)), commit });
        } else {
            await commit([]);
        }
        return { entry: updated, receipt, alreadyConverted: false };
    } catch (error) {
        if (error instanceof CommittedConversion) return { entry: error.entry, receipt: error.receipt, alreadyConverted: true };
        throw error;
    } finally { running.delete(key); }
}
