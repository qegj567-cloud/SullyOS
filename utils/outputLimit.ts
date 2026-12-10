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

/**
 * 代码里写死的输出上限（max_tokens）不低于这个数。带思考的模型把思考也算进上限，写小了思考就把额度用光、
 * 正文一个字都没有。上限只管「最多能写多少」，调大不会让不思考的模型多写；回答多长靠各自的提示词约束。
 * 只管代码写死的数：用户在设置里填的上限（如「私聊最大生成 Token」）填多少就是多少。
 * 接口本身对这个参数有更小的限制、或已经关掉思考的专用接口可以例外，例外登记在 outputLimit.test.ts 的守卫里。
 */
export const MIN_FIXED_OUTPUT_TOKENS = 4000;

/** 识别文案用的固定片段：自检（errorSelfCheck）按它认出这类错误，改文案时别动这几个字。 */
export const OUTPUT_LIMIT_MARKER = '输出上限（max_tokens）太小';

function limitPart(maxTokens?: number): string {
    return Number.isFinite(maxTokens) && Number(maxTokens) > 0 ? `（这次是 ${Math.floor(Number(maxTokens))}）` : '';
}

/**
 * 通用文案：公共层统一抛的就是它。走公共层的功能，上限有的来自用户能调的设置、有的写死在代码里，
 * 所以两条路都给：调思考对两种都有用，调设置对前一种有用，调过还出现就是写死的太小，请用户反馈。
 * 不把数值写进文案（数值在错误的 maxTokens 字段上）：用户可能填 400、429、502 这种数，
 * 别处按报错文字里的状态码判断要不要重试 / 降级（如 shouldRetryMcpWithoutTools），会被误触发。
 */
export function outputLimitMessage(): string {
    return `模型没有写出正文：${OUTPUT_LIMIT_MARKER}，带思考的模型会先把额度用在思考上。`
        + '可以调低或关闭思考，或到 API 配置的「高级」里调大「私聊最大生成 Token」；调过仍然出现，请向我们反馈。';
}

/**
 * 推送横幅用的短句（主动消息 2.0 即时对话没写出回复时 Worker 直发的那条失败通知）。横幅放不下整段，
 * 详细的说法在聊天里那条系统消息上（outputLimitMessage）。
 */
export function outputLimitPushMessage(): string {
    return `模型没写出回复：${OUTPUT_LIMIT_MARKER}，可以调低思考或调大「私聊最大生成 Token」。`;
}

/** 识别短版文案用的片段：自检按它给「设置调不了」的建议，改文案时别动这几个字。 */
export const OUTPUT_LIMIT_FIXED_MARKER = '这项功能的上限是固定的';

/**
 * 一句话的短提示：提示条（toast）这类停几秒就消失的地方用。完整说明由报错日志进「查看报错」的自检。
 * fixed：这次的上限写死在功能里（错误上的 fixedLimit），不提用户调不到的设置。
 * 普通版与推送横幅同一句；推送那句由 Worker 打包，这里直接复用、不另写一份。
 */
export function outputLimitShortMessage(fixed = false): string {
    return fixed
        ? `模型没写出回复：${OUTPUT_LIMIT_MARKER}，${OUTPUT_LIMIT_FIXED_MARKER}，可以调低或关闭思考。`
        : outputLimitPushMessage();
}

/** 私聊里落的那条系统消息：只说原因和完整说明在哪，完整说明由同时弹出的报错自检给（不在聊天里再说一遍）。 */
export function outputLimitChatNote(): string {
    return `[没有生成回复：${OUTPUT_LIMIT_MARKER}。怎么调见顶部「查看报错」]`;
}

/** 短版本：上限是代码写死、用户调不了的调用点用。写死的都是四位数，带上数值不会撞状态码。 */
export function outputLimitMessageFixed(maxTokens?: number): string {
    return `模型没有写出正文：${OUTPUT_LIMIT_MARKER}${limitPart(maxTokens)}，带思考的模型会先把额度用在思考上。`
        + `${OUTPUT_LIMIT_FIXED_MARKER}，可以调低或关闭思考；仍然出现，请向我们反馈。`;
}

export interface OutputLimitError extends Error {
    __sullyOutputLimit: true;
    finishReason?: string;
    maxTokens?: number;
    /** 这次的上限写死在功能里（调用方声明的），消息是短版文案。 */
    fixedLimit?: true;
}

