// @vitest-environment jsdom
import { settleTurns } from '../testSettle';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const os = vi.hoisted(() => ({ closeApp: vi.fn(), openCustomApp: vi.fn(), addToast: vi.fn(), theme: {}, updateTheme: vi.fn(async () => {}) }));
const local = vi.hoisted(() => ({ apps: [] as any[], loaded: true, broken: false }));
const pack = vi.hoisted(() => ({ missing: [] as string[] }));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./installed', async (load) => ({ ...await load<typeof import('./installed')>(), useInstalledCustomApps: () => local, loadInstalledCustomApps: async () => { if (local.broken) throw new Error('读库失败'); return local.apps; }, installCustomApp: vi.fn(async () => ({ grantsOutcome: 'none' })) }));
vi.mock('./installLink', async (load) => ({ ...await load<typeof import('./installLink')>(), fetchReviewedCustomAppPackage: vi.fn() }));
const deployment = vi.hoisted(() => ({ source: 'unknown' }));
vi.mock('../amsgRelay', async (load) => ({ ...await load<typeof import('../amsgRelay')>(), getRelayDeploymentSource: async () => deployment.source }));
vi.mock('../../components/customApps/CustomAppSubmitCenter', async () => {
  const react = await import('react');
  return { default: ({ onClose }: { onClose(): void }) => react.createElement('button', { onClick: onClose }, '关闭送审页') };
});
vi.mock('../iosPackage', () => ({ IS_IOS_PACKAGE: false, IS_PACKAGED_APP: false, packageHas: (feature: string) => !pack.missing.includes(feature) }));

import AppMarketApp from '../../apps/AppMarketApp';
import { handleLocalBack } from '../localBackHandlers';
import { CUSTOM_APP_CATALOG_KEY } from './catalog';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';
import { installCustomApp } from './installed';
import { CUSTOM_APP_MARKET_BLOCKED_KEY } from './marketBlock';
import { CUSTOM_APP_REVIEW_DISCLAIMER } from './review';
import { CustomAppLinkError, fetchReviewedCustomAppPackage } from './installLink';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const download = vi.mocked(fetchReviewedCustomAppPackage);
const fp = (char: string) => char.repeat(64);
const entry = (name: string, char: string, over: Record<string, unknown> = {}) => ({
  fingerprint: fp(char), appId: /^\w+$/.test(name) ? `com.example.${name}` : `com.example.${char}`, name, version: '2.0', author: '小明', description: `${name}的简介`, zipBytes: 1234, approvedAt: 100, screenshots: [], ...over,
});
const filler = Array.from({ length: 10 }, (_, i) => entry(`app${i}`, '3456789abc'[i], { approvedAt: i }));
const restricted = entry('夜话', 'e', { contentFlags: ['adult'] });

