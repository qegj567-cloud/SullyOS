/**
 * 原处生成（utils/generationRuns.ts 的那一轮）交云端后怎么等：哔哔的刷新和接话、查手机生成 App 数据用。
 *
 * 写库在落地函数里做，页面关着也能做完；这里只交出请求、等登记表给出结论，让这一轮像本机生成那样收尾：
 * 落地返回登记上下文，失败和作废抛错由原处显示，停止时取消云端任务。
 * 页面重开后由 hooks/useCloudGenResume.ts 把还在飞的接回来。见面另有 utils/dateCloudGen.ts，它要先放出回复再收尾。
 */

import { sleep, throwIfAborted } from '../abortSignal';
import type { GenerationTurn } from '../generationRuns';
import { createOutputLimitError, OUTPUT_LIMIT_FIXED_MARKER, OUTPUT_LIMIT_MARKER } from '../outputLimit';
import { trackCloudGenOutcome } from './analytics';
import { cancelCloudGenJob, getCloudGenJobById, isCloudGenJobDone, subscribeCloudGenJobs, updateCloudGenJob } from './registry';
import { trySubmitCloudGeneration } from './submit';
import type { CloudGenJobRecord, CloudGenSubmitInput } from './types';

const HEADER = '[cloud-gen]';

/** 登记上下文里这里要看的一项，由落地函数写。 */
export interface CloudGenRunContext {
  /** 落地函数开始写库了，从这一刻起不能再停。 */
  saving?: true;
}

/**
 * 落地函数写库之前调用：同步占住这份结果。返回 null 表示已经被停止、撤掉或收成失败，不能再写。
 * 等在原处的那一轮随之收起停止键，不会出现「显示已停止、内容却写进去了」。
 */
export const claimCloudGenSave = (record: CloudGenJobRecord): CloudGenJobRecord | null => {
  // 底账已记又标着失败的是等待期间关了 2.0（endCloudGenJobsWithoutWorker）。点名判丢的没记底账，结果晚到仍然收；
  // 底账已记、标着落地的是别的标签页先写完了，照样往下走，由落地函数自己认出来。
  if (isCloudGenJobDone(record.jobId) && getCloudGenJobById(record.jobId)?.status === 'failed') return null;
  return updateCloudGenJob(record.jobId, { context: { ...(record.context as object), saving: true } });
};

/** 停下的那一份还在上传或撤回时，同角色同功能的下一份等它：没撤完就交，会被云端的分组串行挡下、等 cron。 */
const winding = new Map<string, Promise<unknown>>();
const windKey = (charId: string, purpose: string): string => `${charId}#${purpose}`;
/** 这份正在收尾（刚按了停止，任务可能还没建好、登记还是 running），不该当成在跑的接回来。 */
export const isCloudGenWindingDown = (record: Pick<CloudGenJobRecord, 'charId' | 'purpose'>): boolean => winding.has(windKey(record.charId, record.purpose));
/** 最多等这么久：撤回请求没有超时，网络卡住时不能一直挡着下一次。 */
const WIND_DOWN_MAX_MS = 10_000;

const waitForRecord = (jobId: string, gen: GenerationTurn): Promise<CloudGenJobRecord | null> => new Promise((resolve, reject) => {
  const { signal } = gen;
  const check = () => {
    const record = getCloudGenJobById(jobId);
    if (!signal.aborted) {
      if ((record?.context as CloudGenRunContext | null | undefined)?.saving) gen.commit();
      if (record?.status === 'running') return;
    }
    unsubscribe();
    signal.removeEventListener('abort', check);
    if (!signal.aborted) { resolve(record); return; }
    void cancelCloudGenJob(jobId)
      .catch((error) => console.warn(`${HEADER} 停止后撤回云端任务失败`, { jobId, error }))
      .finally(() => reject(new DOMException('已停止生成', 'AbortError')));
  };
  const unsubscribe = subscribeCloudGenJobs(check);
  signal.addEventListener('abort', check);
  check();
});

