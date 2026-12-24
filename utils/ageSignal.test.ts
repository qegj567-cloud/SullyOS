// @vitest-environment jsdom
/** 年龄信号：结果怎么处理，以及表外地区和其他平台不调用苹果的接口。取舍见 docs/age-signal.md。 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IosAgeRangeResult } from './iosAppIdentity';

const native = vi.hoisted(() => ({ getIosStoreRegion: vi.fn(), getIosSystemRegion: vi.fn(), requestIosAgeRange: vi.fn() }));
const ios = vi.hoisted(() => ({ on: true }));
vi.mock('./iosAppIdentity', () => native);
vi.mock('./iosPackage', () => ({ get IS_IOS_PACKAGE() { return ios.on; }, get IS_PACKAGED_APP() { return ios.on; }, packageHas: () => !ios.on }));
const files = vi.hoisted(() => ({ exportRescue: vi.fn(), share: vi.fn() }));
vi.mock('./databaseRescueExport', () => ({ exportDamagedDatabaseRescue: files.exportRescue }));
vi.mock('./shareExport', () => ({ shareOrDownloadBlob: files.share }));

let host: HTMLDivElement;
let root: Root | undefined;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    vi.resetModules(); // 启动时读到的商店地区和「已通过」都记在模块里，每条测试等于重开一次应用
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    ios.on = true;
    native.getIosStoreRegion.mockReset().mockResolvedValue('AUS');
    native.getIosSystemRegion.mockReset().mockResolvedValue('CN');
    native.requestIosAgeRange.mockReset();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = undefined;
    host?.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const sharing = (lowerBound: number | undefined, upperBound: number | undefined, declaration = 'confirmed'): IosAgeRangeResult =>
    ({ status: 'sharing', lowerBound, upperBound, declaration });
const failed = (error: string): IosAgeRangeResult => ({ status: 'error', error });

async function mount() {
    const { default: AgeSignalGate } = await import('../components/legal/AgeSignalGate');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(React.createElement(AgeSignalGate, null, 'APP')));
}

describe('结果怎么处理', () => {
    const cases: [string, IosAgeRangeResult, string, string][] = [
        // 说明，结果，只认已核实（澳大利亚），自己申报也认
        ['已核实的成年人', sharing(18, undefined), 'allowed', 'allowed'],
        ['iOS 26.4 的证件核实', sharing(18, undefined, 'governmentIDChecked'), 'allowed', 'allowed'],
        ['自己申报的成年人', sharing(18, undefined, 'selfDeclared'), 'unconfirmed', 'allowed'],
        ['监护人申报的成年人', sharing(18, undefined, 'guardianDeclared'), 'unconfirmed', 'allowed'],
        ['没写来源的成年人', sharing(18, undefined, ''), 'unconfirmed', 'allowed'],
        ['没有下限、上限 17', sharing(undefined, 17), 'minor', 'minor'],
        // 说明页没有「重新确认」，缺字段时不能判成未成年
        ['上下限都没有', sharing(undefined, undefined), 'unconfirmed', 'unconfirmed'],
        ['上下限是 null', sharing(null as any, null as any), 'unconfirmed', 'unconfirmed'],
        ['只有状态', { status: 'sharing' } as any, 'unconfirmed', 'unconfirmed'],
        ['空对象', {} as any, 'unconfirmed', 'unconfirmed'],
        ['系统按地区分段的 16 到 17 岁', sharing(16, 17), 'minor', 'minor'],
        ['16 岁以上、看不出是否成年', sharing(16, undefined), 'unconfirmed', 'unconfirmed'],
        ['拒绝分享', { status: 'declined' }, 'unconfirmed', 'unconfirmed'],
        ['询问后不分享', failed('notAvailable'), 'unconfirmed', 'unconfirmed'],
        ['没完成年龄段设置', failed('declinedOnboarding'), 'unconfirmed', 'unconfirmed'],
        ['没登录账户或账户不能分享', failed('invalidAccount'), 'unconfirmed', 'unconfirmed'],
        ['系统版本低', failed('unsupported'), 'allowed', 'allowed'],
        ['断网', failed('network'), 'allowed', 'allowed'],
        ['请求参数或配置有误', failed('invalidRequest'), 'allowed', 'allowed'],
    ];
    it.each(cases)('%s', async (_name, result, verified, declared) => {
        const { judgeAgeSignal } = await import('./ageSignal');
        expect(judgeAgeSignal(result, { requireVerified: true })).toBe(verified);
        expect(judgeAgeSignal(result, { requireVerified: false })).toBe(declared);
    });

    it.each([
        ['系统版本低', async () => failed('unsupported')],
        ['调用原生失败', async () => { throw new Error('not implemented'); }],
        ['原生返回 undefined', async () => undefined],
        ['原生返回 null', async () => null],
    ])('接口不可用时进应用并留下原因：%s', async (_name, answer) => {
        native.requestIosAgeRange.mockImplementation(answer);
        await mount();
        expect(host.textContent).toBe('APP');
        expect(warn.mock.calls.filter(([text]) => String(text).includes('[age-signal]'))).toHaveLength(1);
    });
});

describe('什么时候请求', () => {
    it.each([['JPN', 'AU'], ['USA', 'US'], ['CHN', 'CN'], ['', 'JP']])('商店地区 %s、系统地区 %s 不调用接口，直接进应用', async (store, system) => {
        native.getIosStoreRegion.mockResolvedValue(store);
        native.getIosSystemRegion.mockResolvedValue(system);
        await mount();
        expect(host.textContent).toBe('APP');
        expect(native.requestIosAgeRange).not.toHaveBeenCalled();
    });

    it('网页版和安卓包连地区都不读', async () => {
        ios.on = false;
        await mount();
        expect(host.textContent).toBe('APP');
        expect(native.getIosStoreRegion).not.toHaveBeenCalled();
        expect(native.requestIosAgeRange).not.toHaveBeenCalled();
    });

    it('读不到商店地区时按系统地区判断', async () => {
        native.getIosStoreRegion.mockResolvedValue('');
        native.getIosSystemRegion.mockResolvedValue('AU');
        native.requestIosAgeRange.mockResolvedValue(sharing(18, undefined));
        await mount();
        expect(native.requestIosAgeRange).toHaveBeenCalledTimes(1);
        expect(host.textContent).toBe('APP');
    });
});

describe('商店地区读得慢或读不到', () => {
    /** 商店地区由测试决定什么时候答复；fail 是读取出错。 */
    const slowStore = () => {
        let answer!: (region: string) => void, fail!: (error: Error) => void;
        native.getIosStoreRegion.mockReturnValue(new Promise<string>((resolve, reject) => { answer = resolve; fail = reject; }));
        return { answer: (region: string) => act(async () => { answer(region); }), fail: () => act(async () => { fail(new Error('no store')); }) };
    };
    const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    it('一直不返回：系统地区不在表里时 1 秒后照常进应用', async () => {
        vi.useFakeTimers();
        slowStore();
        await mount();
        await pass(999);
        expect(host.textContent).not.toContain('APP');
        await pass(1);
        expect(host.textContent).toBe('APP');
        expect(native.requestIosAgeRange).not.toHaveBeenCalled();
    });

    it('读取出错时进应用，系统地区在表里也一样', async () => {
        native.getIosStoreRegion.mockRejectedValue(new Error('no store'));
        await mount();
        expect(host.textContent).toBe('APP');
        await act(async () => root!.unmount());
        vi.resetModules();
        native.getIosSystemRegion.mockResolvedValue('AU');
        await mount();
        expect(host.textContent).toBe('APP');
        expect(native.requestIosAgeRange).not.toHaveBeenCalled();
    });

    it('人在澳大利亚、用别区商店账号：等商店地区读完再定，读到表外就放行，不请求年龄', async () => {
        vi.useFakeTimers();
        native.getIosSystemRegion.mockResolvedValue('AU');
        const store = slowStore();
        await mount();
        await pass(5000);
        expect(host.textContent).not.toContain('APP');
        expect(native.requestIosAgeRange).not.toHaveBeenCalled();
        await store.answer('CHN');
        expect(host.textContent).toBe('APP');
        expect(native.requestIosAgeRange).not.toHaveBeenCalled();
    });

    it('同样的情况读到澳大利亚才请求', async () => {
        vi.useFakeTimers();
        native.getIosSystemRegion.mockResolvedValue('AU');
        native.requestIosAgeRange.mockResolvedValue(sharing(18, undefined));
        const store = slowStore();
        await mount();
        await pass(5000);
        await store.answer('AUS');
        expect(native.requestIosAgeRange).toHaveBeenCalledTimes(1);
        expect(host.textContent).toBe('APP');
    });

    it('启动时先读的那一次给门直接用，不重复读；限时之后才读到的也算', async () => {
        vi.useFakeTimers();
        native.requestIosAgeRange.mockResolvedValue(sharing(18, undefined));
        const store = slowStore();
        const { startupStoreRegions } = await import('./storeRegion');
        void startupStoreRegions();
        await vi.advanceTimersByTimeAsync(3000);
        await store.answer('AUS');
        await mount();
        expect(native.getIosStoreRegion).toHaveBeenCalledTimes(1);
        expect(native.requestIosAgeRange).toHaveBeenCalledTimes(1);
    });

    it('等待期间显示开场画面，不是空白', async () => {
        vi.useFakeTimers();
        slowStore();
        await mount();
        expect(host.querySelector('.sully-boot-scene')).not.toBeNull();
    });
});