let root: ReturnType<typeof createRoot>;
const page = () => document.getElementById('host')!;
const text = () => page().textContent!;
const button = (label: string) => [...page().querySelectorAll<HTMLButtonElement>('button')].find((item) => item.getAttribute('aria-label') === label || item.textContent === label);
const click = (label: string) => act(async () => { button(label)!.click(); });
const type = (value: string) => act(async () => {
  const input = page().querySelector<HTMLInputElement>('input[type=search]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
/** 点列表里的一行进详情。 */
const show = (name: string) => act(async () => { [...page().querySelectorAll('ul button')].find((item) => item.textContent!.startsWith(name))!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const open = async (catalog: unknown) => {
  vi.stubGlobal('fetch', vi.fn(async () => { if (!catalog) throw new TypeError('Failed to fetch'); return new Response(JSON.stringify(catalog)); }));
  await act(async () => root.render(React.createElement(AppMarketApp)));
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  Object.assign(local, { apps: [], loaded: true, broken: false });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  pack.missing = [];
  deployment.source = 'unknown';
  const host = document.createElement('div');
  host.id = 'host';
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

describe('敏感内容', () => {
  const catalog = { v: 1, apps: [...filler, entry('app10', 'd')], restrictedApps: [restricted] };

  it('默认不列、也搜不到；展开后才有，标出标签', async () => {
    await open(catalog);
    expect(text()).not.toContain('夜话');
    await type('夜话');
    expect(text()).toContain('未找到匹配的 App');
    await type('');
    await click('显示敏感内容（1 个）');
    expect(text()).toContain('夜话');
    expect(text()).toContain('成人 / 暴露');
    await type('夜话');
    expect(button('获取夜话')).toBeTruthy();
  });

  it('没展开时不从「可更新」和「同一作者的其他 App」露出来；展开后单独一组，不混进最近更新', async () => {
    const key = '0a'.repeat(16);
    local.apps = [{ id: 'com.example.e', fingerprint: fp('f'), version: '1.0', source: 'reviewed', disabled: false }];
    await open({ v: 1, apps: [...filler, entry('日记', 'd', { authorKey: key, approvedAt: 200 })], restrictedApps: [{ ...restricted, authorKey: key, approvedAt: 300 }] });
    expect(text()).not.toMatch(/夜话|可更新/);
    await show('日记');
    expect(text()).not.toContain('夜话');
    await act(async () => { handleLocalBack(); });
    await click('显示敏感内容（1 个）');
    expect(page().querySelector('section button.w-40')!.textContent).toContain('日记');
    await show('夜话');
    expect(page().querySelector('.absolute')!.textContent).toContain('成人 / 暴露');
  });

  it('全是带标的：说明仅有敏感内容，不写暂无', async () => {
    await open({ v: 1, apps: [], restrictedApps: [restricted] });
    expect(text()).toContain('仅有敏感内容');
    expect(text()).not.toContain('暂无 App');
  });

  it('iOS 包里整个不列，也没有展开按钮', async () => {
    pack.missing = ['restrictedCustomApps'];
    await open(catalog);
    expect(text()).not.toMatch(/夜话|敏感内容/);
  });
});

describe('首页', () => {
  it('有更新的单独一组放最上面；装好的可以打开，停用的不能', async () => {
    local.apps = [
      { id: 'com.example.app1', fingerprint: fp('f'), version: '1.0', source: 'reviewed', disabled: false },
      { id: 'com.example.app2', fingerprint: fp('5'), version: '2.0', source: 'reviewed', disabled: false },
      { id: 'com.example.app3', fingerprint: fp('6'), version: '2.0', source: 'reviewed', disabled: true },
    ];
    await open({ v: 1, apps: filler });
    expect([...page().querySelectorAll('h2')].map((item) => item.textContent)).toEqual(['可更新', '最近更新', '全部']);
    await click('打开app2');
    expect(os.openCustomApp).toHaveBeenCalledWith('com.example.app2');
    expect(button('已停用app3')!.disabled).toBe(true);
  });

  it('断网时显示上次的目录；一份都没有时可以重试', async () => {
    await open(null);
    expect(text()).toContain('加载失败');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ v: 1, apps: filler }))));
    await click('重试');
    expect(text()).toContain('app9');
    act(() => root.unmount());
    root = createRoot(page());
    await open(null);
    expect(text()).toContain('app9');
  });

  it('恢复联网后自己换掉断网时的旧目录，首字图标也换回原图', async () => {
    await open({ v: 1, apps: filler });
    act(() => root.unmount());
    root = createRoot(page());
    await open(null);
    await act(async () => { page().querySelectorAll('img').forEach((img) => img.dispatchEvent(new Event('error'))); });
    expect(page().querySelectorAll('img')).toHaveLength(0);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ v: 1, apps: [...filler, entry('app10', 'd', { approvedAt: 200 })] }))));
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(text()).toContain('app10');
    expect(page().querySelectorAll('img').length).toBeGreaterThan(filler.length);
    // 拉到了就不再跟着联网事件重拉
    const calls = vi.mocked(fetch).mock.calls.length;
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(vi.mocked(fetch).mock.calls.length).toBe(calls);
  });

  it('已装列表没读完时不显示按钮；读失败了按没装显示', async () => {
    local.loaded = false;
    local.apps = [];
    await open({ v: 1, apps: filler });
    expect(button('获取app9')!.className).toContain('invisible');
    act(() => root.unmount());
    root = createRoot(page());
    local.broken = true;
    await open({ v: 1, apps: filler });
    expect(button('获取app9')!.className).not.toContain('invisible');
  });

  it('不超过十个时没有搜索框', async () => {
    await open({ v: 1, apps: filler });
    expect(page().querySelector('input[type=search]')).toBeNull();
  });
});

