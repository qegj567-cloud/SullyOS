import { withReasoningEffort } from '../reasoningEffort';
import type { LightLLMConfig } from './pipeline';

/** 本机发出与交云端前都在此使用同一额度，推理预算也基于最终值计算。 */
export function withMemoryLlmParams<T extends { model: string; max_tokens?: number }>(
    body: T,
    api: Pick<LightLLMConfig, 'baseUrl' | 'maxTokens' | 'reasoningEffort'>,
): T {
    return withReasoningEffort({ ...body, max_tokens: api.maxTokens ?? body.max_tokens }, api);
}
