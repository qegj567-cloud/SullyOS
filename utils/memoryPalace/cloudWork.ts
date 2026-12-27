/**
 * 记忆整理四个环节（提取、事件盒压缩、认知消化、门牌整理）上云共用的部分：交任务、把回来的结果存下再处理、
 * 手动整理等云端那一份、整体撤回。各环节只管自己的业务。
 *
 * 提取、压缩、消化的结果先存后处理：处理要等向量请求，收结果的队列里等不起。落地函数把正文放进「待处理」
 * （cloudGen/pending，按用途和角色各一份）就返回，没处理成的留着，下一次整理开始前先处理它，模型的钱不用再付一次。
 */

import { sleep, throwIfAborted } from '../abortSignal';
import { clearCloudGenPending, listCloudGenPendingChars, readCloudGenPending, writeCloudGenPending, type PendingSlot } from '../cloudGen/pending';
import { trackMemoryResultUnused } from '../cloudGen/analytics';
import {
    askCloudGenSlot, cancelCloudGenJob, closeCloudGenJob, getCloudGenJob, isCloudGenJobClosed, isCloudGenJobRevoked,
    listCloudGenJobs, noteClosedCloudGenJob, updateCloudGenJob, type CloudGenSlotQuery,
} from '../cloudGen/registry';
import type { CloudGenJobRecord, CloudGenPurpose, CloudGenSubmitInput } from '../cloudGen/types';
import { flushLocalDocuments } from '../localDocuments';
import { withReasoningEffort } from '../reasoningEffort';
import { runExclusive } from '../webLock';
import type { LightLLMConfig } from './pipeline';

const HEADER = '🏰 [记忆:云端]';
const MEMORY_PURPOSES: readonly CloudGenPurpose[] = ['memory-extract', 'memory-compress', 'memory-digest', 'memory-plate'];

// ─── 交任务 ───────────────────────────────────────────

/**
 * 'cloud' 已交出；'local' 没交上，照常在本机跑；'busy' 这一次先不做：这个角色这一环已有一份在跑（同一件事或别的），
 * 或者上一份刚刚落地、结果还没处理。
 * 四个环节都从这里交，推理强度在这里统一加进 params，与本机请求用同一个函数。
 */
export async function submitMemoryRequest(input: CloudGenSubmitInput & { api: LightLLMConfig }): Promise<'cloud' | 'busy' | 'local'> {
    try {
        const { trySubmitCloudGeneration } = await import('../cloudGen/submit');
        const { model: _model, ...params } = withReasoningEffort({ ...input.params, model: input.api.model }, input.api);
        const outcome = await trySubmitCloudGeneration({ ...input, params });
        return outcome.route === 'landed' || (outcome.route === 'local' && outcome.reason === 'occupied') ? 'busy' : outcome.route;
    } catch (error) {
        console.warn(`${HEADER} ${input.purpose} 交云端出错`, error);
        // 交到一半出错时登记可能已经写下：那份按在飞算，本机不再跑第二遍。
        const job = getCloudGenJob(input.char.id, input.purpose);
        if (job?.status !== 'running') return 'local';
        return job.subject === input.subject ? 'cloud' : 'busy';
    }
}

// ─── 存下结果，再处理 ─────────────────────────────────

/** 「待处理」里的一份。各环节再加自己的字段。 */
export interface PendingResult {
    jobId: string;
    /** 处理失败过几次 */
    failures?: number;
}

/**
 * 读「待处理」只走这里。形状不对的当场清掉：canary 上一版的压缩把排队的盒子也存在同一格（`{ queue, result }`），
 * 照着往下处理会一直出错。那些盒子的内容都还在库里，下次碰到再整理。
 */
export const readPendingResult = <P extends PendingResult>(purpose: CloudGenPurpose, charId: string): P | null => {
    const pending = readCloudGenPending<P>(purpose, charId);
    if (!pending || typeof pending.jobId === 'string') return pending;
    console.warn(`${HEADER} ${purpose} 的「待处理」认不出来，清掉`);
    clearCloudGenPending(purpose, charId);
    return null;
};

