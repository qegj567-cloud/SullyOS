import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getCurrentPositionSmart } from './geo';
import { queryAmapLocation } from './amapUserLocation';
import { getUserLocationContext, invalidateUserLocationContext, saveUserLocationConfig } from './userLocation';

// iOS 包的对话定位上限放宽到 12 秒：原生插件单次高精度取坐标常超过 5 秒。
vi.mock('./iosPackage', async original => ({ ...await original<typeof import('./iosPackage')>(), IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true }));
vi.mock('./geo', async original => ({ ...await original<typeof import('./geo')>(), getCurrentPositionSmart: vi.fn() }));
vi.mock('./amapUserLocation', async original => ({ ...await original<typeof import('./amapUserLocation')>(), queryAmapLocation: vi.fn() }));

const fix = { latitude: 30, longitude: 120, accuracy: 15 };
const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    vi.stubGlobal('fetch', vi.fn());
    saveUserLocationConfig({ enabled: true, provider: 'amap', amapKey: 'test-key', regions: [] });
    vi.mocked(queryAmapLocation).mockResolvedValue({ status: '1', regeocode: { formatted_address: 'IOS-ADDRESS' } });
});

afterEach(async () => {
    invalidateUserLocationContext();
    await Promise.resolve();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('iOS 包上设备 8 秒才给坐标，本轮仍拿到地点', async () => {
    const device = deferred<typeof fix>();
    vi.mocked(getCurrentPositionSmart).mockReturnValueOnce(device.promise);
    const request = getUserLocationContext('用户');
    await vi.advanceTimersByTimeAsync(8000);
    device.resolve(fix);
    expect(await request).toContain('IOS-ADDRESS');
});

it('iOS 包上 12 秒仍无坐标则放弃本轮位置', async () => {
    vi.mocked(getCurrentPositionSmart).mockReturnValueOnce(new Promise(() => {}));
    const settled = vi.fn();
    const request = getUserLocationContext('用户').then(settled);
    await vi.advanceTimersByTimeAsync(11999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await request;
    expect(settled).toHaveBeenCalledWith('');
});
