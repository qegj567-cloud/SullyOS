import { Capacitor, registerPlugin } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { IS_IOS_PACKAGE } from './iosPackage';
import { buildApnsRelayEndpoint } from './amsgApnsPush';
import { requestNativeNotificationOpen } from './nativeNotificationNavigation';
import type { SubscribeFailureKind } from './pushSubscribeShared';

// iOS 安装包的系统推送：向 APNs 注册拿设备令牌、从原生插件取解密用的公钥，拼成一条标准 Web Push
// 订阅登记到 Worker。链路与取舍见 docs/ios-native-push.md。

interface NativePushPlugin {
  /** 第一次调用时在钥匙串里生成密钥对；公钥与 auth 都是 base64url，和浏览器订阅的 keys 同格式。 */
  getWebPushKeys(): Promise<{ p256dh: string; auth: string }>;
  /** 头像小图存进通知服务扩展读得到的共享文件夹；png 是不带 data: 前缀的 base64。 */
  saveNotificationAvatar(options: { charId: string; png: string }): Promise<void>;
}
const NativePush = registerPlugin<NativePushPlugin>('NativePush');

// 几个键都是这台设备的状态：amsg2_native 前缀让各用户空间共用，amsg2_native_apns_ 前缀让备份排除
// （userSpaceBackup.ts 的 privateLocalExcluded）。改名要保住这两个前缀。
export const IOS_APNS_TOKEN_KEY = 'amsg2_native_apns_token_v1';
/** 启动时最近一次登记到 Worker 的「订阅地址 + 公钥」，没变就不重复登记。 */
export const IOS_APNS_SYNCED_KEY = 'amsg2_native_apns_synced_v1';
/** 每个角色上次存给通知用的头像指纹（{ charId: 指纹 }），头像没换就不重存。 */
export const IOS_APNS_AVATARS_KEY = 'amsg2_native_apns_avatars_v1';

const REGISTRATION_TIMEOUT_MS = 20_000;

export const isIosNativePushPlatform = (): boolean =>
  IS_IOS_PACKAGE && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';

/** 失败带上共用层的分类，activeMsgClient 按同一张表挂上报代号。 */
const fail = (message: string, kind: SubscribeFailureKind) => Object.assign(new Error(message), { kind });

const readStoredToken = (): string => localStorage.getItem(IOS_APNS_TOKEN_KEY)?.trim() || '';

const toNotificationPermission = (state: string): NotificationPermission =>
  state === 'granted' ? 'granted' : state === 'denied' ? 'denied' : 'default';

/** 向 APNs 注册一次，等苹果回设备令牌；存下来再返回（小写 hex）。 */
const requestDeviceToken = async (): Promise<string> => {
  let settle!: { resolve: (token: string) => void; reject: (error: Error) => void };
  const result = new Promise<string>((resolve, reject) => { settle = { resolve, reject }; });
  result.catch(() => {}); // 注册期间就可能失败，那时还没人 await
  const handles = await Promise.all([
    PushNotifications.addListener('registration', ({ value }) => settle.resolve(value)),
    PushNotifications.addListener('registrationError', ({ error }) =>
      settle.reject(fail(`向苹果推送服务注册失败：${error}`, 'channel-unreachable'))),
  ]);
  const timer = setTimeout(() => settle.reject(fail('向苹果推送服务注册超时，请检查网络后重试。', 'channel-unreachable')), REGISTRATION_TIMEOUT_MS);
  try {
    await PushNotifications.register().catch((error) => {
      throw fail(`向苹果推送服务注册失败：${(error as Error)?.message || error}`, 'channel-unreachable');
    });
    const token = (await result).trim().toLowerCase();
    buildApnsRelayEndpoint(token); // 格式不对就别存
    localStorage.setItem(IOS_APNS_TOKEN_KEY, token);
    return token;
  } finally {
    clearTimeout(timer);
    await Promise.all(handles.map((handle) => handle.remove().catch(() => {})));
  }
};

/**
 * 拿一条可以交给 Worker 的推送订阅。权限还没问过就在这里问（用户点了开启通知或排了任务才会走到）。
 * fresh：不用存下的令牌、重新向 APNs 要一次（启动同步和重置订阅用）。
 */
export const ensureIosNativeSubscription = async (
  { fresh = false }: { fresh?: boolean } = {},
): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } }> => {
  let { receive } = await PushNotifications.checkPermissions();
  if (receive !== 'granted' && receive !== 'denied') ({ receive } = await PushNotifications.requestPermissions());
  if (receive !== 'granted') {
    throw fail('通知权限未授予。请前往 iPhone 的「设置 → 通知」，允许此 App 发送通知。', 'permission');
  }
  const token = (!fresh && readStoredToken()) || await requestDeviceToken();
  const keys = await NativePush.getWebPushKeys();
  if (!keys?.p256dh || !keys?.auth) throw new Error('未获取到推送加密所需的公钥，请更新 App 后重试。');
  return { endpoint: buildApnsRelayEndpoint(token), keys: { p256dh: keys.p256dh, auth: keys.auth } };
};

/** 给 getPushStatus 用的本机读数：不弹权限框、不联网。 */
export const getIosNativePushStatus = async (): Promise<{ permission: NotificationPermission; localEndpoint: string | null }> => {
  const { receive } = await PushNotifications.checkPermissions();
  const token = readStoredToken();
  return { permission: toNotificationPermission(receive), localEndpoint: token ? buildApnsRelayEndpoint(token) : null };
};

