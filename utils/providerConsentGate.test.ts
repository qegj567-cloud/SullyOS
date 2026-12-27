// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));

import ProviderConsentCard, { ProviderConsentList } from '../components/os/ProviderConsentCard';
import { OSProvider, useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { identifyNetworkRequestSource } from './networkRequestSource';
import {
    PROVIDER_CONSENT_KEY,
    ProviderConsentDeclinedError,
    answerProviderConsent,
    ensureProviderConsent,
    grantProviderConsent,
    isProviderConsentDeclined,
    listDeclinedProviders,
    listProviderConsents,
    pendingProviderConsentHost,
    registerProviderConsentWithdrawHandler,
    resetProviderConsentForTest,
} from './providerConsent';
import { mentionsProviderConsentDeclined, providerConsentDeclinedNotice, sendsContentToProvider, waitForProviderConsent } from './providerConsentGate';
import { isApiRequestCaptureArmed, setApiRequestCaptureArmed } from './apiCallLog';
import { DB } from './db';
import { isSharedSpaceKey } from './userSpaces';
import { privateLocalExcluded } from './userSpaceBackup';

const HOST = 'llm.example.test';
const CHAT = `https://${HOST}/v1/chat/completions`;
let host: HTMLDivElement;
let root: Root;
const render = (node: React.ReactNode) => act(async () => root.render(node));
const button = (label: string) => [...document.querySelectorAll('button')].find(item => item.textContent === label)!;
const click = (label: string) => act(async () => button(label).click());

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.clear();
    resetProviderConsentForTest();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('哪些请求要先征得同意', () => {
    const asked = [CHAT, `${CHAT}/`, 'https://a.test/v1/responses', 'https://a.test/v1/messages', 'https://a.test/v1/messages/chat/completions',
        'https://a.test/v1/embeddings', 'https://a.test/v1/rerank', 'https://a.test/v1/decisions'];
    const notAsked = ['https://a.test/v1/audio/speech', 'https://a.test/v1/audio/transcriptions', 'https://a.test/instant-chat', 'https://a.test/search',
        'https://a.test/v1/predictions', `https://proxy.test/?target=${encodeURIComponent('https://mcp.test/messages')}`];

    it('与请求来源识别对对话、向量化、重排、决策四类的认定一致', () => {
        const categories = ['llm', 'embedding', 'rerank', 'decision'];
        for (const url of [...asked, ...notAsked]) {
            const { category } = identifyNetworkRequestSource({ url, method: 'POST', endpoints: {}, pageOrigin: '' });
            expect([url, sendsContentToProvider(url, 'POST')]).toEqual([url, categories.includes(category)]);
            expect([url, sendsContentToProvider(url, 'POST')]).toEqual([url, asked.includes(url)]);
        }
    });

    it('接口地址自带查询串、路径被拼到查询串后面时照样要问', () => {
        for (const url of [
            'https://proxy.test/?target=https://api.openai.com/v1/chat/completions',
            'https://x.openai.azure.com/openai/deployments/d?api-version=1/chat/completions',
            'https://proxy.test/?target=https://api.openai.com/v1/embeddings',
            'https://proxy.test/?target=https://api.jina.ai/v1/rerank',
            'https://proxy.test/?target=https://api.openai.com/v1/responses',
            'https://a.test/v1/embeddings?api-version=2024-10-21',
        ]) expect([url, sendsContentToProvider(url, 'POST')]).toEqual([url, true]);
        expect(sendsContentToProvider('https://proxy.test/?target=https://api.openai.com/v1/models', 'GET')).toBe(false);
        expect(sendsContentToProvider('https://stats.test/api/send?url=/chat', 'POST')).toBe(false);
    });

    it('拉模型列表、读主动消息 Worker 的任务列表、演示模式和应用自身地址不问', () => {
        expect(sendsContentToProvider('https://a.test/v1/models', 'GET')).toBe(false);
        expect(sendsContentToProvider('https://a.test/v1/messages/models', 'GET')).toBe(false);
        expect(sendsContentToProvider('https://worker.test/messages', 'GET')).toBe(false);
        expect(sendsContentToProvider('https://demo.sullyos.invalid/v1/chat/completions', 'POST')).toBe(false);
        expect(sendsContentToProvider('/v1/chat/completions', 'POST')).toBe(false);
    });
});

describe('等待答复', () => {
    it('中止时按中止原因失败，确认卡留给别的请求', async () => {
        const controller = new AbortController();
        const reason = new Error('timeout 5000ms');
        const aborted = waitForProviderConsent(CHAT, controller.signal);
        const other = waitForProviderConsent(CHAT);
        controller.abort(reason);
        await expect(aborted).rejects.toBe(reason);
        expect(pendingProviderConsentHost()).toBe(HOST);
        answerProviderConsent(HOST, true);
        await expect(other).resolves.toBeUndefined();
    });

    it('已经中止的请求不弹确认卡', async () => {
        await expect(waitForProviderConsent(CHAT, AbortSignal.abort('stop'))).rejects.toBe('stop');
        expect(pendingProviderConsentHost()).toBeNull();
    });

    it('拒绝后抛出可识别的错误', async () => {
        const waiting = waitForProviderConsent(CHAT, new AbortController().signal).catch(error => error);
        answerProviderConsent(HOST, false);
        expect(isProviderConsentDeclined(await waiting)).toBe(true);
    });
});

it('同意记录是设备状态：各用户空间共用，不进备份', () => {
    expect(isSharedSpaceKey(PROVIDER_CONSENT_KEY)).toBe(true);
    expect(privateLocalExcluded(PROVIDER_CONSENT_KEY)).toBe(true);
});

describe('全局 fetch 出口', () => {
    it('同意前不发出、拒绝后不留调用记录也不进「查看报错」，同意后照常发出', async () => {
        const sent: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
            sent.push(input instanceof Request ? input.url : String(input));
            return Response.json({ choices: [{ message: { content: 'ok' } }] });
        }));
        const originalError = console.error;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        let showError!: ReturnType<typeof useOS>['showError'];
        let logs: { message: string }[] = [];
        let dialog: { title: string; details: string } | null = null;
        function Probe() {
            const os = useOS();
            showError = os.showError;
            logs = useOSStatus(s => s.systemLogs);
            dialog = useOSStatus(s => s.errorDialog);
            return createElement('output', { 'data-ready': String(os.isDataLoaded) });
        }
        const post = () => window.fetch(CHAT, { method: 'POST', body: JSON.stringify({ model: 'm', messages: [] }) });
        const chats = () => sent.filter(url => url === CHAT).length;
        try {
            await render(createElement(OSProvider, { children: createElement(Probe) }));
            await vi.waitFor(() => expect(host.querySelector('[data-ready="true"]')).toBeTruthy());
            const logged = () => logs.map(log => log.message).filter(message => message.includes(HOST));

            setApiRequestCaptureArmed(true);
            const refused = post().catch(error => error);
            await vi.waitFor(() => expect(pendingProviderConsentHost()).toBe(HOST));
            expect(chats()).toBe(0);
            answerProviderConsent(HOST, false);
            const error = await refused;
            expect(isProviderConsentDeclined(error)).toBe(true);
            expect(chats()).toBe(0);
            expect(isApiRequestCaptureArmed()).toBe(true);

            // 各调用点的几种记法：错误对象、包一层、放进对象、只取文字
            const variants: unknown[][] = [
                ['回复失败', error],
                ['回复失败', new Error('生成失败', { cause: error })],
                ['回复失败', { error }],
                [`回复失败：${error.message}`],
            ];
            await act(async () => {
                for (const args of variants) console.error(...args);
                const rejection = new Event('unhandledrejection', { cancelable: true });
                Object.assign(rejection, { reason: error });
                window.dispatchEvent(rejection);
                showError('聊天回复失败', error.message);
            });
            expect(logged()).toEqual([]);
            expect(warn.mock.calls.filter(args => args[0] === '回复失败' && args[1] === error)).toHaveLength(1);
            // 用户仍然看得到这次为什么没有回复
            expect(dialog).toEqual({ title: '聊天回复失败', details: error.message });

            // 真正的故障照常进「查看报错」
            await act(async () => console.error(`${HOST} 连接失败`));
            expect(logged()).toHaveLength(1);

            grantProviderConsent(HOST);
            await act(async () => { expect((await post()).ok).toBe(true); });
            expect(chats()).toBe(1);
            expect(isApiRequestCaptureArmed()).toBe(false);
            // 只有真正发出的这一次有调用记录
            await vi.waitFor(async () => expect((await DB.getApiCallLog()).map(log => log.ok)).toEqual([true]));
        } finally {
            await act(async () => root.render(null));
            console.error = originalError;
        }
    });

    it('识别文字与错误本身的文字一致', () => {
        expect(mentionsProviderConsentDeclined(new ProviderConsentDeclinedError('b.test:8443').message)).toBe(true);
        expect(mentionsProviderConsentDeclined('Failed to fetch')).toBe(false);
    });

    it('从包过一层的报错里取出给用户看的那一句', () => {
        const message = new ProviderConsentDeclinedError('b.test:8443').message;
        expect(providerConsentDeclinedNotice(`[回复处理失败: ${message}]`)).toBe(message);
        expect(providerConsentDeclinedNotice('Failed to fetch')).toBeNull();
    });

    it('私聊两条路都把「不同意」当提示处理，不存成系统消息', async () => {
        // 系统消息会进后续请求的上下文；两条路各自的报错分支都要先认出这一类。
        const { readFileSync } = await import('node:fs');
        const source = readFileSync(`${process.cwd()}/hooks/useChatAI.ts`, 'utf8');
        const branches = source.split('= providerConsentDeclinedNotice(').slice(1);
        expect(branches).toHaveLength(2);
        for (const branch of branches) expect(branch.slice(0, 300)).toContain("addToast(declinedNotice, 'info')");
    });
});

