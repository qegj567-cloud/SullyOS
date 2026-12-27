/**
 * 事件压缩走云端那条路：交出去 → 结果先放进「待处理」 → 落库 → 接着交下一个盒子。
 *
 * 只有日常自动整理碰到的盒子走这里；手动的（重新整合、分步维护、迁移）在本机做，云端正有这个盒子的一份时先等它。
 * 同一角色云端同时只有一份压缩在跑，其余盒子排队，一个落了库再交下一个，与本机逐个压的次序相同。
 *
 * 结果怎么存、没落成库怎么办见 cloudWork.ts；排队的盒子另存一格（cloudGen/pending 的 memory-compress-queue）。
 * 两样都由下一次日常整理开头接着做（pipeline 的 processNewMessages）。
 */

import { readStoredMemoryLightLlm } from '../apiSlots';
import { clearCloudGenPending, readCloudGenPending, writeCloudGenPending } from '../cloudGen/pending';
import { trackMemoryResultUnused } from '../cloudGen/analytics';
import { askCloudGenSlot, getCloudGenJob, getCloudGenJobById, updateCloudGenJob } from '../cloudGen/registry';
import type { CloudGenJobRecord } from '../cloudGen/types';
import { DB } from '../db';
import { EventBoxDB, memoryEditKey, MemoryCommitConflictError, MemoryNodeDB } from './db';
import {
    buildCompressionRequest, buildRecompressionRequest, compressionApiMeta, hasSummaryReasoningLeak,
    loadCompressionSources, maybeCompressEventBoxes, parseCompressionResponse, parseRecompressionResponse,
    recompressionApiMeta, recompressSummary, storeCompression, withEventBoxCompressionLock,
    type CompressionLLMResult,
} from './eventBoxCompression';
import {
    hasPendingResult, isResultOnTheWay, readPendingResult, settleHeldResult, submitMemoryRequest, takeCloudResult, withMemoryWork, type PendingResult, type SettleOutcome,
} from './cloudWork';
import { isStillBusy } from '../requestFailure';
import { readMaintenanceSettings } from './maintenanceMode';
import { getEmbeddingConfig, lockMemoryForTurnRevision, resolveMemoryPalaceLlm, type LightLLMConfig } from './pipeline';
import { enforceSummaryLengthBudget } from './summaryLengthBudget';
import { fnv1a32Hex } from './trace';
import { EVENT_BOX_COMPRESSION_THRESHOLD, EVENT_BOX_SUMMARY_HARD_MAX_CHARS, type EventBox, type MemoryNode } from './types';

const PURPOSE = 'memory-compress' as const;
const QUEUE = 'memory-compress-queue' as const;
const HEADER = '🗜️ [Compression:云端]';

/** 交任务时存进登记表的现场，之后跟着结果搬进「待处理」。原始记忆只存编号和指纹，不存正文。 */
export interface CompressionCloudContext {
    charName: string;
    userName?: string;
    /** 读原料那一刻的盒子（编号清单、盒名、标签、压缩次数），落库时拿来认「盒子被别处整合过没有」 */
    box: EventBox;
    sources: { id: string; key: string }[];
    summary?: {
        id: string; key: string; room: string;
        /** 同一轮的「应用纠正」追加在旧总结末尾的几行，落库时接到新总结后面 */
        corrections?: string;
    };
    /** 有它就是二次压缩：第一次的整合结果，正文太长，正在等精简后的那一版 */
    draft?: CompressionLLMResult;
}

export interface PendingCompression extends PendingResult {
    /** null = 二次压缩没成，用 draft 里的完整正文 */
    content: string | null;
    finishReason?: string;
    /** 结果到达的时间。同时用作这次压缩的时间：盒子的 lastCompressedAt 等于它，就说明已经落过库 */
    resultAt: number;
    context: CompressionCloudContext;
}

interface QueuedBox { boxId: string; charName: string; userName?: string }

