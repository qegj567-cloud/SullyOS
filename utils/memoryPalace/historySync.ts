import type { EmbeddingConfig } from './types';
import { DB } from '../db';
import { CLOUD_WAIT_LABEL } from './cloudWork';
import { processNewMessagesWithAutoArchive } from './autoArchive';
import { getMemoryPalaceHighWaterMark, getMemoryPalaceUnprocessedBufferCount, type LightLLMConfig, type PipelineResult } from './pipeline';

const MAX_ROUNDS = 50;
/** 与 processNewMessages 的强制模式同口径：不足 10 条不再单独提取 */
const MIN_REMAINING = 10;

export interface HistorySyncResult {
    /**
     * done 全部同步完；insufficient 一轮都没跑、对话还不够多；busy 该角色有别的记忆任务在跑；
     * cancelled 用户停止；stopped 角色已删除或全自动记忆已关闭；failed 某一轮没成功，原因见 reason
     */
    status: 'done' | 'insufficient' | 'busy' | 'cancelled' | 'stopped' | 'failed';
    /** 已成功同步的消息条数。停在半路时，前面几轮的结果已经写好 */
    processed: number;
    reason?: string;
    /** 失败时的原始错误，界面用它换成原因说明 */
    cause?: unknown;
}

/**
 * 开启全自动记忆时把历史消息分轮提取完。
 * 每轮提取成功就当场把日度档案并进角色最新的记忆，与宫殿水位线同步推进：
 * 中途失败、刷新都不会出现「宫殿里有、神经链接里没有」，也不会盖掉期间的其他改动。
 */
export async function syncHistoryToMemory(
    { charId, charName, embedding, llm, userName, onRound, signal }: {
        charId: string;
        charName: string;
        embedding: EmbeddingConfig;
        llm: LightLLMConfig;
        userName: string;
        /** waiting：这一轮正在等云端那份自动提取的结果 */
        onRound?: (round: number, remaining: number, waiting: boolean) => void;
        signal?: AbortSignal;
    },
): Promise<HistorySyncResult> {
    let processed = 0;
    for (let round = 1; round <= MAX_ROUNDS; round++) {
        if (signal?.aborted) return { status: 'cancelled', processed };
        // 用 pipeline 的真实缓冲区口径（排除该角色档位的热区），否则热区会被当成未同步反复重试
        const remaining = await getMemoryPalaceUnprocessedBufferCount(charId);
        if (remaining < MIN_REMAINING) break;
        if (!(await DB.getCharacter(charId))?.autoArchiveEnabled) return { status: 'stopped', processed };
        const report = (waiting: boolean) => onRound?.(round, remaining, waiting);
        report(false);

        const before = getMemoryPalaceHighWaterMark(charId);
        let result: PipelineResult | null;
        let thrown: unknown;
        try {
            result = await processNewMessagesWithAutoArchive([], charId, charName, embedding, llm, userName, true, stage => report(stage === CLOUD_WAIT_LABEL), { signal, onError: error => { thrown = error; } });
        } catch (error) {
            if (signal?.aborted) return { status: 'cancelled', processed };
            throw error;
        }
        if (result?.skipReason === 'lock') return { status: 'busy', processed };
        if (result?.skipReason) return { status: processed ? 'done' : 'insufficient', processed };
        // 先用了云端那份的，水位线已经被它推进过，要看其余的有没有做成
        const cloud = result?.cloudPart;
        if (cloud ? cloud.restFailed : getMemoryPalaceHighWaterMark(charId) <= before) {
            processed += cloud?.processedMessages ?? 0;
            const failed = result?.batches.find(batch => !batch.ok);
            const reason = failed?.error
                || (result?.batches.length ? '这段对话未提取到可保存的记忆。继续聊天后会自动再次整理。' : '记忆向量化或保存未完成。请检查 Embedding API。');
            return { status: 'failed', processed, reason, cause: failed?.cause ?? thrown ?? reason };
        }
        processed += result?.processedMessages || 0;
    }
    return { status: 'done', processed };
}