describe('确认卡', () => {
    it('写明去向，只能二选一，换成下一家时连点不会误答', async () => {
        let now = 10_000;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        await render(createElement(ProviderConsentCard));
        expect(document.querySelector('dialog')).toBeNull();
        await act(async () => { void ensureProviderConsent(CHAT); void ensureProviderConsent('https://b.test/v1/embeddings'); });

        const card = document.querySelector('dialog')!;
        expect(card.open).toBe(true);
        expect(document.getElementById(card.getAttribute('aria-labelledby')!)!.textContent).toBe('向模型服务商发送内容');
        expect(card.textContent).toContain(`将发送至 ${HOST}`);
        await act(async () => { card.click(); card.dispatchEvent(new Event('cancel', { cancelable: true })); card.close(); });
        expect(card.open).toBe(true);
        expect(pendingProviderConsentHost()).toBe(HOST);

        now += 500;
        await click('同意');
        expect(pendingProviderConsentHost()).toBe('b.test');
        await click('同意');
        expect(pendingProviderConsentHost()).toBe('b.test');
        now += 500;
        await click('不同意');
        expect(document.querySelector('dialog')).toBeNull();
        expect(listProviderConsents().map(item => item.host)).toEqual([HOST]);
        expect(listDeclinedProviders()).toEqual(['b.test']);
    });
});

