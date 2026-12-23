/**
 * 日常记忆提取走云端那条路：交出去 → 结果先放进「待处理」 → 入库。
 *
 * 云端只调模型。请求照本机原样拼好交出去；结果落地时（landers/memoryExtract.ts）只把正文存进
 * 「待处理」（cloudGen/pending，按角色一份），解析、向量化、入库、推水位都在这里做，因为分发队列里
 * 不能等向量请求。没处理成的留在「待处理」，下一次任何路径开始提取前先处理它，模型的钱不用再付一次。
 *
 * 处理中途页面被杀也可以从头再来：记忆 id 由任务编号定，重复入库是覆盖；水位已经推进的，凭这批记忆
 * 已在库里认出来，只补后面的步骤。
 */

import type { Message } from '../../types';
import { readStoredMemoryLightLlm } from '../apiSlots';
import { listCloudGenPendingChars, clearCloudGenPending, readCloudGenPending, writeCloudGenPending } from '../cloudGen/pending';
import { cancelCloudGenJob, getCloudGenJob, listCloudGenJobs } from '../cloudGen/registry';
import type { CloudGenJobRecord, CloudGenResultInfo } from '../cloudGen/types';
import { DB } from '../db';
import { getVoiceTranscript } from '../messageFormat';
import { persistAutoArchiveResult } from './autoArchive';
import { memoryEditKey, MemoryNodeDB } from './db';
import { extractionApiMeta, extractionFailureReport, parseExtractionResponse, type buildExtractionRequest } from './extraction';
import { getReliableMemoryPalaceHighWaterMark } from './highWaterMark';
import {
    advanceAfterStore,
    applyMemorySideEffects,
    clearExtractionBackoff,
    getEmbeddingConfig,
    lockMemoryForTurnRevision,
    markExtractionFailed,
    resolveMemoryPalaceLlm,
    storeExtractedMemories,
    type LightLLMConfig,
} from './pipeline';
import { loadRangeMessageContents } from './rangeMessagePage';
import { fnv1a32Hex } from './trace';
import type { MemoryNode } from './types';

const PURPOSE = 'memory-extract' as const;
const HEADER = '🏰 [提取:云端]';

/** 云端那份入库完成（detail：charId / charName / stored）。本机提取的完成提示由调用方按进度文字弹，这条没有调用方在等。 */
export const MEMORY_EXTRACTION_STORED_EVENT = 'memory-palace-extraction-stored';

/** 交任务时存进登记表的现场。落地后登记随即删掉，所以跟着正文一起搬进「待处理」。不存消息和记忆的正文。 */
export interface ExtractionCloudContext {
    charName: string;
    userName: string;
    /** 读缓冲区时的水位；入库前对不上就说明这批消息已经被别处处理过 */
    waterline: number;
    /** 这份请求覆盖的消息，按顺序。M 编号就是这里的下标 */
    messageIds: number[];
    /** 上面这些消息的内容指纹 */
    messagesKey: string;
    /** O 编号对应的旧记忆 */
    relatedIds: string[];
    /** P 编号对应的便利贴，key 是交任务时的 memoryEditKey 指纹：之后被用户改过的不摘 */
    pinned: { id: string; key: string }[];
    includeEntities: boolean;
    linkDates: boolean;
}

export interface PendingExtraction {
    jobId: string;
    content: string;
    finishReason?: string;
    /** 结果到达的时间，只用于日志 */
    resultAt: number;
    context: ExtractionCloudContext;
    /** 入库失败过几次 */
    failures?: number;
}

/**
 * 入库连着失败这么多次就放弃这份结果。留着的那份文字不会变，被向量接口按内容拒绝的话重试多少次都一样，
 * 而它在的时候这个角色的日常提取一直跳过；放弃之后下一轮重新提取。
 */
const MAX_STORE_FAILURES = 5;

/** 只取用户能改的内容，与水位校准核对原文的口径相同；元数据（已读、识图缓存等）变化不算改过。 */
const messagesKeyOf = (messages: Message[]): string =>
    fnv1a32Hex(JSON.stringify(messages.map(m => [m.id, m.timestamp, m.role, m.type, m.content, m.type === 'voice' ? getVoiceTranscript(m) : ''])));

const pinnedKeyOf = (node: MemoryNode): string => fnv1a32Hex(memoryEditKey(node));

// ─── 提交 ─────────────────────────────────────────────

