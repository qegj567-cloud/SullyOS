/**
 * 「达到输出上限」的统一识别与文案。叶子文件（只引纯函数的 assistantThinking），任何地方都能引。
 *
 * 各家接口对同一件事的叫法不同：OpenAI 兼容 `finish_reason: "length"`、部分中转原样透传
 * `"max_tokens"`、Anthropic 原生 `stop_reason: "max_tokens"`（anthropicApi.ts 已映射成 length）、
 * Gemini `MAX_TOKENS`、还有 `max_output_tokens`。新调用点一律用这里的判断，不要自己比 `'length'`。
 *
 * 公共层（safeApi.ts）在「正文为空、没有 tool_calls、结束原因是上限」时抛 OutputLimitError，
 * 见 docs/api-call-log.md「达到输出上限且没有正文」。
 *
 * 读正文的口径与 safeApi.extractContent 一致。
 */

import { readAssistantMessage, splitInlineThinking } from './assistantThinking';

const OUTPUT_LIMIT_REASONS = new Set(['length', 'max_tokens', 'max_output_tokens']);

/** 结束原因是不是「达到输出上限」。大小写不敏感。 */
export function isOutputLimitReason(reason: unknown): boolean {
    return typeof reason === 'string' && OUTPUT_LIMIT_REASONS.has(reason.trim().toLowerCase());
}

/** 从 OpenAI 形状的响应里读结束原因：choices[0].finish_reason，没有时看 native_finish_reason。 */
export function readFinishReason(data: any): string | undefined {
    const choice = data?.choices?.[0];
    const reason = choice?.finish_reason || choice?.native_finish_reason;
    return typeof reason === 'string' && reason ? reason : undefined;
}

/**
 * 这份 OpenAI 形状的响应是不是「达到输出上限，正文为空，也没有 tool_calls」。
 * 只有思考、没有正文也算空。正文非空（话说到一半）不算，那份内容还能用。
 */
export function isEmptyCompletionAtOutputLimit(data: any): boolean {
    const choice = data?.choices?.[0];
    if (!choice || !isOutputLimitReason(readFinishReason(data))) return false;
    const message = choice.message ?? choice.delta;
    if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) return false;
    return !splitInlineThinking(readAssistantMessage(message).content).content.trim();
}

/** 识别文案用的固定片段：自检（errorSelfCheck）按它认出这类错误，改文案时别动这几个字。 */
export const OUTPUT_LIMIT_MARKER = '输出上限（max_tokens）太小';

function limitPart(maxTokens?: number): string {
    return Number.isFinite(maxTokens) && Number(maxTokens) > 0 ? `（这次是 ${Math.floor(Number(maxTokens))}）` : '';
}

/**
 * 通用文案：上限来自用户能调的设置时用。
 * 不把数值写进文案（数值在错误的 maxTokens 字段上）：用户可能填 400、429、502 这种数，
 * 别处按报错文字里的状态码判断要不要重试 / 降级（如 shouldRetryMcpWithoutTools），会被误触发。
 */
export function outputLimitMessage(): string {
    return `模型没有写出正文：${OUTPUT_LIMIT_MARKER}，带思考的模型会先把额度用在思考上。`
        + '请到 API 配置的「高级」里调大「私聊最大生成 Token」，或调低、关闭思考后重试。';
}

/** 短版本：上限是代码写死、用户调不了的调用点用。写死的都是四位数，带上数值不会撞状态码。 */
export function outputLimitMessageFixed(maxTokens?: number): string {
    return `模型没有写出正文：${OUTPUT_LIMIT_MARKER}${limitPart(maxTokens)}，带思考的模型会先把额度用在思考上。请向我们反馈。`;
}

export interface OutputLimitError extends Error {
    __sullyOutputLimit: true;
    finishReason?: string;
    maxTokens?: number;
}

export function createOutputLimitError(options: { finishReason?: string; maxTokens?: number; message?: string } = {}): OutputLimitError {
    const { finishReason, maxTokens } = options;
    return Object.assign(new Error(options.message ?? outputLimitMessage()), {
        __sullyOutputLimit: true as const,
        ...(finishReason ? { finishReason } : {}),
        ...(Number.isFinite(maxTokens) ? { maxTokens } : {}),
    });
}

export function isOutputLimitError(error: unknown): error is OutputLimitError {
    return (error as { __sullyOutputLimit?: unknown } | null)?.__sullyOutputLimit === true;
}

/** 请求体里的 max_tokens（或 max_completion_tokens）；拿不到返回 undefined。 */
export function readRequestMaxTokens(body: unknown): number | undefined {
    if (typeof body !== 'string') return undefined;
    try {
        const parsed = JSON.parse(body);
        const value = Number(parsed?.max_tokens ?? parsed?.max_completion_tokens);
        return Number.isFinite(value) && value > 0 ? value : undefined;
    } catch {
        return undefined;
    }
}

/**
 * 设置页「测试连接」专用：接口是通的，问题只在上限。
 * 写成函数：errorSelfCheck 会被打进 worker bundle，顶层拼出来的常量摇不掉。
 */
export function outputLimitTestMessage(): string {
    return `接口连通，但${OUTPUT_LIMIT_MARKER}，模型没写出正文。请在「高级」里调大「私聊最大生成 Token」，或调低、关闭思考后再测。`;
}
