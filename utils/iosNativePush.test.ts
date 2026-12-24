// @vitest-environment jsdom
// 回归守卫：iOS 包的系统推送只在用到时弹权限框（启动不弹），令牌和公钥没变不重复登记，
// 选了第三方推送时不拿系统推送顶掉它，点通知先补收再打开对应角色；通知头像只重存换过头像的角色。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const TOKEN = 'AB'.repeat(32);
const KEYS = { p256dh: 'pub-key', auth: 'auth-secret' };

const h = vi.hoisted(() => {
  const listeners = new Map<string, Set<(event: any) => void>>();
  const emit = (event: string, payload: any) => { for (const fn of listeners.get(event) ?? []) fn(payload); };
  const state = { permission: 'granted' as string, onRegister: (() => {}) as () => void };
  const push = {
    checkPermissions: vi.fn(async () => ({ receive: state.permission })),
    requestPermissions: vi.fn(async () => ({ receive: state.permission })),
    register: vi.fn(async () => { state.onRegister(); }),
    addListener: vi.fn(async (event: string, fn: (event: any) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
      return { remove: async () => { listeners.get(event)!.delete(fn); } };
    }),
  };
  const nativePush = { getWebPushKeys: vi.fn(), saveNotificationAvatar: vi.fn() };
  const avatarBlob = new Blob(['avatar']);
  const renderAvatar = vi.fn();
  const config = { value: { workerUrl: 'https://worker.invalid', pushMode: 'web-push' } as Record<string, unknown> };
  const registerPushSubscription = vi.fn();
  const catchUpMissedPushes = vi.fn();
  return { listeners, emit, state, push, nativePush, avatarBlob, renderAvatar, config, registerPushSubscription, catchUpMissedPushes };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' },
  registerPlugin: () => h.nativePush,
}));
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: h.push }));
vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => h.config.value } }));
vi.mock('./amsgGlobalGate', () => ({ isAmsg2WorkerActive: (config: any) => Boolean(config?.workerUrl) }));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { registerPushSubscription: h.registerPushSubscription } }));
vi.mock('./activeMsgRuntime', () => ({ catchUpMissedPushes: h.catchUpMissedPushes }));
vi.mock('./blobRef', () => ({
  isBlobRef: (value: string) => value.startsWith('blobref:'),
  getBlobForRef: async (ref: string) => (ref === 'blobref:lost' ? null : h.avatarBlob),
}));
vi.mock('./iconRaster', () => ({ toSquarePngDataUrl: h.renderAvatar }));

type IosNativePush = typeof import('./iosNativePush');
// initIosNativePush 只跑一次，每个用例换一份新模块。
const load = async (): Promise<IosNativePush> => { vi.resetModules(); return import('./iosNativePush'); };
const tokenArrives = () => { h.state.onRegister = () => h.emit('registration', { value: TOKEN }); };
const listenerCount = () => [...h.listeners.values()].reduce((sum, set) => sum + set.size, 0);

beforeEach(() => {
  localStorage.clear();
  h.listeners.clear();
  h.state.permission = 'granted';
  tokenArrives();
  h.config.value = { workerUrl: 'https://worker.invalid', pushMode: 'web-push' };
  for (const fn of [...Object.values(h.push), h.nativePush.getWebPushKeys, h.registerPushSubscription, h.catchUpMissedPushes]) fn.mockClear();
  h.nativePush.saveNotificationAvatar.mockReset();
  h.renderAvatar.mockReset();
  h.nativePush.saveNotificationAvatar.mockResolvedValue(undefined);
  h.renderAvatar.mockImplementation(async (source: Blob | string) => `data:image/png;base64,${source === h.avatarBlob ? 'blob' : String(source).slice(-4)}`);
  h.nativePush.getWebPushKeys.mockResolvedValue(KEYS);
  h.registerPushSubscription.mockResolvedValue(undefined);
  h.catchUpMissedPushes.mockResolvedValue('drained');
});
afterEach(() => { vi.useRealTimers(); });