/** 已授权时每次启动重新向 APNs 注册一次，令牌或公钥变了才重新登记到 Worker。 */
const syncRegistration = async (): Promise<void> => {
  const subscription = await ensureIosNativeSubscription({ fresh: true });
  const fingerprint = `${subscription.endpoint} ${subscription.keys.p256dh}`;
  if (localStorage.getItem(IOS_APNS_SYNCED_KEY) === fingerprint) return;
  const [{ ActiveMsgStore }, { isAmsg2WorkerActive }] = await Promise.all([import('./activeMsgStore'), import('./amsgGlobalGate')]);
  const config = await ActiveMsgStore.getGlobalConfig();
  // 总开关暂停时不打 Worker；选了第三方推送就不拿系统推送顶掉它。
  if (!isAmsg2WorkerActive(config) || config.pushMode === 'third-party') return;
  const { ActiveMsgClient } = await import('./activeMsgClient');
  await ActiveMsgClient.registerPushSubscription();
  localStorage.setItem(IOS_APNS_SYNCED_KEY, fingerprint);
};

// 推送只带显示用的精简内容，完整消息都在 Worker 的收件箱里，收到推送就去补收。
const catchUp = async (): Promise<void> => {
  try {
    const { catchUpMissedPushes } = await import('./activeMsgRuntime');
    await catchUpMissedPushes('foreground');
  } catch (error) {
    console.warn('[ActiveMsg:apns] 收到推送后补收失败，回到前台时会再补', error);
  }
};

let initialized = false;

/**
 * iOS 包启动时调用一次（本地库就绪之后）。只在已授权时注册，从不在启动时弹权限框：
 * 通知权限在用到时申请（docs/ios-package.md「提审需要的材料」）。
 * 点通知冷启动时，Capacitor 会把那次点按留到这里挂上监听再交出来。
 */
export const initIosNativePush = async (): Promise<void> => {
  if (initialized || !isIosNativePushPlatform()) return;
  initialized = true;
  await PushNotifications.addListener('pushNotificationReceived', () => { void catchUp(); });
  await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    const charId = action.notification?.data?.charId;
    // 先补收再跳转，进聊天时消息已经在了。冷启动时界面可能还没挂上，交给接力模块暂存这次点按。
    void catchUp().then(() => {
      if (typeof charId === 'string' && charId) requestNativeNotificationOpen(charId);
    });
  });
  if ((await PushNotifications.checkPermissions()).receive !== 'granted') return;
  await syncRegistration().catch((error) => console.warn('[ActiveMsg:apns] 启动时刷新推送订阅失败，下次启动再试', error));
};

/** 通讯通知的头像位只有四十来个点，256 像素在三倍屏上也够清楚。 */
const NOTIFICATION_AVATAR_SIZE = 256;

const avatarFingerprint = (avatar: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < avatar.length; i += 1) hash = Math.imul(hash ^ avatar.charCodeAt(i), 0x01000193);
  return `${avatar.length}:${(hash >>> 0).toString(36)}`;
};

const readSavedAvatars = (): Record<string, string> => {
  try {
    const saved = JSON.parse(localStorage.getItem(IOS_APNS_AVATARS_KEY) || '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
};

const renderNotificationAvatar = async (avatar: string): Promise<string> => {
  const [{ isBlobRef, getBlobForRef }, { toSquarePngDataUrl }, { resolveBuiltinSullyAssetUrl }] = await Promise.all([import('./blobRef'), import('./iconRaster'), import('./builtinSullyAssets')]);
  const source = isBlobRef(avatar) ? await getBlobForRef(avatar) : resolveBuiltinSullyAssetUrl(avatar) ?? avatar;
  if (!source) throw new Error('未找到头像图片');
  return (await toSquarePngDataUrl(source, NOTIFICATION_AVATAR_SIZE)).replace(/^data:image\/png;base64,/, '');
};

// 这次启动里存不上的头像（远程图没给跨域头之类）不反复重试，下次启动或换了头像再试。
const failedAvatars = new Set<string>();
let avatarSync: Promise<void> = Promise.resolve();

/**
 * 把角色头像渲染成小图交给原生层存进共享文件夹，系统推送到达时通知服务扩展按角色 ID 取来显示。
 * 只处理头像换过的角色；几次调用排队跑，不会同时渲染。见 docs/ios-native-push.md「角色头像」。
 * shortcut: 删掉的角色留下的头像小图不清理（每张几十 KB），要清时按 saved 里多出来的 charId 删。
 */
export const syncIosNotificationAvatars = (characters: ReadonlyArray<{ id: string; avatar?: string }>): Promise<void> => {
  if (!isIosNativePushPlatform()) return Promise.resolve();
  avatarSync = avatarSync.then(async () => {
    const saved = readSavedAvatars();
    for (const { id, avatar } of characters) {
      if (!id || !avatar) continue;
      const print = avatarFingerprint(avatar);
      if (saved[id] === print || failedAvatars.has(`${id} ${print}`)) continue;
      try {
        await NativePush.saveNotificationAvatar({ charId: id, png: await renderNotificationAvatar(avatar) });
        saved[id] = print;
        localStorage.setItem(IOS_APNS_AVATARS_KEY, JSON.stringify(saved));
      } catch (error) {
        failedAvatars.add(`${id} ${print}`);
        console.warn('[ActiveMsg:apns] 通知头像没存上，这个角色的通知先不带头像', error);
      }
    }
  });
  return avatarSync;
};
