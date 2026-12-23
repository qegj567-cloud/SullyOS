import { useSyncExternalStore } from 'react';
import { getLlmRetryNotice, subscribeLlmRetryNotices } from '../utils/llmRetryNotice';

/** 等自动重试时返回「服务繁忙，正在重试（1/2）」，其余时候是空串。key 与 bindLlmRetryNotice 一致。 */
export function useLlmRetryNotice(key: string): string {
    const read = () => getLlmRetryNotice(key);
    return useSyncExternalStore(subscribeLlmRetryNotices, read, read);
}
