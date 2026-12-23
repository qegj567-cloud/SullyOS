/**
 * 见面的「对话」「重掷回复」交云端生成后，页面这一侧怎么等。
 *
 * 写库、销账、埋点都在 cloudGen/landers/date.ts，页面关着也能做完；这里只把请求交出去、等登记表给出结论，
 * 再把落地的那条回复交还给见面页，让这一轮的 Promise 照本机生成那样收尾。停止和退出都经 MeetingGeneration
 * 的 signal 传进来，一中断就取消云端任务。
 */
import type { Message } from '../types';
import { throwIfAborted } from './abortSignal';
import { cancelCloudGenJob, dismissCloudGenJob, getCloudGenJob, getCloudGenJobById, subscribeCloudGenJobs } from './cloudGen/registry';
import { trySubmitCloudGeneration } from './cloudGen/submit';
import type { CloudGenJobRecord, CloudGenSubmitInput } from './cloudGen/types';
import { dropDateCloudScene, type DateCloudScene } from './dateCloudScene';
import { DB } from './db';
import type { MeetingGeneration } from './meetingGeneration';
import { createOutputLimitError, OUTPUT_LIMIT_MARKER } from './outputLimit';
import { logShownInPlace } from './requestFailure';
import { createSARModuleEventMeta, toSARModuleSurfaceSource, type AmsgSarModuleSnapshot, type SARModuleRuntimePlan } from './vrWorld/sarModuleRuntime';

const HEADER = '[cloud-gen:date]';

/** 随登记表存着、落地时用的上下文。只放编号和开关，不放正文。 */
export interface DateCloudContext {
    kind: 'send' | 'reroll';
    encounterId: string;
    /** 触发这一轮的用户消息。 */
    userMessageId: number;
    /** 重掷时要换掉的那条旧回复。 */
    replacesMessageId?: number;
    /** 发请求时冻结的 SAR 模块计划；两边都没有模块时不带。 */
    sar?: AmsgSarModuleSnapshot;
    /** 这一轮交给过角色的见面回执，落地后销账。 */
    inPersonNoticeIds?: string[];
    actionChoices: boolean;
    /** 场次快照：页面被关掉后靠它回到这一场（dateCloudScene.ts）。不在就不能恢复。 */
    scene?: DateCloudScene;
    /** 以下两项由落地函数补上，页面据此取回复、决定要不要提示截断。 */
    replyMessageId?: number;
    truncated?: boolean;
}

/** 等回复期间模块可能被结束、彼方可能被停用，落地时按发请求这一刻的计划算。 */
export const freezeMeetingSarPlan = (plan: SARModuleRuntimePlan, userMessageId: number, reroll: boolean): AmsgSarModuleSnapshot | undefined =>
    plan.character || plan.user ? {
        v: 1,
        ...(plan.character ? { character: toSARModuleSurfaceSource(plan.character) } : {}),
        ...(plan.user ? { user: toSARModuleSurfaceSource(plan.user) } : {}),
        events: createSARModuleEventMeta(plan),
        userMessageId,
        userSurfaceTargetIds: [],
        reroll,
    } : undefined;

/**
 * 一场结束、或开始新的一场时调用：收走这个角色留下的、已有结论的见面记录。
 * 页面被关掉时还在跑的那份不取消，只去掉场次快照（不能再回到那一场）：回复到了照样进见面记录；
 * 用户先发了新的一句的，由交任务时的 busy 分支取消，落地函数也会因为后面有了新消息而丢弃。
 */
export const dropMeetingCloudJob = (charId: string): void => {
    const jobId = getCloudGenJob(charId, 'date')?.jobId;
    if (!jobId) return;
    dismissCloudGenJob(jobId); // 还在跑的不动
    dropDateCloudScene(jobId);
};

/** 用户此刻正看着和谁的见面。 */
let viewing: string | null = null;
/**
 * 见面对话画面在前台时登记，离开画面或页面进后台时传 null。
 * 有结论的记录等人看到了才收走：回复到的时候人不在，页面随后又被关掉，还能靠它回到这一场。
 */
export const viewMeeting = (charId: string | null): void => {
    viewing = charId;
    const jobId = charId && getCloudGenJob(charId, 'date')?.jobId;
    if (jobId) dismissCloudGenJob(jobId);
};

export type DateCloudOutcome =
    /** 没交上，照原来的路在本机生成。 */
    | { route: 'local' }
    /** 现场变了，结果没有落库：这一轮作废，不算失败。 */
    | { route: 'discarded' }
    | { route: 'landed'; reply: Message; truncated: boolean };

