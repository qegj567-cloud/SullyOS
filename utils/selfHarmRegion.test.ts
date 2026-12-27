import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ getIosStoreRegion: vi.fn(), getIosSystemRegion: vi.fn(), getIosReleaseStatus: vi.fn() }));
const sendCount = vi.hoisted(() => vi.fn());
vi.mock('./iosAppIdentity', () => native);
vi.mock('./analytics', () => ({ sendSelfHarmCardCount: sendCount }));

// 上一次读到的商店地区记在模块里，每条测试重新加载，等于重开一次应用
let { countSelfHarmCard } = await import('./selfHarmNoticeCount');
let { SELF_HARM_REGION_KEY, isUsNoticeRegion, loadManualRegion, saveManualRegion, selfHarmDisplayRegion } = await import('./selfHarmRegion');
let { readStoreRegions } = await import('./storeRegion');

const at = (store: string, system: string, storeFresh = true) => ({ store, system, storeFresh });
const cell = new Map<string, string>();
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
    vi.resetModules();
    ({ countSelfHarmCard } = await import('./selfHarmNoticeCount'));
    ({ SELF_HARM_REGION_KEY, isUsNoticeRegion, loadManualRegion, saveManualRegion, selfHarmDisplayRegion } = await import('./selfHarmRegion'));
    ({ readStoreRegions } = await import('./storeRegion'));
    cell.clear();
    sendCount.mockReset();
    native.getIosStoreRegion.mockReset().mockResolvedValue('USA');
    native.getIosSystemRegion.mockReset().mockResolvedValue('CN');
    native.getIosReleaseStatus.mockReset().mockResolvedValue({ release: true });
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('navigator', { language: 'ja-JP' });
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => cell.get(key) ?? null,
        setItem: (key: string, value: string) => { cell.set(key, value); },
        removeItem: (key: string) => { cell.delete(key); },
    });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('地区来源', () => {
    it('手动选的 → 商店地区 → 系统地区', () => {
        expect(selfHarmDisplayRegion(at('USA', 'CN'), 'JP')).toBe('JP');
        expect(selfHarmDisplayRegion(at('USA', 'CN'), '')).toBe('USA');
        expect(selfHarmDisplayRegion(at('', 'CN'), '')).toBe('CN');
    });

    it('关闭行为和计数只看商店地区，读不到时看系统地区', () => {
        expect(isUsNoticeRegion(at('USA', 'CN'))).toBe(true);
        expect(isUsNoticeRegion(at('CHN', 'US'))).toBe(false);
        expect(isUsNoticeRegion(at('', 'US'))).toBe(true);
        expect(isUsNoticeRegion(at('', ''))).toBe(false);
    });

    it('商店地区读取失败时退到系统地区，原因进日志', async () => {
        const reason = new Error('no store');
        native.getIosStoreRegion.mockRejectedValue(reason);
        expect(await readStoreRegions()).toEqual(at('', 'CN', false));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('商店地区'), reason);
    });

    it('原生不返回时最多等 1 秒', async () => {
        vi.useFakeTimers();
        native.getIosStoreRegion.mockReturnValue(new Promise(() => {}));
        const reading = readStoreRegions();
        await vi.advanceTimersByTimeAsync(1000);
        expect(await reading).toEqual(at('', 'CN', false));
        expect(warn).toHaveBeenCalledOnce();
    });

    it('某一次超时或失败时沿用本次运行里读到过的商店地区，不换成系统地区', async () => {
        native.getIosStoreRegion.mockResolvedValueOnce('JPN');
        native.getIosSystemRegion.mockResolvedValue('US');
        expect(await readStoreRegions()).toEqual(at('JPN', 'US'));
        native.getIosStoreRegion.mockRejectedValueOnce(new Error('timeout'));
        const failed = await readStoreRegions();
        expect(failed).toEqual(at('JPN', 'US', false));
        expect(isUsNoticeRegion(failed)).toBe(false);
        native.getIosStoreRegion.mockResolvedValueOnce('');
        expect(await readStoreRegions()).toEqual(at('JPN', 'US', false));
        expect(cell.size).toBe(0);
    });

    it('超时之后才读到的也记下来，下一次用', async () => {
        vi.useFakeTimers();
        let answer!: (region: string) => void;
        native.getIosStoreRegion.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
        const slow = readStoreRegions();
        await vi.advanceTimersByTimeAsync(1000);
        expect((await slow).store).toBe('');
        answer('JPN');
        native.getIosStoreRegion.mockRejectedValueOnce(new Error('timeout'));
        expect((await readStoreRegions()).store).toBe('JPN');
    });

    it('系统给出空的商店地区时记一次日志，同一次运行不重复', async () => {
        native.getIosStoreRegion.mockResolvedValue('');
        await readStoreRegions();
        await readStoreRegions();
        expect(warn.mock.calls).toEqual([[expect.stringContaining('商店地区')]]);
    });

    it('原生都读不到时用系统语言里的地区', async () => {
        native.getIosStoreRegion.mockResolvedValue('');
        native.getIosSystemRegion.mockRejectedValue(new Error('no plugin'));
        expect(await readStoreRegions()).toEqual(at('', 'JP', false));
    });

    it('读到的地区不落盘；手动选的存本机，改回自动就删掉', async () => {
        await readStoreRegions();
        expect(cell.size).toBe(0);
        saveManualRegion('JP');
        expect(cell.get(SELF_HARM_REGION_KEY)).toBe('JP');
        expect(loadManualRegion()).toBe('JP');
        saveManualRegion('');
        expect(cell.size).toBe(0);
    });
});