const readQueue = (charId: string): QueuedBox[] => readCloudGenPending<QueuedBox[]>(QUEUE, charId) ?? [];
const writeQueue = (charId: string, queue: QueuedBox[]): void => {
    if (queue.length) writeCloudGenPending(QUEUE, charId, queue);
    else clearCloudGenPending(QUEUE, charId);
};
const enqueue = (charId: string, item: QueuedBox): void => {
    const queue = readQueue(charId);
    if (!queue.some(queued => queued.boxId === item.boxId)) writeQueue(charId, [...queue, item]);
    console.log(`${HEADER} ${item.boxId} 排队，等上一份落库后再交`);
};
const dequeue = (charId: string, boxId: string): void => {
    if (readQueue(charId).length) writeQueue(charId, readQueue(charId).filter(item => item.boxId !== boxId));
};
const contextOf = (record: CloudGenJobRecord | null) => record?.context as CompressionCloudContext | undefined;

/**
 * 一条原料有没有变：只看请求里用到的那几项。房间、标签、便利贴标记不进请求，后台自己也会改（客厅晋升卧室、
 * 摘便利贴），而归档只动 archived，用户在这几项上的修改不会被盖掉。
 */
const sourceKeyOf = (node: MemoryNode): string => fnv1a32Hex(JSON.stringify([
    node.charId, node.content, node.importance, node.mood, node.createdAt,
    node.summaryDateRange === undefined ? 0 : node.summaryDateRange,
]));
/** 旧总结会被整份改写，用户能改的几项都要没变；房间另比。 */
const summaryKeyOf = (node: MemoryNode): string => fnv1a32Hex(memoryEditKey({ ...node, room: 'living_room' }));
/** 客厅里的总结会被巩固流程挪走，那不算用户改过；反正房间由这次结果重写。 */
const summaryIntact = (node: MemoryNode | undefined, snap: NonNullable<CompressionCloudContext['summary']>): boolean =>
    !!node && summaryKeyOf(node) === snap.key && (node.room === snap.room || snap.room === 'living_room');

// ─── 提交 ─────────────────────────────────────────────

type BoxRoute = 'cloud' | 'busy' | 'local' | 'skip';

/**
 * 问一次，云端有没有占着（给了盒子只看这个盒子）：在跑、刚落地，或问的途中精简没成、第一次的完整正文放进了
 * 「待处理」。最后一种登记上已经是失败，只看登记会当成没有，把同一个盒子再交一次。
 */
const isCloudTaken = async (charId: string, boxId?: string): Promise<boolean> => {
    const query = { purpose: PURPOSE, charId, ...(boxId ? { subject: boxId } : {}) };
    if (await askCloudGenSlot(query) || isResultOnTheWay(query)) return true;
    const held = readPendingResult<PendingCompression>(PURPOSE, charId);
    return !!held && (!boxId || held.context.box.id === boxId);
};

/** 一个盒子的压缩（含精简那一次）在登记表里算同一件事。 */
const submitBox = ({ boxId, charName, userName }: QueuedBox, llmConfig: LightLLMConfig): Promise<BoxRoute> =>
    withEventBoxCompressionLock(boxId, async () => {
        const snapshotAt = Date.now();
        const box = await EventBoxDB.getById(boxId);
        if (!box || box.liveMemoryIds.length < EVENT_BOX_COMPRESSION_THRESHOLD) return 'skip';
        const { liveNodes, previousSummary } = await loadCompressionSources(box);
        if (liveNodes.length === 0) return 'skip';
        return submitMemoryRequest({
            purpose: PURPOSE,
            subject: boxId,
            char: { id: box.charId, name: charName },
            ...buildCompressionRequest(box, previousSummary?.content ?? null, liveNodes, charName, userName),
            api: llmConfig,
            apiMeta: compressionApiMeta(box.charId, charName),
            snapshotAt,
            context: {
                charName, userName, box,
                sources: liveNodes.map(node => ({ id: node.id, key: sourceKeyOf(node) })),
                ...(previousSummary ? { summary: { id: previousSummary.id, key: summaryKeyOf(previousSummary), room: previousSummary.room } } : {}),
            } satisfies CompressionCloudContext,
        });
    });

