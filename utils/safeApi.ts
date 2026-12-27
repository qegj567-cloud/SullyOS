/**
 * Safe API response parsing utilities.
 *
 * Prevents "Unexpected token <" crashes that happen when API proxies
 * return HTML error pages (CloudFlare, nginx 502/503, rate limits)
 * instead of JSON responses.
 */

// 同时挂两套日志：
//   - devDebug 的 api 类目（开发者勾「API」复制 / 下载导出）
//   - 全局 fetch 拦截器 + apiCallLog（用户在「设置 → API 调用记录」里看）
// 后者的 meta 通过下面 safeFetchJson 的第 5 个参数挂到 __sullyMeta 上传出去。
import { appendDevDebugApiLog, makeDebugLogger } from './devDebug';
import { getApiCallAmbientContext, recordApiCall, type ApiCallMeta } from './apiCallLog';
import { resolveBlobRefsInRequestBody } from './apiBlobRefs';
import { waitForPalaceRequest } from './memoryPalace/maintenanceMode';
import { fetchLlm } from './anthropicApi';
import { isAnthropicEndpoint, readLlmResponseText, statusInOkBody, type LlmRequestInit, type LlmResponseInfo } from './llmEndpoint';
import { normalizeAssistantCompletion, readAssistantMessage, splitInlineThinking } from './assistantThinking';
import { summarizeHtmlErrorBody } from './networkFailureDiagnosis';
import { createOutputLimitError, isEmptyCompletionAtOutputLimit, isOutputLimitError, readFinishReason, readRequestMaxTokens } from './outputLimit';
import { hasProviderConsent } from './providerConsent';
import { annotateFailure, explainFailure, isNotRetryable, isShownInPlace, type RetryTicket, type RetryTicketInit, type ShownInPlaceInit } from './requestFailure';
import { LLM_RETRY_LIMIT, llmRetryDelay, type LlmFailure } from './llmRetry';
import { announceLlmRetry } from './llmRetryNotice';
import { sleep } from './abortSignal';

const log = makeDebugLogger('api', 'SafeAPI');

export function isChatCompletionUrl(url: string): boolean {
    return url.includes('/chat/completions') || isAnthropicEndpoint(url);
}

/**
 * 调用方对输出上限的两种声明，默认都不声明：达到输出上限且没有正文时抛 OutputLimitError（通用文案），
 * 见 utils/outputLimit.ts。
 * - allowEmptyAtOutputLimit：这次请求的空正文是正常结果（比如模型可以选择不说话），照旧返回。
 * - fixedOutputLimit：这次的上限写死在代码里、用户在设置里调不了，抛的错误换成短版文案
 *   （outputLimitMessageFixed，不让用户去调「私聊最大生成 Token」），错误上带 fixedLimit。
 */
export interface OutputLimitOptions {
    allowEmptyAtOutputLimit?: boolean;
    fixedOutputLimit?: boolean;
}

/** safeFetchJson 的请求参数：在 LlmRequestInit 上可以多挂上面两种声明。 */
export type SafeFetchInit = LlmRequestInit & ShownInPlaceInit & {
    __sullyAllowEmptyOutput?: boolean;
    __sullyFixedOutputLimit?: boolean;
    /** Keep an archive request's deadline active until the entire response body has arrived. */
    __sullyTimeoutIncludesBody?: boolean;
    /**
     * 对话请求失败后最多自动再发几次，不传按 utils/llmRetry.ts。只给三种情况用：测试连接（传 0，要看这一次的真实结果）；
     * 失败有现成替代、等重试反而更糟的（传 0）；调用方自己会改请求体再发的（那几个状态码传 0，先改再发，不原样白等）。
     */
    __sullyAutoRetries?: number | ((status: number) => number);
    /** 与用户正等着的请求共用一个 signal 的后台请求（情绪评估）：等重试时不在界面上显示。 */
    __sullyQuietRetry?: boolean;
};

/**
 * 达到输出上限、正文为空、也没有 tool_calls 时抛带标记的错误。
 * 空正文但结束原因不是上限（stop 等）不在这里管，行为照旧交给调用方。
 */
function assertOutputNotCutOff(data: any, maxTokens: number | undefined, options?: OutputLimitOptions): void {
    if (options?.allowEmptyAtOutputLimit || !isEmptyCompletionAtOutputLimit(data)) return;
    throw createOutputLimitError({ finishReason: readFinishReason(data), maxTokens, fixed: options?.fixedOutputLimit });
}

async function readResponseBody(response: Response, info?: LlmResponseInfo, onChunk?: () => void): Promise<any> {
    const text = onChunk && response.body?.getReader
        ? await readTextByChunk(response.body, onChunk)
        : await readLlmResponseText(response, info);
    return parseRawBodyText(text, response.status, response.headers.get('content-type'));
}

/** 拿到响应之后的失败：状态码和原因带给调用方。没拿到响应的（断网、超时）由拦截器直接写在错误上。 */
function annotateReadFailure(error: unknown, response: Response): void {
    const httpStatus = response.ok ? undefined : response.status;
    annotateFailure(error, { httpStatus, advice: explainFailure(response, error, httpStatus) });
}

async function readTextByChunk(body: ReadableStream<Uint8Array>, onChunk: () => void): Promise<string> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        onChunk();
        text += decoder.decode(value, { stream: true });
    }
}

/**
 * Parse a fetch Response as JSON safely (text-first, then JSON.parse).
 * 对话响应达到输出上限且没有正文时抛 OutputLimitError（options 可声明空正文可接受）。
 */
export async function safeResponseJson(response: Response, info?: LlmResponseInfo, options?: OutputLimitOptions & {
    /** 仅在流式正文或思考有实质增量时通知，不传递内容。 */
    onStreamProgress?: () => void;
}): Promise<any> {
    const progress = options?.onStreamProgress;
    const notify = (delta: string) => { if (delta.trim()) progress?.(); };
    let data: any;
    try {
        data = progress && response.ok
            ? await readBodyWithStreaming(response, { onDelta: notify, onReasoningDelta: notify }, info)
            : await readResponseBody(response, info);
    } catch (e) {
        annotateReadFailure(e, response);
        throw e;
    }
    assertOutputNotCutOff(data, undefined, options);
    return data;
}

