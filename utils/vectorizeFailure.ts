import { describeGenerationError } from './generationRuns';
import type { PipelineResult } from './memoryPalace/pipeline';

/**
 * 一键存入记忆宫殿没成功时抛出带具体原因的错误。管线自己不抛：整轮出错返回 null，单批出错记在 batches 里。
 * 这些请求的失败不亮「查看报错」，原因只能在弹窗里看到。
 */
export function assertVectorizeSucceeded(result: PipelineResult | null, error?: unknown): asserts result is PipelineResult {
    if (!result) throw error ?? new Error('记忆处理未完成。请检查副 API 与网络后重试。');
    if (result.skipReason === 'lock') throw new Error('该角色已有记忆任务正在运行。请稍后再试。');
    const failed = result.batches.filter(batch => !batch.ok);
    if (!failed.length) return;
    const cause = failed[0].cause ?? (failed[0].error ? new Error(failed[0].error) : undefined);
    const reason = cause && describeGenerationError(cause);
    throw new Error(`第 ${failed.map(batch => batch.index).join('、')} 批处理失败，水位线未移动。${reason ? `${reason.title}。${reason.action}` : '请重试。'}`, { cause });
}
