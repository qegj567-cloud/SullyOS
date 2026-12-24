/**
 * 原处生成（utils/generationRuns.ts 的那一轮）交云端后怎么等：见面、哔哔的刷新和接话、查手机生成 App 数据用。
 *
 * 写库在落地函数里做，页面关着也能做完；这里只交出请求、等登记表给出结论，让这一轮像本机生成那样收尾：
 * 落地返回登记上下文，失败和作废抛错由原处显示，停止时取消云端任务。
 * 页面重开后由 hooks/useCloudGenResume.ts 把还在飞的接回来。
 */

import { throwIfAborted } from '../abortSignal';
import { dismissGeneration, type GenerationTurn } from '../generationRuns';
import { createOutputLimitError, OUTPUT_LIMIT_FIXED_MARKER, OUTPUT_LIMIT_MARKER } from '../outputLimit';
import {
  acceptsCloudGenResult, askCloudGenSlot, cancelCloudGenJob, getCloudGenJobById, markCloudGenJobAwaited, subscribeCloudGenJobs, updateCloudGenJob,
  type CloudGenSlotQuery,
} from './registry';
import { trySubmitCloudGeneration } from './submit';
import type { CloudGenJobRecord, CloudGenSubmitInput } from './types';

const HEADER = '[cloud-gen]';

const stopped = () => new DOMException('已停止生成', 'AbortError');

/** 等到登记记录有结论；已经收走（作废、被取代、在别处停止）的返回 null。signal 中断时取消云端任务、立刻抛中断。 */
export const waitForCloudGenJob = (
  jobId: string, signal?: AbortSignal, onSaving?: () => void,
): Promise<CloudGenJobRecord | null> => new Promise((resolve, reject) => {
  const release = markCloudGenJobAwaited(jobId);
  const done = () => { release(); unsubscribe(); signal?.removeEventListener('abort', check); };
  const check = () => {
    if (signal?.aborted) {
      done();
      void cancelCloudGenJob(jobId);
      reject(stopped());
      return;
    }
    const record = getCloudGenJobById(jobId);
    if (record?.saving) onSaving?.();
    if (record?.status === 'running') return;
    done();
    resolve(record);
  };
  const unsubscribe = subscribeCloudGenJobs(check);
  signal?.addEventListener('abort', check);
  check();
});

/** 云端失败的原因 → 原处显示的错误。 */
export const cloudGenFailure = ({ error }: CloudGenJobRecord): Error => {
  const message = error?.message || '云端生成失败';
  return message.includes(OUTPUT_LIMIT_MARKER)
    ? createOutputLimitError({ message, fixed: message.includes(OUTPUT_LIMIT_FIXED_MARKER) })
    : new Error(message);
};

/** 判丢之后结果晚到、已经落地的，原处的失败提示随之撤掉。 */
const retractFailureOnceLanded = (jobId: string, key: string): void => {
  const unsubscribe = subscribeCloudGenJobs(() => {
    const record = getCloudGenJobById(jobId);
    if (record && acceptsCloudGenResult(record)) return;
    unsubscribe();
    if (record?.status === 'landed') dismissGeneration(key);
  });
};

/** 等一份已经交出去的任务，落地返回登记记录，失败抛错。作废的返回 null。已经有结论的立刻给出。 */
export const awaitCloudGenJob = async (jobId: string, gen: GenerationTurn): Promise<CloudGenJobRecord | null> => {
  const record = await waitForCloudGenJob(jobId, gen.signal, () => gen.commit());
  if (record?.status !== 'failed') return record;
  updateCloudGenJob(jobId, { seen: true }); // 原因就在原处显示
  if (gen.key && acceptsCloudGenResult(record)) retractFailureOnceLanded(jobId, gen.key);
  console.warn(`${HEADER} ${record.purpose} 云端生成失败（job ${jobId}，${record.error?.code}）`);
  throw cloudGenFailure(record);
};

/** 同上，返回落地后的登记上下文；作废也抛错。页面重开后接回来的也走这里。 */
export const awaitCloudGenRun = async <T>(jobId: string, gen: GenerationTurn): Promise<T> => {
  const record = await awaitCloudGenJob(jobId, gen);
  if (!record) throw new Error('等待期间内容已变化，本次结果未采用。请重试。');
  return record.context as T;
};

/**
 * 发起之前要先占东西、抽角色、做召回的，先调它：同一件事的上一份好了就用、在跑就接着等，返回它的登记上下文。
 * null = 没有可用的，照常发起。上一份失败、作废也算没有。
 */
export const reuseCloudGeneration = async <T>(query: CloudGenSlotQuery, gen: GenerationTurn): Promise<T | null> => {
  const previous = await gen.wait(askCloudGenSlot(query, { signal: gen.signal, onSaving: () => gen.commit() }));
  return previous ? awaitCloudGenRun<T>(previous.jobId, gen) : null;
};

/**
 * 试着交云端并等到结论。`local` 是没交上，由调用方照原来的路在本机生成。
 * 同一件事的上一份好了、或还在跑（含另一个标签页刚交的），由提交口认出来，等的就是那一份。
 */
export const runCloudGeneration = async <T>(input: CloudGenSubmitInput, gen: GenerationTurn): Promise<{ route: 'local' } | { route: 'cloud'; context: T }> => {
  const jobId = await submitCloudGeneration(input, gen);
  return jobId ? { route: 'cloud', context: await awaitCloudGenRun<T>(jobId, gen) } : { route: 'local' };
};

/** 交出去，返回要等的任务编号；没交上返回 null。停止时抛中断。 */
export const submitCloudGeneration = async (input: CloudGenSubmitInput, gen: GenerationTurn): Promise<string | null> => {
  const outcome = await gen.wait(trySubmitCloudGeneration({ ...input, signal: gen.signal, onSaving: () => gen.commit() }).catch((error) => {
    throwIfAborted(gen.signal); // 停止不算没交上，不转本机
    console.warn(`${HEADER} ${input.purpose} 交云端出错，改在本机生成`, error);
    return { route: 'local' as const };
  }));
  return outcome.route === 'local' ? null : outcome.jobId;
};
