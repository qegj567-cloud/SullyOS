/**
 * 一轮生成的状态：在跑 / 失败，按 key 存在模块里，不跟着页面卸载。离开页面再回来，仍能看到在生成、仍能停，失败原因也还在。
 * 界面用 hooks/useGeneration.ts 订阅，用 components/os/GenerationStatus.tsx 显示。规矩见 docs/ui-conventions.md 第六节。
 *
 * 切换用户空间会重新加载页面（docs/user-spaces.md），这里的状态随之清空，key 里不用带空间。
 */
import { throwIfAborted } from './abortSignal';
import { httpStatusAction, textErrorAdvice, type ErrorAdvice } from './errorSelfCheck';
import { trackGenerationOutcome } from './generationAnalytics';
import { STOP_TAP_GRACE_MS } from './groupChat/roundRegistry';
import { isOutputLimitError, outputLimitShortMessage, shortenOutputLimitText } from './outputLimit';
import { watchLlmRetry } from './llmRetryNotice';
import { isProviderConsentDeclined } from './providerConsent';
import { logShownInPlace, markSignalShownInPlace, readFailureAdvice, type RequestFailure } from './requestFailure';

/** 一轮生成的停止句柄。见面（utils/meetingGeneration.ts）也用它。 */
export class GenerationTurn {
    private readonly controller = new AbortController();
    /** 传给请求；停止时请求随之中断。 */
    readonly signal = this.controller.signal;
    private closed = false;
    /** 交给云端了：这一轮到此为止，结局由代跑登记表那边统计，这里不算「完成」。 */
    continuesInCloud = false;

    constructor(
        private readonly onCommit?: () => void,
        private readonly onProgress?: (label: string) => void,
        /** 这一轮的状态 key。不经 runGeneration 发起的没有。 */
        readonly key?: string,
    ) {}

    /** 停止。已停止、已 commit 的返回 false。 */
    abort(): boolean {
        if (this.closed) return false;
        this.closed = true;
        this.controller.abort();
        return true;
    }

    /** 结果已完整到手、准备写库时调用：之后不能再停。已经停止的抛错，写库不会执行。返回是否第一次调用。 */
    commit(): boolean {
        throwIfAborted(this.signal);
        if (this.closed) return false;
        this.closed = true;
        this.onCommit?.();
        return true;
    }

    /** 更新「生成中」那句话，如「正在总结第 2 / 7 天」。停止后调用无效，commit 之后仍可更新。 */
    progress(label: string): void {
        if (!this.signal.aborted) this.onProgress?.(label);
    }

    /** 只用于读取和请求。部分中转和原生传输不能立即结束，停止后不再等它们返回。 */
    async wait<T>(task: Promise<T>): Promise<T> {
        let abort!: () => void;
        const cancelled = new Promise<never>((_, reject) => {
            abort = () => reject(new DOMException('已停止生成', 'AbortError'));
            this.signal.addEventListener('abort', abort, { once: true });
            if (this.signal.aborted) abort();
        });
        try {
            const result = await Promise.race([task, cancelled]);
            throwIfAborted(this.signal);
            return result;
        } finally {
            this.signal.removeEventListener('abort', abort);
        }
    }
}

export type GenerationOutcome = 'done' | 'failed' | 'stopped';
export type GenerationState =
    | { status: 'idle' }
    /** canStop：commit 之后为 false，界面收起停止键。notice：正在等自动重试时的「服务繁忙，正在重试（1/2）」，显示在 label 后面。 */
    | { status: 'running'; label: string; startedAt: number; canStop: boolean; notice?: string }
    | { status: 'failed'; failure: ErrorAdvice };

const IDLE: GenerationState = { status: 'idle' };
const states = new Map<string, GenerationState>();
const turns = new Map<string, GenerationTurn>();
/** 上一轮失败后再次发起的那些轮，只给统计用。 */
const retries = new Set<string>();
/** 自动重试过的那些轮，也只给统计用。 */
const autoRetried = new Set<string>();
const stateListeners = new Set<() => void>();
const settledListeners = new Map<string, Set<(outcome: GenerationOutcome) => void>>();

function setState(key: string, state: GenerationState): void {
    if (state === IDLE) states.delete(key);
    else states.set(key, state);
    stateListeners.forEach(listener => listener());
}

function settle(key: string, state: GenerationState, outcome: GenerationOutcome, error?: unknown): void {
    const continuesInCloud = outcome === 'done' && turns.get(key)?.continuesInCloud;
    turns.delete(key);
    const retrying = retries.delete(key), retried = autoRetried.delete(key);
    if (!continuesInCloud) trackGenerationOutcome(key, outcome, retrying, retried, error);
    setState(key, state);
    settledListeners.get(key)?.forEach(listener => listener(outcome));
}

export const getGenerationState = (key: string): GenerationState => states.get(key) ?? IDLE;

export function subscribeGenerations(listener: () => void): () => void {
    stateListeners.add(listener);
    return () => { stateListeners.delete(listener); };
}

/** 这个 key 的任何一轮结束时调用，不管是哪个页面发起的。 */
export function onGenerationSettled(key: string, listener: (outcome: GenerationOutcome) => void): () => void {
    const listeners = settledListeners.get(key) ?? new Set();
    settledListeners.set(key, listeners.add(listener));
    return () => { listeners.delete(listener); };
}