export function createOutputLimitError(options: { finishReason?: string; maxTokens?: number; message?: string; fixed?: boolean } = {}): OutputLimitError {
    const { finishReason, maxTokens, fixed } = options;
    return Object.assign(new Error(options.message ?? (fixed ? outputLimitMessageFixed(maxTokens) : outputLimitMessage())), {
        __sullyOutputLimit: true as const,
        ...(finishReason ? { finishReason } : {}),
        ...(Number.isFinite(maxTokens) ? { maxTokens } : {}),
        ...(fixed ? { fixedLimit: true as const } : {}),
    });
}

export function isOutputLimitError(error: unknown): error is OutputLimitError {
    return (error as { __sullyOutputLimit?: unknown } | null)?.__sullyOutputLimit === true;
}

/**
 * 提示条（toast）兜底：文字里出现整段的输出上限说明（通用版或短版）就换成一句话的短提示，其余原样。
 * 提示条只停三秒左右，读不完整段；完整说明靠调用点把原错误 console.error 出去，进「查看报错」的自检。
 * OSContext 的 addToast 统一过一遍，各处「X 失败：${e.message}」不用逐个改。
 */
export function shortenOutputLimitText(text: string): string {
    if (typeof text !== 'string' || !text.includes(OUTPUT_LIMIT_MARKER)) return text;
    const escape = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const [head, tail] = outputLimitMessageFixed().split(OUTPUT_LIMIT_MARKER);
    // 短版文案可能带「（这次是 N）」
    const fixedPattern = new RegExp(`${escape(head + OUTPUT_LIMIT_MARKER)}(?:（这次是 \\d+）)?${escape(tail)}`, 'g');
    return text.split(outputLimitMessage()).join(outputLimitShortMessage())
        .replace(fixedPattern, outputLimitShortMessage(true));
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
    return `接口连通，但${OUTPUT_LIMIT_MARKER}，模型没写出正文。可以调低或关闭思考，或在「高级」里调大「私聊最大生成 Token」后再测；调过仍然出现，请向我们反馈。`;
}

// ─── 有正文、但话说到一半就达到上限（回复被截断）───
// 这不算失败：内容照常保留、照常显示，只在界面上标一句。见 docs/api-call-log.md「回复被截断」。

/**
 * 这份 OpenAI 形状的响应是不是「有正文，结束原因是达到输出上限」，即话说到一半被截断。
 * 带 tool_calls 的中间轮不算；正文为空的归 isEmptyCompletionAtOutputLimit；只有思考被截断、正文完整的，
 * 结束原因不会是上限，也不算。
 */
export function isTruncatedCompletionAtOutputLimit(data: any): boolean {
    const choice = data?.choices?.[0];
    if (!choice || !isOutputLimitReason(readFinishReason(data))) return false;
    const message = choice.message ?? choice.delta;
    if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) return false;
    return !!splitInlineThinking(readAssistantMessage(message).content).content.trim();
}

/**
 * 被截断时界面上的统一短说明（气泡下的小字、提示、调用记录都用它）。
 * 含「回复被截断」这几个字：查看报错的自检按它归到「回复被截断，多半是输出上限不够」。
 * 写成函数：本文件会被打进 worker bundle 的文件引用，函数没人用时能摇掉。
 */
export function outputLimitTruncatedNote(): string {
    return '达到输出上限（max_tokens），回复被截断';
}

/** 能展开、能点开的地方配的去处提示（上限来自用户能调的设置时用）。 */
export function outputLimitTruncatedHint(): string {
    return '可以到 API 配置的「高级」里调大「私聊最大生成 Token」，或调低、关闭思考。';
}

/**
 * 回复被截断、这份内容不能用时的一句话：要求返回 JSON 的任务因截断而解析失败（替换「格式无法解析，请重试」，
 * 被截断时原样重试没用），或记忆归档拿到半句摘要、不存。直接说原因和去处。
 * fixed：上限写死在功能里。含「回复被截断」，自检据此归类。
 */
export function outputLimitIncompleteMessage(fixed = false): string {
    return `${outputLimitTruncatedNote()}，内容不完整。`
        + (fixed ? `${OUTPUT_LIMIT_FIXED_MARKER}，可以调低或关闭思考。` : '可以调低思考或调大「私聊最大生成 Token」。');
}

/**
 * 要求返回 JSON 等结构化结果的任务解析失败时，接在原报错后面：结束原因是达到上限就返回
 * 「（达到输出上限（max_tokens），回复被截断）」，否则空串，原报错一字不变。
 * 正文为空的也一并说明（声明了空正文可接受的调用点会走到这里）；带 tool_calls 的不算。
 */
export function describeOutputLimit(data: any): string {
    const message = data?.choices?.[0]?.message ?? data?.choices?.[0]?.delta;
    if (!isOutputLimitReason(readFinishReason(data))) return '';
    if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) return '';
    return `（${outputLimitTruncatedNote()}）`;
}

