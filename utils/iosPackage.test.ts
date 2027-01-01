import { afterEach, describe, expect, it, vi } from 'vitest';
import { IS_IOS_PACKAGE, IS_PACKAGED_APP, packageHas } from './iosPackage';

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
    expect([IS_IOS_PACKAGE, IS_PACKAGED_APP]).toEqual([false, false]);
    expect(packageHas('postOffice')).toBe(true);
    expect(packageHas('tipping')).toBe(true);
    expect(packageHas('customApps')).toBe(true);
  });

  it('TestFlight 构建带问题反馈和自定义 App，后者只认过审的', async () => {
    const pkg = await buildWith({ VITE_NATIVE_TARGET: 'ios' });
    expect([pkg.IS_IOS_PACKAGE, pkg.IS_PACKAGED_APP]).toEqual([true, true]);
    expect(pkg.packageHas('customApps')).toBe(true);
    expect(pkg.packageHas('communityFeedback')).toBe(true);
    expect(pkg.packageHas('unreviewedCustomApps')).toBe(false);
    expect(pkg.packageHas('tipping')).toBe(false);
  });

  it('App Store 构建不带问题反馈和整套自定义 App；这个变量对网页版不起作用', async () => {
    const store = await buildWith({ VITE_NATIVE_TARGET: 'ios', VITE_IOS_STORE: '1' });
    expect(store.packageHas('customApps')).toBe(false);
    expect(store.packageHas('communityFeedback')).toBe(false);
    expect(store.packageHas('tipping')).toBe(false);
    const web = await buildWith({ VITE_NATIVE_TARGET: '' });
    expect(web.packageHas('customApps')).toBe(true);
  });

  // 桌面清单、能不能打开、分享来的模板组件怎么处理，都由 constants.tsx 的「App → 功能」表推出
  it('只在部分构建里有的 App，每份构建的清单、准入和模板名单一致', async () => {
    const appsIn = async (env: Record<string, string>) => {
      await buildWith(env);
      const { INSTALLED_APPS, LAUNCHER_WIDGET_OMITTED_APPS, isAppInPackage } = await import('../constants');
      const { AppID } = await import('../types');
      const some = [AppID.XhsFreeRoam, AppID.XhsStock, AppID.AppMarket];
      const listed = INSTALLED_APPS.map(app => app.id);
      expect(some.filter(isAppInPackage)).toEqual(some.filter(id => listed.includes(id)));
      return { listed: some.filter(id => listed.includes(id)), omitted: LAUNCHER_WIDGET_OMITTED_APPS, runner: isAppInPackage(AppID.CustomApp), total: listed.length };
    };
    const web = await appsIn({});
    expect(web).toMatchObject({ listed: ['xhs_free_roam', 'xhs_stock', 'app_market'], omitted: [], runner: true });
    expect(await appsIn({ VITE_NATIVE_TARGET: 'ios' })).toEqual({ listed: ['app_market'], omitted: ['xhs_free_roam', 'xhs_stock'], runner: true, total: web.total - 2 });
    expect(await appsIn({ VITE_NATIVE_TARGET: 'ios', VITE_IOS_STORE: '1' })).toEqual({ listed: [], omitted: ['xhs_free_roam', 'xhs_stock', 'app_market'], runner: false, total: web.total - 3 });
  });
});