/** 有没有等着处理的结果。 */
export const hasPendingResult = (purpose: CloudGenPurpose, charId: string): boolean => readPendingResult(purpose, charId) !== null;

/** 登记是各标签页同步可见的，正文在本机文档库里，要等广播才到得了别的页。落地之后这么久还没到，就当它不会来了。 */
const BODY_HANDOVER_MS = 5_000;

/**
 * 别的标签页刚收下一份，正文还没同步到这一页：不能当成没有，否则就是在本机把付过费的再做一遍。
 * 自动整理遇到就让路，手动的等它到。
 */
export const isResultOnTheWay = ({ purpose, charId, subject }: CloudGenSlotQuery & { charId: string }): boolean =>
    !hasPendingResult(purpose, charId) && listCloudGenJobs().some(job => job.status === 'landed' && job.purpose === purpose && job.charId === charId
        && (subject === undefined || job.subject === subject) && Date.now() - (job.settledAt ?? 0) < BODY_HANDOVER_MS);

/** done 为 false 是这份还没处理完、留着：有 error 是处理出错，没有就是别的整理正占着。 */
export type SettleOutcome = { done: true } | { done: false; error?: unknown };
const DONE: SettleOutcome = { done: true };

/**
 * 处理连着失败这么多次就放弃这份结果。留着的那份文字不会变，被向量接口按内容拒绝的话重试多少次都一样，
 * 而它在的时候这个角色的这一环一直让路；放弃之后由下一次整理重新来过。
 */
const MAX_FAILURES = 5;

/** 已经处理完的那份（别的标签页做的，本页缓存里还留着）：处理完时登记收成 closed。 */
const isAlreadySettled = ({ jobId }: PendingResult): boolean => isCloudGenJobClosed(jobId);

/** 放进「待处理」。写不进去、或上一份还没处理完时抛错：结果不销账，下次再落，不能盖掉已经付过费的那份。 */
export function stashMemoryResult<P extends PendingResult>(purpose: CloudGenPurpose, charId: string, result: Omit<P, 'failures'>): void {
    const held = readPendingResult(purpose, charId);
    if (held && held.jobId !== result.jobId && !isAlreadySettled(held)) {
        throw new Error(`上一份结果（job ${held.jobId}）还没处理完，这一份留到下次`);
    }
    writeCloudGenPending(purpose, charId, result);
}

/** 结果已经在手上：登记先记成落地，接着往下交的才不会把它当成还在跑。分发那边随后会再记一遍同样的结论。 */
export const markMemoryJobLanded = (jobId: string): void => {
    updateCloudGenJob(jobId, { status: 'landed', settledAt: Date.now(), error: undefined, seen: undefined });
};

/** 落地函数用：把结果存稳。之后由调用方不等待地触发处理。 */
export async function holdMemoryResult<P extends PendingResult>(
    { purpose, charId, jobId }: CloudGenJobRecord, result: Omit<P, 'jobId' | 'failures'>,
): Promise<void> {
    stashMemoryResult(purpose, charId, { ...result, jobId });
    await flushLocalDocuments();
    markMemoryJobLanded(jobId);
}

/** 各环节的整理锁只在本页有效，开着几个标签页时再按角色排队。锁被别的整理占着就先不做。 */
export const withMemoryWork = (
    purpose: CloudGenPurpose, charId: string, lock: (charId: string) => (() => void) | null, work: () => Promise<SettleOutcome>,
): Promise<SettleOutcome> => runExclusive(`sully-${purpose}-cloud:${charId}`, async () => {
    const unlock = lock(charId);
    if (!unlock) return { done: false };
    try { return await work(); } finally { unlock(); }
});