/** 等到登记记录有结论；记录不在了返回 null。signal 中断时取消云端任务，撤回结束后抛中断。 */
const waitForJob = (jobId: string, generation: MeetingGeneration): Promise<CloudGenJobRecord | null> => new Promise((resolve, reject) => {
    const { signal } = generation;
    const check = () => {
        const record = getCloudGenJobById(jobId);
        // 回复已经存进库、还在收尾：与本机拿到正文后一样不能再停，否则会显示停止了、回复却留在记录里。
        // commit 也让 finish 不再记埋点，成功、失败由落地函数记
        if (!signal.aborted && (record?.status !== 'running' || (record.context as DateCloudContext).replyMessageId)) generation.commit();
        if (!signal.aborted && record?.status === 'running') return;
        unsubscribe();
        signal.removeEventListener('abort', check);
        if (!signal.aborted) { resolve(record); return; }
        cancelCloudGenJob(jobId)
            .catch(error => console.warn(`${HEADER} 停止后撤回云端任务失败`, { jobId, error }))
            .finally(() => reject(new DOMException('已停止生成', 'AbortError')));
    };
    const unsubscribe = subscribeCloudGenJobs(check);
    signal.addEventListener('abort', check);
    check();
});

const submitAndWait = async (input: CloudGenSubmitInput, generation: MeetingGeneration): Promise<DateCloudOutcome> => {
    const { signal } = generation;
    const submit = () => {
        throwIfAborted(signal);
        // 带图时交之前要补传图片，可能要几十秒：停止要能中断它，不然旧的一轮传完再登记会顶掉新的一轮
        return trySubmitCloudGeneration({ ...input, signal }).catch((error): { route: 'local' } => {
            throwIfAborted(signal); // 停止不算没交上，不转本机
            console.warn(`${HEADER} 交云端出错，改在本机生成`, error);
            return { route: 'local' };
        });
    };
    let outcome = await submit();
    if (outcome.route === 'busy') {
        // 更早的那一轮多半是页面关掉之前留下的，新的一轮开始了就不再要它
        await cancelCloudGenJob(outcome.jobId);
        outcome = await submit();
    }
    if (outcome.route !== 'cloud') return { route: 'local' };
    // 上传途中按了停止的，等到这里任务确实建好了才取消得掉
    return awaitReply(outcome.jobId, generation);
};

/** 等一份已经交出去的任务，把结论变成回复或错误。 */
const awaitReply = async (jobId: string, generation: MeetingGeneration): Promise<Exclude<DateCloudOutcome, { route: 'local' }>> => {
    const record = await waitForJob(jobId, generation);
    if (!record) return { route: 'discarded' };
    if (viewing === record.charId) dismissCloudGenJob(jobId);
    if (record.status === 'failed') {
        const { code, message } = record.error ?? { code: 'unknown', message: '云端生成失败' };
        const error = message.includes(OUTPUT_LIMIT_MARKER) ? createOutputLimitError({ message, fixed: true }) : new Error(message);
        logShownInPlace(`${HEADER} 见面云端生成失败（job ${jobId}，${code}）`, error);
        throw error;
    }
    const { replyMessageId, truncated } = record.context as DateCloudContext;
    const reply = replyMessageId ? await DB.getMessageById(replyMessageId) : null;
    return reply ? { route: 'landed', reply, truncated: truncated === true } : { route: 'discarded' };
};

/** 上一轮。停下的那一轮可能还在上传或撤回，下一轮要等它收完尾再交，否则撤回会落在任务建起来之前。 */
let lastTurn: Promise<unknown> = Promise.resolve();
/** 最多等这么久：撤回请求没有超时，网络卡住时不能一直挡着下一轮。 */
const WIND_DOWN_MAX_MS = 10_000;

/** 试着把这一轮交给云端并等到结论。按停止时立刻抛中断，撤回在背后做完。 */
export const generateDateReplyInCloud = (input: CloudGenSubmitInput, generation: MeetingGeneration): Promise<DateCloudOutcome> => {
    const windDown = Promise.race([lastTurn, new Promise(resolve => { setTimeout(resolve, WIND_DOWN_MAX_MS); })]);
    const turn = windDown.then(() => submitAndWait(input, generation));
    lastTurn = turn.catch(() => { /* 只用来排队；失败由发起这一轮的一方处理 */ });
    return generation.wait(turn);
};

/** 页面重开后回到场次：接着等登记表里那份任务。已经有结论的立刻给出。 */
export const resumeDateReplyInCloud = (jobId: string, generation: MeetingGeneration) => {
    const turn = awaitReply(jobId, generation);
    lastTurn = turn.catch(() => { /* 只用来排队；失败由发起这一轮的一方处理 */ });
    return generation.wait(turn);
};

/** 交出这一轮时画面上的那条角色回复：重掷的旧回复还在就是它，否则是用户那句之前的最后一条。没有返回 null。 */
export const readReplyBeforeTurn = async (charId: string, context: DateCloudContext): Promise<Message | null> => {
    const replaced = context.replacesMessageId ? await DB.getMessageById(context.replacesMessageId) : null;
    if (replaced) return replaced;
    const before = await DB.getRecentMessagesByCharIdAndSource(charId, 'date', 50, context.userMessageId);
    return before.filter(m => m.role === 'assistant' && m.metadata?.dateEncounterId === context.encounterId).at(-1) ?? null;
};