describe('ensureIosNativeSubscription', () => {
  it('还没问过就问权限，拿到苹果的令牌（转小写）和插件公钥拼成订阅，并把令牌存下', async () => {
    h.state.permission = 'prompt';
    h.push.requestPermissions.mockResolvedValueOnce({ receive: 'granted' });
    const { ensureIosNativeSubscription, IOS_APNS_TOKEN_KEY } = await load();
    const subscription = await ensureIosNativeSubscription();
    expect(h.push.requestPermissions).toHaveBeenCalledOnce();
    expect(subscription).toEqual({ endpoint: `https://apns-relay.friedsully.com/apns/v1/${TOKEN.toLowerCase()}`, keys: KEYS });
    expect(localStorage.getItem(IOS_APNS_TOKEN_KEY)).toBe(TOKEN.toLowerCase());
    expect(listenerCount()).toBe(0);
  });

  it('权限被拒挂 permission 分类，不去注册', async () => {
    h.state.permission = 'denied';
    const { ensureIosNativeSubscription } = await load();
    await expect(ensureIosNativeSubscription()).rejects.toMatchObject({ kind: 'permission' });
    expect(h.push.register).not.toHaveBeenCalled();
  });

  it('苹果回注册失败挂 channel-unreachable 分类', async () => {
    h.state.onRegister = () => h.emit('registrationError', { error: 'no network' });
    const { ensureIosNativeSubscription } = await load();
    await expect(ensureIosNativeSubscription()).rejects.toMatchObject({ kind: 'channel-unreachable' });
    expect(listenerCount()).toBe(0);
  });

  it('等不到令牌就超时，同样挂 channel-unreachable', async () => {
    vi.useFakeTimers();
    h.state.onRegister = () => {};
    const { ensureIosNativeSubscription } = await load();
    const pending = ensureIosNativeSubscription();
    const assertion = expect(pending).rejects.toMatchObject({ kind: 'channel-unreachable' });
    await vi.advanceTimersByTimeAsync(20_000);
    await assertion;
  });

  it('有存下的令牌就直接用，fresh 时重新向苹果要', async () => {
    const { ensureIosNativeSubscription, IOS_APNS_TOKEN_KEY } = await load();
    localStorage.setItem(IOS_APNS_TOKEN_KEY, 'cd'.repeat(32));
    expect((await ensureIosNativeSubscription()).endpoint).toContain('cd'.repeat(32));
    expect(h.push.register).not.toHaveBeenCalled();
    expect((await ensureIosNativeSubscription({ fresh: true })).endpoint).toContain(TOKEN.toLowerCase());
    expect(h.push.register).toHaveBeenCalledOnce();
  });
});