/** 本页最近处理完的那份的产出，等在原处的手动整理拿它说明结果。作废的、别的标签页处理的没有。 */
const settledHere = new Map<string, { jobId: string; value: unknown }>();
const settledKey = (purpose: CloudGenPurpose, charId: string) => `${purpose}:${charId}`;

/**
 * 处理「待处理」里的那份，在 withMemoryWork 里调。`work` 正常返回就是处理完了，返回值是给用户看的产出，
 * 没有产出的（作废、不能用）返回 undefined；抛错的留着重试。后面还有不能重做的步骤时，work 先调 written 销掉这一份再往下走。
 */
export async function settleHeldResult<P extends PendingResult>(
    purpose: CloudGenPurpose, charId: string, work: (pending: P, written: () => void) => Promise<unknown>,
): Promise<SettleOutcome> {
    const pending = readPendingResult<P>(purpose, charId);
    if (!pending) return DONE;
    const { jobId } = pending;
    const latest = () => {
        const held = readPendingResult<P>(purpose, charId);
        return held?.jobId === jobId ? held : null; // 已经销掉、处理期间被清空，或换上了下一份
    };
    const finish = (): SettleOutcome => {
        closeCloudGenJob(jobId);
        noteClosedCloudGenJob({ jobId, charId, purpose }); // 二次压缩没成、改用完整正文的那种不在登记表里
        if (latest()) clearCloudGenPending(purpose, charId);
        return DONE;
    };
    if (isAlreadySettled(pending)) return finish();
    try {
        settledHere.set(settledKey(purpose, charId), { jobId, value: await work(pending, finish) });
        return finish();
    } catch (error) {
        const held = latest();
        if (!held) {
            console.warn(`${HEADER} ${purpose} 的后续步骤出错（job ${jobId}）`, error);
            return DONE;
        }
        const failures = (held.failures ?? 0) + 1;
        if (failures >= MAX_FAILURES) {
            console.error(`${HEADER} ${purpose} 的结果连续 ${failures} 次没能写入，已放弃（job ${jobId}）`, error);
            trackMemoryResultUnused(purpose, 'write-failed');
            return finish();
        }
        writeCloudGenPending(purpose, charId, { ...held, failures });
        console.warn(`${HEADER} ${purpose} 的结果没能写入，留着下次再处理（job ${jobId}，第 ${failures} 次）`, error);
        return { done: false, error };
    }
}

// ─── 手动整理等云端那一份 ─────────────────────────────

/** 等云端结果时的进度文字。 */
export const CLOUD_WAIT_LABEL = '正在等待云端整理结果';

/** 云端那份的结果到手了，但别的整理正占着这个角色。 */
export class MemoryWorkBusyError extends Error {
    constructor() { super('该角色有其他记忆任务正在运行。请稍后重试。'); }
}

type CloudWait = { signal?: AbortSignal; onWait?: () => void };

/** 还没了结的那几份的编号。问的途中它可能落地、处理完、登记也收走了，之后就问不到了，所以要在问之前记下。 */
const openJobIds = ({ purpose, charId, subject }: CloudGenSlotQuery): Set<string> => new Set(listCloudGenJobs()
    .filter(job => job.purpose === purpose && job.charId === charId && (subject === undefined || job.subject === subject)).map(job => job.jobId));

/** 等的途中被撤回（关掉或清空了宫殿、删了角色、在别的标签页停止）：不要的就是这件事本身，不能转到本机再做一份。 */
const throwIfRevoked = (jobIds: ReadonlySet<string>): void => {
    if ([...jobIds].some(isCloudGenJobRevoked)) throw new DOMException('云端的整理已被撤回', 'AbortError');
};

/** 问一次云端，还在跑（问不到也算）就等到有结论。返回问到的那份的编号，没有返回 null。 */
async function askAndWait(query: CloudGenSlotQuery, { signal, onWait }: CloudWait): Promise<string | null> {
    const job = await askCloudGenSlot(query, { signal });
    if (job?.status === 'running') {
        onWait?.();
        const { waitForCloudGenJob } = await import('../cloudGen/run');
        await waitForCloudGenJob(job.jobId, signal);
    }
    return job?.jobId ?? null;
}