const settle = async <T>(jobId: string, gen: GenerationTurn): Promise<T> => {
  const record = await waitForRecord(jobId, gen);
  if (!record) throw new Error('等待期间内容已变化，本次结果未采用。请重试。');
  if (record.status === 'failed') {
    updateCloudGenJob(jobId, { seen: true }); // 原因就在原处显示
    const { code, message } = record.error ?? { code: 'unknown', message: '云端生成失败' };
    console.warn(`${HEADER} ${record.purpose} 云端生成失败（job ${jobId}，${code}）`);
    throw message.includes(OUTPUT_LIMIT_MARKER)
      ? createOutputLimitError({ message, fixed: message.includes(OUTPUT_LIMIT_FIXED_MARKER) })
      : new Error(message || '云端生成失败');
  }
  return record.context as T;
};

/** 停止时立刻抛中断，撤回在背后做完；撤完之前记在 winding 里。 */
const stoppable = <T>(key: string, turn: Promise<T>, gen: GenerationTurn): Promise<T> => {
  gen.signal.addEventListener('abort', () => {
    const done = turn.catch(() => { /* 只用来排队；失败由发起这一轮的一方处理 */ });
    winding.set(key, done);
    void done.then(() => { if (winding.get(key) === done) winding.delete(key); });
  }, { once: true });
  return gen.wait(turn);
};

/** 页面重开后接着等一份已经交出去的任务。返回落地后的登记上下文；失败、作废、停止都抛错。 */
export const awaitCloudGenRun = <T>(record: CloudGenJobRecord, gen: GenerationTurn): Promise<T> =>
  stoppable(windKey(record.charId, record.purpose), settle<T>(record.jobId, gen), gen);

/**
 * 试着交云端并等到结论。`local` 是没交上，由调用方照原来的路在本机生成。
 * isSameWork：按登记上下文认出云端在跑的那份就是这件事（另一个标签页刚交的），认出来就接着等它。
 */
export const runCloudGeneration = <T>(input: CloudGenSubmitInput, gen: GenerationTurn, isSameWork?: (context: unknown) => boolean): Promise<{ route: 'local' } | { route: 'cloud'; context: T }> => {
  const { signal } = gen;
  const key = windKey(input.char.id, input.purpose);
  const turn = (async (): Promise<{ route: 'local' } | { route: 'cloud'; context: T }> => {
    const previous = winding.get(key);
    if (previous) await Promise.race([previous, sleep(WIND_DOWN_MAX_MS, signal)]);
    throwIfAborted(signal);
    const outcome = await trySubmitCloudGeneration({ ...input, signal }).catch((error) => {
      throwIfAborted(signal); // 停止不算没交上，不转本机
      console.warn(`${HEADER} ${input.purpose} 交云端出错，改在本机生成`, error);
      return { route: 'local' as const };
    });
    if (outcome.route === 'busy') {
      const running = getCloudGenJobById(outcome.jobId);
      // 这一页刚停下、还没撤完的那份马上就没了，不能等它
      if (running && !isCloudGenWindingDown(running) && isSameWork?.(running.context)) {
        return { route: 'cloud', context: await settle<T>(outcome.jobId, gen) };
      }
      // 云端同角色同功能一次只跑一份。在跑的是另一件事（另一条动态、另一个 App），不是重复，这件在本机做。
      console.warn(`${HEADER} ${input.purpose} 同一角色已有一份在云端生成，这次在本机生成`);
      trackCloudGenOutcome(input.purpose, 'local', 'occupied');
    }
    if (outcome.route !== 'cloud') return { route: 'local' };
    // 上传途中按了停止的，等到这里任务确实建好了才取消得掉
    return { route: 'cloud', context: await settle<T>(outcome.jobId, gen) };
  })();
  return stoppable(key, turn, gen);
};