/**
 * 日常整理碰到的一个盒子：交云端、排队，或者告诉调用方在本机压（'local'）。
 * jobId 只在这次真的交出去时给，供同一轮后面的「应用纠正」用。
 */
export async function compressBoxInCloud(
    box: EventBox, llmConfig: LightLLMConfig, charName: string, userName?: string,
): Promise<{ route: 'cloud' | 'local' | 'skip'; jobId?: string }> {
    const { charId } = box;
    const item: QueuedBox = { boxId: box.id, charName, userName };
    const queued = () => { enqueue(charId, item); return { route: 'cloud' as const }; };
    // 前面还有排队的、有结果等着落库，或者云端还在跑（刚落地的也要先落库）：排在后面
    if (readQueue(charId).length || hasPendingResult(PURPOSE, charId) || await isCloudTaken(charId)) return queued();
    const route = await submitBox(item, llmConfig);
    if (route === 'busy') return queued();
    return route === 'cloud' ? { route, jobId: getCloudGenJob(charId, PURPOSE)?.jobId } : { route };
}

/**
 * 手动提取、旧记忆迁移顺带碰到的盒子：没有人单独在等它，而且正占着整理锁，云端那份落不了库。云端正有它的一份时
 * 排到后面去，返回 true；没有时由调用方在本机压，只是排着队的一并拿掉。
 */
export async function queueBehindCloud({ id, charId }: EventBox, charName: string, userName?: string): Promise<boolean> {
    dequeue(charId, id);
    const held = readPendingResult<PendingCompression>(PURPOSE, charId);
    if (held?.context.box.id !== id && !await isCloudTaken(charId, id)) return false;
    enqueue(charId, { boxId: id, charName, userName });
    return true;
}

/**
 * 用户等着整合这个盒子：先了结云端那一份，返回调用方读出 `box` 之后它有没有被压好（看盒子本身，别的标签页压好的也算）。
 * 云端在跑的是别的盒子不用等；只是排着队的拿掉，由调用方在本机做。
 */
export async function takeCloudCompression(box: EventBox, options: { signal?: AbortSignal; onWait?: () => void }): Promise<boolean> {
    const { id, charId } = box;
    dequeue(charId, id);
    await takeCloudResult<true>(
        { purpose: PURPOSE, charId, subject: id }, () => resumeCloudCompression(charId),
        { ...options, mine: held => (held as PendingCompression).context.box.id === id },
    );
    const fresh = await EventBoxDB.getById(id);
    return !!fresh && fresh.lastCompressedAt !== box.lastCompressedAt;
}

/**
 * 同一轮里刚交出去的盒子，原料随后又被这一轮的「应用纠正」追加了一行：照样算没变。
 * 本机先压缩、后纠正：被压进总结的那几条不再纠正，纠正旧总结的那行落在新总结末尾。这里照着对齐；
 * 压缩没成时，纠正仍然留在原记忆上。
 */
export function acceptSameRoundCorrections(jobId: string, corrected: { node: MemoryNode; added: string }[]): void {
    const context = contextOf(getCloudGenJobById(jobId));
    if (!context || !corrected.length) return;
    const byId = new Map(corrected.map(item => [item.node.id, item]));
    const { summary } = context;
    const onSummary = summary && byId.get(summary.id);
    // 去掉这一行要与交出去的那份相同：上传那几秒里用户另外改过的不能一起认下
    const onlyCorrected = ({ node, added }: { node: MemoryNode; added: string }, key: string, keyOf: (node: MemoryNode) => string) =>
        keyOf({ ...node, content: node.content.slice(0, -added.length) }) === key;
    updateCloudGenJob(jobId, {
        context: {
            ...context,
            sources: context.sources.map(source => {
                const hit = byId.get(source.id);
                return hit && onlyCorrected(hit, source.key, sourceKeyOf) ? { ...source, key: sourceKeyOf(hit.node) } : source;
            }),
            ...(onSummary && onlyCorrected(onSummary, summary.key, summaryKeyOf) ? { summary: { ...summary, key: summaryKeyOf(onSummary.node), corrections: onSummary.added } } : {}),
        } satisfies CompressionCloudContext,
    });
}