/**
 * 跑一轮生成。同一个 key 已经在跑就不发起。不抛错：成功返回 task 的返回值；没发起、停止、失败都返回 undefined，
 * 失败原因进状态和日志，调用方不用再提示、也不用再 console.error。
 *
 * key 形如 `checkphone:<charId>:<type>`；label 是界面上「生成中」那句话。
 * task 里：gen.signal 传给 safeFetchJson；写库之前调 gen.commit()；多步任务用 gen.progress(label) 更新那句话。
 */
export async function runGeneration<T>(key: string, label: string, task: (gen: GenerationTurn) => Promise<T>): Promise<T | undefined> {
    if (turns.has(key)) return undefined;
    const update = (change: { label?: string; canStop?: boolean; notice?: string }) => {
        const state = getGenerationState(key);
        // 已经结束的一轮不能改到同一个 key 的新一轮上
        if (turns.get(key) !== turn || state.status !== 'running' || change.label === state.label) return;
        setState(key, { ...state, ...change });
    };
    const turn: GenerationTurn = new GenerationTurn(() => update({ canStop: false }), next => update({ label: next }), key);
    markSignalShownInPlace(turn.signal);
    watchLlmRetry(turn.signal, notice => {
        if (notice && turns.get(key) === turn) autoRetried.add(key);
        update({ notice });
    });
    turns.set(key, turn);
    if (getGenerationState(key).status === 'failed') retries.add(key);
    setState(key, { status: 'running', label, startedAt: Date.now(), canStop: true });
    try {
        const result = await turn.wait((async () => task(turn))());
        settle(key, IDLE, 'done');
        return result;
    } catch (error) {
        // 停止时 stopGeneration 已经收过尾；这个 key 可能已经有新的一轮，不能再碰状态。
        if (turn.signal.aborted) return undefined;
        const declined = isProviderConsentDeclined(error);
        const failure = declined ? null : describeGenerationError(error) ?? INTERRUPTED;
        // 带归因的错误拦截器已经记过一条
        if (failure && !readFailureAdvice(error)) logShownInPlace(`[生成] 未完成（${key}）`, error);
        settle(key, failure ? { status: 'failed', failure } : IDLE, declined ? 'stopped' : 'failed', error);
        return undefined;
    }
}

/** 停止。刚发起不到 STOP_TAP_GRACE_MS 的不停：真实双击的第二下会落在这里。 */
export function stopGeneration(key: string): boolean {
    const state = getGenerationState(key);
    if (state.status !== 'running' || Date.now() - state.startedAt < STOP_TAP_GRACE_MS) return false;
    if (!turns.get(key)?.abort()) return false;
    settle(key, IDLE, 'stopped');
    return true;
}

/** 关掉失败提示。 */
export function dismissGeneration(key: string): void {
    if (getGenerationState(key).status === 'failed') setState(key, IDLE);
}

const INTERRUPTED: ErrorAdvice = { title: '生成已中断', action: '请重试。' };

/**
 * 把一次生成失败换成给用户看的「原因 + 下一步」。用户停止、未同意向服务商发送内容返回 null，不提示。
 * 任务里自己抛的中文说明（开头可以带一个英文词或数字，如「AI 返回…」「2 天未…」；new Error('模型返回的内容格式有误。请重试。', { cause })）原样显示；
 * 英文原始报错不显示，只进日志。
 */
export function describeGenerationError(error: unknown): ErrorAdvice | null {
    if (isProviderConsentDeclined(error)) return null;
    if (isOutputLimitError(error)) {
        const [title, action] = outputLimitShortMessage(error.fixedLimit).split(/，(?=可)/);
        return { title, action };
    }
    const known = readFailureAdvice(error);
    if (known) return known;
    const { name = '', message = '' } = (typeof error === 'string' ? { message: error } : error ?? {}) as { name?: string; message?: string };
    if (name === 'AbortError') return null;
    const text = message.trim();
    // 开头允许带一个英文词或数字（「AI 返回格式不正确」「2 天未生成摘要」）；「API Error 400: …」「502 错误的网关」这类原始报错不算
    if (/^[「“《（]?(?:[A-Za-z][\w.-]{0,15}\s?|\d+\s?)?[\u4e00-\u9fff]/.test(text) && !/^[45]\d{2}(?!\d)|\b(?:HTTP|\w*Error)\b/i.test(text)) return splitAdvice(shortenOutputLimitText(text));
    const byText = textErrorAdvice(text);
    if (byText) return byText;
    const status = (error as RequestFailure | null)?.httpStatus ?? Number(text.match(/(?:^(?=[45]\d{2} [A-Za-z])|API Error|HTTP)\s*:?\s*(\d{3})/i)?.[1]);
    if (status) return { title: 'API 请求失败', action: httpStatusAction(status, text) };
    if (name === 'TimeoutError' || /timed?\s?out|timeout/i.test(text)) return { title: 'API 响应超时', action: httpStatusAction(408) };
    if (/Failed to fetch|Load failed|NetworkError|network connection/i.test(text)) return { title: 'API 请求失败', action: httpStatusAction(0) };
    return { title: '生成失败', action: '请重试。反复出现时，请在设置的「本次运行错误记录」中复制日志，反馈给糯米机作者。' };
}

/** 第一句当标题，其余当建议。 */
function splitAdvice(text: string): ErrorAdvice {
    const [, title, action] = text.match(/^([^。\n]+)[。\n]?([\s\S]*)$/)!;
    return { title, action: action.trim() };
}
