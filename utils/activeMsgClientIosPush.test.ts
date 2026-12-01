// 回归守卫：iOS 安装包的系统推送（APNs）接进现有的订阅登记链路。状态读数、失败代号、
// 连接后补登记、重置订阅都走 iOS 分支；选了第三方推送 App 的照旧走第三方。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  reiClient: {
    init: vi.fn(),
    putPushSubscription: vi.fn(),
    deletePushSubscription: vi.fn(),
  },
  config: { value: {} as Record<string, unknown> },
  ios: {
    ensureIosNativeSubscription: vi.fn(),
    getIosNativePushStatus: vi.fn(),
  },
}));

vi.mock('@rei-standard/amsg-client', () => ({ ReiClient: vi.fn(() => h.reiClient) }));
vi.mock('./keepAlive', () => ({ KeepAlive: { init: vi.fn(), reregister: vi.fn() } }));
vi.mock('./activeMsgStore', () => ({
  ActiveMsgStore: {
    ensureUserId: async () => '3f2b1c8a-9d4e-4a1b-8c2d-000000000001',
    getGlobalConfig: async () => ({
      userId: '3f2b1c8a-9d4e-4a1b-8c2d-000000000001',
      workerUrl: 'https://amsg.example.workers.dev',
      serverToken: '',
      ...h.config.value,
    }),
    saveGlobalConfig: vi.fn(),
  },
}));
vi.mock('./iosNativePush', () => ({ isIosNativePushPlatform: () => true, ...h.ios }));

import { ActiveMsgClient, readAmsgFailKind } from './activeMsgClient';

const ENDPOINT = `https://apns-relay.friedsully.com/apns/v1/${'ab'.repeat(32)}`;
const SUBSCRIPTION = { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } };

beforeEach(() => {
  h.config.value = {};
  h.reiClient.init.mockReset().mockResolvedValue(undefined);
  h.reiClient.putPushSubscription.mockReset().mockResolvedValue({ success: true, data: { updatedAt: 1 } });
  h.reiClient.deletePushSubscription.mockReset().mockResolvedValue({ success: true });
  h.ios.ensureIosNativeSubscription.mockReset().mockResolvedValue(SUBSCRIPTION);
  h.ios.getIosNativePushStatus.mockReset().mockResolvedValue({ permission: 'granted', localEndpoint: ENDPOINT });
});
afterEach(() => { vi.restoreAllMocks(); });

describe('iOS 系统推送接进订阅链路', () => {
  it('状态按 apns 报，有令牌算已订阅；权限被关时说清去哪儿开', async () => {
    await expect(ActiveMsgClient.getPushStatus()).resolves.toMatchObject({
      supported: true, permission: 'granted', hasSubscription: true, transport: 'apns', localEndpoint: ENDPOINT,
    });
    h.ios.getIosNativePushStatus.mockResolvedValue({ permission: 'denied', localEndpoint: ENDPOINT });
    expect((await ActiveMsgClient.getPushStatus()).detail).toContain('设置 → 通知');
  });

  it('登记的就是原生插件拼好的标准订阅', async () => {
    await ActiveMsgClient.registerPushSubscription();
    expect(h.reiClient.putPushSubscription).toHaveBeenCalledWith(SUBSCRIPTION);
  });

  it.each([
    ['permission', '权限被拒'],
    ['channel-unreachable', '推送通道不通'],
    [undefined, '订阅失败'],
  ])('失败分类 %s 上报成 %s', async (kind, failKind) => {
    h.ios.ensureIosNativeSubscription.mockRejectedValue(Object.assign(new Error('x'), kind ? { kind } : {}));
    const error = await ActiveMsgClient.ensurePushSubscription().catch((e) => e);
    expect(readAmsgFailKind(error)).toBe(failKind);
  });

  it('选了第三方推送 App 时照旧走第三方，不碰系统推送', async () => {
    h.config.value = { pushMode: 'third-party', thirdPartyPush: { provider: 'bark', token: 'fixtureBarkKey' } };
    const subscription = await ActiveMsgClient.ensurePushSubscription() as { endpoint: string };
    expect(subscription.endpoint).toMatch(/^bark:/);
    expect(h.ios.ensureIosNativeSubscription).not.toHaveBeenCalled();
    expect((await ActiveMsgClient.getPushStatus()).transport).toBe('third-party');
  });

  it('连接后只补登记已经开过的：已授权且有令牌才登记，否则跳过且不弹权限框', async () => {
    await expect(ActiveMsgClient.reconcilePushSubscription()).resolves.toBe('registered');
    h.ios.getIosNativePushStatus.mockResolvedValue({ permission: 'default', localEndpoint: null });
    h.reiClient.putPushSubscription.mockClear();
    await expect(ActiveMsgClient.reconcilePushSubscription()).resolves.toBe('skipped');
    expect(h.reiClient.putPushSubscription).not.toHaveBeenCalled();
  });

  it('重置订阅：删掉 Worker 上那份，重新向苹果要令牌再登记', async () => {
    await ActiveMsgClient.resetPushSubscription();
    expect(h.reiClient.deletePushSubscription).toHaveBeenCalledOnce();
    expect(h.ios.ensureIosNativeSubscription).toHaveBeenCalledWith({ fresh: true });
    expect(h.reiClient.putPushSubscription).toHaveBeenCalledWith(SUBSCRIPTION);
  });
});