describe('屏蔽', () => {
  const row = (name: string) => [...page().querySelectorAll('ul button')].find((item) => item.textContent!.startsWith(name))!;
  const pointer = (target: Element, type: string, init: MouseEventInit = {}) => act(async () => {
    target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }), { pointerId: 1, pointerType: 'touch', isPrimary: true }));
  });
  /** 手指按住再松开，中途可以先移动；松手后浏览器补的那次点击落在当时手指底下的东西上，确认框弹出来了就是它的按钮。 */
  const press = async (target: Element, move = 0) => {
    vi.useFakeTimers();
    try {
      await pointer(target, 'pointerdown');
      if (move) await pointer(target, 'pointermove', { clientY: move });
      await act(async () => { vi.advanceTimersByTime(700); });
      await pointer(target, 'pointerup');
      await pointer(button('屏蔽') ?? target, 'click');
    } finally { vi.useRealTimers(); }
  };
  const detailOpen = () => !!page().querySelector('.absolute h1');
  const stored = () => JSON.parse(localStorage.getItem(CUSTOM_APP_MARKET_BLOCKED_KEY) ?? '[]');

  it('长按后确认：各处都不再出现，重开仍然屏蔽；取消屏蔽后回来', async () => {
    local.apps = [{ id: 'com.example.app9', fingerprint: fp('f'), version: '1.0', source: 'reviewed', disabled: false }];
    await open({ v: 1, apps: [...filler, entry('app10', 'd')] });
    expect(text()).toContain('可更新');
    await press(row('app9'));
    // 松手带出来的点击不能直接点中「屏蔽」
    expect(stored()).toEqual([]);
    expect(text()).toContain('屏蔽「app9」？');
    await click('屏蔽');
    expect(stored()).toEqual(['com.example.app9']);
    expect(text()).not.toMatch(/app9|可更新/);
    act(() => root.unmount());
    root = createRoot(page());
    await open({ v: 1, apps: [...filler, entry('app10', 'd')] });
    expect(text()).not.toContain('app9');
    await click('已屏蔽的 App（1 个）');
    await click('取消屏蔽app9');
    expect(text()).toContain('暂无已屏蔽的 App');
    await act(async () => { handleLocalBack(); });
    expect(stored()).toEqual([]);
    expect(button('更新app9')).toBeTruthy();
    expect(text()).not.toContain('已屏蔽');
  });

  it('按住时滚动不算长按；取消确认不屏蔽；右键同样能屏蔽', async () => {
    await open({ v: 1, apps: filler });
    await press(row('app9'), 40);
    expect(text()).not.toContain('屏蔽「');
    await act(async () => { handleLocalBack(); });
    await pointer(row('app9'), 'contextmenu', { button: 2 });
    expect(text()).toContain('屏蔽「app9」？');
    await click('取消');
    expect(stored()).toEqual([]);
    expect(button('获取app9')).toBeTruthy();
    await show('app9');
    expect(detailOpen()).toBe(true);
  });

  it('从详情页屏蔽：关掉它的详情页，同一作者的列表里也没有；正在下载的停下', async () => {
    const authorKey = '0a'.repeat(16);
    let signal: AbortSignal | undefined;
    download.mockImplementation((_, given) => { signal = given; return new Promise(() => {}); });
    await open({ v: 1, apps: [entry('日记', 'a', { authorKey }), entry('手账', 'b', { authorKey })] });
    await show('手账');
    await act(async () => { page().querySelector('.absolute li button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { page().querySelector<HTMLButtonElement>('.absolute:not(.invisible) [aria-label="获取日记"]')!.click(); });
    await act(async () => { [...page().querySelectorAll<HTMLButtonElement>('.absolute:not(.invisible) button')].find((item) => item.textContent === '屏蔽此 App')!.click(); });
    await click('屏蔽');
    expect(signal!.aborted).toBe(true);
    expect(page().querySelector('.absolute h1')!.textContent).toBe('手账');
    expect(text()).not.toMatch(/日记|同一作者/);
  });

  it('确认框开着时下载完了：屏蔽后安装页一起关掉；屏蔽别的 App 不打断下载', async () => {
    let finish!: (value: any) => void;
    let signal: AbortSignal | undefined;
    download.mockImplementation((_, given) => { signal = given; return new Promise((resolve) => { finish = resolve; }); });
    await open({ v: 1, apps: filler });
    await click('获取app9');
    await press(row('app8'));
    await click('屏蔽');
    expect(signal!.aborted).toBe(false);
    await press(row('app9'));
    await act(async () => finish({ manifest: { id: 'com.example.app9', name: 'app9', version: '2.0', author: '小明', description: '', api: 1, permissions: [], modelPurposes: [] }, code: '', icon: '' }));
    expect(text()).toContain('安装 App');
    await click('屏蔽');
    expect(text()).not.toContain('安装 App');
    expect(stored()).toEqual(['com.example.app9', 'com.example.app8']);
  });

  it('带敏感标签的屏蔽后不算进个数；iOS 包里已屏蔽列表也不列', async () => {
    localStorage.setItem(CUSTOM_APP_MARKET_BLOCKED_KEY, JSON.stringify([restricted.appId]));
    const catalog = { v: 1, apps: filler, restrictedApps: [restricted] };
    await open(catalog);
    expect(text()).not.toContain('敏感内容');
    expect(button('已屏蔽的 App（1 个）')).toBeTruthy();
    act(() => root.unmount());
    root = createRoot(page());
    pack.missing = ['restrictedCustomApps'];
    await open(catalog);
    expect(text()).not.toContain('已屏蔽');
  });

  it('存不下时提示保存失败，App 仍然列着，原因进日志', async () => {
    await open({ v: 1, apps: filler });
    const full = new Error('QuotaExceededError');
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw full; });
    try {
      await press(row('app9'));
      await click('屏蔽');
    } finally { setItem.mockRestore(); }
    expect(os.addToast).toHaveBeenCalledWith('保存失败，请稍后再试', 'error');
    expect(vi.mocked(console.warn).mock.calls.some((call) => call.includes(full))).toBe(true);
    expect(button('获取app9')).toBeTruthy();
  });

  it('屏蔽列表按用户空间各存一份，进备份', () => {
    expect(isSharedSpaceKey(CUSTOM_APP_MARKET_BLOCKED_KEY)).toBe(false);
    expect(privateLocalExcluded(CUSTOM_APP_MARKET_BLOCKED_KEY)).toBe(false);
  });
});

