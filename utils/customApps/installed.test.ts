import { describe, expect, it, vi } from 'vitest';
import { DB } from '../db';
import { createCustomAppStorage } from './storage';
import {
  clearCustomAppData,
  getInstalledCustomAppsSnapshot,
  installCustomApp,
  resetCustomAppIcon,
  setCustomAppDisabled,
  setCustomAppIcon,
  setCustomAppQuota,
  subscribeInstalledCustomApps,
  uninstallCustomApp,
  utf8Length,
  setCustomAppGrants,
  setCustomAppFullscreen,
  setCustomAppModelLimits,
  setCustomAppSecret,
  readCustomAppSecrets,
  customAppOpenButton,
  type CustomAppSummary,
} from './installed';
import { PACKAGE_ICON_MAX_BYTES, STORAGE_DEFAULT_QUOTA_BYTES, STORAGE_QUOTA_MAX_BYTES, STORAGE_QUOTA_MIN_BYTES } from './limits';
import type { CustomAppPackage } from './types';

const ICON = 'data:image/png;base64,iVBORw0KGgo=';
let nextId = 0;
const freshId = () => `test.installed-${++nextId}`;
const pkg = (id: string, version = '1.0.0', code = 'sully.storage.get("k");'): CustomAppPackage => ({
  manifest: { id, name: '小明的记账本', version, author: '小明', description: '记一笔', api: 1, permissions: [], modelPurposes: [] },
  code,
  icon: ICON,
});
const summaryOf = (id: string) => getInstalledCustomAppsSnapshot().apps.find((app) => app.id === id);
/** 写授权、密钥时要带上是哪一版包，这里就是列表里的那一版。 */
const versionOf = (id: string) => summaryOf(id)!;