describe('通过之前不启动收件', () => {
    const cleared = async () => {
        const { ageCleared } = await import('./ageSignal');
        return Promise.race([ageCleared.then(() => true), new Promise<boolean>(resolve => { setTimeout(() => resolve(false), 0); })]);
    };

    it('被拦时不兑现，重新确认通过后才兑现', async () => {
        native.requestIosAgeRange.mockResolvedValueOnce({ status: 'declined' }).mockResolvedValueOnce(sharing(18, undefined));
        await mount();
        expect(await cleared()).toBe(false);
        await act(async () => host.querySelector('button')!.click());
        expect(await cleared()).toBe(true);
    });

    it('表外地区进应用时就兑现；网页版和安卓包不用等门挂载', async () => {
        native.getIosStoreRegion.mockResolvedValue('JPN');
        expect(await cleared()).toBe(false);
        await mount();
        expect(await cleared()).toBe(true);
        vi.resetModules();
        ios.on = false;
        expect(await cleared()).toBe(true);
    });

    it('启动入口里的收件和彼方排程都等它', () => {
        const entry = readFileSync(join(process.cwd(), 'appEntry.tsx'), 'utf8');
        expect(entry).toContain('const receiveReady = Promise.all([databaseReady, ageCleared]);');
        for (const starter of ['initUnifiedPushRuntime()', 'initNativeAmsgPush()', '.initIosNativePush()', 'VRScheduler.resume()', 'ActiveMsgRuntime.init()']) {
            const at = entry.indexOf(starter);
            expect(at, starter).toBeGreaterThan(0);
            const before = entry.slice(0, at);
            expect(before.lastIndexOf('receiveReady'), starter).toBeGreaterThan(before.lastIndexOf('databaseReady'));
        }
    });
});

