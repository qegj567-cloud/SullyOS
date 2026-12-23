/**
 * 请求正在等自动重试（utils/llmRetry.ts）时，让界面把「生成中」那句换成「服务繁忙，正在重试（1/2）」。
 * 按发起时的 signal 认：safeFetchJson 只管报给 signal，谁在等谁来登记。经 utils/generationRuns.ts 发起的不用管，
 * 自己管等待界面的，发起时 bindLlmRetryNotice(signal, key)，界面用 hooks/useLlmRetryNotice.ts 按同一个 key 取。
 * 叶子文件：safeApi 会打进 Worker bundle，这里不引用浏览器专属的东西。
 */
import { LLM_RETRY_LIMIT } from './llmRetry';

type NoticeListener = (notice: string) => void;
const listeners = new WeakMap<AbortSignal, Set<NoticeListener>>();
/** 同一个 signal 下可能同时有几个请求在等，显示最后开始等的那个。 */
const waiting = new WeakMap<AbortSignal, string[]>();

/** 这个 signal 发起的请求开始等重试时收到那句话，等完收到空串。 */
export function watchLlmRetry(signal: AbortSignal, listener: NoticeListener): void {
    listeners.set(signal, (listeners.get(signal) ?? new Set()).add(listener));
}

function hold(signal: AbortSignal, notice: string): () => void {
    const notices = waiting.get(signal) ?? [];
    waiting.set(signal, notices);
    const publish = () => listeners.get(signal)?.forEach(listener => listener(notices.at(-1) ?? ''));
    notices.push(notice);
    publish();
    return () => { notices.splice(notices.indexOf(notice), 1); publish(); };
}

/** retry：即将进行第几次重试。返回的函数在等完（或停止）时调用。 */
export const announceLlmRetry = (signal: AbortSignal | null | undefined, retry: number): () => void =>
    signal ? hold(signal, `服务繁忙，正在重试（${retry}/${LLM_RETRY_LIMIT}）`) : () => {};

/** 请求用的 signal 不是发起处手里那个（几处合用一轮、另包了一层）时，把提示转过去。 */
export function relayLlmRetryNotice(from: AbortSignal, to: AbortSignal): void {
    let release: (() => void) | undefined;
    watchLlmRetry(from, notice => {
        release?.();
        release = notice ? hold(to, notice) : undefined;
    });
}

// ---- 按 key 显示 ----

const keyed = new Map<string, string>();
const keyedListeners = new Set<() => void>();
export const getLlmRetryNotice = (key: string): string => keyed.get(key) ?? '';
export function subscribeLlmRetryNotices(listener: () => void): () => void {
    keyedListeners.add(listener);
    return () => { keyedListeners.delete(listener); };
}
/** key 里带上角色、群等的 id，几处同时生成时各显示各的。 */
export function bindLlmRetryNotice(signal: AbortSignal, key: string): void {
    watchLlmRetry(signal, notice => {
        if (notice) keyed.set(key, notice);
        else keyed.delete(key);
        keyedListeners.forEach(listener => listener());
    });
}