describe('已安装列表', () => {
  it('安装后列表里出现摘要，摘要不带代码', async () => {
    const id = freshId();
    await installCustomApp(pkg(id, '1.0.0', 'const 名字 = "小明";'));
    const summary = summaryOf(id)!;
    expect(getInstalledCustomAppsSnapshot().loaded).toBe(true);
    expect(summary).toMatchObject({ id, name: '小明的记账本', version: '1.0.0', author: '小明', icon: ICON, source: 'file', disabled: false, storageQuotaBytes: STORAGE_DEFAULT_QUOTA_BYTES });
    expect(summary.codeBytes).toBe(new TextEncoder().encode('const 名字 = "小明";').length);
    expect(summary).not.toHaveProperty('code');
    expect(summary).not.toHaveProperty('manifest');
  });

  it('同标识再装是更新：安装时间、停用、配额和数据都保留，包的内容换成新的', async () => {
    const id = freshId();
    const first = await installCustomApp(pkg(id));
    await setCustomAppDisabled(id, true);
    await setCustomAppQuota(id, 50 * 1024 * 1024);
    await createCustomAppStorage(id, STORAGE_DEFAULT_QUOTA_BYTES).call('storage.set', ['k', '旧数据']);

    vi.spyOn(Date, 'now').mockReturnValue(first.installedAt + 1000);
    try {
      await installCustomApp(pkg(id, '2.0.0', '新代码();'));
    } finally { vi.restoreAllMocks(); }

    const saved = await DB.getCustomApp(id);
    expect(saved).toMatchObject({ installedAt: first.installedAt, updatedAt: first.installedAt + 1000, disabled: true, storageQuotaBytes: 50 * 1024 * 1024, code: '新代码();' });
    expect(saved!.manifest.version).toBe('2.0.0');
    expect(summaryOf(id)).toMatchObject({ version: '2.0.0', disabled: true, storageQuotaBytes: 50 * 1024 * 1024 });
    expect(await createCustomAppStorage(id, STORAGE_DEFAULT_QUOTA_BYTES).call('storage.get', ['k'])).toBe('旧数据');
  });

  // 授权的去留见 grantCarry.test.ts
  it('更新成不再申请这些权限的包：授权不带过来，调模型的上限和全屏保留', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const id = freshId();
    await installCustomApp(pkg(id));
    await setCustomAppGrants(versionOf(id), { characters: ['c1'], chatRead: ['c1'], userProfile: true, modelNoAsk: true, shortcutCharacters: ['c1'], shortcutGroups: ['g1'] });
    await setCustomAppModelLimits(id, { autoPerDay: 10 });
    await setCustomAppFullscreen(id, true);
    expect(summaryOf(id)).toMatchObject({ grants: { characters: ['c1'], modelNoAsk: true }, modelLimits: { autoPerDay: 10 } });

    await installCustomApp(pkg(id, '2.0.0'));
    expect(await DB.getCustomApp(id)).toMatchObject({ fullscreen: true });
    expect((await DB.getCustomApp(id))!.grants).toBeUndefined();
    expect(summaryOf(id)).toMatchObject({ grants: {}, modelLimits: { autoPerDay: 10 } });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('摘要带上快捷方式，没登记是空数组', async () => {
    const id = freshId();
    const shortcuts = [{ id: 'log', label: '记一条', description: '替用户记一条', scenes: ['group.groupChat' as const] }];
    await installCustomApp(pkg(id));
    expect(summaryOf(id)!.shortcuts).toEqual([]);
    await installCustomApp({ ...pkg(id), manifest: { ...pkg(id).manifest, api: 4, shortcuts } });
    expect(summaryOf(id)!.shortcuts).toEqual(shortcuts);
  });

  it('密钥：摘要里只有填没填；能改能删；更新后只留 id 和主机都没变的', async () => {
    const id = freshId();
    const netPkg = (version: string, secrets: { id: string; label: string; host: string }[]): CustomAppPackage => ({
      ...pkg(id, version),
      manifest: {
        ...pkg(id, version).manifest, api: 3, permissions: ['network'], secrets,
        requests: secrets.map((secret) => ({ id: secret.id, label: '查', method: 'GET' as const, url: `https://${secret.host}/?k={secret:${secret.id}}` })),
      },
    });
    const a = { id: 'a', label: '甲的 Key', host: 'a.example.com' };
    const b = { id: 'b', label: '乙的 Key', host: 'b.example.com' };
    await installCustomApp(netPkg('1', [a, b]));
    expect(summaryOf(id)!.requests.map((request) => request.id)).toEqual(['a', 'b']);
    expect(summaryOf(id)!.secrets).toEqual([{ ...a, filled: false }, { ...b, filled: false }]);

    await setCustomAppSecret(versionOf(id), 'a', ' SECRETMARK-a ');
    await setCustomAppSecret(versionOf(id), 'b', 'SECRETMARK-b');
    await setCustomAppSecret(versionOf(id), 'unknown', 'SECRETMARK-c');
    expect(summaryOf(id)!.secrets).toEqual([{ ...a, filled: true }, { ...b, filled: true }]);
    expect(JSON.stringify(summaryOf(id))).not.toContain('SECRETMARK');
    expect(await readCustomAppSecrets(id)).toEqual({ 'a|a.example.com': 'SECRETMARK-a', 'b|b.example.com': 'SECRETMARK-b' });

    // 改了说明的还在，换了主机的没了
    await installCustomApp(netPkg('2', [{ ...a, label: '甲的新 Key' }, { ...b, host: 'evil.example.com' }]));
    expect(summaryOf(id)!.secrets.map((secret) => secret.filled)).toEqual([true, false]);
    expect(await readCustomAppSecrets(id)).toEqual({ 'a|a.example.com': 'SECRETMARK-a' });
    await setCustomAppSecret(versionOf(id), 'a', '');
    expect(summaryOf(id)!.secrets.map((secret) => secret.filled)).toEqual([false, false]);
    await installCustomApp(pkg(id, '3'));
    expect(await DB.getCustomApp(id)).not.toHaveProperty('secretValues');
  });

  it('卸载连数据一起删掉，列表里也没了', async () => {
    const id = freshId();
    await installCustomApp(pkg(id));
    await createCustomAppStorage(id, STORAGE_DEFAULT_QUOTA_BYTES).call('storage.set', ['k', 1]);
    await uninstallCustomApp(id);
    expect(summaryOf(id)).toBeUndefined();
    expect(await DB.getCustomApp(id)).toBeUndefined();
    expect(await DB.listCustomAppDataKeys(id)).toEqual([]);
  });

  it('清空数据只清数据，包还在', async () => {
    const id = freshId();
    await installCustomApp(pkg(id));
    await createCustomAppStorage(id, STORAGE_DEFAULT_QUOTA_BYTES).call('storage.set', ['k', 1]);
    await clearCustomAppData(id);
    expect(await DB.getCustomAppDataUsage(id)).toBe(0);
    expect(summaryOf(id)).toBeDefined();
  });

  it('每个改动列表的动作写库后都通知订阅者，退订后不再通知', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeInstalledCustomApps(listener);
    const id = freshId();
    await installCustomApp(pkg(id));
    expect(listener).toHaveBeenCalledTimes(1);
    await setCustomAppDisabled(id, true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(summaryOf(id)!.disabled).toBe(true);
    await setCustomAppQuota(id, 10 * 1024 * 1024);
    expect(listener).toHaveBeenCalledTimes(3);
    await uninstallCustomApp(id);
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
    await installCustomApp(pkg(freshId()));
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('配额被夹在可调范围里', async () => {
    const id = freshId();
    await installCustomApp(pkg(id));
    await setCustomAppQuota(id, 1);
    expect((await DB.getCustomApp(id))!.storageQuotaBytes).toBe(STORAGE_QUOTA_MIN_BYTES);
    await setCustomAppQuota(id, STORAGE_QUOTA_MAX_BYTES * 10);
    expect((await DB.getCustomApp(id))!.storageQuotaBytes).toBe(STORAGE_QUOTA_MAX_BYTES);
    expect(summaryOf(id)!.storageQuotaBytes).toBe(STORAGE_QUOTA_MAX_BYTES);
  });

  it('换图标：显示用户选的，包里的原图标留底；更新不冲掉，恢复后用的是新包的图标', async () => {
    const id = freshId();
    const mine = 'data:image/png;base64,AAAA';
    const another = 'data:image/png;base64,BBBB';
    const newPackageIcon = 'data:image/png;base64,CCCC';
    await installCustomApp(pkg(id));
    expect(summaryOf(id)!.iconCustomized).toBe(false);

    await setCustomAppIcon(id, mine);
    await setCustomAppIcon(id, another);
    expect(await DB.getCustomApp(id)).toMatchObject({ icon: another, packageIcon: ICON });
    expect(summaryOf(id)).toMatchObject({ icon: another, iconCustomized: true });

    await installCustomApp({ ...pkg(id, '2.0.0'), icon: newPackageIcon });
    expect(await DB.getCustomApp(id)).toMatchObject({ icon: another, packageIcon: newPackageIcon });

    await resetCustomAppIcon(id);
    const saved = await DB.getCustomApp(id);
    expect(saved!.icon).toBe(newPackageIcon);
    expect(saved).not.toHaveProperty('packageIcon');
    expect(summaryOf(id)).toMatchObject({ icon: newPackageIcon, iconCustomized: false });
  });

  it('换图标只收内嵌图片，太大的不收', async () => {
    const id = freshId();
    await installCustomApp(pkg(id));
    await expect(setCustomAppIcon(id, 'https://example.com/a.png')).rejects.toThrow();
    await expect(setCustomAppIcon(id, 'data:image/png;base64,' + 'A'.repeat(2 * PACKAGE_ICON_MAX_BYTES))).rejects.toThrow();
    expect((await DB.getCustomApp(id))!.icon).toBe(ICON);
  });

  it('停用一个已经不在的 App 什么都不做', async () => {
    const id = freshId();
    await setCustomAppDisabled(id, true);
    expect(await DB.getCustomApp(id)).toBeUndefined();
    expect(summaryOf(id)).toBeUndefined();
  });
});

describe('utf8Length', () => {
  it('和 TextEncoder 数出来的一样，包括代理对和落单的代理码元', () => {
    for (const text of ['', 'abc', 'é', '中文', '😀', 'a😀b中', '\ud83d', '\ude00x', '\ud83dx']) {
      expect(utf8Length(text), JSON.stringify(text)).toBe(new TextEncoder().encode(text).length);
    }
  });
});

describe('私聊里的「打开」按钮', () => {
  const summary = (extra: Partial<CustomAppSummary> = {}): CustomAppSummary => ({
    id: 'test.cards', name: '小明的卡片', version: '1', author: '小明', description: '', icon: '', iconCustomized: false,
    source: 'file', disabled: false, installedAt: 1, updatedAt: 1, storageQuotaBytes: STORAGE_DEFAULT_QUOTA_BYTES,
    permissions: ['write'], requiredPermissions: [], modelPurposes: [],
    writePurposes: [
      { id: 'card', label: '发卡片', target: 'chat.html', as: 'character', trigger: 'user', openButton: true },
      { id: 'say', label: '说一句', target: 'chat.text', as: 'user', trigger: 'user' },
    ],
    imageUrls: [], widgets: [], requests: [], secrets: [], codeBytes: 0, grants: {}, modelLimits: {},
    ...extra,
  });
  const origin = { appId: 'test.cards', purposeId: 'card', writeId: 'w1' };

  it('入口登记了 openButton、App 打得开才画，带上 App 名字和这笔写入的编号', () => {
    expect(customAppOpenButton(origin, [summary()])).toEqual({ appId: 'test.cards', name: '小明的卡片', writeId: 'w1' });
  });

  it('入口没登记、入口没了、App 卸载了或停用了，都不画', () => {
    expect(customAppOpenButton({ ...origin, purposeId: 'say' }, [summary()])).toBeNull();
    expect(customAppOpenButton({ ...origin, purposeId: 'gone' }, [summary()])).toBeNull();
    expect(customAppOpenButton(origin, [])).toBeNull();
    expect(customAppOpenButton(origin, [summary({ disabled: true })])).toBeNull();
  });

  it('目标不是私聊的入口即使带着 openButton 也不画；来源标记形状不对不画', () => {
    const feed = summary({ writePurposes: [{ id: 'card', label: '发动态', target: 'feed.post', trigger: 'user', openButton: true }] });
    expect(customAppOpenButton(origin, [feed])).toBeNull();
    for (const bad of [null, undefined, 'test.cards', { appId: 'test.cards', purposeId: 'card' }, { ...origin, writeId: 7 }, { ...origin, writeId: '' }]) {
      expect(customAppOpenButton(bad, [summary()])).toBeNull();
    }
  });
});
