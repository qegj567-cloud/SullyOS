import { afterEach, describe, expect, it, vi } from 'vitest';
import { safeFetchJson, safeResponseJson } from './safeApi';
import { isOutputLimitError, outputLimitMessage, outputLimitMessageFixed } from './outputLimit';

// 达到输出上限、没写出正文：三条取响应的路（整包 JSON、整包 SSE、真流式）都要抛带标记的错误，
// 有正文 / 有工具调用 / 结束原因不是上限的照旧返回。
const URL_ = 'https://api.test/v1/chat/completions';
const BODY = JSON.stringify({ model: 'm', messages: [], max_tokens: 512 });

const json = (message: any, finish_reason: string | null) => new Response(
    JSON.stringify({ choices: [{ message, finish_reason }] }),
    { headers: { 'content-type': 'application/json' } },
);
const sseText = (deltas: any[], finish_reason: string | null) => [
    ...deltas.map(delta => `data: ${JSON.stringify({ choices: [{ delta, finish_reason: null }] })}\n\n`),
    `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason }] })}\n\n`,
    'data: [DONE]\n\n',
].join('');
// 整包 SSE：响应体一次给完，不带 streamHooks 走 parseRawBodyText 里的拼装
const sseWhole = (deltas: any[], finish_reason: string | null) => new Response(sseText(deltas, finish_reason), {
    headers: { 'content-type': 'text/event-stream' },
});
// 真流式：带 streamHooks 走 readBodyWithStreaming
const sseStream = (deltas: any[], finish_reason: string | null) => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
        controller.enqueue(new TextEncoder().encode(sseText(deltas, finish_reason)));
        controller.close();
    },
}), { headers: { 'content-type': 'text/event-stream' } });

type Path = { name: string; respond: (message: any, finish: string | null) => Response; hooks?: object };
const paths: Path[] = [
    { name: '整包 JSON', respond: json },
    { name: '整包 SSE', respond: (m, f) => sseWhole([m], f) },
    { name: '真流式', respond: (m, f) => sseStream([m], f), hooks: { onDelta: () => {} } },
];

const call = (path: Path, message: any, finish: string | null, init: object = {}) => {
    vi.stubGlobal('fetch', vi.fn(async () => path.respond(message, finish)));
    return safeFetchJson(URL_, { method: 'POST', body: BODY, ...init }, 0, 0, undefined, path.hooks as any);
};

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe.each(paths)('safeFetchJson · $name', path => {
    it('空正文 + 达到上限 → 抛带标记的错误，带上请求里的 max_tokens', async () => {
        const error = await call(path, { content: '' }, 'length').catch(e => e);
        expect(isOutputLimitError(error)).toBe(true);
        expect(error.maxTokens).toBe(512);
        expect(error.message).toContain('输出上限（max_tokens）太小');
    });
    it('只有思考 + 达到上限 → 同样抛', async () => {
        const error = await call(path, { reasoning_content: '想了很久' }, 'max_tokens').catch(e => e);
        expect(isOutputLimitError(error)).toBe(true);
    });
    it('有 tool_calls + 达到上限 → 不抛', async () => {
        const tool = { index: 0, id: 'c1', type: 'function', function: { name: 'f', arguments: '{}' } };
        const data = await call(path, { content: '', tool_calls: [tool] }, 'length');
        expect(data.choices[0].message.tool_calls).toHaveLength(1);
    });
    it('正文非空 + 达到上限 → 不抛，内容原样返回', async () => {
        const data = await call(path, { content: '话说到一半' }, 'length');
        expect(data.choices[0].message.content).toBe('话说到一半');
        expect(data.choices[0].finish_reason).toBe('length');
    });
    it('空正文 + stop → 照旧返回空回复（回归守卫）', async () => {
        const data = await call(path, { content: '' }, 'stop');
        expect(data.choices[0].message.content).toBe('');
        expect(data.choices[0].finish_reason).toBe('stop');
    });
    it('调用方声明空正文可接受 → 照旧返回', async () => {
        const data = await call(path, { content: '' }, 'length', { __sullyAllowEmptyOutput: true });
        expect(data.choices[0].finish_reason).toBe('length');
    });
    it('调用方声明上限写死 → 抛短版文案，不指向调不到的设置', async () => {
        const error = await call(path, { content: '' }, 'length', { __sullyFixedOutputLimit: true }).catch(e => e);
        expect(isOutputLimitError(error)).toBe(true);
        expect(error.fixedLimit).toBe(true);
        expect(error.message).toBe(outputLimitMessageFixed(512));
        expect(error.message).not.toContain('私聊最大生成 Token');
    });
});

describe('safeResponseJson', () => {
    it('空正文 + 达到上限 → 抛；声明可接受时照旧返回', async () => {
        const error = await safeResponseJson(json({ content: '' }, 'MAX_TOKENS')).catch(e => e);
        expect(isOutputLimitError(error)).toBe(true);
        const data = await safeResponseJson(json({ content: '' }, 'length'), undefined, { allowEmptyAtOutputLimit: true });
        expect(data.choices[0].finish_reason).toBe('length');
    });
    it('声明上限写死 → 抛短版文案', async () => {
        const error = await safeResponseJson(json({ content: '' }, 'length'), undefined, { fixedOutputLimit: true }).catch(e => e);
        expect(isOutputLimitError(error)).toBe(true);
        expect(error.fixedLimit).toBe(true);
        expect(error.message).toBe(outputLimitMessageFixed());
        // 不声明的仍是通用文案
        const plain = await safeResponseJson(json({ content: '' }, 'length')).catch(e => e);
        expect(plain.fixedLimit).toBeUndefined();
        expect(plain.message).toBe(outputLimitMessage());
    });
    it('不是对话补全的响应不受影响', async () => {
        const data = await safeResponseJson(new Response(JSON.stringify({ data: [{ id: 'm' }] })));
        expect(data.data[0].id).toBe('m');
    });
});