/** 手动整理之前先等云端那一份有结论。落地时就写完的（门牌）用它，落地之后还要处理的用 takeCloudResult。 */
export async function waitForCloudResult(query: CloudGenSlotQuery, options: CloudWait): Promise<void> {
    const jobIds = openJobIds(query);
    await askAndWait(query, options);
    throwIfRevoked(jobIds);
}

/**
 * 手动整理开始之前，先了结云端那一份：已经回来的处理完，在跑的等到有结论再处理完，不撤掉、也不在本机另做一份。
 * 返回它的产出；没有、失败、作废都是 undefined，由调用方在本机跑。
 *
 * 结果在手上却处理不成（向量接口不通、别的整理占着）时抛出原因：留着的那份下次还能用，在本机重做就是再付一次。
 * signal 中断时停的就是正在等的那一份，之后再发起就在本机跑，这是一直连不上云端时的出路。中断之前已经写进去的
 * 照样返回产出，由调用方看 signal 收尾。
 * mine：待处理的那份是不是这件事的（事件盒压缩一个角色有好几个盒子）。
 */
export async function takeCloudResult<T>(
    query: CloudGenSlotQuery & { charId: string },
    settle: () => Promise<SettleOutcome>,
    { mine = () => true, ...options }: CloudWait & { mine?: (held: PendingResult) => boolean } = {},
): Promise<T | undefined> {
    const { purpose, charId } = query;
    const { signal } = options;
    const jobIds = openJobIds(query);
    const heldResult = () => {
        const held = readPendingResult(purpose, charId);
        return held && mine(held) ? held : null;
    };
    const taken = () => {
        const last = settledHere.get(settledKey(purpose, charId));
        return last && jobIds.has(last.jobId) ? last.value as T | undefined : undefined;
    };
    try {
        for (;;) {
            throwIfAborted(signal);
            throwIfRevoked(jobIds);
            const held = heldResult();
            if (held) {
                jobIds.add(held.jobId);
                const outcome = await settle();
                if (!outcome.done) throw outcome.error ?? new MemoryWorkBusyError();
            }
            const asked = await askAndWait(query, options);
            if (asked) jobIds.add(asked);
            // 事件盒的正文太长时，处理完（可能就在问的途中）又交了一份精简；精简没成，又存下第一次的完整正文。都要接着了结
            const added = [...openJobIds(query)].filter(jobId => !jobIds.has(jobId));
            for (const jobId of added) jobIds.add(jobId);
            for (let waited = 0; waited < BODY_HANDOVER_MS && isResultOnTheWay(query); waited += 50) await sleep(50, signal);
            if (!asked && !added.length && !heldResult()) break;
        }
        throwIfRevoked(jobIds);
    } catch (error) {
        if (!signal?.aborted || taken() === undefined) throw error;
    }
    return taken();
}

// ─── 撤回 ─────────────────────────────────────────────

/** 关掉这个角色的记忆宫殿、清空宫殿时：排队的、没处理完的清掉，在飞的撤回。不给 charId 就是全部角色。 */
export function dropCloudMemoryWork(charId?: string): void {
    const slots: readonly PendingSlot[] = [...MEMORY_PURPOSES, 'memory-compress-queue', 'memory-plate-queue'];
    for (const slot of slots) {
        for (const id of charId ? [charId] : listCloudGenPendingChars(slot)) clearCloudGenPending(slot, id);
    }
    for (const job of listCloudGenJobs()) {
        if (MEMORY_PURPOSES.includes(job.purpose) && (!charId || job.charId === charId)) {
            void cancelCloudGenJob(job.jobId); // 还没结论的
            // 已经落地、处理到一半的。同样记成撤回，等着它的手动整理才知道不用再做
            updateCloudGenJob(job.jobId, { revoked: true });
            closeCloudGenJob(job.jobId);
        }
    }
}
