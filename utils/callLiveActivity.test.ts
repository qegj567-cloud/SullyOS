// 回归守卫：挂起和返回通话时实时活动不重开；挂断就结束；每次页面加载先清掉上次残留的；原生失败不影响通话。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const h = vi.hoisted(() => ({
  ios: { value: true },
  plugin: { start: vi.fn(), end: vi.fn() },
  trackEvent: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => h.plugin }));
vi.mock('./iosPackage', () => ({ get IS_IOS_PACKAGE() { return h.ios.value; }, get IS_PACKAGED_APP() { return h.ios.value; } }));
vi.mock('./analytics', () => ({ trackEvent: h.trackEvent }));

const CALL = { charId: 'c1', charName: '小明', startedAt: 1000 };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const load = async () => { vi.resetModules(); return import('./callLiveActivity'); };

beforeEach(() => {
  h.ios.value = true;
  h.trackEvent.mockReset();
  h.plugin.start.mockReset().mockResolvedValue({ status: 'shown' });
  h.plugin.end.mockReset().mockResolvedValue(undefined);
});

describe('通话实时活动', () => {
  it('页面加载后没有通话也结束一次，之后不重复', async () => {
    const { setOngoingCall } = await load();
    setOngoingCall('suspended', null);
    await settle();
    setOngoingCall('callApp', null);
    await settle();
    expect(h.plugin.end).toHaveBeenCalledTimes(1);
  });

  it('接通、挂起、返回是同一个实时活动，挂断才结束', async () => {
    const { setOngoingCall } = await load();
    setOngoingCall('callApp', CALL);
    await settle();
    // 挂起：电话 App 卸载，外壳接手
    setOngoingCall('callApp', null);
    setOngoingCall('suspended', CALL);
    await settle();
    // 返回：外壳撤下，电话 App 接手，先后顺序反过来也一样
    setOngoingCall('suspended', null);
    setOngoingCall('callApp', { ...CALL });
    await settle();
    expect(h.plugin.start).toHaveBeenCalledTimes(1);
    expect(h.plugin.end).not.toHaveBeenCalled();
    setOngoingCall('callApp', null);
    await settle();
    expect(h.plugin.end).toHaveBeenCalledTimes(1);
  });

  it('再打一通会换成新的一个', async () => {
    const { setOngoingCall } = await load();
    setOngoingCall('callApp', CALL);
    await settle();
    setOngoingCall('callApp', { ...CALL, startedAt: 2000 });
    await settle();
    expect(h.plugin.start).toHaveBeenCalledTimes(2);
  });

  it('启动失败留下原因，不抛给通话，挂断照常结束', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reason = new Error('native');
    h.plugin.start.mockRejectedValue(reason);
    const { setOngoingCall } = await load();
    setOngoingCall('callApp', CALL);
    await settle();
    expect(warn).toHaveBeenCalledWith(expect.any(String), reason);
    expect(h.trackEvent).toHaveBeenCalledWith('通话实时活动', { 结果: '失败' });
    setOngoingCall('callApp', null);
    await settle();
    expect(h.plugin.end).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('不是 iOS 包时什么都不做', async () => {
    h.ios.value = false;
    const { setOngoingCall } = await load();
    setOngoingCall('callApp', CALL);
    await settle();
    expect(h.plugin.start).not.toHaveBeenCalled();
  });

  it('点按返回的地址两边一致', async () => {
    const { isCallReturnUrl } = await load();
    const swift = readFileSync(new URL('../ios/App/Shared/CallActivityAttributes.swift', import.meta.url), 'utf8');
    expect(isCallReturnUrl(swift.match(/URL\(string: "([^"]+)"\)/)![1])).toBe(true);
    expect(isCallReturnUrl('https://friedsully.com/?install-app=abc')).toBe(false);
  });
});