describe('卡片计数', () => {
    it('美国区的正式包只报一个不带属性的事件', async () => {
        await countSelfHarmCard(at('USA', 'CN'));
        expect(sendCount.mock.calls).toEqual([[]]);
        expect(native.getIosStoreRegion).not.toHaveBeenCalled();
    });

    it('读到的不是美国时不报，也不去问安装来源', async () => {
        await countSelfHarmCard(at('CHN', 'US'));
        expect(sendCount).not.toHaveBeenCalled();
        expect(native.getIosReleaseStatus).not.toHaveBeenCalled();
    });

    it('显示时没赶上读到商店地区：不限时再读一次，读到美国补报，只报一次', async () => {
        vi.useFakeTimers();
        let answer!: (region: string) => void;
        native.getIosStoreRegion.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
        const counting = countSelfHarmCard(at('', 'CN', false));
        await vi.advanceTimersByTimeAsync(30_000);
        expect(sendCount).not.toHaveBeenCalled();
        answer('USA');
        await counting;
        expect(sendCount.mock.calls).toEqual([[]]);
        expect(native.getIosStoreRegion).toHaveBeenCalledOnce();
    });

    it('再读一次仍不是美国、读不到或失败时不报，哪怕系统地区或上一次读到的是美国', async () => {
        native.getIosStoreRegion.mockResolvedValueOnce('JPN');
        await countSelfHarmCard(at('USA', 'US', false));
        native.getIosStoreRegion.mockResolvedValueOnce('');
        await countSelfHarmCard(at('USA', 'US', false));
        const reason = new Error('no store');
        native.getIosStoreRegion.mockRejectedValueOnce(reason);
        await countSelfHarmCard(at('', 'US', false));
        expect(sendCount).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledWith(expect.any(String), reason);
    });

    it('手动选了美国不算美国区，手动选了别处也照样计', async () => {
        saveManualRegion('US');
        await countSelfHarmCard(at('CHN', 'CN'));
        expect(sendCount).not.toHaveBeenCalled();
        saveManualRegion('JP');
        await countSelfHarmCard(at('USA', 'CN'));
        expect(sendCount).toHaveBeenCalledOnce();
    });

    it('发送失败时不抛错、不重试，原因进日志', async () => {
        const reason = new TypeError('Failed to fetch');
        sendCount.mockRejectedValueOnce(reason);
        await countSelfHarmCard(at('USA', 'US'));
        expect(sendCount).toHaveBeenCalledOnce();
        expect(warn).toHaveBeenCalledWith(expect.any(String), reason);
    });

    it('TestFlight、开发包不报；判断不出来也不报，原因进日志', async () => {
        native.getIosReleaseStatus.mockResolvedValue({ release: false });
        await countSelfHarmCard(at('USA', 'US'));
        expect(warn).not.toHaveBeenCalled();
        const reason = new Error('no plugin');
        native.getIosReleaseStatus.mockRejectedValue(reason);
        await countSelfHarmCard(at('USA', 'US'));
        expect(sendCount).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledWith(expect.any(String), reason);
    });
});
