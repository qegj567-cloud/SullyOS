import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./amsgStateSync', () => ({ syncAmsgLlmCredentials: vi.fn() }));

import type { APIConfig, DecisionApiConfig } from '../types';
import { DEMO_MODEL_BASE } from './demoModel';
import { askDecisions, buildDecisionRequest, DecisionApiError, parseDecisionAnswer, requestDecisions, type DecisionQuestion } from './decisionApi';

const gemini: DecisionApiConfig = { format: 'gemini', apiKey: 'test-key', baseUrl: '', model: '' };
const openrouter: DecisionApiConfig = { format: 'openrouter', apiKey: 'test-key', baseUrl: '', model: '' };
const api = (decisionApi?: DecisionApiConfig): Pick<APIConfig, 'baseUrl' | 'decisionApi'> => ({ baseUrl: 'https://chat.example.invalid/v1', decisionApi });

const questions = {
    same: { type: 'yesno', prompt: '是不是同一个意思？', criteria: { whenTrue: '意思相同', whenFalse: '意思不同' } },
    plain: { type: 'yesno', prompt: '答案是否完整？' },
    topic: { type: 'choice', prompt: '属于哪一类？', options: { billing: '涉及付款', other: '' } },
    level: { type: 'score', prompt: '有多礼貌？', levels: ['很失礼', '一般', '很有礼貌'] },
} satisfies Record<string, DecisionQuestion>;

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const mockFetch = (impl: (...args: Parameters<typeof fetch>) => Promise<Response>) => {
    const spy = vi.fn(impl);
    vi.stubGlobal('fetch', spy);
    return spy;
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('请求体形状', () => {
    it('gemini：默认地址与模型、x-goog-api-key 头、input 字段、noul 的 true_description/false_description', () => {
        const request = buildDecisionRequest(gemini, '共享输入', questions);
        expect(request.url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
        expect(request.headers).toEqual({ 'x-goog-api-key': 'test-key', 'Content-Type': 'application/json' });
        expect(request.body).toEqual({
            model: 'gemini-decision-1',
            input: '共享输入',
            questions: {
                same: { type: 'noul', instructions: '是不是同一个意思？', criteria: { true_description: '意思相同', false_description: '意思不同' } },
                plain: { type: 'noul', instructions: '答案是否完整？' },
                topic: { type: 'choice', instructions: '属于哪一类？', criteria: { billing: '涉及付款', other: '' } },
                level: { type: 'score', instructions: '有多礼貌？', criteria: ['很失礼', '一般', '很有礼貌'] },
            },
        });
    });

    it('gemini：填了地址和模型就用填的，地址末尾斜杠去掉', () => {
        const request = buildDecisionRequest({ ...gemini, baseUrl: 'https://proxy.example.invalid/v1beta/', model: 'gemini-decision-2' }, 'x', { plain: questions.plain });
        expect(request.url).toBe('https://proxy.example.invalid/v1beta/decisions');
        expect((request.body as { model: string }).model).toBe('gemini-decision-2');
    });

    it('openrouter：默认地址与模型、Bearer 头、state 字段、noul 的 true/false', () => {
        const request = buildDecisionRequest(openrouter, '共享输入', { same: questions.same });
        expect(request.url).toBe('https://openrouter.ai/api/alpha/decisions');
        expect(request.headers).toEqual({ Authorization: 'Bearer test-key', 'Content-Type': 'application/json' });
        expect(request.body).toEqual({
            model: 'google/gemini-decision-1',
            state: '共享输入',
            questions: { same: { type: 'noul', instructions: '是不是同一个意思？', criteria: { true: '意思相同', false: '意思不同' } } },
        });
    });
});

describe('答案解析', () => {
    it('三种题型按中立类型读出', () => {
        expect(parseDecisionAnswer(questions.same, { type: 'noul', noul: 0.03, confidence: 0.97 }))
            .toEqual({ type: 'yesno', probability: 0.03, confidence: 0.97 });
        expect(parseDecisionAnswer(questions.topic, { type: 'choice', choice: 'billing', probabilities: { billing: 0.99, other: 0.01 }, confidence: 0.99 }))
            .toEqual({ type: 'choice', choice: 'billing', probabilities: { billing: 0.99, other: 0.01 }, confidence: 0.99 });
        expect(parseDecisionAnswer(questions.level, { type: 'score', score: 1.12, legend: { 0: '很失礼' }, probabilities: { 0: 0.03, 1: 0.83, 2: 0.15 }, confidence: 0.83 }))
            .toEqual({ type: 'score', score: 1.12, probabilities: { 0: 0.03, 1: 0.83, 2: 0.15 }, confidence: 0.83 });
    });

    it('openrouter 差异 a：没有 confidence 时按概率推出，概率表也没有就算没答', () => {
        expect(parseDecisionAnswer(questions.same, { type: 'noul', noul: 0.05 })).toEqual({ type: 'yesno', probability: 0.05, confidence: 0.95 });
        expect(parseDecisionAnswer(questions.topic, { type: 'choice', choice: 'other', probabilities: { billing: 0.3, other: 0.7 } }))
            .toMatchObject({ confidence: 0.7 });
        expect(parseDecisionAnswer(questions.level, { type: 'score', score: 2, probabilities: { 0: 0.1, 1: 0.2, 2: 0.7 } }))
            .toMatchObject({ confidence: 0.7 });
        expect(parseDecisionAnswer(questions.topic, { type: 'choice', choice: 'other' })).toBeUndefined();
        expect(parseDecisionAnswer(questions.level, { type: 'score', score: 2 })).toBeUndefined();
    });

    it('openrouter 差异 b、c：拒答和 box 类型算没答', () => {
        expect(parseDecisionAnswer(questions.same, { type: 'refusal' })).toBeUndefined();
        expect(parseDecisionAnswer(questions.same, { type: 'box', box: [0, 0, 1, 1] })).toBeUndefined();
    });

    it('类型与题型不符、选项不在题目里都算没答', () => {
        expect(parseDecisionAnswer(questions.same, { type: 'choice', choice: 'billing', confidence: 1 })).toBeUndefined();
        expect(parseDecisionAnswer(questions.topic, { type: 'choice', choice: 'refund', confidence: 0.9 })).toBeUndefined();
    });
});

describe('askDecisions 整次回退与按题回退', () => {
    it('请求成功：只返回有效答案，缺失、拒答、类型不符的题不出现在表里', async () => {
        mockFetch(async () => jsonResponse({ answers: {
            same: { type: 'noul', noul: 0.95, confidence: 0.95 },
            plain: { type: 'refusal' },
            topic: { type: 'noul', noul: 0.5 },
        } }));
        const answers = await askDecisions('输入', questions, { api: api(gemini) });
        expect(answers).toEqual({ same: { type: 'yesno', probability: 0.95, confidence: 0.95 } });
    });

    it('没配置或只有空 Key：不发请求，返回 null', async () => {
        const fetchSpy = mockFetch(async () => jsonResponse({ answers: {} }));
        expect(await askDecisions('输入', questions, { api: api() })).toBeNull();
        expect(await askDecisions('输入', questions, { api: api({ ...gemini, apiKey: '  ' }) })).toBeNull();
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('演示模式：不发请求，返回 null', async () => {
        const fetchSpy = mockFetch(async () => jsonResponse({ answers: {} }));
        expect(await askDecisions('输入', questions, { api: { baseUrl: DEMO_MODEL_BASE, decisionApi: gemini } })).toBeNull();
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('fetch 抛错、HTTP 400 安全拦截、响应没有答案表：返回 null 不抛', async () => {
        mockFetch(async () => { throw new TypeError('Failed to fetch'); });
        await expect(askDecisions('输入', questions, { api: api(gemini) })).resolves.toBeNull();
        mockFetch(async () => jsonResponse({ error: { code: 'safety', message: 'Input blocked' } }, 400));
        await expect(askDecisions('输入', questions, { api: api(gemini) })).resolves.toBeNull();
        mockFetch(async () => jsonResponse({ usage: { total_tokens: 1 } }));
        await expect(askDecisions('输入', questions, { api: api(openrouter) })).resolves.toBeNull();
        mockFetch(async () => new Response('<html>bad gateway</html>', { status: 200 }));
        await expect(askDecisions('输入', questions, { api: api(gemini) })).resolves.toBeNull();
    });

    it('超时：到点中止请求并返回 null', async () => {
        vi.useFakeTimers();
        mockFetch((_url, init) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }));
        const pending = askDecisions('输入', questions, { api: api(gemini), timeoutMs: 500 });
        await vi.advanceTimersByTimeAsync(500);
        await expect(pending).resolves.toBeNull();
    });
});

describe('requestDecisions 给测试连接的报错', () => {
    it('HTTP 错误带状态码和服务商的错误码、原文', async () => {
        mockFetch(async () => jsonResponse({ error: { code: 'safety', message: 'Input blocked' } }, 400));
        const error = await requestDecisions(gemini, '输入', questions).catch(e => e);
        expect(error).toBeInstanceOf(DecisionApiError);
        expect(error).toMatchObject({ status: 400, message: 'HTTP 400：safety · Input blocked' });
    });

    it('超时标记 timedOut，调用方的 signal 也能中止', async () => {
        vi.useFakeTimers();
        mockFetch((_url, init) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }));
        const timedOut = requestDecisions(gemini, '输入', questions, { timeoutMs: 100 }).catch(e => e);
        await vi.advanceTimersByTimeAsync(100);
        expect(await timedOut).toMatchObject({ timedOut: true });

        const controller = new AbortController();
        const aborted = requestDecisions(gemini, '输入', questions, { signal: controller.signal }).catch(e => e);
        controller.abort();
        expect(await aborted).toMatchObject({ timedOut: false });
    });
});
