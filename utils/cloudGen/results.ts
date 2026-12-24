/**
 * 代跑结果落地（utils/amsgResults.ts 按 resultKind 'cloud-gen' 派到这里）。
 *
 * 顺序：认形状 → 按任务编号排队 → 登记表还收不收 → 失败结果直接收尾 → 读附件、拼回 OpenAI 形状 → 交给这个
 * 功能的落地函数 → 登记表、调用记录、埋点一起收尾。返回值是「这条能不能销账」：只有落地真正走完
 * （或确定不用落地）才返回 true；读附件、落地中途抛错返回 false，下次再来。
 */

import { cloudApiCallLogId, settleCloudApiCall } from '../apiCallLog';
import { normalizeAssistantCompletion } from '../assistantThinking';
import { parseCloudGenOutput, parseCloudGenResult, type CloudGenResult, type CloudGenUsage } from '../amsgCloudGenJob';
import type { AmsgResultContext } from '../amsgResults';
import { trackCloudGenOutcome } from './analytics';
import { loadCloudGenLander } from './landers';
import {
  acceptsCloudGenResult,
  closeCloudGenJob,
  cloudGenJobLeftPage,
  getCloudGenJobById,
  isCloudGenJobClosed,
  markCloudGenJobFailed,
  noteClosedCloudGenJob,
  updateCloudGenJob,
  whileLandingCloudGen,
} from './registry';
import type { CloudGenResponse, CloudGenResultInfo } from './types';

const HEADER = '[cloud-gen]';

const settleLog = (jobId: string, ok: boolean, usage?: CloudGenUsage) => settleCloudApiCall({
  id: cloudApiCallLogId(jobId),
  ok,
  ...(usage?.promptTokens !== undefined ? { promptTokens: usage.promptTokens } : {}),
  ...(usage?.completionTokens !== undefined ? { completionTokens: usage.completionTokens } : {}),
  ...(usage?.cacheReadTokens !== undefined ? { cacheReadTokens: usage.cacheReadTokens } : {}),
  ...(usage?.cacheWriteTokens !== undefined ? { cacheWriteTokens: usage.cacheWriteTokens } : {}),
  ...(usage?.backendModel ? { backendModel: usage.backendModel } : {}),
});

/** 附件里的原始结果 → 本机直连时 safeResponseJson 拿到的那种形状。 */
export const toCloudGenResponse = (
  output: { content: string; reasoning: string; finishReason: string | null },
  usage?: CloudGenUsage,
): CloudGenResponse => normalizeAssistantCompletion({
  choices: [{
    message: { role: 'assistant', content: output.content, ...(output.reasoning ? { reasoning_content: output.reasoning } : {}) },
    finish_reason: output.finishReason,
  }],
  ...(usage && (usage.promptTokens !== undefined || usage.completionTokens !== undefined)
    ? { usage: { prompt_tokens: usage.promptTokens, completion_tokens: usage.completionTokens } }
    : {}),
  ...(usage?.backendModel ? { model: usage.backendModel } : {}),
});

export const applyCloudGenResult = async (payload: unknown, context?: AmsgResultContext): Promise<boolean> => {
  const result = parseCloudGenResult(payload);
  if (!result) {
    console.warn(`${HEADER} 结果形状认不出来，丢弃（字段：${payload && typeof payload === 'object' ? Object.keys(payload).join('、') : typeof payload}）`);
    return true;
  }
  // 全局分发队列超时只放行不取消，不能靠它。按任务编号排队之后，后到的看得见前一份已经收过。
  return whileLandingCloudGen(result.jobId, () => land(result, context));
};