it('审核声明：市场底部写着；过审的安装页写声明，没过审的写未经审核', async () => {
  const pkg = { manifest: { id: 'com.example.app9', name: 'app9', version: '2.0', author: '小明', description: '', api: 1, permissions: [], modelPurposes: [] }, code: '', icon: '' } as any;
  download.mockResolvedValue(pkg);
  await open({ v: 1, apps: filler });
  expect(text()).toContain(CUSTOM_APP_REVIEW_DISCLAIMER);
  await click('获取app9');
  const install = () => page().querySelector('.absolute')!.textContent!;
  expect(install()).toContain('此 App 未经审核。');
  expect(install()).not.toContain(CUSTOM_APP_REVIEW_DISCLAIMER);
  act(() => root.unmount());
  root = createRoot(page());
  const { customAppFingerprint, CUSTOM_APP_REVIEW_LIST_KEY } = { ...await import('./review'), ...await import('./reviewList') } as any;
  localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify({ v: 1, reviewed: [await customAppFingerprint(pkg)], revoked: {} }));
  await open({ v: 1, apps: filler });
  await click('获取app9');
  await vi.waitFor(async () => { await act(async () => {}); expect(install()).toContain(CUSTOM_APP_REVIEW_DISCLAIMER); });
  expect(install()).not.toContain('未经审核');
});

