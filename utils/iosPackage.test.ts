import { afterEach, describe, expect, it, vi } from 'vitest';
import { IS_IOS_PACKAGE, packageHas } from './iosPackage';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** 按给定的构建变量重新读一遍模块。 */
const buildWith = (env: Record<string, string>) => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  vi.resetModules();
  return import('./iosPackage');
};

describe('iosPackage', () => {
  it('网页版与安卓包保留全部功能', () => {
    expect(IS_IOS_PACKAGE).toBe(false);
    expect(packageHas('postOffice')).toBe(true);
    expect(packageHas('tipping')).toBe(true);
    expect(packageHas('customApps')).toBe(true);
  });

  it('TestFlight 构建带自定义 App，只认过审的', async () => {
    const pkg = await buildWith({ VITE_NATIVE_TARGET: 'ios' });
    expect(pkg.IS_IOS_PACKAGE).toBe(true);
    expect(pkg.packageHas('customApps')).toBe(true);
    expect(pkg.packageHas('unreviewedCustomApps')).toBe(false);
    expect(pkg.packageHas('tipping')).toBe(false);
  });

  it('App Store 构建整套不带自定义 App；这个变量对网页版不起作用', async () => {
    const store = await buildWith({ VITE_NATIVE_TARGET: 'ios', VITE_IOS_STORE: '1' });
    expect(store.packageHas('customApps')).toBe(false);
    expect(store.packageHas('tipping')).toBe(false);
    const web = await buildWith({ VITE_NATIVE_TARGET: '' });
    expect(web.packageHas('customApps')).toBe(true);
  });
});