const land = async (result: CloudGenResult, context?: AmsgResultContext): Promise<boolean> => {
  const { jobId, purpose } = result;
  const record = getCloudGenJobById(jobId);
  if (!record) {
    if (isCloudGenJobClosed(jobId)) return true; // 落过地、停止、撤回或被取代的
    // 别的设备交的，或本机存储被清过：这里没有落脚点。
    console.warn(`${HEADER} ${purpose} 结果在登记表里查不到（job ${jobId}），丢弃`);
    noteClosedCloudGenJob(result);
    settleLog(jobId, false, result.usage);
    trackCloudGenOutcome(purpose, 'discarded', { discardReason: 'unregistered' });
    return true;
  }
  if (!acceptsCloudGenResult(record)) return true;
  try {
    // 判丢之后才到的：那次已经收过尾、记过失败
    const late = record.status === 'failed';
    const info: CloudGenResultInfo = context?.createdAt ? { createdAt: context.createdAt } : {};
    // 埋点的用时：createdAt 是 Worker 把结果写进结果箱的时刻，紧跟在模型返回之后；推送直达不带它，
    // 这时页面一直开着才拿现在当生成完的时刻，离开过就不知道结果在路上躺了多久。
    const leftPage = cloudGenJobLeftPage(record);
    const finishedAt = context?.createdAt || (!leftPage && !late ? Date.now() : undefined);
    const timing = { leftPage, late, ...(finishedAt ? { elapsedMs: finishedAt - record.submittedAt } : {}) };
    const lander = await loadCloudGenLander(purpose);

    // 失败收尾：云端报失败、附件取不回、落地函数判这份结果不合格，三条路同一个出口。
    const failJob = async (error: { code: string; message: string }): Promise<true> => {
      settleLog(jobId, false, result.usage);
      const failed = markCloudGenJobFailed(jobId, error);
      if (!failed || late) return true;
      trackCloudGenOutcome(purpose, 'failed', { ...timing, error });
      try { await lander.onFailed?.(failed, error); } catch (hookError) {
        console.warn(`${HEADER} ${purpose} 失败收尾出错（不影响销账）`, hookError);
      }
      return true;
    };

    if (!result.ok) {
      console.warn(`${HEADER} ${purpose} 云端生成失败（job ${jobId}）`, result.error);
      return await failJob(result.error);
    }

    const raw = await (await import('../activeMsgClient')).ActiveMsgClient.readAttachment(result.attachment);
    const output = raw === null ? null : parseCloudGenOutput(raw);
    if (!output) {
      // 附件过期、缺失或内容坏了：结果再也取不回来，按失败收尾。读库或网络错误会在上面直接抛出，下次重来。
      const error = { code: 'attachment-missing', message: raw === null ? '云端结果已过期或不存在' : '云端结果内容损坏' };
      console.warn(`${HEADER} ${purpose} 结果附件取不回来（job ${jobId}）`, error.message);
      return await failJob(error);
    }

    // 读附件期间用户可能已经停止了这一份，或问云端时改回了在跑
    const current = getCloudGenJobById(jobId);
    if (!current || !acceptsCloudGenResult(current)) return true;
    const outcome = await lander.land(toCloudGenResponse(output, result.usage), current, info);
    if (typeof outcome === 'object') {
      // 结果到了但不合格（截断、格式不对）：按失败收尾，界面走原来的报错，埋点记失败而不是丢弃。
      console.warn(`${HEADER} ${purpose} 结果没通过校验（job ${jobId}）`, outcome.failed);
      return await failJob(outcome.failed);
    }
    settleLog(jobId, outcome === 'landed', result.usage);
    trackCloudGenOutcome(purpose, outcome, { ...timing, ...(outcome === 'discarded' ? { discardReason: 'stale' as const } : {}) });
    // 后台整理的那几种，落地函数之外的处理可能已经做完、先收走了，这里改不动它
    if (outcome === 'landed') updateCloudGenJob(jobId, { status: 'landed', settledAt: Date.now(), error: undefined, seen: undefined });
    else closeCloudGenJob(jobId);
    return true;
  } catch (error) {
    console.warn(`${HEADER} ${purpose} 结果没落成（账没销，下次再来）`, error);
    updateCloudGenJob(jobId, { saving: undefined }); // 这次没写成，等在原处的又可以停止
    return false;
  }
};
