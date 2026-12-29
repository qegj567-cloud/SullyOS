/**
 * SSE 响应的识别、拼装和流内报错。不依赖浏览器，本机（safeApi.ts、streamUpgrade.ts）和 amsg Worker（llmRetryFetch.ts）共用：
 * 有的中转不管请求怎么写都返回流式数据，两边要读出同样的结果。
 */
import { normalizeAssistantCompletion, readAssistantMessage } from './assistantThinking';
import { markNotRetryable } from './requestFailure';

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
export interface SseFeedDelta {
    content: string;
    reasoning: string;
    /** The provider has explicitly finished this completion. */
    done: boolean;
}

export class SseAssembler {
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
 * 读流的途中抛出的上游错误（Anthropic 原生地址的 error 事件，见 anthropicApi.ts）还原成非 2xx 的 JSON 响应。
 * 不是这种错误返回 null，由调用方照原样抛出。
 */
export function streamErrorToResponse(error: any): Response | null {
    if (!error?.__sullyUpstreamStreamError) return null;
    const message = typeof error.message === 'string' && error.message.replace(/^API Error(?:\s+\d{3})?\s*[:：]\s*/i, '').trim() || 'Upstream stream error';
    return failedStreamResponse({ message }, Number(error.httpStatus) || undefined, error.__sullyHadOutput !== false);
}

/** 出过内容或服务商没给状态码的，标成不能自动重发。 */
function failedStreamResponse(error: unknown, status: number | undefined, hadOutput: boolean): Response {
    const failed = new Response(JSON.stringify({ error }), {
        status: status || 502, statusText: 'Upstream Stream Error', headers: { 'Content-Type': 'application/json' },
    });
    return status && !hadOutput ? failed : markNotRetryable(failed);
}

/**
 * 把读完的 SSE 正文换成等价的整包 JSON 响应。上游在 HTTP 200 的流里报错时，还原成非 2xx 的 JSON 响应，
 * 让错误日志、调用记录、重试判断和业务调用方拿到真实原因。
 * 不是 SSE，或一个有效 chunk 都拼不出来时返回 null，由调用方按原文处理。
 */
export function sseToJsonResponse(text: string, response: Response): Response | null {
    if (!isSseResponseText(text, response.headers.get('content-type'))) return null;
    const streamErr = extractSseStreamError(text);
    if (streamErr) {
        const error = streamErr.rawError && typeof streamErr.rawError === 'object' ? streamErr.rawError : { message: streamErr.message };
        return failedStreamResponse(error, streamErr.status, !!streamErr.hadOutput);
    }
    const assembled = parseSseToCompletion(text);
    return assembled && new Response(JSON.stringify(assembled), { status: response.status, statusText: response.statusText, headers: { 'Content-Type': 'application/json' } });
}
