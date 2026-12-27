import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true }));

import {
    PROVIDER_CONSENT_KEY,
    answerProviderConsent,
    ensureProviderConsent,
    grantProviderConsent,
    hasProviderConsent,
    isProviderConsentDeclined,
    listDeclinedProviders,
    listProviderConsents,
    pendingProviderConsentHost,
    providerHostOf,
    registerProviderConsentGrantHandler,
    registerProviderConsentWithdrawHandler,
    requireProviderConsent,
    resetProviderConsentForTest,
    revokeProviderConsent,
    subscribeProviderConsent,
} from './providerConsent';

const URL_A = 'https://api.a.example/v1/chat/completions';
const URL_B = 'https://b.example:8443/v1/embeddings';

beforeEach(() => {
    localStorage.clear();
    resetProviderConsentForTest();
});

describe('哪些地址需要同意', () => {
    it('按域名（含端口）认，不分路径', () => {
        expect(providerHostOf(URL_A)).toBe('api.a.example');
        expect(providerHostOf('HTTPS://API.A.example/other')).toBe('api.a.example');
        expect(providerHostOf(URL_B)).toBe('b.example:8443');
    });

    it('发不到任何人那里的地址不问', () => {
        expect(providerHostOf('https://demo.sullyos.invalid/v1/chat/completions')).toBeNull();
        expect(providerHostOf('https://life-reminder.invalid')).toBeNull();
        expect(providerHostOf('/api/local')).toBeNull();
        expect(providerHostOf('capacitor://localhost/x')).toBeNull();
        expect(providerHostOf('')).toBeNull();
        expect(providerHostOf(undefined)).toBeNull();
    });
});

describe('询问与记录', () => {
    it('同一家同时被多处询问只排一张卡，同意后都放行并落存储', async () => {
        const changes = vi.fn();
        subscribeProviderConsent(changes);
        const first = ensureProviderConsent(URL_A);
        const second = ensureProviderConsent('https://api.a.example/v1/embeddings');
        expect(pendingProviderConsentHost()).toBe('api.a.example');
        expect(changes).toHaveBeenCalledTimes(1);

        answerProviderConsent('api.a.example', true);
        expect(await first).toBe(true);
        expect(await second).toBe(true);
        expect(pendingProviderConsentHost()).toBeNull();
        expect(Object.keys(JSON.parse(localStorage.getItem(PROVIDER_CONSENT_KEY)!))).toEqual(['api.a.example']);
        // 之后不再问
        expect(await ensureProviderConsent(URL_A)).toBe(true);
        expect(pendingProviderConsentHost()).toBeNull();
    });

    it('几家一起来时一次只问一家', async () => {
        const a = ensureProviderConsent(URL_A);
        const b = ensureProviderConsent(URL_B);
        expect(pendingProviderConsentHost()).toBe('api.a.example');
        answerProviderConsent('api.a.example', true);
        expect(pendingProviderConsentHost()).toBe('b.example:8443');
        answerProviderConsent('b.example:8443', true);
        expect(await Promise.all([a, b])).toEqual([true, true]);
    });

    it('拒绝后这次运行不再询问，require 抛出可识别的错误', async () => {
        const asked = ensureProviderConsent(URL_A);
        answerProviderConsent('api.a.example', false);
        expect(await asked).toBe(false);
        expect(listDeclinedProviders()).toEqual(['api.a.example']);
        expect(localStorage.getItem(PROVIDER_CONSENT_KEY)).toBeNull();

        expect(await ensureProviderConsent(URL_A)).toBe(false);
        expect(pendingProviderConsentHost()).toBeNull();
        const error = await requireProviderConsent([undefined, URL_A, URL_B]).catch(e => e);
        expect(isProviderConsentDeclined(error)).toBe(true);
        expect(error.host).toBe('api.a.example');
        // 前一家没同意，后面的不再问
        expect(pendingProviderConsentHost()).toBeNull();
        expect(isProviderConsentDeclined(new Error('network'))).toBe(false);
    });

    it('拒绝过的可以在设置里改为同意', async () => {
        void ensureProviderConsent(URL_A);
        answerProviderConsent('api.a.example', false);
        grantProviderConsent('api.a.example');
        expect(listDeclinedProviders()).toEqual([]);
        expect(listProviderConsents().map(item => item.host)).toEqual(['api.a.example']);
        await expect(requireProviderConsent([URL_A])).resolves.toBeUndefined();
    });

    it('存储不可写时，这次运行里的同意照样算数', async () => {
        const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('denied'); });
        try {
            const asked = ensureProviderConsent(URL_A);
            answerProviderConsent('api.a.example', true);
            expect(await asked).toBe(true);
            expect(await ensureProviderConsent(URL_A)).toBe(true);
            expect(listProviderConsents().map(item => item.host)).toEqual(['api.a.example']);
        } finally {
            setItem.mockRestore();
        }
    });
});

