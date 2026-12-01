import { Capacitor, registerPlugin } from '@capacitor/core';

// iPhone 的网页内核不支持 navigator.vibrate，页面里各处现成的震动调用在 iOS 包里都没反应。
// 这里把它接到原生触感（ios/App/App/NativeHapticsPlugin.swift）：调用方照旧写 navigator.vibrate，
// 振动模式里每段「震」换成一下触感，越长越重，「停」的那几段用定时器排开。手机的马达只能「敲一下」，
// 没法按毫秒持续震，所以只保留节奏和轻重。

type ImpactStyle = 'light' | 'medium' | 'heavy';

const NativeHaptics = registerPlugin<{ impact(options: { style: ImpactStyle }): Promise<void> }>('NativeHaptics');

const styleFor = (ms: number): ImpactStyle => (ms <= 15 ? 'light' : ms <= 30 ? 'medium' : 'heavy');

const tap = (style: ImpactStyle) => { void NativeHaptics.impact({ style }).catch(() => {}); };

let pending: ReturnType<typeof setTimeout>[] = [];

/** 和 navigator.vibrate 同一套参数：新的一次会取消上一次还没敲完的节奏，传 0 或空数组就是停。 */
export const vibrateWithHaptics = (pattern: VibratePattern): boolean => {
  pending.forEach(clearTimeout);
  pending = [];
  let at = 0;
  (Array.isArray(pattern) ? pattern : [pattern]).forEach((value, index) => {
    const ms = Math.max(0, Number(value) || 0);
    if (index % 2 === 0 && ms > 0) {
      const style = styleFor(ms);
      if (at === 0) tap(style);
      else pending.push(setTimeout(() => tap(style), at));
    }
    at += ms;
  });
  return true;
};

/** iOS 包启动时调用一次。 */
export const installIosHaptics = (): void => {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'ios') return;
  Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: vibrateWithHaptics });
};
