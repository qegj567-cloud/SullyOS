/**
 * 事件压缩走云端那条路：交出去 → 结果先放进「待处理」 → 落库 → 接着交下一个盒子。
 *
 * 只有日常自动整理碰到的盒子走这里；手动的（重新整合、分步维护、迁移）等着当场看结果，留在本机。
 * 同一角色云端同时只有一份压缩在跑，其余盒子排队，一个落了库再交下一个，与本机逐个压的次序相同。
 *
 * 「待处理」（cloudGen/pending，按角色一份）里放两样：排队的盒子，和已经回来、还没落库的那份结果。
 * 落库要等向量请求，分发队列里等不起，所以落地函数只存结果；没处理成的留着，下一次日常整理开头再来
 * （pipeline 的 processNewMessages），模型的钱不用再付一次。
 */

import { readStoredMemoryLightLlm } from '../apiSlots';
import { clearCloudGenPending, readCloudGenPending, writeCloudGenPending } from '../cloudGen/pending';
import {
    cancelCloudGenJob, getCloudGenJob, getCloudGenJobById, isCloudGenJobDone, isCloudGenPendingSettled,
    markCloudGenPendingSettled, releaseCloudGenSlot, removeCloudGenJob, updateCloudGenJob,
} from '../cloudGen/registry';
import type { CloudGenJobRecord, CloudGenResultInfo } from '../cloudGen/types';
import { DB } from '../db';
import { EventBoxDB, memoryEditKey, MemoryCommitConflictError, MemoryNodeDB } from './db';
import {
    buildCompressionRequest, buildRecompressionRequest, compressionApiMeta, hasSummaryReasoningLeak,
    loadCompressionSources, maybeCompressEventBoxes, parseCompressionResponse, parseRecompressionResponse,
    recompressionApiMeta, recompressSummary, storeCompression, withEventBoxCompressionLock,
    type CompressionLLMResult,
} from './eventBoxCompression';
import { submitMemoryRequest } from './cloudWork';
import { isStillBusy } from '../requestFailure';
import { readMaintenanceSettings } from './maintenanceMode';
import { getEmbeddingConfig, lockMemoryForTurnRevision, resolveMemoryPalaceLlm, type LightLLMConfig } from './pipeline';
import { enforceSummaryLengthBudget } from './summaryLengthBudget';
import { fnv1a32Hex } from './trace';
import { EVENT_BOX_COMPRESSION_THRESHOLD, EVENT_BOX_SUMMARY_HARD_MAX_CHARS, type EventBox, type MemoryNode } from './types';

const PURPOSE = 'memory-compress' as const;
const HEADER = '🗜️ [Compression:云端]';
/** 落库连着失败这么多次就放弃这份结果，盒子原样保留。理由同 extractionCloud 的同名常量。 */
const MAX_STORE_FAILURES = 5;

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

export interface PendingCompression {
    jobId: string;
    /** null = 二次压缩没成，用 draft 里的完整正文 */
    content: string | null;
    finishReason?: string;
    /** 结果到达的时间。同时用作这次压缩的时间：盒子的 lastCompressedAt 等于它，就说明已经落过库 */
    resultAt: number;
    context: CompressionCloudContext;
    failures?: number;
}

interface QueuedBox { boxId: string; charName: string; userName?: string }
interface CompressionState { queue: QueuedBox[]; result?: PendingCompression }