describe('撤回与云端清理', () => {
    it('撤回后删掉本机记录、通知清理，这次运行按拒绝处理、不再弹卡', async () => {
        grantProviderConsent('api.a.example');
        const cleanup = vi.fn(async () => {});
        registerProviderConsentWithdrawHandler(cleanup);

        await revokeProviderConsent('api.a.example');
        expect(cleanup).toHaveBeenCalledWith('api.a.example', 'revoked');
        expect(listProviderConsents()).toEqual([]);
        expect(localStorage.getItem(PROVIDER_CONSENT_KEY)).toBe('{}');
        expect(listDeclinedProviders()).toEqual(['api.a.example']);
        expect(await ensureProviderConsent(URL_A)).toBe(false);
        expect(pendingProviderConsentHost()).toBeNull();
    });

    it('同意时通知登记方，确认卡和设置里两条路都算', async () => {
        const granted = vi.fn();
        registerProviderConsentGrantHandler(granted);
        void ensureProviderConsent(URL_A);
        answerProviderConsent('api.a.example', true);
        grantProviderConsent('b.example:8443');
        expect(granted.mock.calls).toEqual([['api.a.example'], ['b.example:8443']]);
    });

    it('清理失败时把原错误交给调用方，本机保持已撤回', async () => {
        grantProviderConsent('api.a.example');
        const cause = new Error('worker unreachable');
        registerProviderConsentWithdrawHandler(async () => { throw cause; });
        await expect(revokeProviderConsent('api.a.example')).rejects.toBe(cause);
        expect(listProviderConsents()).toEqual([]);
    });

    it('撤回时存储写不进去，这次运行里照样不放行，并留下原因', async () => {
        grantProviderConsent('api.a.example');
        const denied = new Error('denied');
        const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw denied; });
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await revokeProviderConsent('api.a.example');
            // 旧记录还在存储里，也不能当作同意
            expect(JSON.parse(localStorage.getItem(PROVIDER_CONSENT_KEY)!)).toHaveProperty(['api.a.example']);
            expect(await ensureProviderConsent(URL_A)).toBe(false);
            expect(hasProviderConsent(URL_A)).toBe(false);
            expect(listProviderConsents()).toEqual([]);
            expect(listDeclinedProviders()).toEqual(['api.a.example']);
            expect(logged.mock.calls[0]).toContain(denied);
        } finally {
            setItem.mockRestore();
            logged.mockRestore();
        }
    });

    it('只看不问：没答复过和拒绝过的都不放行，也不排确认卡', () => {
        expect(hasProviderConsent(URL_A)).toBe(false);
        expect(pendingProviderConsentHost()).toBeNull();
        grantProviderConsent('api.a.example');
        expect(hasProviderConsent(URL_A)).toBe(true);
        expect(hasProviderConsent('https://demo.sullyos.invalid/v1/chat/completions')).toBe(true);
        expect(hasProviderConsent(undefined)).toBe(true);
    });

    it('在确认卡上拒绝也触发清理，失败原因进日志', async () => {
        const cause = new Error('worker unreachable');
        const reasons: string[] = [];
        registerProviderConsentWithdrawHandler(async (_host, reason) => { reasons.push(reason); throw cause; });
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            void ensureProviderConsent(URL_A);
            answerProviderConsent('api.a.example', false);
            await vi.waitFor(() => expect(logged).toHaveBeenCalled());
            expect(logged.mock.calls[0]).toContain(cause);
            expect(reasons).toEqual(['declined']);
        } finally {
            logged.mockRestore();
        }
    });
});
