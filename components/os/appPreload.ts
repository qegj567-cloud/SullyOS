import { Capacitor } from '@capacitor/core';
import { isAndroidDevice } from '../../utils/iosStandalone';
import { AppID } from '../../types';

type PreloadConnection = {
  saveData?: boolean;
  effectiveType?: string;
};

type PreloadNavigator = {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  connection?: PreloadConnection;
};

// Android 浏览器和安装包都等点按确认。划过图标和桌面空闲时不要解析整批 App。
export const waitForAppClick = (platform = Capacitor.getPlatform()): boolean =>
  platform === 'android' || (platform === 'web' && (isAndroidDevice() || /HarmonyOS|OpenHarmony/i.test(globalThis.navigator?.userAgent ?? '')));

/** Low-end / constrained devices keep all bandwidth and CPU for explicit user actions. */
export const shouldUseIdleAppPreload = (
  nav: PreloadNavigator = navigator as Navigator & PreloadNavigator,
  platform = Capacitor.getPlatform(),
): boolean => {
  if (waitForAppClick(platform)) return false;
  const connection = nav.connection;
  if (connection?.saveData) return false;
  if (connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g') return false;
  if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 4) return false;
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 && nav.deviceMemory <= 4) return false;
  return true;
};

// 已发起预取的 App（去重，避免同一图标多次 pointerdown 重复触发）。
const requested = new Set<AppID>();

// 负载预热挂钩：由 PhoneShell 注入，按 AppID 复用对应 React.lazy 的模块 Promise。
// 解耦放这里是为了让 AppIcon 也能触发，而无需直接依赖 PhoneShell 的 lazy 定义。
let payloadWarmer: ((id: AppID) => Promise<unknown> | undefined) | null = null;
export const setAppPayloadWarmer = (fn: (id: AppID) => Promise<unknown> | undefined): void => { payloadWarmer = fn; };

/** 等某个 App 的代码加载好，失败会抛。 */
export const warmApp = async (id: AppID): Promise<void> => { await payloadWarmer?.(id); };

/**
 * Android 和鸿蒙在确认点击时调用，避免翻页或整理时加载。其他平台在按下图标时预取。
 * 这里只加载用户选中的一个 App，不在冷启动时批量预取。复用 PhoneShell 的模块 Promise。
 */
export const preloadApp = (id: AppID): void => {
  if (requested.has(id)) return;
  requested.add(id);
  const request = payloadWarmer?.(id);
  if (!request) {
    requested.delete(id);
    return;
  }
  void request.catch(() => { requested.delete(id); });
};