const readState = (charId: string): CompressionState => readCloudGenPending<CompressionState>(PURPOSE, charId) ?? { queue: [] };
const writeState = (charId: string, state: CompressionState): void => {
    if (state.queue.length || state.result) writeCloudGenPending(PURPOSE, charId, state);
    else clearCloudGenPending(PURPOSE, charId);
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

const submitBox = ({ boxId, charName, userName }: QueuedBox, llmConfig: LightLLMConfig): Promise<BoxRoute> =>
    withEventBoxCompressionLock(boxId, async () => {
        const snapshotAt = Date.now();
        const box = await EventBoxDB.getById(boxId);
        if (!box || box.liveMemoryIds.length < EVENT_BOX_COMPRESSION_THRESHOLD) return 'skip';
        const { liveNodes, previousSummary } = await loadCompressionSources(box);
        if (liveNodes.length === 0) return 'skip';
        return submitMemoryRequest({
            purpose: PURPOSE,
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
    const enqueue = () => {
        const state = readState(charId);
        if (!state.queue.some(queued => queued.boxId === box.id)) writeState(charId, { ...state, queue: [...state.queue, item] });
        console.log(`${HEADER} ${box.id} 排队，等上一份落库后再交`);
        return { route: 'cloud' as const };
    };
    const state = readState(charId);
    if (state.result || state.queue.length || getCloudGenJob(charId, PURPOSE)?.status === 'running') return enqueue();
    const route = await submitBox(item, llmConfig);
    if (route === 'busy') return enqueue();
    return route === 'cloud' ? { route, jobId: getCloudGenJob(charId, PURPOSE)?.jobId } : { route };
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

/** 落地函数用：把结果放进「待处理」。写不进去会抛出，结果不销账、下次上线再落。 */
export function stashCompressionResult(
    content: string | null, finishReason: string | undefined, record: CloudGenJobRecord, info?: CloudGenResultInfo,
): void {
    writeState(record.charId, {
        ...readState(record.charId),
        result: {
            jobId: record.jobId, content, finishReason, resultAt: info?.createdAt ?? Date.now(),
            context: record.context as CompressionCloudContext,
        },
    });
}

/** 把回来的那份落库，再接着交排队的盒子。没活干时立即返回。 */
export async function resumeCloudCompression(charId: string): Promise<void> {
    const state = readState(charId);
    if (!state.result && !state.queue.length) return;
    const run = async () => {
        // 盒子的读改写不在一个事务里（绑定、合并、压缩各写各的），所以和提取共用角色那把整理锁。
        const unlock = lockMemoryForTurnRevision(charId);
        if (!unlock) return;
        try {
            let { result } = readState(charId);
            if (result && isCloudGenPendingSettled(result.jobId)) {
                writeState(charId, { queue: readState(charId).queue });
                result = undefined;
            }
            if (result) {
                // 结果已经在手上：登记不再挡着下一份（分发那边收尾时也会删，这里可能先跑到）
                removeCloudGenJob(result.jobId);
                if (!await settleResult(charId, result)) return;
            }
            await submitNextBox(charId);
        } finally {
            unlock();
        }
    };
    // 整理锁只在本页有效；开着几个标签页时按角色排队，后到的重读一遍。
    await (typeof navigator !== 'undefined' && navigator.locks?.request
        ? navigator.locks.request(`sully-memory-compress-cloud:${charId}`, run)
        : run());
}

const storedLlm = () => resolveMemoryPalaceLlm(readStoredMemoryLightLlm());

/** 返回 false = 这份还没处理完，留着。 */
async function settleResult(charId: string, pending: PendingCompression): Promise<boolean> {
    const { box, charName } = pending.context;
    // 二次压缩的结果可能在这里收尾之前就到了：只认自己这一份，不碰换上来的那份
    const isMine = () => readState(charId).result?.jobId === pending.jobId;
    const done = () => {
        if (isMine()) writeState(charId, { queue: readState(charId).queue });
        markCloudGenPendingSettled(pending.jobId);
        return true;
    };
    const char = await DB.getCharacter(charId);
    if (!char?.memoryPalaceEnabled) {
        clearCloudGenPending(PURPOSE, charId);
        console.warn(`${HEADER} 丢弃一份整合结果：${char ? '记忆宫殿已关闭' : '角色已不存在'}（job ${pending.jobId}）`);
        return true;
    }
    try {
        const result = await readResult(charId, pending);
        if (result === 'waiting') return false;
        if (result === 'resubmitted') return done();
        await storeResult(char, pending, result);
        return done();
    } catch (error) {
        if (error instanceof MemoryCommitConflictError) {
            // 等结果期间原料被改是正常的并发，盒子原样保留，下次碰到再压
            console.warn(`${HEADER} ${box.id} 本次作废: ${error.message}（job ${pending.jobId}）`);
            return done();
        }
        if (error instanceof UnusableResultError) {
            console.error(`${HEADER} ${box.id}「${box.name}」${charName} 的整合结果不能用，活节点原样保留: ${error.message}`);
            return done();
        }
        const failures = (pending.failures ?? 0) + 1;
        if (failures >= MAX_STORE_FAILURES) {
            console.error(`${HEADER} ${box.id} 的整合结果连续 ${failures} 次没能落库，已放弃（job ${pending.jobId}）`, error);
            return done();
        }
        if (isMine()) writeState(charId, { ...readState(charId), result: { ...pending, failures } });
        console.warn(`${HEADER} ${box.id} 的整合结果没能落库，留着下次再处理（第 ${failures} 次）`, error);
        return false;
    }
}

/** 模型回了内容但用不上。重试同一份文字没有意义。 */
class UnusableResultError extends Error {}

/** 解析结果；正文太长时与本机一样再精简一次，那次请求照样先试云端。 */
async function readResult(charId: string, { content, finishReason, context }: PendingCompression): Promise<CompressionLLMResult | 'waiting' | 'resubmitted'> {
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
                purpose: PURPOSE, char: { id: charId, name: charName },
                ...buildRecompressionRequest(parsed.content, charName),
                api: llm, apiMeta: recompressionApiMeta(charId, charName),
                context: { ...context, draft: parsed } satisfies CompressionCloudContext,
            });
            if (route === 'cloud') return 'resubmitted';
            if (route === 'busy') return 'waiting';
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
        const { queue: [next], result } = readState(charId);
        if (!next || result) return;
        // 切到手动分步维护：自动整理都停下，盒子由用户逐个压
        if (readMaintenanceSettings().enabled) return clearCloudGenPending(PURPOSE, charId);
        // 早该回来的那份先点名，没有下文就撤掉，不让它一直挡着
        const stuck = getCloudGenJob(charId, PURPOSE);
        if (!await releaseCloudGenSlot(charId, PURPOSE)) return;
        if (readState(charId).result) return; // 点名时刚落地，它自己会接着往下走
        if (readState(charId).queue[0]?.boxId !== next.boxId) continue; // 点名时收到了失败，队列可能已经清掉
        // 撤掉的登记随之消失；点名时才收到失败结果的，登记还在、标着 failed，那种不重来，与平常的失败相同
        if (stuck?.status === 'running' && isCloudGenJobDone(stuck.jobId) && !getCloudGenJobById(stuck.jobId)) {
            const lost = contextOf(stuck)!;
            // 撤掉的是二次压缩：第一次的完整正文已经付过钱，拿它落库。否则那个盒子重新排队
            if (lost.draft) stashCompressionResult(null, undefined, stuck);
            else writeState(charId, { queue: [...readState(charId).queue, { boxId: lost.box.id, charName: lost.charName, userName: lost.userName }] });
            if (lost.draft && !await settleResult(charId, readState(charId).result!)) return;
            continue;
        }
        const llm = storedLlm();
        const char = await DB.getCharacter(charId);
        const embeddingConfig = getEmbeddingConfig((char as { embeddingConfig?: unknown } | null)?.embeddingConfig);
        if (!char?.memoryPalaceEnabled) return clearCloudGenPending(PURPOSE, charId);
        const route = await submitBox(next, llm);
        if (route === 'busy') return;
        if (route === 'local' && embeddingConfig) {
            const { error } = await maybeCompressEventBoxes([next.boxId], llm, embeddingConfig, next.charName, next.userName, { automatic: true, cloud: false });
            if (isStillBusy(error)) return dropQueuedCompression(charId);
        }
        const state = readState(charId);
        writeState(charId, { ...state, queue: state.queue.filter(item => item.boxId !== next.boxId) });
        if (route === 'cloud') return;
    }
}

/** 服务商一直忙：排队的盒子不再接着撞，原样保留，下次碰到再压（与本机逐个压时遇到繁忙相同）。 */
export function dropQueuedCompression(charId: string): void {
    const { result } = readState(charId);
    writeState(charId, { queue: [], result });
}

// ─── 撤回 ─────────────────────────────────────────────

/** 这个盒子要在本机当场整合（手动）：云端那份撤掉，晚到的结果由已落地底账挡住。 */
export function cancelCloudCompression({ id, charId }: EventBox): void {
    const job = getCloudGenJob(charId, PURPOSE);
    if (job?.status === 'running' && contextOf(job)?.box.id === id) void cancelCloudGenJob(job.jobId);
    const state = readState(charId);
    const mine = state.result?.context.box.id === id;
    if (mine || state.queue.some(item => item.boxId === id)) {
        writeState(charId, { queue: state.queue.filter(item => item.boxId !== id), ...(mine ? {} : { result: state.result }) });
    }
}