describe('initIosNativePush', () => {
  it('还没授权时启动不弹权限框、不注册', async () => {
    h.state.permission = 'prompt';
    await (await load()).initIosNativePush();
    expect(h.push.requestPermissions).not.toHaveBeenCalled();
    expect(h.push.register).not.toHaveBeenCalled();
  });

  it('已授权时启动重新注册一次，令牌或公钥变了才登记到 Worker', async () => {
    await (await load()).initIosNativePush();
    expect(h.push.register).toHaveBeenCalledOnce();
    expect(h.registerPushSubscription).toHaveBeenCalledOnce();

    await (await load()).initIosNativePush();
    expect(h.push.register).toHaveBeenCalledTimes(2);
    expect(h.registerPushSubscription).toHaveBeenCalledOnce();

    h.nativePush.getWebPushKeys.mockResolvedValue({ p256dh: 'rotated', auth: 'a2' });
    await (await load()).initIosNativePush();
    expect(h.registerPushSubscription).toHaveBeenCalledTimes(2);
  });

  it('登记失败不记成已同步，下次启动再试', async () => {
    h.registerPushSubscription.mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await (await load()).initIosNativePush();
    await (await load()).initIosNativePush();
    expect(h.registerPushSubscription).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['选了第三方推送', { workerUrl: 'https://worker.invalid', pushMode: 'third-party' }],
    ['没连 Worker', { workerUrl: '' }],
  ])('%s时不登记系统推送', async (_name, config) => {
    h.config.value = config;
    await (await load()).initIosNativePush();
    expect(h.registerPushSubscription).not.toHaveBeenCalled();
  });

  it('前台收到推送去补收；点通知先补收再打开对应角色', async () => {
    h.state.permission = 'prompt';
    await (await load()).initIosNativePush();
    const { subscribeNativeNotificationOpen } = await import('./nativeNotificationNavigation');
    h.emit('pushNotificationReceived', { data: {} });
    await vi.waitFor(() => expect(h.catchUpMissedPushes).toHaveBeenCalledOnce());

    const order: string[] = [];
    h.catchUpMissedPushes.mockImplementation(async () => { order.push('catch-up'); return 'drained'; });
    const open = vi.fn((charId: string) => order.push(`open:${charId}`));
    const dispose = subscribeNativeNotificationOpen(open);
    h.emit('pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { charId: 'char-1' } } });
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
    // 完成通知：扩展把去处放进同一格，原样交给界面
    const targets = ['app:friend-feed:char-1:p1', 'app:dream:char-1', 'app:schedule:char-1'];
    for (const [i, charId] of targets.entries()) {
      h.emit('pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { charId } } });
      await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(i + 2));
    }
    dispose();
    expect(order).toEqual(['char-1', ...targets].flatMap(target => ['catch-up', `open:${target}`]));
  });

  it('点通知冷启动时界面还没挂上，这次点按留到界面订阅时再交出去', async () => {
    h.state.permission = 'prompt';
    await (await load()).initIosNativePush();
    const { subscribeNativeNotificationOpen } = await import('./nativeNotificationNavigation');
    h.emit('pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { charId: 'char-2' } } });
    await vi.waitFor(() => expect(h.catchUpMissedPushes).toHaveBeenCalledOnce());
    await Promise.resolve();
    const open = vi.fn();
    subscribeNativeNotificationOpen(open)();
    expect(open).toHaveBeenCalledWith('char-2');
  });
});

describe('syncIosNotificationAvatars', () => {
  const saved = () => h.nativePush.saveNotificationAvatar.mock.calls.map(([options]) => options);

  it('头像渲染成小图交给原生层存下，没换过的不重存，换了的只重存那一个', async () => {
    const { syncIosNotificationAvatars } = await load();
    const characters = [{ id: 'char-1', avatar: 'data:image/png;base64,AAAA' }, { id: 'char-2', avatar: 'blobref:abc' }];
    await syncIosNotificationAvatars(characters);
    expect(saved()).toEqual([{ charId: 'char-1', png: 'AAAA' }, { charId: 'char-2', png: 'blob' }]);
    expect(h.renderAvatar).toHaveBeenCalledWith(h.avatarBlob, 256);

    await (await load()).syncIosNotificationAvatars(characters);
    expect(saved()).toHaveLength(2);

    await (await load()).syncIosNotificationAvatars([{ id: 'char-1', avatar: 'data:image/png;base64,BBBB' }, characters[1]]);
    expect(saved()).toEqual([{ charId: 'char-1', png: 'AAAA' }, { charId: 'char-2', png: 'blob' }, { charId: 'char-1', png: 'BBBB' }]);
  });

  it('内置角色的默认头像从安装包里取，不请求图床', async () => {
    const avatar = 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/head.png';
    await (await load()).syncIosNotificationAvatars([{ id: 'char-1', avatar }]);
    expect(h.renderAvatar).toHaveBeenCalledWith('/sully/head.png', 256);
  });

  it('存不上的头像这次启动不反复重试，也不记成已存，下次启动再试', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const characters = [{ id: 'char-1', avatar: 'blobref:lost' }, { id: 'char-2', avatar: 'https://img.invalid/a.png' }];
    h.renderAvatar.mockRejectedValue(new Error('图片加载失败'));
    const { syncIosNotificationAvatars } = await load();
    await syncIosNotificationAvatars(characters);
    await syncIosNotificationAvatars(characters);
    expect(h.renderAvatar).toHaveBeenCalledOnce();
    expect(h.nativePush.saveNotificationAvatar).not.toHaveBeenCalled();

    h.renderAvatar.mockResolvedValue('data:image/png;base64,CCCC');
    await (await load()).syncIosNotificationAvatars(characters);
    expect(saved()).toEqual([{ charId: 'char-2', png: 'CCCC' }]);
  });
});

describe('本机存储归属', () => {
  it('令牌、登记记录和头像指纹各用户空间共用、不进备份', async () => {
    const { IOS_APNS_SYNCED_KEY, IOS_APNS_TOKEN_KEY, IOS_APNS_AVATARS_KEY } = await load();
    const { isSharedSpaceKey } = await import('./userSpaces');
    const { privateLocalExcluded } = await import('./userSpaceBackup');
    for (const key of [IOS_APNS_TOKEN_KEY, IOS_APNS_SYNCED_KEY, IOS_APNS_AVATARS_KEY]) {
      expect(isSharedSpaceKey(key)).toBe(true);
      expect(privateLocalExcluded(key)).toBe(true);
    }
  });
});

describe('补收后不重复通知', () => {
  it('iOS 包收到补收的消息不再排本机通知（推送已经弹过一次）', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(`${__dirname}/../context/OSContext.tsx`, 'utf8');
    const start = src.indexOf('const sendProactiveNativeNotification');
    const body = src.slice(start, src.indexOf('LocalNotifications.schedule', start));
    expect(start).toBeGreaterThan(-1);
    expect(body).toMatch(/IS_IOS_PACKAGE\) return;/);
  });
});