/** 交一次提取。返回 true = 已在云端跑（刚交的，或原来就有一份），本机这一轮到此为止；false = 照常在本机提取。 */
export async function submitExtractionToCloud({ request, pinnedNodes, charName, userName, llmConfig, waterline, snapshotAt }: {
    request: ReturnType<typeof buildExtractionRequest>;
    /** 与 request.parse.pinnedMemories 同一批、同一顺序 */
    pinnedNodes: MemoryNode[];
    charName: string;
    userName: string;
    llmConfig: LightLLMConfig;
    waterline: number;
    snapshotAt: number;
}): Promise<boolean> {
    const { charId, messages, relatedMemories, includeEntities, linkDates } = request.parse;
    const { trySubmitCloudGeneration } = await import('../cloudGen/submit');
    const outcome = await trySubmitCloudGeneration({
        purpose: PURPOSE,
        char: { id: charId, name: charName },
        messages: request.messages,
        params: request.params,
        api: llmConfig,
        apiMeta: extractionApiMeta(charId, charName),
        snapshotAt,
        context: {
            charName, userName, waterline,
            messageIds: messages.map(m => m.id),
            messagesKey: messagesKeyOf(messages),
            relatedIds: relatedMemories.map(m => m.id),
            pinned: pinnedNodes.map(node => ({ id: node.id, key: pinnedKeyOf(node) })),
            includeEntities, linkDates,
        } satisfies ExtractionCloudContext,
    }).catch(error => {
        console.warn(`${HEADER} 交云端出错，改在本机提取`, error);
        return null;
    });
    if (outcome) return outcome.route !== 'local';
    // 交到一半出错时登记可能已经写下：那份按在飞算，本机不再提取第二遍。
    return getCloudGenJob(charId, PURPOSE)?.status === 'running';
}

// ─── 落地 ─────────────────────────────────────────────

/** 落地函数用：把结果放进「待处理」。写不进去会抛出，结果不销账、下次上线再落。 */
export function stashExtractionResult(content: string, finishReason: string | undefined, record: CloudGenJobRecord, info: CloudGenResultInfo): void {
    writeCloudGenPending(PURPOSE, record.charId, {
        jobId: record.jobId, content, finishReason, resultAt: info.createdAt ?? Date.now(), context: record.context as ExtractionCloudContext,
    } satisfies PendingExtraction);
}

/** 云端提取没成时留痕：与本机自动提取失败一样进「查看报错」，用同一张诊断卡。 */
export function reportCloudExtractionFailure(context: ExtractionCloudContext, error: unknown, gotReply: boolean): void {
    const llm = resolveMemoryPalaceLlm(readStoredMemoryLightLlm());
    console.error(extractionFailureReport(llm, { bodyRead: gotReply }, context.messageIds.length, context.charName, error));
}

/**
 * 把「待处理」的那份入库。返回 false = 还没处理成（锁被占、向量接口不通、读写库出错），那份留着；
 * 没有待处理、已入库、或判定作废都返回 true。
 */
export async function settlePendingExtraction(charId: string): Promise<boolean> {
    if (!readCloudGenPending<PendingExtraction>(PURPOSE, charId)) return true;
    // 处理锁只在本页有效。开着几个标签页时按角色排队，后到的重读一遍，已经入库的就不再跑一遍后续整理。
    return typeof navigator !== 'undefined' && navigator.locks?.request
        ? navigator.locks.request(`sully-memory-extract-cloud:${charId}`, () => settleLocked(charId))
        : settleLocked(charId);
}

async function settleLocked(charId: string): Promise<boolean> {
    const pending = readCloudGenPending<PendingExtraction>(PURPOSE, charId);
    if (!pending) return true;
    const unlock = lockMemoryForTurnRevision(charId);
    if (!unlock) return false;
    try {
        await storePending(charId, pending);
        return true;
    } catch (error) {
        const failures = (pending.failures ?? 0) + 1;
        if (failures >= MAX_STORE_FAILURES) {
            clearCloudGenPending(PURPOSE, charId);
            console.error(`${HEADER} 提取结果连续 ${failures} 次没能入库，已放弃，下一轮重新提取（job ${pending.jobId}）`, error);
            return true;
        }
        writeCloudGenPending(PURPOSE, charId, { ...pending, failures });
        console.warn(`${HEADER} 结果没能入库，留着下次再处理（job ${pending.jobId}，第 ${failures} 次）`, error);
        return false;
    } finally {
        unlock();
    }
}