describe('设置里的列表', () => {
    it('空列表给一行说明，拒绝过的可以改为同意', async () => {
        await render(createElement(ProviderConsentList, { addToast: vi.fn() }));
        expect(host.textContent).toBe('尚未向任何模型服务商发送内容');
        await act(async () => { void ensureProviderConsent(CHAT); answerProviderConsent(HOST, false); });
        expect(host.textContent).toContain('未同意');
        await click('同意');
        expect(host.textContent).toContain('同意日期');
        expect(button('撤回')).toBeTruthy();
    });

    it('撤回期间显示进行中，云端清理失败时提示并记下原因', async () => {
        // 已经弹了提示，日志只记 warn，不进「查看报错」
        const logged = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const cause = new Error('worker unreachable');
        let fail!: (error: Error) => void;
        registerProviderConsentWithdrawHandler(() => new Promise((_, reject) => { fail = reject; }));
        grantProviderConsent(HOST);
        const addToast = vi.fn();
        await render(createElement(ProviderConsentList, { addToast }));
        await click('撤回');
        expect(listProviderConsents()).toEqual([]);
        expect(button('正在撤回…').disabled).toBe(true);
        await act(async () => fail(cause));
        expect(addToast).toHaveBeenCalledWith('已撤回。云端存储的模型凭据未能删除，请在主动消息设置中清空云端数据。', 'error');
        expect(logged.mock.calls.some(args => args.includes(cause))).toBe(true);
        // 撤回后这一家留在列表里，可以重新同意
        expect(host.textContent).toContain('未同意');
        expect(button('同意')).toBeTruthy();
    });
});
