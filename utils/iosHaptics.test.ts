// 回归守卫：iOS 包里 navigator.vibrate 接到原生触感——每段「震」敲一下、越长越重，停顿用定时器排开，
// 新的一次或传 0 会取消上一次没敲完的节奏。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ impact: vi.fn(async (_options: { style: string }) => {}), platform: 'ios' }));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => h.platform },
  registerPlugin: () => ({ impact: h.impact }),
}));

const { installIosHaptics, vibrateWithHaptics } = await import('./iosHaptics');
const styles = () => h.impact.mock.calls.map(([options]) => options.style);

beforeEach(() => { vi.useFakeTimers(); h.impact.mockClear(); h.platform = 'ios'; });
afterEach(() => { vi.useRealTimers(); });

describe('vibrateWithHaptics', () => {
  it('单个时长立刻敲一下，按时长分轻中重', () => {
    vibrateWithHaptics(12);
    vibrateWithHaptics(20);
    vibrateWithHaptics(35);
    expect(styles()).toEqual(['light', 'medium', 'heavy']);
  });

  it('振动模式按节奏敲，停顿段不敲', () => {
    vibrateWithHaptics([35, 45, 35]);
    expect(styles()).toEqual(['heavy']);
    vi.advanceTimersByTime(79);
    expect(styles()).toEqual(['heavy']);
    vi.advanceTimersByTime(1);
    expect(styles()).toEqual(['heavy', 'heavy']);
  });

  it('新的一次或传 0 会取消上一次没敲完的节奏', () => {
    vibrateWithHaptics([22, 42, 22]);
    vibrateWithHaptics(0);
    vi.advanceTimersByTime(1000);
    expect(styles()).toEqual(['medium']);
  });
});

describe('installIosHaptics', () => {
  it('只在 iOS 原生壳里接管 navigator.vibrate', () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'vibrate');
    h.platform = 'android';
    installIosHaptics();
    expect(Object.getOwnPropertyDescriptor(navigator, 'vibrate')).toEqual(original);
    h.platform = 'ios';
    installIosHaptics();
    expect(navigator.vibrate(20)).toBe(true);
    expect(styles()).toEqual(['medium']);
  });
});