describe('说明页', () => {
    it('系统还没答复时不挂载应用', async () => {
        native.requestIosAgeRange.mockReturnValue(new Promise(() => {}));
        await mount();
        expect(host.textContent).toContain('正在确认年龄');
        expect(host.textContent).not.toContain('APP');
        expect(host.querySelector('button')).toBeNull();
    });

    it('系统的请求一直不返回：20 秒后可以重新确认', async () => {
        vi.useFakeTimers();
        native.requestIosAgeRange.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce(sharing(18, undefined));
        await mount();
        await act(async () => { await vi.advanceTimersByTimeAsync(19_999); });
        expect(host.querySelector('button')).toBeNull();
        await act(async () => { await vi.advanceTimersByTimeAsync(1); });
        await act(async () => host.querySelector('button')!.click());
        expect(native.requestIosAgeRange).toHaveBeenCalledTimes(2);
        expect(host.textContent).toBe('APP');
    });

    it('未成年：中英文说明，不能重新确认', async () => {
        native.requestIosAgeRange.mockResolvedValue(sharing(undefined, 17));
        await mount();
        expect(host.textContent).toContain('无法使用此应用');
        expect(host.querySelector('section[lang="en"]')?.textContent).toContain('under 18');
        expect(host.textContent).not.toContain('重新确认');
    });

    it('无法确认：点「重新确认」再问一次，通过后进应用', async () => {
        native.requestIosAgeRange.mockResolvedValueOnce({ status: 'declined' }).mockResolvedValueOnce(sharing(18, undefined));
        await mount();
        expect(host.textContent).toContain('需要确认年龄');
        expect(host.querySelector('section[lang="en"]')?.textContent).toContain('Age confirmation required');
        await act(async () => host.querySelector('button')!.click());
        expect(native.requestIosAgeRange).toHaveBeenCalledTimes(2);
        expect(host.textContent).toBe('APP');
    });
});