/** 判断响应是否是 SSE；兼容 OpenRouter 在首个 data 事件前发送的 ": OPENROUTER PROCESSING" 注释。 */
export function isSseResponseText(text: string, contentType?: string | null): boolean {
    const firstLine = text
        .split(/\r?\n/)
        .map(line => line.trimStart())
        .find(line => line.length > 0) || '';
    const hasSseField = firstLine.startsWith('data:')
        || firstLine.startsWith(':')
        || firstLine.startsWith('event:')
        || firstLine.startsWith('id:')
        || firstLine.startsWith('retry:');
    if (hasSseField) return true;
    // 个别代理会把整包 JSON 错标成 text/event-stream；明确的 JSON/HTML 起始符优先。
    if (/^[{["<]/.test(firstLine)) return false;
    return contentType?.toLowerCase().includes('text/event-stream') === true;
}

/**
 * 解析不了的响应体怎么写进错误消息。错误会进日志和「查看报错」，2xx 的响应体可能就是模型写的正文，只写它长什么样；
 * 其余状态码的是网关或服务商给的说明，照原样带上开头，排查靠它。
 */
const describeUnparsedBody = (text: string, status: number): string => {
    const flat = text.replace(/\s+/g, ' ').trim();
    if (status < 200 || status >= 300) return flat.slice(0, 160);
    return `共 ${flat.length} 字，以${/^[{["]/.test(flat) ? `「${flat[0]}」` : '文字'}开头`;
};

/** safeResponseJson 的纯文本内核：HTML/空响应/SSE/JSON 判定与解析（流式路径复用） */
function parseRawBodyText(text: string, status: number, contentType?: string | null): any {
    // Detect HTML / XML responses
    const trimmed = text.trimStart();
    if (trimmed.startsWith('<')) {
        const { headline } = summarizeHtmlErrorBody(trimmed);
        throw new Error(
            `API返回了HTML而非JSON (HTTP ${status}): ${headline}`
        );
    }

    // Empty body
    if (!trimmed) {
        throw new Error(`API返回了空响应 (HTTP ${status})`);
    }

    // SSE / 流式响应（有些 OpenAI 兼容代理无视 stream:false 强行流式返回）：
    // 注释/心跳行（以 ":" 开头）由 SseAssembler 忽略，data 事件照常拼成完整 content。
    if (isSseResponseText(text, contentType)) {
        const assembled = parseSseToCompletion(text);
        if (assembled) return assembled;
        const events = text
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(line => line.length > 0 && !line.startsWith(':'));
        throw new Error(
            events.length > 0
                ? `API流式响应未返回有效数据 (HTTP ${status}): ${events.length} 行事件，${describeUnparsedBody(events.join(' ').replace(/^data:\s*/, ''), status)}`
                : `API流式响应未返回有效数据 (HTTP ${status})：仅收到连接心跳或空流`
        );
    }

    try {
        return normalizeAssistantCompletion(JSON.parse(text));
    } catch (e) {
        if (/^(?:import\s|export\s|\(function\b|!function\b|var\s+[A-Za-z_$]|const\s+[A-Za-z_$]|\/\*!)/.test(trimmed)) {
            throw new Error(
                `API返回了无效JSON (HTTP ${status})：收到的是前端脚本代码，请检查 API 地址是否填成了网页地址`
            );
        }
        throw new Error(
            `API返回了无效JSON (HTTP ${status}): ${describeUnparsedBody(trimmed, status)}`
        );
    }
}

export interface SseStreamErrorInfo {
    message: string;
    status?: number;
    rawError?: any;
    /** 报错之前是否已经输出过正文、思考或工具调用。 */
    hadOutput?: boolean;
}

function hasMeaningfulSseError(val: unknown, depth = 0): boolean {
    if (val == null || val === false || val === '' || val === 0) return false;
    if (typeof val === 'string') return val.trim().length > 0;
    if (typeof val === 'object') {
        if (depth > 3) return false;
        if (Array.isArray(val)) return val.some((item) => hasMeaningfulSseError(item, depth + 1));
        const rec = val as Record<string, unknown>;
        const entries = Object.entries(rec);
        if (entries.length === 0) return false;
        if ((rec.code === 0 || rec.code === '0') && !hasMeaningfulSseError(rec.message, depth + 1) && !hasMeaningfulSseError(rec.msg, depth + 1) && !hasMeaningfulSseError(rec.detail, depth + 1) && !hasMeaningfulSseError(rec.error, depth + 1)) {
            return false;
        }
        return entries.some(([k, v]) => {
            if ((k === 'code' || k === 'status') && (v === 0 || v === '0' || v === 200 || v === '200')) return false;
            return hasMeaningfulSseError(v, depth + 1);
        });
    }
    return true;
}

/**
 * 扫描原始 SSE 文本中是否包含上游在 `200 OK` 流内下发的错误帧（如 `data: {"error": ...}` 或 `event: error`）。
 * 只要流未产生正常的 `finish_reason` 结束信号且确有明确错误帧，即判定为流内接口失败，用于升级流重包与拦截器诊断归因。
 */
export function extractSseStreamError(raw: string): SseStreamErrorInfo | null {
    const asm = new SseAssembler();
    for (const line of raw.split(/\r?\n/)) asm.feedLine(line);
    return !asm.hasNormalFinish ? asm.streamErrorInfo : null;
}

/** 200 的整包 JSON 里装着报错、没有正文，又写明了状态码：按那个状态码算失败，和云端一致。没写状态码的返回 null，照旧交给调用方。 */
export function readOkBodyError(data: any): SseStreamErrorInfo | null {
    if (!data || typeof data !== 'object' || data.choices?.length) return null;
    const status = statusInOkBody(data);
    return status ? { message: formatApiErrorPayload(data, status), status, rawError: data.error ?? data, hadOutput: false } : null;
}

/**
 * 把 OpenAI 兼容的 SSE 流响应合成一个普通 chat/completion 响应对象。
 *
 * 支持两种形态：
 *  1. delta 流：每个 chunk 的 choices[0].delta.content 是增量片段，拼接起来
 *  2. 一次性 SSE：choices[0].message.content 直接就是全部内容（少见）
 *
 * 返回 { choices: [{ message: { content, role }, finish_reason }], ... } 方便上游
 * 用现有的 data.choices[0].message.content 路径消费，无需改调用点。
 */
export function parseSseToCompletion(raw: string): any | null {
    const asm = new SseAssembler();
    // 按行切，逐行找 "data: " 开头（允许 \r\n、空行分隔）
    for (const line of raw.split(/\r?\n/)) asm.feedLine(line);
    return asm.finish();
}

/**
 * OpenAI 兼容 SSE 流的增量拼装器。
 * feedLine 逐行喂入（分别返回本行的正文与思考增量），finish 合成完整 completion 对象。
 * parseSseToCompletion（整包路径）和 readBodyWithStreaming（真流式路径）共用这一份，
 * 保证两条路对 delta / message / tool_calls 分片的处理完全一致。
 */
interface SseFeedDelta {
    content: string;
    reasoning: string;
    /** The provider has explicitly finished this completion. */
    done: boolean;
}

class SseAssembler {
    private anthropicContent: any[] | undefined;
    private anthropicThinking: any[] | undefined;
    content = '';
    private role = 'assistant';
    private finishReason: string | null = null;
    private firstChunk: any = null;
    private usage: any = undefined;
    private gotAnyChunk = false;
    // tool_calls 流式分片: OpenAI 约定按 index 分组, id/name 在首片, arguments 逐片拼接。
    // 不拼的话开了 stream 的工具模式(瑞幸/MCP)会静默丢掉全部工具调用。
    private toolCalls: any[] = [];
    // 思考通道: DeepSeek/Gemini 系走 delta.reasoning_content, OpenRouter 走 delta.reasoning,
    // 部分 Claude 官转(CC 渠道)走 delta.thinking 或分块 content(数组里 type:'thinking')。
    // 丢掉它 = 开思考链的角色"不出思维链"(后处理从 message.reasoning_content 抽取),
    // 且 extractAssistantText 的 reasoning 兜底失效(思考模型把全部
    // 输出塞进 reasoning 时表现为空回复→重试→巨慢)。2026-07 全局流式上线后被放大成必现。
    private reasoning = '';
    private deltaKeys = new Set<string>();
    private nextEventIsError = false;
    private streamError: SseStreamErrorInfo | null = null;

    get streamErrorInfo(): SseStreamErrorInfo | null {
        return this.streamError;
    }

    get hasNormalFinish(): boolean {
        return Boolean(this.finishReason);
    }

    private get hasOutput(): boolean {
        return !!(this.content || this.reasoning || this.toolCalls.length);
    }

    /** 喂一行 SSE 文本，分别返回正文与思考增量（没有则为空串）。 */
    feedLine(line: string): SseFeedDelta {
        const trimmedLine = line.trim();
        if (!trimmedLine) {
            this.nextEventIsError = false;
            return { content: '', reasoning: '', done: false };
        }
        if (trimmedLine.startsWith('event:')) {
            this.nextEventIsError = trimmedLine.slice(6).trim().toLowerCase() === 'error';
            return { content: '', reasoning: '', done: false };
        }
        if (!line.startsWith('data:')) return { content: '', reasoning: '', done: false };
        const isErrorEvent = this.nextEventIsError;
        this.nextEventIsError = false;
        const payload = line.slice(5).trim();
        if (!payload) return { content: '', reasoning: '', done: false };
        if (payload === '[DONE]') return { content: '', reasoning: '', done: true };
        let chunk: any;
        try {
            chunk = JSON.parse(payload);
        } catch {
            if (isErrorEvent) {
                this.streamError = { message: payload.slice(0, 240), hadOutput: this.hasOutput };
                return { content: '', reasoning: '', done: true };
            }
            return { content: '', reasoning: '', done: false };
        }
        return this.feedChunk(chunk, isErrorEvent);
    }

    feedChunk(chunk: any, isErrorEvent = false): SseFeedDelta {
        const choice = chunk?.choices?.[0];
        // OpenRouter / OneAPI / LiteLLM / DeepSeek 等中转常在 HTTP 200 流内下发 `{"error": ...}` 或 `event: error`；
        // 注意排除部分网关在正常 chunk 上附带的 `"error": ""` / `"error": {}` / `"error": {"code": 0}` 占位字段。
        if (isErrorEvent || chunk?.type === 'error' || hasMeaningfulSseError(chunk?.error) || hasMeaningfulSseError(choice?.error)) {
            const rawErr = chunk?.error ?? choice?.error ?? chunk;
            const rawStatus = Number(
                (rawErr && typeof rawErr === 'object' ? (rawErr.status ?? rawErr.http_status ?? rawErr.code) : undefined)
                ?? chunk?.status,
            );
            const inferredStatus = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599
                ? rawStatus
                : undefined;
            const message = formatApiErrorPayload(
                typeof rawErr === 'object' && rawErr !== null && rawErr !== chunk && !('error' in rawErr) ? { error: rawErr } : rawErr,
                inferredStatus || 502,
            );
            this.streamError = {
                message,
                ...(inferredStatus ? { status: inferredStatus } : {}),
                rawError: rawErr,
                hadOutput: this.hasOutput,
            };
            return { content: '', reasoning: '', done: true };
        }
        if (!choice && !chunk?.usage) return { content: '', reasoning: '', done: false };
        this.gotAnyChunk = true;
        if (!this.firstChunk) this.firstChunk = chunk;
        // OpenAI 流式 usage 在最后一个 chunk（include_usage=true 时），也可能出现在中途；
        // 始终取最后一个非空的 usage，兼容各家代理。
        if (chunk.usage) this.usage = chunk.usage;
        if (!choice) return { content: '', reasoning: '', done: false };
        let delta = '';
        let reasoningDelta = '';
        // delta 路径（OpenAI 流式常见）
        if (choice.delta) {
            if (Array.isArray(choice.delta.anthropic_content)) this.anthropicContent = choice.delta.anthropic_content;
            if (Array.isArray(choice.delta.anthropic_thinking)) this.anthropicThinking = choice.delta.anthropic_thinking;
            for (const k of Object.keys(choice.delta)) this.deltaKeys.add(k);
            const parts = readAssistantMessage(choice.delta);
            delta = parts.content;
            reasoningDelta = parts.reasoning;
            this.content += delta;
            this.reasoning += reasoningDelta;
            if (choice.delta.role) this.role = choice.delta.role;
            if (Array.isArray(choice.delta.tool_calls)) {
                for (const frag of choice.delta.tool_calls) {
                    const idx = frag.index ?? 0;
                    if (!this.toolCalls[idx]) this.toolCalls[idx] = { id: '', type: 'function', function: { name: '', arguments: '' } };
                    if (frag.id) this.toolCalls[idx].id = frag.id;
                    if (frag.type) this.toolCalls[idx].type = frag.type;
                    if (frag.function?.name) this.toolCalls[idx].function.name += frag.function.name;
                    if (frag.function?.arguments) this.toolCalls[idx].function.arguments += frag.function.arguments;
                }
            }
        }
        // message 路径（一次性 SSE，不常见但兼容）
        else if (choice.message) {
            const parts = readAssistantMessage(choice.message);
            delta = parts.content;
            reasoningDelta = parts.reasoning;
            this.content += delta;
            this.reasoning += reasoningDelta;
            if (choice.message.role) this.role = choice.message.role;
            if (Array.isArray(choice.message.tool_calls)) this.toolCalls.push(...choice.message.tool_calls);
        }
        if (choice.finish_reason) this.finishReason = choice.finish_reason;
        return { content: delta, reasoning: reasoningDelta, done: Boolean(choice.finish_reason) };
    }

    get reasoningContent(): string {
        return this.reasoning;
    }

    finish(): any | null {
        // 流内明确收到上游错误且未产出完整正常结束（无 finish_reason）：直接抛出带标记的 API 错误，防止截断半截文本或空回复被误当成功入库
        if (this.streamError && !this.finishReason) {
            const statusPart = this.streamError.status ? ` ${this.streamError.status}` : '';
            throw Object.assign(
                new Error(`API Error${statusPart}: ${this.streamError.message}`),
                { __sullyUpstreamStreamError: true, httpStatus: this.streamError.status, __sullyHadOutput: this.streamError.hadOutput },
            );
        }
        if (!this.gotAnyChunk) return null;
        // 取证探针: 思考没抓到时把渠道实际用的 delta 字段名单打出来, 下一轮排查直接看名单。
        // (开思考的请求思考却为空 = 大概率又是没见过的字段形状)
        if (!this.reasoning && this.deltaKeys.size > 0) {
            console.log(`🔎 [SSE] 本条流的 delta 字段: ${[...this.deltaKeys].join(', ')}${this.content ? '' : ' (且正文为空!)'}`);
        }
        // 合成兼容结构
        return normalizeAssistantCompletion({
            id: this.firstChunk?.id || 'sse-assembled',
            object: 'chat.completion',
            created: this.firstChunk?.created || Math.floor(Date.now() / 1000),
            model: this.firstChunk?.model || '',
            choices: [{
                index: 0,
                message: {
                    role: this.role,
                    content: this.content,
                    ...(this.reasoning ? { reasoning_content: this.reasoning } : {}),
                    ...(this.anthropicThinking ? { anthropic_thinking: this.anthropicThinking } : {}),
                    ...(this.anthropicContent ? { anthropic_content: this.anthropicContent } : {}),
                    ...(this.toolCalls.length ? {
                        tool_calls: this.toolCalls.filter(Boolean).map((tc, i) => ({ ...tc, id: tc.id || `call_sse_${i}` })),
                    } : {}),
                },
                finish_reason: this.finishReason,
            }],
            usage: this.usage || this.firstChunk?.usage,
        });
    }
}

/** 流式正文这么久没有新数据才算卡死。不低于这个数：有些模型思考时一个字节都不发，调用点的超时是按「多久有响应」定的，直接拿来用会误杀。 */
const STREAM_STALL_MS = 180_000;

/** safeFetchJson 的可选观测钩子；正文增量仅在响应确实是 SSE 流时触发。 */
export interface StreamHooks {
    /** Transport response only, not proof that any model text has arrived. */
    onResponseHeaders?: (info: { status: number; streaming: boolean }) => void;
    /**
     * 每收到一段正文增量时回调。fullText 是**本次尝试**累计的完整正文——
     * 自动重试只发生在一个字都没出的时候，所以同一次调用里不会先后收到两条流的内容。
     */
    onDelta?: (delta: string, fullText: string) => void;
    /** 每收到一段原生 reasoning 增量时回调；渠道不发送 reasoning 时不会触发。 */
    onReasoningDelta?: (delta: string, fullReasoning: string) => void;
    /** 收到第一个正文增量时回调一次（TTFT 参考点） */
    onFirstDelta?: () => void;
}

/**
 * 真·流式读取响应体：边到边解析 SSE 行并回调 onDelta。
 * 支持 data 事件前先到达的 SSE 注释/心跳；代理无视 stream:true 返回整包 JSON / HTML
 * 错误页时，自动退化为累积全文后走 parseRawBodyText —— 与非流式路径行为一致。
 */
async function readBodyWithStreaming(
    response: Response,
    hooks: StreamHooks,
    info?: LlmResponseInfo,
    timing?: { firstDeltaMs?: number },
    startedAt?: number,
    onChunk?: () => void,
): Promise<any> {
    if (!response.body?.getReader) return readResponseBody(response, info, onChunk);
    if (info) {
        info.status = response.status;
        info.bodyRead = false;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const asm = new SseAssembler();
    let raw = '';           // 全量原始文本（退化路径 / SSE 解析失败时兜底）
    let pending = '';       // SSE 模式下未消费完的半行缓冲
    let mode: 'undecided' | 'sse' | 'raw' = 'undecided';
    let sawFirstDelta = false;
    let sawTerminalEvent = false;
    const contentType = response.headers.get('content-type');

    const emit = (delta: SseFeedDelta) => {
        if (delta.done) sawTerminalEvent = true;
        if (delta.content) {
            if (!sawFirstDelta) {
                sawFirstDelta = true;
                if (timing && startedAt) timing.firstDeltaMs = Date.now() - startedAt;
                try { hooks.onFirstDelta?.(); } catch { /* 回调异常不拦截流 */ }
            }
            try { hooks.onDelta?.(delta.content, asm.content); } catch { /* 回调异常不拦截流 */ }
        }
        if (delta.reasoning) {
            try { hooks.onReasoningDelta?.(delta.reasoning, asm.reasoningContent); } catch { /* 回调异常不拦截流 */ }
        }
    };

    const consumeLines = () => {
        const lastNl = pending.lastIndexOf('\n');
        if (lastNl < 0) return;
        const complete = pending.slice(0, lastNl);
        pending = pending.slice(lastNl + 1);
        for (const line of complete.split(/\r?\n/)) emit(asm.feedLine(line));
    };

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        onChunk?.();
        const textChunk = decoder.decode(value, { stream: true });
        raw += textChunk;
        if (mode === 'undecided') {
            const t = raw.trimStart();
            if (!t) continue;
            if (isSseResponseText(raw, contentType)) {
                mode = 'sse';
                pending = raw;
            } else if (/^[{["<]/.test(t) || /\r?\n/.test(t)) {
                // 明确是整包 JSON/HTML，或首行已经完整且不是 SSE。
                mode = 'raw';
            } else {
                // 首块可能只含 "d"/"da" 等 SSE 字段名前缀，等下一块再判断。
                continue;
            }
        } else if (mode === 'sse') {
            pending += textChunk;
        }
        if (mode === 'sse') consumeLines();
        if (sawTerminalEvent) {
            // A few OpenAI-compatible Claude proxies send [DONE]/finish_reason but
            // keep the HTTP socket alive. The completion is already whole; waiting
            // for reader.done would leave the Qixi loader spinning forever.
            // The API log may still be consuming a clone. Its branch can keep
            // cancel() pending even though this reader has received the end.
            void reader.cancel().catch(() => {});
            break;
        }
    }
    if (info) info.bodyRead = true;
    const tail = decoder.decode();
    if (tail) {
        raw += tail;
        if (mode === 'sse') pending += tail;
    }
    if (mode === 'sse') {
        consumeLines();
        if (pending.trim()) emit(asm.feedLine(pending.trim()));
        const assembled = asm.finish();
        if (assembled) return assembled;
        // 一个 chunk 都没解析出来 → 按原始文本兜底
    }
    return parseRawBodyText(raw, response.status, contentType);
}

/**
 * 把非 2xx 响应体里的错误详情提取成可读字符串：
 * - 避免 `data.error` 是无 `.message` 的对象时拼出 `[object Object]`；
 * - 保留 `error.code` / `error.type` / `error.param` / `error.details`；
 * - 兼容 FastAPI / vLLM / 自建中转常见的顶层 `detail` / `message` / `msg`。
 */
export function formatApiErrorPayload(data: any, status: number): string {
    if (data == null) return `HTTP ${status}`;
    if (typeof data === 'string') return data.trim() || `HTTP ${status}`;
    if (typeof data !== 'object') return String(data) || `HTTP ${status}`;

    // 兼容 Google Gemini / Vertex 等返回顶层 JSON 数组 `[{"error": {...}}]` 的接口
    if (Array.isArray(data)) {
        const parts = data
            .slice(0, 3)
            .map(item => formatApiErrorPayload(item, status))
            .filter(text => Boolean(text) && text !== `HTTP ${status}`);
        return parts.join('; ') || `HTTP ${status}`;
    }

    const stringifyExtra = (val: unknown): string => {
        if (val == null || val === '') return '';
        if (typeof val === 'string') return val.trim().slice(0, 300);
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
        if (Array.isArray(val)) {
            const items = val
                .slice(0, 4)
                .map((item: any) => {
                    if (item && typeof item === 'object') {
                        const msg = typeof item.msg === 'string' ? item.msg.trim()
                            : typeof item.message === 'string' ? item.message.trim() : '';
                        const loc = Array.isArray(item.loc) ? item.loc.map(String).join('.') : '';
                        if (msg) return loc ? `${loc}: ${msg}` : msg;
                    }
                    return typeof item === 'string' ? item.trim() : '';
                })
                .filter(Boolean);
            if (items.length > 0) return items.join('; ').slice(0, 300);
        }
        try {
            return JSON.stringify(val).slice(0, 300);
        } catch {
            return '';
        }
    };

    const err = data.error;
    if (typeof err === 'string' && err.trim()) {
        const extra = typeof data.detail === 'string' && data.detail.trim() ? ` (${data.detail.trim().slice(0, 200)})` : '';
        return `${err.trim()}${extra}`;
    }
    if (Array.isArray(err)) {
        const formattedArr = formatApiErrorPayload(err, status);
        if (formattedArr && formattedArr !== `HTTP ${status}`) return formattedArr;
    }
    if (err && typeof err === 'object' && !Array.isArray(err)) {
        const message = typeof err.message === 'string' && err.message.trim()
            ? err.message.trim()
            : (typeof err.msg === 'string' ? err.msg.trim() : '');
        const code = typeof err.code === 'string' || typeof err.code === 'number' ? String(err.code).trim() : '';
        const type = typeof err.type === 'string' ? err.type.trim() : '';
        const statusStr = typeof err.status === 'string' ? err.status.trim() : '';
        const param = typeof err.param === 'string' && err.param.trim() ? `param=${err.param.trim()}` : '';
        const details = stringifyExtra(err.details ?? err.detail ?? err.data ?? err.error_description ?? err.reason);

        const tags = [code, type !== code ? type : '', statusStr && statusStr !== code && statusStr !== type ? statusStr : '', param]
            .filter((t) => t && !message.includes(t));
        const tagSuffix = tags.length > 0 ? ` [${tags.join(', ')}]` : '';
        const detailSuffix = details && !message.includes(details) ? ` (${details})` : '';

        if (message) {
            return `${message}${tagSuffix}${detailSuffix}`;
        }
        const fallbackStructured = `${tags.join(', ')}${detailSuffix}`.trim();
        if (fallbackStructured) return fallbackStructured;
        return stringifyExtra(err) || `HTTP ${status}`;
    }

    if (Array.isArray(data.errors) && data.errors.length > 0) {
        const errItems = data.errors
            .slice(0, 3)
            .map((item: any) => typeof item === 'string' ? item.trim() : (typeof item?.message === 'string' ? item.message.trim() : ''))
            .filter(Boolean);
        if (errItems.length > 0) return errItems.join('; ');
    }

    const baseRespMsg = typeof data?.base_resp?.status_msg === 'string' ? data.base_resp.status_msg.trim() : '';
    const topMessage = typeof data.message === 'string' ? data.message.trim()
        : typeof data.msg === 'string' ? data.msg.trim()
            : baseRespMsg;
    const topDetail = stringifyExtra(data.detail ?? data.details);
    const topCode = typeof data.code === 'string' || typeof data.code === 'number'
        ? String(data.code).trim()
        : (typeof data?.base_resp?.status_code === 'number' && data.base_resp.status_code !== 0 ? String(data.base_resp.status_code) : '');
    if (topMessage) {
        const codePart = topCode && !topMessage.includes(topCode) ? ` [${topCode}]` : '';
        const detailPart = topDetail && !topMessage.includes(topDetail) ? ` (${topDetail})` : '';
        return `${topMessage}${codePart}${detailPart}`;
    }
    if (topDetail) {
        return topCode && !topDetail.includes(topCode) ? `${topDetail} [${topCode}]` : topDetail;
    }

    return `HTTP ${status}`;
}

/**
 * 把一次对话请求的失败归成 utils/llmRetry.ts 认的样子。没拿到响应的（断网、超时、停止）、读到一半断开的、
 * 出过内容的都返回 null，一律不再发。failureBody 是非 2xx 响应的原文。
 */
function readChatFailure(error: any, elapsedMs: number, response: Response | undefined, failureBody: string | undefined): Omit<LlmFailure, 'retried'> | null {
    if (response && !response.ok && failureBody !== undefined && !isNotRetryable(response)) {
        return { status: response.status, elapsedMs, body: failureBody, retryAfter: response.headers.get('retry-after') };
    }
    if (error?.__sullyUpstreamStreamError && error.httpStatus && error.__sullyHadOutput === false) {
        return { status: error.httpStatus, elapsedMs, body: String(error.message) };
    }
    return null;
}

/**
 * Fetch with automatic retry, returning the parsed JSON data directly.
 * 对话请求只在服务商还没开始生成时自动再发（utils/llmRetry.ts，docs/api-call-log.md「自动重试」），maxRetries 对它无效；
 * 其他端点按 maxRetries 重试 429、500、502、503、504 和断网。
 *
 * `timeoutMs`：每次尝试的硬超时。如果调用方没在 options.signal 里自带 AbortController，
 * 这里会给每次 attempt 起一个内部 AbortController，超时就 abort，避免提供方 stall
 * 住整个页面（用户误以为卡死，只能重新打开网页）。0 / 未传 = 不超时。
 * 等到响应头为止；自己开了流式的请求，读正文期间改按「多久没有新数据」计时（不低于 STREAM_STALL_MS）。
 *
 * 失败时错误上带 httpStatus 和 advice（utils/requestFailure.ts），界面用 describeGenerationError 换成说明。
 */
export async function safeFetchJson(
    url: string,
    options: SafeFetchInit,
    maxRetries: number = 2,
    timeoutMs: number = 0,
    /** 可选：补充「哪个 App / 哪个角色 / 用途」到 API 调用记录（设置 → API 调用记录）。 */
    meta?: ApiCallMeta,
    /** 可选：流式增量回调（请求体带 stream:true 时传入才有意义；响应不是 SSE 时静默不触发）。 */
    streamHooks?: StreamHooks,
): Promise<any> {
    const retryableStatuses = new Set([429, 500, 502, 503, 504]);
    let lastError: Error | null = null;
    const urlStr = String(url);
    const isChat = isChatCompletionUrl(urlStr);
    // 只管非对话端点；对话请求在下面的 catch 里另按 llmRetryDelay 判断
    const automaticRetryLimit = isChat ? 0 : Math.max(0, Math.floor(Number(maxRetries) || 0));

    // 显式 meta 挂到 RequestInit 给全局 fetch 兜底；同时快照环境标签，避免长响应期间
    // 用户切 App 后被错标。safeFetchJson 与全局拦截器以 requestId 原子去重。
    const metaOptions: RequestInit = meta ? { ...options, __sullyMeta: meta } as RequestInit : options;
    const logMeta = meta || getApiCallAmbientContext();

    // 图片在本机存成 `blobref:` 令牌，发出去对面读不懂——在这里统一还原成 data URL。
    // 各处构造请求的地方就不用各记一遍这件事了（详见 utils/apiBlobRefs.ts）。
    // 循环外做一次：重试用的是同一份 body。
    const resolvedBody = await resolveBlobRefsInRequestBody(metaOptions.body);
    const sendOptions: RequestInit = resolvedBody === metaOptions.body
        ? metaOptions
        : { ...metaOptions, body: resolvedBody as BodyInit };

    for (let attempt = 0; attempt <= (isChat ? LLM_RETRY_LIMIT : automaticRetryLimit); attempt++) {
        if (meta?.appName === '记忆宫殿') await waitForPalaceRequest(options.signal ?? undefined);
        // 全局 fetch 拦截器和这里的“已解析响应兜底”共享 ID。前者覆盖裸 fetch，
        // 后者不依赖 Response.clone()，避免部分 iOS/WebView 克隆流不结束时漏记。
        const requestId = `api-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        // 每次 attempt 建一个独立的 AbortController（仅用于 timeout）
        // 调用方自己的 options.signal 仍然有效，两者任一触发就 abort
        let settleTicket!: (willRetry: boolean) => void;
        const ticket: RetryTicket = { willRetry: new Promise(resolve => { settleTicket = resolve; }) };
        let attemptOptions = { ...sendOptions, __sullyApiCallId: requestId, ...(isChat ? { __sullyRetryTicket: ticket, __sullyRetryHandled: true } : {}) } as RetryTicketInit;
        let timeoutHandle: any = null;
        const callerSignal = options.signal;
        let forwardAbort: (() => void) | undefined;
        let onBodyChunk: (() => void) | undefined;
        const ac = timeoutMs > 0 ? new AbortController() : undefined;
        if (ac) {
            const timeoutReason = options.__sullyTimeoutIncludesBody ? '归档提取请求超时，请检查连接后重试' : `timeout ${timeoutMs}ms`;
            timeoutHandle = setTimeout(() => ac.abort(Object.assign(new Error(timeoutReason), { name: 'TimeoutError' })), timeoutMs);
            if (callerSignal) {
                // 串联外部 signal：外部 abort 也触发内部
                if (callerSignal.aborted) {
                    clearTimeout(timeoutHandle);
                    throw callerSignal.reason ?? new DOMException('aborted', 'AbortError');
                }
                forwardAbort = () => ac.abort(callerSignal.reason);
                callerSignal.addEventListener('abort', forwardAbort, { once: true });
            }
            // signal 换掉之后拦截器认不出是哪一轮生成，改成显式标记
            attemptOptions = { ...attemptOptions, signal: ac.signal, ...(isShownInPlace(options) ? { __sullyShownInPlace: true } : {}) } as RequestInit;
        }
        const attemptStartedAt = Date.now();
        let response: Response | undefined;
        let failedAfterMs = 0;
        let failureBody: string | undefined;
        try {
            response = await fetchLlm(url, attemptOptions);
            if (ac && !options.__sullyTimeoutIncludesBody) {
                clearTimeout(timeoutHandle);
                // 调用方自己开的流式：响应头一到就停表的话，正文中途卡死会一直等下去。改按「多久没有新数据」计时，还在出字就不停。
                if (response.ok && response.headers.get('content-type')?.toLowerCase().includes('text/event-stream')) {
                    const stallMs = Math.max(timeoutMs, STREAM_STALL_MS);
                    onBodyChunk = () => {
                        clearTimeout(timeoutHandle);
                        timeoutHandle = setTimeout(() => ac.abort(Object.assign(new Error(`timeout ${stallMs}ms without data`), { name: 'TimeoutError' })), stallMs);
                    };
                    onBodyChunk();
                }
            }
            failedAfterMs = Date.now() - (ticket.startedAt ?? attemptStartedAt);
            const headersMs = Date.now() - attemptStartedAt;
            try { streamHooks?.onResponseHeaders?.({ status: response.status,
                streaming: response.headers.get('content-type')?.toLowerCase().includes('text/event-stream') === true }); }
            catch { /* Observation must not interrupt the request. */ }

            if (!response.ok) {
                // For retryable status codes, retry before giving up
                if (retryableStatuses.has(response.status) && attempt < automaticRetryLimit) {
                    const delay = Math.pow(2, attempt) * 1000; // 1s, 2s
                    log.warn('HTTP retry', { status: response.status, attempt: attempt + 1, maxRetries: automaticRetryLimit, delay });
                    await new Promise(r => setTimeout(r, delay));
                    continue;
                }
                // Non-retryable or last attempt: parse body for error details
                failureBody = await readLlmResponseText(response, options.__sullyResponseInfo);
                const data = parseRawBodyText(failureBody, response.status, response.headers.get('content-type'));
                // If we somehow got valid JSON with error info, wrap it
                const errMsg = formatApiErrorPayload(data, response.status);
                throw new Error(`API Error ${response.status}: ${errMsg}`);
            }

            const timing: { firstDeltaMs?: number } = {};
            const data = streamHooks
                ? await readBodyWithStreaming(response, streamHooks, options.__sullyResponseInfo, timing, attemptStartedAt, onBodyChunk)
                : await readResponseBody(response, options.__sullyResponseInfo, onBodyChunk);
            const okError = isChat ? readOkBodyError(data) : null;
            if (okError) throw Object.assign(new Error(`API Error ${okError.status}: ${okError.message}`),
                { __sullyUpstreamStreamError: true, httpStatus: okError.status, __sullyHadOutput: false });
            if (isChat) {
                // TTFT 拆分埋点：headers = 首包响应头到达（≈排队+prefill 起点），
                // firstDelta = 第一段正文增量（≈真正的 TTFT，仅流式路径有），
                // total = 整包收完。定位「API 慢 20s」到底慢在 prefill 还是生成。
                const totalMs = Date.now() - attemptStartedAt;
                console.log(`⏱ [API timing] headers=${headersMs}ms${timing.firstDeltaMs != null ? ` firstDelta=${timing.firstDeltaMs}ms` : ''} total=${totalMs}ms${streamHooks ? ' streamed=1' : ''}`);
                appendDevDebugApiLog({
                    url: urlStr,
                    method: options.method,
                    status: response.status,
                    requestBody: options.body,
                    response: data,
                    durationMs: totalMs,
                    headersMs,
                    firstDeltaMs: timing.firstDeltaMs,
                });
                // 已解析响应是最可靠的日志来源：不再把记账成败押在异步
                // response.clone().text() 上。全局拦截器仍负责裸 fetch，并以 requestId 去重。
                recordApiCall({
                    requestId,
                    url: urlStr,
                    body: attemptOptions.body,
                    status: response.status,
                    ok: response.ok,
                    response: data,
                    meta: logMeta,
                    durationMs: totalMs,
                });
            }
            // 非流式、整包 SSE、真流式三条路都在这里收口，只判断一次。调用记录在上面已经记下
            // （recordApiCall 自己会认出这类响应），catch 里不再重复记。
            assertOutputNotCutOff(data, readRequestMaxTokens(options.body),
                { allowEmptyAtOutputLimit: options.__sullyAllowEmptyOutput, fixedOutputLimit: options.__sullyFixedOutputLimit });
            return data;
        } catch (e: any) {
            if (timeoutHandle) clearTimeout(timeoutHandle);
            lastError = e;
            if (response && !isOutputLimitError(e)) annotateReadFailure(e, response);

            // AbortError（含 timeout）：是否重试看上层策略，先按可重试处理（网络层面）
            const isAbort = e?.name === 'AbortError' || /aborted|timeout/i.test(e?.message || '');

            // Network errors (fetch itself failed) or retryable in-stream status codes on non-chat endpoints
            const upstreamStreamStatus = e?.__sullyUpstreamStreamError ? Number(e?.httpStatus) : NaN;
            if ((e?.name === 'TypeError' || isAbort || retryableStatuses.has(upstreamStreamStatus)) && attempt < automaticRetryLimit) {
                const delay = Math.pow(2, attempt) * 1000;
                log.warn(isAbort ? 'Timeout/Abort retry' : 'Network error retry', { attempt: attempt + 1, maxRetries: automaticRetryLimit, delay, message: e?.message });
                await new Promise(r => setTimeout(r, delay));
                continue;
            }

            // For HTML/parse errors on non-ok responses during retry, continue
            if (attempt < automaticRetryLimit && e?.message?.includes('API返回了HTML')) {
                const delay = Math.pow(2, attempt) * 1000;
                log.warn('HTML response retry', { attempt: attempt + 1, maxRetries, delay });
                await new Promise(r => setTimeout(r, delay));
                continue;
            }

            // iOS 包：这家服务商还没同意（被拒绝，或确认卡没答复时调用方先超时了），请求没有发出去，不算一次失败的调用
            if (isChat && !isOutputLimitError(e) && hasProviderConsent(urlStr)) {
                const failDurationMs = Date.now() - attemptStartedAt;
                const failStatus = Number(e?.httpStatus) || (e?.__sullyUpstreamStreamError ? 502 : response?.status);
                appendDevDebugApiLog({
                    url: urlStr,
                    method: options.method,
                    status: failStatus,
                    requestBody: options.body,
                    error: e,
                    durationMs: failDurationMs,
                });
                recordApiCall({
                    requestId,
                    url: urlStr,
                    body: attemptOptions.body,
                    status: failStatus,
                    ok: false,
                    meta: logMeta,
                    durationMs: failDurationMs,
                });
            }
            if (!isChat) throw e;
            if (response?.ok) failedAfterMs = Date.now() - (ticket.startedAt ?? attemptStartedAt);
            const failure = readChatFailure(e, failedAfterMs, response, failureBody);
            annotateFailure(e, { sends: attempt + 1, notStarted: !!failure && llmRetryDelay({ ...failure, retried: 0 }) !== null });
            const limit = options.__sullyAutoRetries;
            const delay = failure && attempt < ((typeof limit === 'function' ? limit(failure.status) : limit) ?? LLM_RETRY_LIMIT)
                ? llmRetryDelay({ ...failure, retried: attempt }) : null;
            if (delay === null) throw e;
            log.warn('Chat retry', { status: e?.httpStatus, attempt: attempt + 1, delay });
            const endNotice = announceLlmRetry(options.__sullyQuietRetry ? undefined : callerSignal, attempt + 1);
            try {
                await sleep(delay, callerSignal);
            } catch (interrupted: any) {
                // 撞上调用方自己的总时限：不会再发了，这次就是最后一次失败，照真实原因报
                if (interrupted?.name === 'TimeoutError') throw e;
                // 点了停止：不再发，也不算失败
                settleTicket(true);
                throw interrupted;
            } finally { endNotice(); }
            settleTicket(true);
        } finally {
            settleTicket(false);
            if (timeoutHandle) clearTimeout(timeoutHandle);
            if (forwardAbort) callerSignal?.removeEventListener('abort', forwardAbort);
        }
    }

    throw lastError || new Error('API请求失败');
}

/**
 * Safely extract the AI content string from an OpenAI-compatible response.
 * Returns '' instead of crashing when the structure is unexpected.
 *
 * Excludes labelled reasoning and inline thinking blocks. A reasoning-only
 * response is an empty answer, never a substitute for user-visible content.
 */
export function extractContent(data: any): string {
    const msg = data?.choices?.[0]?.message;
    return splitInlineThinking(readAssistantMessage(msg).content).content.trim();
}

/**
 * Robustly extract a JSON object from AI-generated text.
 *
 * Handles common Claude format instabilities:
 *  - JSON wrapped in ```json ... ``` code blocks
 *  - Extra prose before/after the JSON ("Here is the result: { ... }")
 *  - Trailing commas in arrays/objects  (common Claude habit)
 *  - Single-quoted strings
 *  - Unquoted keys
 *
 * Returns parsed object on success, null on total failure.
 */
/**
 * Walk through a JSON-ish string and re-escape `"` characters that appear inside
 * string values but weren't escaped by the LLM.
 *
 * Common with Claude when the content quotes a phrase ("还不够好" / "我爱你"等)
 * inside a string value — the inner quotes break JSON.parse because they look
 * like closing delimiters.
 *
 * Heuristic for distinguishing "real closing quote" vs "unescaped inner quote":
 *   A `"` is treated as closing iff the next non-whitespace char is one of
 *   , } ] : end-of-input. Otherwise it's an inner quote and gets \-escaped.
 */
function escapeUnescapedInnerQuotes(text: string): string {
    let result = '';
    let inString = false;
    let escaped = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];

        if (escaped) { result += ch; escaped = false; continue; }
        if (ch === '\\' && inString) { result += ch; escaped = true; continue; }

        if (ch === '"') {
            if (!inString) {
                inString = true;
                result += ch;
                continue;
            }
            // We're inside a string. Look ahead to decide: closing or inner?
            let j = i + 1;
            while (j < text.length && /[ \t\r\n]/.test(text[j])) j++;
            const next = j < text.length ? text[j] : '';
            // Closing iff next meaningful char is one of , } ] : or EOF
            if (next === '' || next === ',' || next === '}' || next === ']' || next === ':') {
                inString = false;
                result += ch;
            } else {
                // Inner unescaped quote → escape it
                result += '\\"';
            }
            continue;
        }

        result += ch;
    }

    return result;
}

/**
 * Attempt to repair truncated JSON by closing open strings, arrays, and objects.
 * Handles the common case where LLM output is cut off mid-string.
 */
function repairTruncatedJson(text: string): string | null {
    // If it already ends with } or ], it's probably not truncated in a way we can fix
    const trimmed = text.trim();
    if (trimmed.endsWith('}') || trimmed.endsWith(']')) return null; // let other steps handle it

    // Walk through the string tracking state
    let inString = false;
    let escaped = false;
    const stack: ('{' | '[')[] = [];
    let lastKeyValueEnd = 0; // position after last complete key:value pair

    for (let i = 0; i < trimmed.length; i++) {
        const ch = trimmed[i];

        if (escaped) { escaped = false; continue; }
        if (ch === '\\' && inString) { escaped = true; continue; }

        if (ch === '"') {
            inString = !inString;
            continue;
        }

        if (inString) continue;

        if (ch === '{') stack.push('{');
        else if (ch === '[') stack.push('[');
        else if (ch === '}') { if (stack.length > 0 && stack[stack.length - 1] === '{') stack.pop(); }
        else if (ch === ']') { if (stack.length > 0 && stack[stack.length - 1] === '[') stack.pop(); }

        // Track positions after complete values at object level
        if (stack.length === 1 && stack[0] === '{' && (ch === ',' || ch === '}')) {
            lastKeyValueEnd = i + 1;
        }
    }

    if (stack.length === 0) return null; // balanced, nothing to repair

    // Strategy: truncate to last complete key:value, then close brackets
    let repaired = '';
    if (lastKeyValueEnd > 0) {
        repaired = trimmed.slice(0, lastKeyValueEnd).replace(/,\s*$/, '');
    } else {
        // No complete key:value found at top level, try closing from current position
        repaired = trimmed;
        // If we're in an open string, close it
        if (inString) repaired += '"';
    }

    // Close remaining open brackets in reverse order
    for (let i = stack.length - 1; i >= 0; i--) {
        repaired += stack[i] === '{' ? '}' : ']';
    }

    return repaired;
}

/** Repair formatting outside strings; preserve apostrophes and literal `, }` in prose. */
function repairJsonPresentation(text: string): string {
    let result = '';
    let inString = false;
    let escaped = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (escaped) { result += ch; escaped = false; continue; }
        if (inString && ch === '\\') { result += ch; escaped = true; continue; }
        if (ch === '"') inString = !inString;
        if (inString && ch.charCodeAt(0) < 32) {
            result += JSON.stringify(ch).slice(1, -1);
        } else if (!inString && ch === ',' && /^[\s]*[}\]]/.test(text.slice(i + 1))) {
            continue;
        } else result += ch;
    }
    return result;
}

export function extractJson(raw: string, options: { allowTruncated?: boolean; silent?: boolean } = {}): any | null {
    if (!raw) return null;

    // 1. Strip markdown code fences
    let text = raw
        .replace(/^```(?:json|JSON)?\s*\n?/gm, '')
        .replace(/\n?```\s*$/gm, '')
        .trim();

    // 2. Try direct parse first (fast path)
    try { return JSON.parse(text); } catch {}

    // 3. Extract the outermost { ... } or [ ... ]
    const objMatch = text.match(/(\{[\s\S]*\})/);
    const arrMatch = text.match(/(\[[\s\S]*\])/);
    // Prefer whichever starts earlier in the text
    let jsonStr = '';
    if (objMatch && arrMatch) {
        jsonStr = (text.indexOf(objMatch[1]) <= text.indexOf(arrMatch[1]))
            ? objMatch[1] : arrMatch[1];
    } else {
        jsonStr = objMatch?.[1] || arrMatch?.[1] || '';
    }

    if (!jsonStr) return null;

    // 4. Try parsing the extracted substring
    try { return JSON.parse(jsonStr); } catch {}
    try { return JSON.parse(repairJsonPresentation(jsonStr)); } catch {}

    // 5. Fix common AI formatting issues and retry
    let fixed = jsonStr
        // Trailing commas: ,} or ,]
        .replace(/,\s*([}\]])/g, '$1')
        // Single quotes → double quotes (careful with apostrophes in text)
        // Only replace quotes that look like JSON string delimiters
        .replace(/'/g, '"')
        // Unquoted keys:  { foo: "bar" } → { "foo": "bar" }
        .replace(/([{,]\s*)([a-zA-Z_]\w*)\s*:/g, '$1"$2":');

    try { return JSON.parse(fixed); } catch {}

    // 6. Try to repair unescaped inner quotes (LLM writes naked " inside a string value).
    // Common with Claude when the content quotes a phrase like 「埋一句"我爱你"」
    // — the inner " breaks JSON parsing because they're not \-escaped.
    const innerQuoteFixed = escapeUnescapedInnerQuotes(jsonStr);
    if (innerQuoteFixed && innerQuoteFixed !== jsonStr) {
        try { return JSON.parse(repairJsonPresentation(innerQuoteFixed)); } catch {}
        try { return JSON.parse(innerQuoteFixed); } catch {}
        try {
            return JSON.parse(innerQuoteFixed
                .replace(/,\s*([}\]])/g, '$1')
                .replace(/([{,]\s*)([a-zA-Z_]\w*)\s*:/g, '$1"$2":'));
        } catch {}
    }

    // 7. Try to repair truncated JSON (LLM hit max_tokens)
    // Find the first { and attempt to close any open strings/brackets
    const firstBrace = text.indexOf('{');
    if (firstBrace >= 0 && options.allowTruncated !== false) {
        let truncated = text.slice(firstBrace);
        const repaired = repairTruncatedJson(truncated);
        if (repaired) {
            try { return JSON.parse(repaired); } catch {}
            // Also try with common fixes applied
            try {
                return JSON.parse(repaired
                    .replace(/,\s*([}\]])/g, '$1')
                    .replace(/([{,]\s*)([a-zA-Z_]\w*)\s*:/g, '$1"$2":'));
            } catch {}
            // Also try escaping inner quotes on the truncated-repaired version
            const repairedInnerFixed = escapeUnescapedInnerQuotes(repaired);
            if (repairedInnerFixed !== repaired) {
                try { return JSON.parse(repairedInnerFixed); } catch {}
            }
        }
    }

    // 8. Last resort: try to extract individual JSON objects if there are multiple
    // (AI sometimes outputs two JSON blocks, take the larger one)
    const allObjects = [...text.matchAll(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g)];
    if (allObjects.length > 0) {
        // Sort by length, try the longest first (most likely the full response)
        const sorted = allObjects.sort((a, b) => b[0].length - a[0].length);
        for (const m of sorted) {
            try {
                return JSON.parse(m[0].replace(/,\s*([}\]])/g, '$1'));
            } catch {}
            try {
                const fixedInner = escapeUnescapedInnerQuotes(m[0]);
                return JSON.parse(fixedInner.replace(/,\s*([}\]])/g, '$1'));
            } catch {}
        }
    }

    // 9. AI sometimes wraps the expected JSON in a wrapper object like {"result": {...}}
    // Try to find the first nested object value and return it
    for (const m of allObjects) {
        try {
            const parsed = JSON.parse(m[0].replace(/,\s*([}\]])/g, '$1'));
            const vals = Object.values(parsed);
            if (vals.length === 1 && typeof vals[0] === 'object' && vals[0] !== null) return vals[0];
        } catch {}
    }

    // 不把模型回复原文打进面向所有用户外发的全局 console.error，避免数千字对话内容污染状态栏导出日志
    if (!options.silent) {
        log.warn('[extractJson] All attempts failed', { rawLength: raw.length });
    }
    return null;
}
