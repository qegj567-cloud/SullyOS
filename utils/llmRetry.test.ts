import { describe, expect, it } from 'vitest';
import { LLM_FAST_FAILURE_MS, llmRetryDelay } from './llmRetry';

const delay = (failure: Partial<Parameters<typeof llmRetryDelay>[0]>) => llmRetryDelay({ status: 503, elapsedMs: 300, retried: 0, ...failure }, () => 0);

describe('对话请求的自动重试', () => {
    it.each([429, 503, 529])('%i 是没接单：隔约 2 秒、5 秒各再发一次，之后不再重试', status => {
        expect([0, 1, 2].map(retried => delay({ status, retried }))).toEqual([2000, 5000, null]);
        expect(delay({ status, elapsedMs: 60_000 })).toBe(2000);
    });
    it.each([500, 502])('%i 只在很快返回时重试', status => {
        expect(delay({ status, elapsedMs: LLM_FAST_FAILURE_MS })).toBe(2000);
        expect(delay({ status, elapsedMs: LLM_FAST_FAILURE_MS + 1 })).toBeNull();
    });
    it.each([0, 200, 400, 401, 402, 403, 404, 408, 409, 413, 422, 504, 520, 522, 524])('%i 不重试', status => {
        expect(delay({ status })).toBeNull();
    });
    it.each([
        '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota, please check your plan"}}', 'credit_balance_exhausted',
        '余额已用完', '额度已经用完', '账户余额为 0', 'Insufficient account balance', 'exceeded_current_quota_error', 'Your credit balance is too low',
        '用户余额不足', '用户额度不足, 剩余额度: 0', '该令牌额度已用尽', 'insufficient_user_quota', 'insufficient balance',
    ])('余额或额度用完不重试：%s', body => { expect(delay({ status: 429, body })).toBeNull(); });
    it.each(['Rate limit reached for requests', '当前分组上游负载已饱和，请稍后再试', 'overloaded_error', 'Resource has been exhausted (e.g. check quota).',
        'You exceeded your current quota, please check your plan and billing details. Please retry in 7.5s.', 'Per-minute quota exhausted', 'load balancer upstreams exhausted', '余额为 0.35'])('只是太忙照常重试：%s', body => {
        expect(delay({ status: 429, body })).toBe(/7\.5s/.test(body) ? 7500 : 2000);
    });
    it('服务商给了等待时间就照办，太久则不等', () => {
        expect(delay({ retryAfter: '4' })).toBe(4000);
        expect(delay({ retryAfter: '0' })).toBe(2000);
        expect(delay({ retryAfter: '60' })).toBeNull();
        expect(delay({ body: '{"details":[{"retryDelay":"37s"}]}' })).toBeNull();
        expect(delay({ body: 'Please retry in 37.2s.' })).toBeNull();
        expect(delay({ retryAfter: 'Wed, 23 Dec 2026 00:00:00 GMT' })).toBe(2000);
    });
    it('等待时间往后错开，最多六成', () => {
        expect([0, 1].map(edge => llmRetryDelay({ status: 503, elapsedMs: 0, retried: 0 }, () => edge))).toEqual([2000, 3200]);
    });
});
