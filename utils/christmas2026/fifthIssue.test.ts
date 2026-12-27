import { describe, expect, it } from 'vitest';
import { apiIssue, issueText, validIssue, type FifthIssue, type IssueCode } from './fifthIssue';

describe('第五分钟 · 生成失败的归因', () => {
    it('选材失败提示保留进度并重试当前步骤', () => {
        const hint = issueText({ code: 'plan' });
        expect(hint).toContain('回忆清单');
        expect(hint).toContain('保留');
        expect(hint).toContain('重试这一步');
    });

    const cases: [unknown, number | undefined, IssueCode][] = [
        [new TypeError('Failed to fetch'), undefined, 'network'],
        [new TypeError('Load failed'), 200, 'stream'],
        [Object.assign(Error(), { name: 'AbortError' }), undefined, 'timeout'],
        [null, 504, 'timeout'],
        [{ error: { code: 'invalid_api_key' } }, 200, 'auth'],
        [null, 403, 'auth'],
        [{ error: { type: 'insufficient_quota' } }, 429, 'quota'],
        [{ error: '当前余额不足' }, 200, 'quota'],
        [null, 429, 'rate'],
        [{ error: { status: 'RESOURCE_EXHAUSTED', message: 'rate limit reached' } }, 200, 'rate'],
        [{ error: { code: 'context_length_exceeded', param: 'max_tokens' } }, 400, 'contextLimit'],
        [new Error('prompt is too long'), 400, 'contextLimit'],
        [{ error: { message: 'max_tokens is too large' } }, 400, 'maxTokens'],
        [{ error: { param: 'max_completion_tokens' } }, 400, 'maxTokens'],
        [Object.assign(Error('max_tokens'), { __sullyOutputLimit: true }), 200, 'limit'],
        [{ error: { code: 'model_not_found' } }, 400, 'setup'],
        [{ error: { code: 'unsupported_parameter' } }, 400, 'setup'],
        [{ error: { code: 'content_filter' } }, 403, 'blocked'],
        [new Error('API返回了空响应 (HTTP 200)'), 200, 'empty'],
        [new Error('API返回了HTML而非JSON (HTTP 200): 登录'), 200, 'json'],
        [new Error('API返回了HTML而非JSON (HTTP 504): 网关'), 504, 'timeout'],
        [new Error('API返回了空响应 (HTTP 401)'), 401, 'auth'],
        [new Error('API返回了无效JSON (HTTP 200): 不完整'), 200, 'json'],
        [new Error('API返回了无效JSON (HTTP 200): 此处是模型关于余额不足的正文'), 200, 'json'],
        [new Error('API流式响应未返回有效数据 (HTTP 200)：仅收到连接心跳或空流'), 200, 'stream'],
        [new Error('Anthropic 流式连接提前结束，未收到 message_stop'), 200, 'stream'],
        [Object.assign(Error('API Error: overloaded'), { __sullyUpstreamStreamError: true }), 200, 'api'],
        [null, 503, 'api'],
    ];
    it.each(cases)('识别 %s（%s）为 %s', (error, status, code) => {
        const issue = apiIssue(error, status);
        expect(issue).toStrictEqual(status ? { code, status } : { code });
        expect(validIssue(issue)).toBe(true);
    });

    it('SSE 和 HTTP 200 中的上游错误码优先，会计入可复制文案', () => {
        const err = Object.assign(Error('API Error 429: 限流'), { __sullyUpstreamStreamError: true, httpStatus: 429 });
        expect(apiIssue(err, 200)).toEqual({ code: 'rate', status: 429 });
        expect(apiIssue({ httpStatus: 200, error: { message: 'unknown' } })).toEqual({ code: 'api', status: 200 });
        const issue = apiIssue({ error: { code: '401' } }, 200);
        expect(issue).toEqual({ code: 'auth', status: 401 });
        expect(issueText(issue)).toContain('HTTP 401');
    });
});

describe('第五分钟 · 失败记录仅保留固定枚举与状态码', () => {
    it('不回显响应体、地址、私聊和密钥，不序列化输入对象', () => {
        const error = { error: { message: 'https://relay.test Bearer sk-private 私聊正文' }, toJSON() { throw Error(); } };
        const issue = apiIssue(error, 502);
        expect(issue).toStrictEqual({ code: 'api', status: 502 });
        expect(issueText(issue)).not.toMatch(/relay|Bearer|sk-private|私聊正文/);
        expect(issueText({ code: 'capture' })).toContain('设置 → API 调用记录');
        expect(issueText({ code: 'capture' })).toContain('本次发送统计');
    });

    it('拒绝非白名单代码、原型键、额外字段及伪造的状态码', () => {
        const invalid = [
            null, [], {}, { code: 'constructor' }, { code: '__proto__' }, { code: '私聊正文' },
            { code: 'plan', raw: '私聊正文' }, { code: 'api', status: '401 私聊正文' },
            ...[0, 99, 600, 401.5, NaN, Infinity, null, '200'].map(status => ({ code: 'api', status })),
        ];
        for (const value of invalid) {
            expect(validIssue(value)).toBe(false);
            expect(issueText(value as FifthIssue)).not.toContain('私聊正文');
        }
        expect(validIssue({ code: 'plan' })).toBe(true);
    });
});
