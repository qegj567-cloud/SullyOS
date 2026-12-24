/**
 * 见面的「对话」「重掷回复」交云端生成后，页面这一侧怎么等。
 *
 * 写库、销账、埋点都在 cloudGen/landers/date.ts，页面关着也能做完；这里把请求交出去、等登记表给出结论（cloudGen/run.ts），
 * 再把落地的那条回复交还给见面页，让这一轮的 Promise 照本机生成那样收尾。停止和离开都经 MeetingGeneration 的 signal
 * 传进来：停止取消云端任务，离开不取消。
 */
import type { Message } from '../types';
import { throwIfAborted } from './abortSignal';
import {
    acceptsCloudGenResult, askCloudGenSlot, cancelCloudGenJob, dismissCloudGenJob, getCloudGenJobById, closeCloudGenJob,
    listCloudGenJobs, subscribeCloudGenJobs, wasCloudGenJobLost,
} from './cloudGen/registry';
import { cloudGenFailure, submitCloudGeneration, waitForCloudGenJob } from './cloudGen/run';
import type { CloudGenJobRecord, CloudGenSubmitInput } from './cloudGen/types';
import { dropDateCloudScene, type DateCloudScene } from './dateCloudScene';
import { sortMessagesChronologically } from './dateHistory';
import { findDateReplySlot, type DateTurnRef } from './dateSessionHistory';
import { trackDateGeneration } from './dateAnalytics';
import { DB } from './db';
import { GenerationTurn } from './generationRuns';
import type { MeetingGeneration } from './meetingGeneration';
import { logShownInPlace } from './requestFailure';
import { createSARModuleEventMeta, toSARModuleSurfaceSource, type AmsgSarModuleSnapshot, type SARModuleRuntimePlan } from './vrWorld/sarModuleRuntime';

const HEADER = '[cloud-gen:date]';

