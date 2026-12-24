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
import { trackMemoryResultUnused } from '../cloudGen/analytics';
import { DB } from '../db';
import { getVoiceTranscript, isMessageSemanticallyRelevant } from '../messageFormat';
import { persistAutoArchiveResult } from './autoArchive';
import { hasPendingResult, settleHeldResult, submitMemoryRequest, takeCloudResult, withMemoryWork, type PendingResult, type SettleOutcome } from './cloudWork';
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
    type PipelineResult,
} from './pipeline';
import { fnv1a32Hex } from './trace';
import type { MemoryNode } from './types';

const PURPOSE = 'memory-extract' as const;
const HEADER = '🏰 [提取:云端]';

/** 云端那份入库完成（detail：charId / charName / stored）。本机提取的完成提示由调用方按进度文字弹，这条没有调用方在等。 */
export const MEMORY_EXTRACTION_STORED_EVENT = 'memory-palace-extraction-stored';

/** 交任务时存进登记表的现场，落地后跟着正文一起搬进「待处理」。不存消息和记忆的正文。 */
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

export interface PendingExtraction extends PendingResult {
    content: string;
    finishReason?: string;
    /** 结果到达的时间，只用于日志 */
    resultAt: number;
    context: ExtractionCloudContext;
}

/** 云端那份入了库的内容，等在原处的手动提取把它算进自己的结果。 */
export type CloudExtraction = Required<Pick<PipelineResult, 'stored' | 'processedMessages' | 'memories'>>;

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
    return await submitMemoryRequest({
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
    }) !== 'local';
}

// ─── 落地 ─────────────────────────────────────────────

/** 云端提取没成时留痕：与本机自动提取失败一样进「查看报错」，用同一张诊断卡。 */
export function reportCloudExtractionFailure(context: ExtractionCloudContext, error: unknown, gotReply: boolean): void {
    const llm = resolveMemoryPalaceLlm(readStoredMemoryLightLlm());
    console.error(extractionFailureReport(llm, { bodyRead: gotReply }, context.messageIds.length, context.charName, error));
}

/** 把「待处理」的那份入库。没有待处理、已入库、或判定作废都算处理完。 */
export async function settlePendingExtraction(charId: string): Promise<SettleOutcome> {
    if (!hasPendingResult(PURPOSE, charId)) return { done: true };
    return withMemoryWork(PURPOSE, charId, lockMemoryForTurnRevision, () =>
        settleHeldResult<PendingExtraction>(PURPOSE, charId, (pending, written) => storePending(charId, pending, written)));
}

/** 手动提取开始之前先了结云端那一份，返回它入了库的内容。处理不成时抛出原因。 */
export const takeCloudExtraction = (charId: string, options: { signal?: AbortSignal; onWait?: () => void }): Promise<CloudExtraction | undefined> =>
    takeCloudResult<CloudExtraction>({ purpose: PURPOSE, charId }, () => settlePendingExtraction(charId), options);

/** 正常返回就是处理完了，判定作废的没有返回值；抛错时原样留着。调用方持锁。 */
async function storePending(charId: string, { jobId, content, finishReason, resultAt, context }: PendingExtraction, written: () => void): Promise<CloudExtraction | undefined> {
    const discard = (reason: string) => {
        console.warn(`${HEADER} 丢弃一份提取结果：${reason}（job ${jobId}，${new Date(resultAt).toISOString()} 返回）`);
        trackMemoryResultUnused(PURPOSE, 'voided');
        return undefined;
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
    // 整段重读：水位会越过这一整段，期间才有内容的（补上转写的语音）模型没看过，不能一起算处理过。
    const messages = (await DB.getMessagesFromId(charId, context.waterline + 1)).messages
        .filter(m => m.id <= lastId && isMessageSemanticallyRelevant(m));
    if (messagesKeyOf(messages) !== context.messagesKey) return discard('原文有变化');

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
        markExtractionFailed(charId);
        reportCloudExtractionFailure(context, error, true);
        trackMemoryResultUnused(PURPOSE, 'unusable');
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
            trackMemoryResultUnused(PURPOSE, 'unusable');
            return;
        }
    }
    const autoArchive = await advanceAfterStore(charId, memories, lastId);
    // 档案紧跟着水位写：宫殿里有、神经链接里没有的缺口只剩这一步的间隙。
    await persistAutoArchiveResult(charId, { stored, skipped: 0, memories: [], batches: [], autoArchive });
    written(); // 往旧记忆上追加纠正不能做两遍
    console.log(`${HEADER} 入库 ${stored} 条记忆，水位 ${context.waterline} → ${lastId}（job ${jobId}）`);
    if (stored > 0 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(MEMORY_EXTRACTION_STORED_EVENT, { detail: { charId, charName, stored } }));
    }

    const taken: CloudExtraction = {
        stored, processedMessages: messageIds.length,
        memories: memories.map(m => ({ content: m.content, room: m.room, importance: m.importance, mood: m.mood, tags: m.tags })),
    };
    if (memories.length === 0 && extraction.corrections.length === 0) return taken;
    // 旧记忆在等结果期间可能被删：指向它们的关联不要了，否则会建出只有一条的事件盒（纠正那一步自己会跳过）。同批新记忆之间的关联照留。
    const aliveIds = new Set((await loadNodes(context.relatedIds)).map(node => node.id));
    const goneIds = new Set(context.relatedIds.filter(id => !aliveIds.has(id)));
    await applyMemorySideEffects(
        charId, charName, memories,
        extraction.crossTimeLinks.filter(link => !goneIds.has(link.existingMemoryId)), eventBoxHints,
        extraction.corrections,
        embeddingConfig, resolveMemoryPalaceLlm(readStoredMemoryLightLlm()), userName, true,
    );
    return taken;
}
