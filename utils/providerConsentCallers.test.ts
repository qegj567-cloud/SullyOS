/**
 * 发送前同意：请求没发出去时，各调用方不把它记成一次失败。取舍见 docs/in-use-notices.md「没同意不算故障」。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ recordApiCall: vi.fn() }));

vi.mock('./iosPackage', async importOriginal => ({ ...await importOriginal<typeof import('./iosPackage')>(), IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true }));
vi.mock('./apiCallLog', () => ({ recordApiCall: mocks.recordApiCall, getApiCallAmbientContext: () => ({}) }));
vi.mock('./amsgStateSync', () => ({ syncAmsgLlmCredentials: vi.fn() }));

import type { APIConfig, DecisionApiConfig } from '../types';
import { askDecisions, requestDecisions, testDecisionApi } from './decisionApi';
import { grantProviderConsent, isProviderConsentDeclined, resetProviderConsentForTest } from './providerConsent';
import { safeFetchJson } from './safeApi';

const CHAT = 'https://llm.example.test/v1/chat/completions';
const chatInit = () => ({ method: 'POST', body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }) });
/** 全局出口在等用户答复时，调用方自己先超时：fetch 以中止收场，什么都没发出去。 */
const abortedBeforeSend = () => vi.fn(async () => { throw new DOMException('The operation was aborted.', 'AbortError'); });

beforeEach(() => {
    localStorage.clear();
    resetProviderConsentForTest();
    mocks.recordApiCall.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

describe('对话请求的调用记录', () => {
    it('服务商还没同意时失败的请求不记调用记录', async () => {
        vi.stubGlobal('fetch', abortedBeforeSend());
        await expect(safeFetchJson(CHAT, chatInit(), 0, 0, { appName: '消息', purpose: '聊天回复' })).rejects.toBeTruthy();
        expect(mocks.recordApiCall).not.toHaveBeenCalled();
    });

    it('已同意的服务商，失败照常记一笔', async () => {
        grantProviderConsent('llm.example.test');
        vi.stubGlobal('fetch', abortedBeforeSend());
        await expect(safeFetchJson(CHAT, chatInit(), 0, 0, { appName: '消息', purpose: '聊天回复' })).rejects.toBeTruthy();
        expect(mocks.recordApiCall).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
    });
});

describe('决策模型', () => {
    const decisionApi: DecisionApiConfig = { format: 'gemini', apiKey: 'test-key', baseUrl: '', model: '' };
    const api: Pick<APIConfig, 'baseUrl' | 'decisionApi'> = { baseUrl: 'https://chat.example.test/v1', decisionApi };
    const questions = { same: { type: 'yesno' as const, prompt: '是不是同一个意思？' } };

    it('没同意时不回调结局，照没配决策模型处理', async () => {
        vi.stubGlobal('fetch', abortedBeforeSend());
        const onSettled = vi.fn();
        expect(await askDecisions('输入', questions, { use: 'study', api, onSettled })).toBeNull();
        expect(onSettled).not.toHaveBeenCalled();
    });

    it('测试连接报的是没同意，不是网络错误', async () => {
        vi.stubGlobal('fetch', abortedBeforeSend());
        const error = await testDecisionApi(decisionApi).catch(e => e);
        expect(isProviderConsentDeclined(error)).toBe(true);
        expect(String(error.message)).not.toContain('网络错误');
    });

    it('同意之后的失败照常回调，原因不变', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
        const error = await requestDecisions(decisionApi, '输入', questions).catch(e => e);
        grantProviderConsent(error.host);
        const onSettled = vi.fn();
        expect(await askDecisions('输入', questions, { use: 'study', api, onSettled })).toBeNull();
        expect(onSettled).toHaveBeenCalledWith(expect.objectContaining({ error: expect.objectContaining({ message: '网络错误：Failed to fetch' }) }));
    });
});