describe('获取与返回', () => {
  const pkg = { manifest: { id: 'com.example.app9', name: 'app9', version: '2.0', author: '小明', description: '', api: 1, permissions: ['model'], modelPurposes: [] }, code: '', icon: '' } as any;

  it('获取之后先进安装页看权限，不直接装；返回回到原来的搜索结果', async () => {
    download.mockResolvedValue(pkg);
    await open({ v: 1, apps: [...filler, entry('app10', 'd')] });
    await type('app9');
    await click('获取app9');
    expect(download.mock.calls[0][0]).toBe(fp('c'));
    expect(text()).toContain('申请的权限');
    expect(text()).toContain('查看源码');
    await act(async () => { handleLocalBack(); });
    expect(text()).not.toContain('查看源码');
    expect(page().querySelector<HTMLInputElement>('input[type=search]')!.value).toBe('app9');
  });

  it('下载中再点一次、换页都中止下载', async () => {
    const signals: AbortSignal[] = [];
    download.mockImplementation((_, signal) => { signals.push(signal!); return new Promise(() => {}); });
    await open({ v: 1, apps: filler });
    await click('获取app9');
    await click('取消下载app9');
    expect(signals[0].aborted).toBe(true);
    await click('获取app9');
    await show('app8');
    expect(signals[1].aborted).toBe(true);
    await act(async () => { handleLocalBack(); });
    await click('获取app9');
    act(() => root.unmount());
    expect(signals[2].aborted).toBe(true);
    root = createRoot(page());
  });

  it('下载途中新目录到了、这个 App 有了新版本：停下，按钮能再点', async () => {
    let signal: AbortSignal | undefined;
    download.mockImplementation((_, given) => { signal = given; return new Promise(() => {}); });
    localStorage.setItem(CUSTOM_APP_CATALOG_KEY, JSON.stringify({ v: 1, apps: filler }));
    let respond!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { respond = resolve; })));
    await act(async () => root.render(React.createElement(AppMarketApp)));
    await click('获取app9');
    await act(async () => respond(new Response(JSON.stringify({ v: 1, apps: [...filler.slice(0, 9), entry('app9', 'f')] }))));
    expect(signal!.aborted).toBe(true);
    expect(button('获取app9')!.disabled).toBe(false);
  });

  it('从详情页装好后回到详情页；安装途中先返回的，装完不再跳页', async () => {
    download.mockResolvedValue(pkg);
    const pending: (() => void)[] = [];
    vi.mocked(installCustomApp).mockImplementation(() => new Promise<any>((resolve) => { pending.push(() => resolve({ grantsOutcome: 'none' })); }));
    await open({ v: 1, apps: filler });
    await show('app9');
    const detail = () => page().querySelector('.absolute:not(.invisible) h1')!.textContent;
    await act(async () => { page().querySelector<HTMLButtonElement>('.absolute [aria-label="获取app9"]')!.click(); });
    expect(detail()).toBe('安装 App');
    await click('安装');
    await act(async () => pending[0]());
    expect(detail()).toBe('app9');
    await act(async () => { page().querySelector<HTMLButtonElement>('.absolute [aria-label="获取app9"]')!.click(); });
    await click('安装');
    await act(async () => { handleLocalBack(); });
    await act(async () => pending[1]());
    expect(detail()).toBe('app9');
  });

  it('同一个 App 既在可更新又在全部里，失败原因只写一次', async () => {
    local.apps = [{ id: 'com.example.app9', fingerprint: fp('f'), version: '1.0', source: 'reviewed', disabled: false }];
    download.mockRejectedValueOnce(new CustomAppLinkError('download-failed', '下载失败，请稍后再试'));
    await open({ v: 1, apps: filler });
    await click('更新app9');
    expect(page().querySelectorAll('[role=alert]')).toHaveLength(1);
  });

  it('失败的原因写在那一行，可以再试', async () => {
    download.mockRejectedValueOnce(new CustomAppLinkError('revoked', '此 App 的审核已撤销', '有问题'));
    await open({ v: 1, apps: filler });
    await click('获取app9');
    expect(page().querySelector('[role=alert]')!.textContent).toContain('有问题');
    expect(button('获取app9')!.disabled).toBe(false);
  });
});

