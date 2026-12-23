import type { APIConfig } from '../types';
import type { ApiCallMeta } from './apiCallLog';
import { safeFetchJson } from './safeApi';

/**
 * 非流式地发一次对话请求，返回解析后的 JSON。没配 API 时抛中文说明，由发起处原样显示。
 * body 里带 max_tokens 的，上限都写死在代码里、用户调不了，达到上限时换成对应的说明。
 */
export async function requestCompletion(
    api: Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model'>,
    body: { messages: unknown[]; max_tokens?: number; [param: string]: unknown },
    meta: ApiCallMeta,
    signal?: AbortSignal,
): Promise<any> {
    if (!api?.baseUrl || !api.model) throw new Error('尚未配置 API。请在设置中填写 API 地址和模型。');
    return safeFetchJson(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey || 'sk-none'}` },
        body: JSON.stringify({ model: api.model, ...body }),
        signal,
        __sullyFixedOutputLimit: body.max_tokens !== undefined,
    }, 0, 0, meta);
}
