/**
 * 请求失败的原因怎么从全局 fetch 拦截器（context/OSContext.tsx）带到发起请求的地方，以及「原处已提示」的标记。
 * 叶子文件：safeApi 会打进 Worker bundle，这里不引用浏览器专属的东西。
 */
import type { ErrorAdvice } from './errorSelfCheck';
import { isOutOfQuota } from './llmRetry';

/** 对话请求抛出的错误上可能带的字段。 */
export interface RequestFailure {
    /** 服务商回的状态码；没连上、超时没有。 */
    httpStatus?: number;
    /** 拦截器按 API 配置归因得到的说明。带着它表示这次失败已经写进「查看报错」。 */
    advice?: ErrorAdvice;
    /** safeFetchJson 这次调用一共发了几次对话请求。 */
    sends?: number;
    /** 服务商没有开始生成（按 utils/llmRetry.ts）：次数没用完的话，再发不会重复计费。 */
    notStarted?: boolean;
    /** 没有收到任何响应：断网、域名解析失败、连接被重置。 */
    unreachable?: boolean;
}

/** 各家浏览器说「没连上」或「传到一半断了」的报错文字。 */
export const isNetworkErrorText = (text: string): boolean =>
    /Failed to fetch|Load failed|NetworkError|network (?:error|connection|request failed)|appears to be offline/i.test(text);

/** 包住安装包的原生请求（CapacitorHttp）：它失败时抛的是系统语言的文字，没法靠文字认，只能在这里标上「没收到响应」。 */
export async function nativeRequest<T>(request: Promise<T>): Promise<T> {
    try { return await request; }
    catch (error) {
        annotateFailure(error, { unreachable: true });
        throw error;
    }
}

export function annotateFailure(error: unknown, failure: RequestFailure): void {
    if (!error || typeof error !== 'object') return;
    try {
        if (failure.httpStatus) (error as RequestFailure).httpStatus ??= failure.httpStatus;
        if (failure.advice) (error as RequestFailure).advice ??= failure.advice;
        if (failure.sends) (error as RequestFailure).sends ??= failure.sends;
        if (failure.notStarted) (error as RequestFailure).notStarted ??= true;
        if (failure.unreachable) (error as RequestFailure).unreachable ??= true;
    } catch { /* 冻结的错误对象写不进字段：退回按文字归因 */ }
}

/** 包装过的错误（new Error('…', { cause })）取里层那份。 */
export function readFailureAdvice(error: unknown): ErrorAdvice | undefined {
    return (error as RequestFailure | null)?.advice
        ?? (error as { cause?: RequestFailure } | null)?.cause?.advice;
}

type FailureExplainer = (error: unknown, httpStatus?: number) => ErrorAdvice | undefined;
// 归因要用到发起时的 API 配置和前后台记录，只有拦截器有；而正文是调用方读的，读到一半才失败时拦截器早已返回。
// 所以拦截器随响应交出一个函数，读正文的一方失败时再问。只认这个响应对象，clone() 出来的不带。
const explainers = new WeakMap<Response, FailureExplainer>();
export const setFailureExplainer = (response: Response, explain: FailureExplainer): void => { explainers.set(response, explain); };
export const explainFailure: (response: Response, error: unknown, httpStatus?: number) => ErrorAdvice | undefined =
    (response, error, httpStatus) => explainers.get(response)?.(error, httpStatus);

// ---- 自动重试 ----

/** 自动重试用尽，服务商仍然忙。批量任务遇到它就停下，其余的记为未完成：接着跑，每一项都要再白试几次。 */
export function isStillBusy(error: unknown): boolean {
    const outer = (error ?? {}) as RequestFailure & { message?: string; cause?: RequestFailure & { message?: string } };
    const failed = outer.httpStatus ? outer : outer.cause;
    return [429, 503, 529].includes(failed?.httpStatus as number) && !isOutOfQuota(String(failed?.message ?? ''));
}

/**
 * safeFetchJson 每次发对话请求都带一张。要不要自动再发只由它判断（utils/llmRetry.ts），拦截器写日志前等这个结果：
 * 会自动再发的那次失败只静默记日志。
 */
export interface RetryTicket {
    willRetry: Promise<boolean>;
    /** 拦截器填的实际发出时刻，不含 iOS 上等用户同意的时间。 */
    startedAt?: number;
}
/** __sullyRetryHandled：已经由 safeFetchJson 负责重试，Worker 的全局 fetch 包装看到它就不再叠一层。 */
export type RetryTicketInit = RequestInit & { __sullyRetryTicket?: RetryTicket; __sullyRetryHandled?: true };

/** 200 响应里带错误、合成出来的失败响应：出过内容，或状态码不是服务商给的，都不能当成「没接单」自动再发。 */
const notRetryable = new WeakSet<Response>();
export const markNotRetryable = (response: Response): Response => { notRetryable.add(response); return response; };
// 后一种是 utils/anthropicApi.ts 给 200 里的整包错误换状态码时认不出类型，填的 502
export const isNotRetryable = (response: Response): boolean =>
    notRetryable.has(response) || response.status === 502 && response.statusText === 'Anthropic Upstream Error';

// ---- 原处已提示 ----

/** 请求参数上的显式标记；经 utils/generationRuns.ts 发起的请求由 signal 自动认出，不用写。 */
export type ShownInPlaceInit = RequestInit & { __sullyShownInPlace?: boolean };

const shownInPlaceSignals = new WeakSet<AbortSignal>();
/** 失败那一刻才看标记，所以请求发出后再标、再撤（shown 传 false）都有效。 */
export const markSignalShownInPlace = (signal: AbortSignal, shown = true): void => {
    if (shown) shownInPlaceSignals.add(signal);
    else shownInPlaceSignals.delete(signal);
};

/** 这次请求失败时，发起它的界面会在原处写明原因：日志照记，不亮状态栏的「查看报错」。 */
export const isShownInPlace = (init: RequestInit | undefined): boolean =>
    (init as ShownInPlaceInit | undefined)?.__sullyShownInPlace === true
    || !!init?.signal && shownInPlaceSignals.has(init.signal);

/** console.error 的第一个参数是它时，拦截器按「原处已提示」记日志。 */
export const SHOWN_IN_PLACE = { toString: () => '[原处已提示]' };

/** 界面已在原处写明失败，只把原始错误留进日志。日志不写正文、密钥、角色名。 */
export function logShownInPlace(message: string, error: unknown): void {
    console.error(SHOWN_IN_PLACE, message, error);
}