/** 正常返回时「待处理」已清掉；抛错时原样留着。调用方持锁。 */
async function storePending(charId: string, { jobId, content, finishReason, resultAt, context }: PendingExtraction): Promise<void> {
    const done = () => clearCloudGenPending(PURPOSE, charId);
    const discard = (reason: string) => {
        done();
        console.warn(`${HEADER} 丢弃一份提取结果：${reason}（job ${jobId}，${new Date(resultAt).toISOString()} 返回）`);
    };

    const { charName, userName, messageIds } = context;
    const char = await DB.getCharacter(charId);
    if (!char) return discard('角色已不存在');
    if (!char.memoryPalaceEnabled) return discard('记忆宫殿已关闭');
    const lastId = messageIds[messageIds.length - 1];
    const waterline = await getReliableMemoryPalaceHighWaterMark(charId);
    // 水位正好停在这批末尾，可能是上次推进完水位就被打断，等解析出记忆 id 再认。
    const maybeStored = waterline === lastId;
    if (waterline !== context.waterline && !maybeStored) return discard('处理进度已变化');
    const covered = new Set(messageIds);
    const messages = (await loadRangeMessageContents(charId, messageIds[0], lastId)).filter(m => covered.has(m.id));
    if (messages.length !== messageIds.length || messagesKeyOf(messages) !== context.messagesKey) return discard('原文已被删改');

    const embeddingConfig = getEmbeddingConfig((char as { embeddingConfig?: unknown }).embeddingConfig);
    if (!embeddingConfig) throw new Error('未配置向量 API');

    let extraction;
    try {
        extraction = parseExtractionResponse({ choices: [{ message: { content }, finish_reason: finishReason }] }, {
            messages, charId, fictional: false,
            relatedMemories: context.relatedIds.map(id => ({ id })),
            pinnedMemories: context.pinned,
            includeEntities: context.includeEntities,
            linkDates: context.linkDates,
            memoryId: index => `mn_${jobId}_${index}`,
        });
    } catch (error) {
        done();
        markExtractionFailed(charId);
        reportCloudExtractionFailure(context, error, true);
        return;
    }
    clearExtractionBackoff(charId);
    const { memories, eventBoxHints } = extraction;
    const loadNodes = async (ids: string[]) =>
        (await Promise.all(ids.map(id => MemoryNodeDB.getById(id)))).filter((node): node is MemoryNode => !!node);

    let stored = memories.length;
    if (maybeStored) {
        if (!(await loadNodes(memories.map(m => m.id))).length) return discard('处理进度已变化');
    } else {
        const pinnedKeys = new Map(context.pinned.map(p => [p.id, p.key]));
        const unpinNodes = (await loadNodes(extraction.unpinIds)).filter(node => pinnedKeyOf(node) === pinnedKeys.get(node.id));
        // skipDedup 与本机日常提取相同：水位保证不重复处理，按语义去重会误伤不同时间的相似经历。
        ({ stored } = await storeExtractedMemories({
            charId, memories, unpinNodes, messageCount: messages.length, embeddingConfig, skipDedup: true,
        }));
        // 与本机一致：空数组、只有指令的照样往下推进水位；回了内容却没有一条能用的不推进，隔一段再试。
        if (stored === 0 && !extraction.nothingNew) {
            markExtractionFailed(charId);
            return done();
        }
    }
    const autoArchive = await advanceAfterStore(charId, memories, lastId);
    // 档案紧跟着水位写：宫殿里有、神经链接里没有的缺口只剩这一步的间隙。
    await persistAutoArchiveResult(charId, { stored, skipped: 0, memories: [], batches: [], autoArchive });
    done();
    console.log(`${HEADER} 入库 ${stored} 条记忆，水位 ${context.waterline} → ${lastId}（job ${jobId}）`);
    if (stored > 0 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(MEMORY_EXTRACTION_STORED_EVENT, { detail: { charId, charName, stored } }));
    }

    if (memories.length === 0 && extraction.corrections.length === 0) return;
    // 旧记忆在等结果期间可能被删：指向它们的关联不要了，否则会建出只有一条的事件盒（纠正那一步自己会跳过）。同批新记忆之间的关联照留。
    const aliveIds = new Set((await loadNodes(context.relatedIds)).map(node => node.id));
    const goneIds = new Set(context.relatedIds.filter(id => !aliveIds.has(id)));
    await applyMemorySideEffects(
        charId, charName, memories,
        extraction.crossTimeLinks.filter(link => !goneIds.has(link.existingMemoryId)), eventBoxHints,
        extraction.corrections,
        embeddingConfig, resolveMemoryPalaceLlm(readStoredMemoryLightLlm()), userName,
    );
}

/** 关掉这个角色的记忆宫殿、清空宫殿时：没入库的结果清掉，在飞的撤回。不给 charId 就是全部角色。 */
export function dropCloudExtraction(charId?: string): void {
    for (const id of charId ? [charId] : listCloudGenPendingChars(PURPOSE)) clearCloudGenPending(PURPOSE, id);
    for (const job of listCloudGenJobs()) {
        if (job.purpose === PURPOSE && (!charId || job.charId === charId)) void cancelCloudGenJob(job.jobId);
    }
}