// ─── 落地 ─────────────────────────────────────────────

/** 把回来的那份落库，再接着交排队的盒子。没活干时立即返回。 */
export async function resumeCloudCompression(charId: string): Promise<SettleOutcome> {
    if (!hasPendingResult(PURPOSE, charId) && !readQueue(charId).length) return { done: true };
    // 盒子的读改写不在一个事务里（绑定、合并、压缩各写各的），所以和提取共用角色那把整理锁。
    return withMemoryWork(PURPOSE, charId, lockMemoryForTurnRevision, async () => {
        const outcome = await settleHeldResult<PendingCompression>(PURPOSE, charId, pending => storePending(charId, pending));
        if (outcome.done) await submitNextBox(charId);
        return outcome;
    });
}

const storedLlm = () => resolveMemoryPalaceLlm(readStoredMemoryLightLlm());

/** 正常返回就是处理完了，落了库的返回 true；抛错时留着重试。 */
async function storePending(charId: string, pending: PendingCompression): Promise<true | undefined> {
    const { jobId, context: { box } } = pending;
    const char = await DB.getCharacter(charId);
    if (!char?.memoryPalaceEnabled) {
        clearCloudGenPending(QUEUE, charId);
        console.warn(`${HEADER} 丢弃一份整合结果：${char ? '记忆宫殿已关闭' : '角色已不存在'}（job ${jobId}）`);
        trackMemoryResultUnused(PURPOSE, 'voided');
        return undefined;
    }
    try {
        const result = await readResult(charId, pending);
        if (result === 'resubmitted') return undefined;
        await storeResult(char, pending, result);
        return true;
    } catch (error) {
        // 等结果期间原料被改是正常的并发，盒子原样保留，下次碰到再压
        if (error instanceof MemoryCommitConflictError) {
            console.warn(`${HEADER} ${box.id} 本次作废: ${error.message}（job ${jobId}）`);
            trackMemoryResultUnused(PURPOSE, 'voided');
        } else if (error instanceof UnusableResultError) {
            console.error(`${HEADER} ${box.id} 的整合结果不能用，活节点原样保留: ${error.message}（job ${jobId}）`);
            trackMemoryResultUnused(PURPOSE, 'unusable');
        } else throw error;
        return undefined;
    }
}

/** 模型回了内容但用不上。重试同一份文字没有意义。 */
class UnusableResultError extends Error {}

/** 解析结果；正文太长时与本机一样再精简一次，那次请求照样先试云端。 */
async function readResult(charId: string, { content, finishReason, context }: PendingCompression): Promise<CompressionLLMResult | 'resubmitted'> {
    const { box, charName, draft } = context;
    const response = { choices: [{ message: { content: content ?? '' }, finish_reason: finishReason }] };
    let result = draft;
    let recompress = async (): Promise<string | null> => content === null ? null : parseRecompressionResponse(response);
    if (!result) {
        const parsed = parseCompressionResponse(response, box);
        if (!parsed) throw new UnusableResultError('无法解析');
        if (parsed.content.length > EVENT_BOX_SUMMARY_HARD_MAX_CHARS) {
            const llm = storedLlm();
            const route = await submitMemoryRequest({
                purpose: PURPOSE, subject: box.id, char: { id: charId, name: charName },
                ...buildRecompressionRequest(parsed.content, charName),
                api: llm, apiMeta: recompressionApiMeta(charId, charName),
                context: { ...context, draft: parsed } satisfies CompressionCloudContext,
            });
            if (route === 'cloud') return 'resubmitted';
            // 云端正忙着别的盒子时也在本机精简，不等：那一份要等这份落了库才收得下
            recompress = () => recompressSummary(parsed.content, llm, charName, charId);
        }
        result = parsed;
    }
    const final = { ...result, content: await enforceSummaryLengthBudget(result.content, recompress, EVENT_BOX_SUMMARY_HARD_MAX_CHARS) };
    if (hasSummaryReasoningLeak(final.content)) throw new UnusableResultError('混入字数计算或推理过程');
    return final;
}