describe('详情页', () => {
  const key = '0a'.repeat(16);
  const titles = () => [...page().querySelectorAll('.absolute:not(.invisible) h2')].map((item) => item.textContent);

  it('目录没给更新内容、权限和作者编号时，对应的区块不出现', async () => {
    await open({ v: 1, apps: filler });
    await show('app9');
    expect(titles()).toEqual(['简介']);
  });

  it('iOS 包里看着详情时新目录把它标成敏感：不换成敏感版的内容；网页版照常换', async () => {
    const flagged = entry('日记', 'c', { appId: 'com.example.a', description: '敏感版简介', contentFlags: ['adult'] });
    for (const [missing, shown] of [[['restrictedCustomApps'], '日记的简介'], [[], '敏感版简介']] as const) {
      localStorage.setItem(CUSTOM_APP_CATALOG_KEY, JSON.stringify({ v: 1, apps: [entry('日记', 'a')] }));
      pack.missing = [...missing];
      let arrive!: (response: Response) => void;
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { arrive = resolve; })));
      await act(async () => root.render(React.createElement(AppMarketApp)));
      await show('日记');
      expect(page().querySelector('.absolute')!.textContent).toContain('日记的简介');
      await act(async () => { arrive(new Response(JSON.stringify({ v: 1, apps: [], restrictedApps: [flagged] }))); await settleTurns(20); });
      expect(localStorage.getItem(CUSTOM_APP_CATALOG_KEY)).toContain('敏感版简介');
      expect(page().querySelector('.absolute')!.textContent).toContain(shown);
      act(() => root.unmount());
      root = createRoot(page());
    }
  });

  it('给了就显示；同一作者的能接着点，逐级返回', async () => {
    await open({ v: 1, apps: [entry('日记', 'a', { updateNotes: '新增夜间模式', permissions: ['chat.read', 'model'], requiredPermissions: ['model'], authorKey: key }), entry('手账', 'b', { permissions: [], authorKey: key })] });
    await show('日记');
    expect(titles()).toEqual(['更新内容', '简介', '申请的权限', '同一作者的其他 App']);
    expect(page().querySelectorAll('.absolute')[0].textContent).toContain('必需');
    await act(async () => { page().querySelector('.absolute li button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(text()).toContain('未申请权限');
    await act(async () => { handleLocalBack(); });
    expect(titles()[0]).toBe('更新内容');
    await act(async () => { handleLocalBack(); });
    expect(titles()).toEqual([]);
  });
});

describe('我的送审', () => {
  it('只在官方来源、带自定义 App 制作的构建里出现', async () => {
    await open({ v: 1, apps: filler });
    expect(button('我的送审')).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(page());
    Object.assign(deployment, { source: 'official' });
    pack.missing = ['customAppMaker'];
    await open({ v: 1, apps: filler });
    expect(button('我的送审')).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(page());
    pack.missing = [];
    await open({ v: 1, apps: filler });
    expect(button('我的送审')).toBeTruthy();
  });

  it('打开时中止下载；关掉后重拉目录，新过审的当场列出', async () => {
    deployment.source = 'official';
    let signal: AbortSignal | undefined;
    download.mockImplementation((_, given) => { signal = given; return new Promise(() => {}); });
    await open({ v: 1, apps: filler });
    await click('获取app9');
    await click('我的送审');
    expect(signal!.aborted).toBe(true);
    await vi.waitFor(async () => { await act(async () => {}); expect(document.body.textContent).toContain('关闭送审页'); });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ v: 1, apps: [...filler, entry('日记', 'd')] }))));
    await act(async () => { [...document.querySelectorAll('button')].find((item) => item.textContent === '关闭送审页')!.click(); });
    expect(document.body.textContent).not.toContain('关闭送审页');
    expect(text()).toContain('日记');
  });
});