/** 随登记表存着、落地时用的上下文。只放编号和开关，不放正文。 */
export interface DateCloudContext extends DateTurnRef {
    kind: 'send' | 'reroll';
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

/** 登记里的「哪一件事」：对话认用户那条消息，重掷认被换掉的那条回复。 */
export const dateSubject = (kind: DateCloudContext['kind'], messageId: number): string => `${kind}:${messageId}`;

const dateJobs = (charId: string): CloudGenJobRecord[] => listCloudGenJobs().filter(r => r.purpose === 'date' && r.charId === charId);

/**
 * 某条消息的正文被改过：对着旧正文生成、还没等到的那份回复不再要。触发它的那句话，和重掷要换掉的旧回复都算。
 * 删掉这两条的不用来这里：回复在见面记录里没有位置了（findDateReplySlot），落地和重新发起时各自会认出来。
 */
export const forgetLostDateReply = (charId: string, messageId: number): void => {
    for (const { status, context, jobId } of dateJobs(charId)) {
        const { userMessageId, replacesMessageId } = context as DateCloudContext;
        if (status === 'failed' && (userMessageId === messageId || replacesMessageId === messageId)) closeCloudGenJob(jobId);
    }
};

/**
 * 一场结束、或开始新的一场时调用：收走这个角色留下的、已有结论的见面记录，去掉场次快照（不能再回到那一场）。
 * 还在跑的、没等到结果的留着登记，回复到了照样存进它那一场的见面记录。
 */
export const dropMeetingCloudJob = (charId: string): void => {
    for (const { jobId } of dateJobs(charId)) {
        dismissCloudGenJob(jobId);
        dropDateCloudScene(jobId);
    }
};

/** 用户此刻正看着和谁的见面。 */
let viewing: string | null = null;
/**
 * 见面对话画面在前台时登记，离开画面或页面进后台时传 null。
 * 有结论的记录等人看到了才收走：回复到的时候人不在，页面随后又被关掉，还能靠它回到这一场。
 */
export const viewMeeting = (charId: string | null): void => {
    viewing = charId;
    if (charId) for (const { jobId } of dateJobs(charId)) dismissCloudGenJob(jobId);
};

/** 结论在画面上看得到了就收走登记。 */
const dismissIfViewing = ({ jobId, charId }: CloudGenJobRecord): void => { if (viewing === charId) dismissCloudGenJob(jobId); };

export interface LandedDateReply { route: 'landed'; reply: Message; truncated: boolean }
export type DateCloudOutcome =
    /** 没交上，照原来的路在本机生成。 */
    | { route: 'local' }
    /** 现场变了，结果没有落库：这一轮作废，不算失败。 */
    | { route: 'discarded' }
    | LandedDateReply;

/**
 * 交给公共等待函数的那一份停止信号。它一中断，等着的云端任务就取消：停止时照传；离开这一场时，`keepOnLeave`
 * 说还要的不传，页面不再等，任务照跑，回复到了存进见面记录。
 */
const cloudTurn = (generation: MeetingGeneration, keepOnLeave: () => boolean): GenerationTurn => {
    throwIfAborted(generation.signal);
    const turn = new GenerationTurn();
    generation.signal.addEventListener('abort', () => { if (!(generation.left && keepOnLeave())) turn.abort(); }, { once: true });
    return turn;
};
const always = () => true;

/** 等一份已经交出去的任务，把结论变成回复或错误。 */
const awaitReply = async (jobId: string, generation: MeetingGeneration): Promise<Exclude<DateCloudOutcome, { route: 'local' }>> => {
    // 回复开始写库就不能再停，与本机拿到正文后一样。commit 也让 finish 不再记埋点，成功、失败由落地函数记
    const commit = () => { if (!generation.signal.aborted) generation.commit(); };
    const record = await waitForCloudGenJob(jobId, cloudTurn(generation, always).signal, commit);
    throwIfAborted(generation.signal);
    commit();
    if (!record) return { route: 'discarded' };
    dismissIfViewing(record);
    if (record.status === 'failed') {
        const error = cloudGenFailure(record);
        logShownInPlace(`${HEADER} 见面云端生成失败（job ${jobId}，${record.error?.code}）`, error);
        throw error;
    }
    const { replyMessageId, truncated } = record.context as DateCloudContext;
    const reply = replyMessageId ? await DB.getMessageById(replyMessageId) : null;
    return reply ? { route: 'landed', reply, truncated: truncated === true } : { route: 'discarded' };
};

/**
 * 发起新的一轮之前调用：这个角色还有没落地的上一份，先等它有结论。云端同一角色的见面一次只跑一份，而且新的这一轮
 * 要看得见上一份回复，所以不管是哪一场、哪一句都等。在这之前用户的新消息已经存库，等待途中页面被关掉也不会丢；
 * 上一份落地时按时间排在新消息前面。
 *
 *   null              没有上一份，什么都没做
 *   { reply: null }   等到了结论（落地、失败或没了），记录可能变了，接着处理新的这一轮
 *   { reply }         上一份就是这一轮（失败后重试），直接用，不再生成
 *
 * 等的时候按停止，停的是正在等的那一份。
 */
export const settlePreviousDateReply = async (
    charId: string, subject: string, generation: MeetingGeneration,
): Promise<{ reply: LandedDateReply | null } | null> => {
    const open = () => dateJobs(charId).filter(acceptsCloudGenResult);
    if (open().length === 0) return null;
    for (const { jobId, context, submittedAt } of open()) {
        const turn = context as DateCloudContext;
        const { messages } = await DB.getMessagesFromId(charId, turn.userMessageId);
        // 落地也没有位置了（比如用户已经接着重掷前的旧回复往下说）：等到了也用不上。回复已经存下、收尾被打断的留给落地函数补完
        const saved = messages.some(m => m.metadata?.deliveryId === jobId);
        if (!saved && !findDateReplySlot(messages, turn, submittedAt)) void cancelCloudGenJob(jobId);
    }
    const own = open().find(r => r.subject === subject);
    const ownRunning = () => !!own && getCloudGenJobById(own.jobId)?.status === 'running';
    generation.handedOver = ownRunning;
    const { signal } = cloudTurn(generation, always);
    const settle = async () => {
        for (;;) {
            const previous = await askCloudGenSlot({ purpose: 'date', charId }, { signal });
            throwIfAborted(generation.signal);
            if (!previous) return;
            const isOwn = previous.jobId === own?.jobId;
            await waitForCloudGenJob(previous.jobId, signal, () => { if (isOwn && ownRunning() && !generation.signal.aborted) generation.commit(); });
            throwIfAborted(generation.signal);
            if (!isOwn) dismissIfViewing(previous);
        }
    };
    await generation.wait(settle());
    const landed = own && getCloudGenJobById(own.jobId);
    if (landed?.status !== 'landed') return { reply: null };
    // 判过丢的那次已经记过失败，落地函数不再记；这一次重试的成功只在这里记
    if (wasCloudGenJobLost(own!) || wasCloudGenJobLost(landed)) {
        generation.commit();
        trackDateGeneration(generation.purpose, true);
    }
    const outcome = await awaitReply(landed.jobId, generation);
    return { reply: outcome.route === 'landed' ? outcome : null };
};

/** 试着把这一轮交给云端并等到结论。按停止时立刻抛中断，撤回在背后做完。 */
export const generateDateReplyInCloud = (input: CloudGenSubmitInput & { subject: string }, generation: MeetingGeneration): Promise<DateCloudOutcome> => {
    generation.handedOver = () => dateJobs(input.char.id).some(r => r.status === 'running' && r.subject === input.subject);
    const run = async (): Promise<DateCloudOutcome> => {
        const jobId = await submitCloudGeneration(input, cloudTurn(generation, generation.handedOver));
        throwIfAborted(generation.signal);
        return jobId ? awaitReply(jobId, generation) : { route: 'local' };
    };
    return generation.wait(run());
};

/** 接着等登记表里那份任务：页面重开后回到场次，或判丢之后晚到的回复落地了。已经有结论的立刻给出。 */
export const resumeDateReplyInCloud = (jobId: string, generation: MeetingGeneration) => {
    generation.handedOver = () => getCloudGenJobById(jobId)?.status === 'running';
    return generation.wait(awaitReply(jobId, generation));
};

/** 盯着这个角色判丢的那几份：结果晚到、落了地就回调。已经写明失败原因的画面靠它把提示换成回复。返回取消。 */
export const watchLateDateReplies = (charId: string, onLanded: (record: CloudGenJobRecord) => void): (() => void) => {
    const lost = new Set<string>();
    const check = () => {
        for (const record of dateJobs(charId)) {
            if (record.status === 'failed' && acceptsCloudGenResult(record)) lost.add(record.jobId);
            else if (record.status === 'landed' && lost.delete(record.jobId)) onLanded(record);
        }
    };
    check();
    return subscribeCloudGenJobs(check);
};

/** 交出这一轮时画面上的那条角色回复：重掷的旧回复还在就是它，否则是同一场里用户那句之前的最后一条。没有返回 null。 */
export const readReplyBeforeTurn = async (charId: string, context: DateCloudContext): Promise<Message | null> => {
    const replaced = context.replacesMessageId ? await DB.getMessageById(context.replacesMessageId) : null;
    if (replaced) return replaced;
    const rows = sortMessagesChronologically(await DB.getRecentMessagesByCharIdAndSource(charId, 'date', 50))
        .filter(m => m.metadata?.dateEncounterId === context.encounterId);
    const at = rows.findIndex(m => m.id === context.userMessageId);
    return rows.slice(0, at < 0 ? undefined : at).filter(m => m.role === 'assistant').at(-1) ?? null;
};