async function storeResult(char: object, { jobId, resultAt, context }: PendingCompression, result: CompressionLLMResult): Promise<void> {
    const { box, charName, userName } = context;
    const summaryNode = await withEventBoxCompressionLock(box.id, async () => {
        const fresh = await EventBoxDB.getById(box.id);
        // 上次落完库、还没清掉这份就被打断：只补后面的步骤。
        if (fresh?.summaryNodeId && fresh.lastCompressedAt === resultAt) return MemoryNodeDB.getById(fresh.summaryNodeId);

        const liveNodes = await Promise.all(context.sources.map(({ id }) => MemoryNodeDB.getById(id)));
        const previousSummary = context.summary && await MemoryNodeDB.getById(context.summary.id);
        if (!liveNodes.every((node, i): node is MemoryNode => !!node && sourceKeyOf(node) === context.sources[i].key)) {
            throw new MemoryCommitConflictError('原始记忆已被修改或删除');
        }
        if (context.summary && !summaryIntact(previousSummary, context.summary)) {
            throw new MemoryCommitConflictError('原总结已被修改或删除');
        }
        const embeddingConfig = getEmbeddingConfig((char as { embeddingConfig?: unknown }).embeddingConfig);
        if (!embeddingConfig) throw new Error('未配置向量 API');
        // 盒子还在不在、被别处整合过没有，由落库的事务核对。
        return storeCompression({
            // 等结果期间别的盒子可能并了进来：归档清单取现在的，新总结的日期范围才不会把它们的日子算进去
            box: { ...box, archivedMemoryIds: fresh?.archivedMemoryIds ?? box.archivedMemoryIds },
            liveNodes, previousSummary, embeddingConfig, now: resultAt, summaryId: `mn_${jobId}_s`,
            result: { ...result, content: result.content + (context.summary?.corrections ?? '') },
        });
    });
    if (!summaryNode) return;
    // 门牌沉淀与本机压缩后的那一步相同（那一步排在纠正前面，用的是没带纠正的正文）
    try {
        const { isPlateRoom, updatePlateFromBoxSummary } = await import('./roomPlates');
        if (isPlateRoom(summaryNode.room)) {
            await updatePlateFromBoxSummary(box.charId, summaryNode.room, result.content, storedLlm(), charName, userName, summaryNode.id);
        }
    } catch (error) {
        console.warn(`${HEADER} 门牌增量合并失败（不影响压缩结果）`, error);
    }
}

/** 排队的盒子接着交；交不上云端的在本机压掉。调用方持整理锁。 */
async function submitNextBox(charId: string): Promise<void> {
    for (;;) {
        const [next] = readQueue(charId);
        if (!next || hasPendingResult(PURPOSE, charId)) return;
        // 切到手动分步维护：自动整理都停下，盒子由用户逐个压
        if (readMaintenanceSettings().enabled) return clearCloudGenPending(QUEUE, charId);
        if (await isCloudTaken(charId)) return; // 还在跑、刚落地，或刚存下完整正文：它收尾时会接着往下交
        if (readQueue(charId)[0]?.boxId !== next.boxId) continue; // 问的时候收到了失败，队列可能已经清掉
        const llm = storedLlm();
        const char = await DB.getCharacter(charId);
        const embeddingConfig = getEmbeddingConfig((char as { embeddingConfig?: unknown } | null)?.embeddingConfig);
        if (!char?.memoryPalaceEnabled) return clearCloudGenPending(QUEUE, charId);
        const route = await submitBox(next, llm);
        if (route === 'busy') return;
        if (route === 'local' && embeddingConfig) {
            const { error } = await maybeCompressEventBoxes([next.boxId], llm, embeddingConfig, next.charName, next.userName, { automatic: true, cloud: false });
            if (isStillBusy(error)) return dropQueuedCompression(charId);
        }
        dequeue(charId, next.boxId);
        if (route === 'cloud') return;
    }
}

/** 服务商一直忙：排队的盒子不再接着撞，原样保留，下次碰到再压（与本机逐个压时遇到繁忙相同）。 */
export const dropQueuedCompression = (charId: string): void => clearCloudGenPending(QUEUE, charId);