describe('说明页上导出数据', () => {
    it.each([['未成年', sharing(undefined, 17)], ['无法确认', { status: 'declined' } as IosAgeRangeResult]])('%s：先打包，再由用户点按保存', async (_name, result) => {
        native.requestIosAgeRange.mockResolvedValue(result);
        files.exportRescue.mockReset().mockResolvedValue({ blob: new Blob(['zip']), fileName: 'a.zip', summaryText: '已打包' });
        files.share.mockReset().mockResolvedValue('cancelled');
        await mount();
        expect(host.textContent).toContain('明文 API 密钥');
        expect(host.textContent).toContain('legal@yukine.cc');
        const button = (text: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.includes(text))!;
        await act(async () => button('导出数据').click());
        expect(files.share).not.toHaveBeenCalled();
        await act(async () => button('保存文件').click());
        expect(files.share).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'a.zip', nativeChunked: true }));
        expect(host.querySelector('[role="status"]')?.textContent).toContain('已取消保存');
    });

    it('导出失败时显示并记录原因', async () => {
        const reason = new Error('空间不足');
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        native.requestIosAgeRange.mockResolvedValue({ status: 'declined' });
        files.exportRescue.mockReset().mockRejectedValue(reason);
        await mount();
        await act(async () => [...host.querySelectorAll('button')].find(item => item.textContent?.includes('导出数据'))!.click());
        expect(host.querySelector('[role="status"]')?.textContent).toContain('空间不足');
        expect(logged).toHaveBeenCalledWith(expect.stringContaining('导出失败'), reason);
    });
});

describe('接线', () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

    it('排在首次启动确认页之后、应用挂载之前', () => {
        expect(read('appEntry.tsx')).toMatch(/<LegalConsentGate [^>]*><AgeSignalGate><DatabaseGuard/);
    });

    it('原生方法登记过，签名权限在', () => {
        const plugin = read('ios/App/App/AppIdentityPlugin.swift');
        expect(plugin).toContain('CAPPluginMethod(name: "requestAgeRange"');
        expect(plugin).toContain('#available(iOS 26.0, *)');
        expect(read('ios/App/App/App.entitlements')).toMatch(/com\.apple\.developer\.declared-age-range<\/key>\s*<true\/>/);
    });
});
