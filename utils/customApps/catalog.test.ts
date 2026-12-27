import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const iosPackage = vi.hoisted(() => ({ on: false }));
vi.mock('../iosPackage', () => ({ get IS_IOS_PACKAGE() { return iosPackage.on; }, get IS_PACKAGED_APP() { return iosPackage.on; }, packageHas: (feature: string) => !iosPackage.on || feature === 'customApps' }));

import { canMigrateLocalKey } from '../independentUserRemap';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';
import {
  CATALOG_MAX_APPS,
  CATALOG_MAX_SCREENSHOTS,
  CUSTOM_APP_CATALOG_KEY,
  customAppCatalogInstallState,
  customAppsBySameAuthor,
  fetchCustomAppCatalog,
  parseCustomAppCatalog,
  readStoredCustomAppCatalog,
  type CustomAppCatalogEntry,
} from './catalog';

const fp = (char: string) => char.repeat(64);
const entry = (over: Record<string, unknown> = {}) => ({
  fingerprint: fp('a'), appId: 'com.example.diary', name: '日记', version: '1.0.0', author: '小明', description: '写日记', zipBytes: 1234, approvedAt: 100, screenshots: [], contentFlags: [], ...over,
});

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('解析目录', () => {
  it('整份格式不对就不要', () => {
    for (const junk of [null, 'x', [], { v: 2, apps: [] }, { v: 1, apps: {} }, { v: 1 }]) expect(parseCustomAppCatalog(junk)).toBeNull();
  });

  it('不合规的条目丢掉，合规的留下', () => {
    // 每条换一个标识，免得被「同一个 App 只留一条」顺手去掉
    const bad: unknown[] = [
      { fingerprint: fp('A') }, { fingerprint: 'a'.repeat(63) }, { fingerprint: 3 },
      { appId: 'Bad ID' }, { appId: '../x' },
      { zipBytes: -1 }, { zipBytes: 1.5 }, { zipBytes: 1e12 }, { zipBytes: '1' },
      { approvedAt: Number.NaN }, { name: '' }, { name: '   ' }, { name: 3 }, { author: undefined }, { description: 5 },
    ].map((over, index) => entry({ appId: `com.example.bad${index}`, ...over }));
    bad.push('x', null, []);
    const result = parseCustomAppCatalog({ v: 1, apps: [...bad, entry()] });
    expect(result?.apps).toEqual([entry()]);
  });

  it('超长的文字截断，没有描述算空串，多余字段不带', () => {
    const result = parseCustomAppCatalog({ v: 1, apps: [{ ...entry({ name: '名'.repeat(100), author: '😀'.repeat(50), description: undefined }), extra: '<script>' }] });
    const [app] = result!.apps;
    expect(app.name).toBe('名'.repeat(30));
    expect(Array.from(app.author)).toHaveLength(40);
    expect(app.author).toBe('😀'.repeat(40));
    expect(app.description).toBe('');
    expect(app).not.toHaveProperty('extra');
  });

  it('截图只留合规编号，去重，有上限；字段缺了或类型不对当没有，条目照留', () => {
    const shots = (screenshots: unknown) => parseCustomAppCatalog({ v: 1, apps: [entry({ screenshots })] })!.apps[0].screenshots;
    expect(shots([fp('1'), fp('A'), 'x', 3, null, fp('1'), fp('2')])).toEqual([fp('1'), fp('2')]);
    expect(shots(['1', '2', '3', '4', '5', '6'].map(fp))).toHaveLength(CATALOG_MAX_SCREENSHOTS);
    for (const junk of [undefined, null, 'x', { 0: fp('1') }, 5]) expect(shots(junk)).toEqual([]);
  });

  it('同一个 App 只留最新通过的那个，新的在前，条数有上限', () => {
    const result = parseCustomAppCatalog({ v: 1, apps: [
      entry({ fingerprint: fp('1'), approvedAt: 1 }),
      entry({ fingerprint: fp('2'), approvedAt: 5 }),
      entry({ fingerprint: fp('3'), appId: 'com.example.other', approvedAt: 3 }),
    ] });
    expect(result!.apps.map((app) => app.fingerprint)).toEqual([fp('2'), fp('3')]);
    const many = Array.from({ length: CATALOG_MAX_APPS + 20 }, (_, i) => entry({ appId: `com.example.a${i}`, approvedAt: i }));
    expect(parseCustomAppCatalog({ v: 1, apps: many })!.apps).toHaveLength(CATALOG_MAX_APPS);
  });
});

describe('带敏感标签的条目', () => {
  const flagged = (over: Record<string, unknown> = {}) => entry({ fingerprint: fp('b'), appId: 'com.example.night', name: '夜话', contentFlags: ['gore', 'adult'], ...over });

  it('没有 restrictedApps 的旧目录照样读，全是无标的；restrictedApps 格式不对当没有', () => {
    for (const restrictedApps of [undefined, null, 'x', {}]) {
      expect(parseCustomAppCatalog({ v: 1, apps: [entry()], restrictedApps })!.apps).toEqual([entry()]);
    }
  });

  it('apps 里的条目不带标签，自称带标也不算；restrictedApps 里的标签按固定顺序，空的、全不认识的整条不要', () => {
    const result = parseCustomAppCatalog({ v: 1, apps: [entry({ contentFlags: ['adult'] })], restrictedApps: [
      flagged(),
      flagged({ appId: 'com.example.empty', contentFlags: [] }),
      flagged({ appId: 'com.example.unknown', contentFlags: ['nope'] }),
      flagged({ appId: 'com.example.missing', contentFlags: undefined }),
    ] })!;
    expect(result.apps).toEqual([entry(), flagged({ contentFlags: ['adult', 'gore'] })].sort((x, y) => y.approvedAt - x.approvedAt));
  });

  it('两边合起来按 App 去重，留最新通过的那个，新的在前', () => {
    const result = parseCustomAppCatalog({ v: 1,
      apps: [entry({ approvedAt: 1 }), entry({ fingerprint: fp('3'), appId: 'com.example.other', approvedAt: 3 })],
      restrictedApps: [flagged({ appId: 'com.example.diary', approvedAt: 5 })],
    })!;
    expect(result.apps.map((app) => [app.fingerprint, app.contentFlags])).toEqual([[fp('b'), ['adult', 'gore']], [fp('3'), []]]);
  });

  it('不认识 restrictedApps 的旧客户端只读 apps：看不到带标的', () => {
    const served = { v: 1, apps: [entry()], restrictedApps: [flagged()] };
    const oldView = parseCustomAppCatalog({ v: served.v, apps: served.apps })!;
    expect(oldView.apps.map((app) => app.name)).toEqual(['日记']);
    expect(oldView.apps.every((app) => app.contentFlags.length === 0)).toBe(true);
  });

  it('存进本机时照接口的样子分开放，读回来标签还在', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ v: 1, apps: [entry()], restrictedApps: [flagged()] }), { status: 200 })));
    const fresh = await fetchCustomAppCatalog();
    const stored = JSON.parse(localStorage.getItem(CUSTOM_APP_CATALOG_KEY)!);
    expect(stored.apps.map((app: CustomAppCatalogEntry) => app.appId)).toEqual(['com.example.diary']);
    expect(stored.restrictedApps.map((app: CustomAppCatalogEntry) => app.appId)).toEqual(['com.example.night']);
    expect(readStoredCustomAppCatalog()).toEqual(fresh);
  });
});

describe('更新内容、权限、作者编号都是可选的', () => {
  const read = (over: Record<string, unknown>) => parseCustomAppCatalog({ v: 1, apps: [entry(over)] })!.apps[0];
  const key = '0a'.repeat(16);

  it('旧目录没有这些键、新目录给 null、类型不对，条目都照常保留，值当没有', () => {
    for (const value of [undefined, null, 3, {}]) {
      const app = read({ updateNotes: value, permissions: value, requiredPermissions: value, authorKey: value });
      expect(app).toMatchObject({ appId: 'com.example.diary', updateNotes: undefined, permissions: undefined, requiredPermissions: undefined, authorKey: undefined });
    }
  });

  it('更新内容截到 500 字；作者编号格式不对就不要', () => {
    expect(Array.from(read({ updateNotes: '😀'.repeat(600) }).updateNotes!)).toHaveLength(500);
    expect(read({ updateNotes: '  \n' }).updateNotes).toBeUndefined();
    expect(read({ authorKey: key }).authorKey).toBe(key);
    expect(read({ authorKey: '小明' }).authorKey).toBeUndefined();
  });

  it('权限：空数组是没有申请；不认识的代号忽略，全都不认识时是不知道，不能显示成没有申请', () => {
    expect(read({ permissions: [] }).permissions).toEqual([]);
    expect(read({ permissions: ['model', '<script>'] }).permissions).toEqual(['model']);
    expect(read({ permissions: ['brand.new'] }).permissions).toBeUndefined();
  });

  it('存进本机再读回来不丢', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ v: 1, apps: [entry({ updateNotes: '修复', permissions: ['model'], requiredPermissions: ['model'], authorKey: key })] }))));
    await fetchCustomAppCatalog();
    expect(readStoredCustomAppCatalog()!.apps[0]).toMatchObject({ updateNotes: '修复', permissions: ['model'], requiredPermissions: ['model'], authorKey: key });
  });

  it('同一作者按编号找，不按署名：署名相同的不算，没有编号时一个都不给', () => {
    const [self, mine, impostor, unknown] = parseCustomAppCatalog({ v: 1, apps: [
      entry({ authorKey: key, approvedAt: 4 }), entry({ fingerprint: fp('b'), appId: 'com.example.two', author: '换了署名', authorKey: key, approvedAt: 3 }),
      entry({ fingerprint: fp('c'), appId: 'com.example.three', authorKey: '1b'.repeat(16), approvedAt: 2 }), entry({ fingerprint: fp('d'), appId: 'com.example.four', approvedAt: 1 }),
    ] })!.apps;
    const all = [self, mine, impostor, unknown];
    expect(customAppsBySameAuthor(all, self)).toEqual([mine]);
    expect(customAppsBySameAuthor(all, unknown)).toEqual([]);
  });
});

describe('拉取和本机存的那份', () => {
  const respond = (status: number, body?: unknown) => vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));

  it('拉到就存进本机；请求不带凭据和来源页', async () => {
    const fetchMock = respond(200, { v: 1, apps: [entry()] });
    vi.stubGlobal('fetch', fetchMock);
    expect((await fetchCustomAppCatalog())?.apps).toEqual([entry()]);
    expect(readStoredCustomAppCatalog()?.apps).toEqual([entry()]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/catalog$/);
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' });
  });

  it('304 用本机那份', async () => {
    localStorage.setItem(CUSTOM_APP_CATALOG_KEY, JSON.stringify({ v: 1, apps: [entry()] }));
    vi.stubGlobal('fetch', respond(304));
    expect((await fetchCustomAppCatalog())?.apps).toEqual([entry()]);
  });

  it('失败、格式不对返回 null，本机那份不动', async () => {
    const stored = JSON.stringify({ v: 1, apps: [entry()] });
    localStorage.setItem(CUSTOM_APP_CATALOG_KEY, stored);
    vi.stubGlobal('fetch', respond(500, {}));
    expect(await fetchCustomAppCatalog()).toBeNull();
    vi.stubGlobal('fetch', respond(200, { v: 1, apps: 'x' }));
    expect(await fetchCustomAppCatalog()).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await fetchCustomAppCatalog()).toBeNull();
    expect(localStorage.getItem(CUSTOM_APP_CATALOG_KEY)).toBe(stored);
  });

  it('本机那份照样当不可信输入读', () => {
    for (const junk of ['{', '"x"', JSON.stringify({ v: 1, apps: 3 })]) {
      localStorage.setItem(CUSTOM_APP_CATALOG_KEY, junk);
      expect(readStoredCustomAppCatalog()).toBeNull();
    }
  });

  it('键是设备状态：各用户空间共用、不进备份、不随迁入独立用户', () => {
    expect(isSharedSpaceKey(CUSTOM_APP_CATALOG_KEY)).toBe(true);
    expect(privateLocalExcluded(CUSTOM_APP_CATALOG_KEY)).toBe(true);
    expect(canMigrateLocalKey(CUSTOM_APP_CATALOG_KEY)).toBe(false);
  });
});

describe('安装状态', () => {
  const item = entry() as CustomAppCatalogEntry;
  it('没装是安装，装的就是这个包是已安装，别的版本是更新', () => {
    expect(customAppCatalogInstallState(item, [])).toBe('install');
    expect(customAppCatalogInstallState(item, [{ id: 'com.other', fingerprint: fp('a'), version: '1.0.0' }])).toBe('install');
    expect(customAppCatalogInstallState(item, [{ id: item.appId, fingerprint: fp('a'), version: '0.9' }])).toBe('installed');
    expect(customAppCatalogInstallState(item, [{ id: item.appId, fingerprint: fp('b'), version: '1.0.0' }])).toBe('update');
    expect(customAppCatalogInstallState(item, [{ id: item.appId, fingerprint: fp('b'), version: '0.9' }])).toBe('update');
  });

  it('本机的版本号更新时不算有更新，免得装回旧版', () => {
    const state = (version: string) => customAppCatalogInstallState(entry({ version: '1.9.0' }) as CustomAppCatalogEntry, [{ id: item.appId, fingerprint: fp('b'), version }]);
    expect(state('1.10.0')).toBe('installed');
    expect(state('1.9.0.1')).toBe('installed');
    expect(state('1.8.12')).toBe('update');
    expect(state('beta')).toBe('update');
    // iOS 包不能运行未审的：照样给更新，能换成过审的
    iosPackage.on = true;
    expect(customAppCatalogInstallState(entry({ version: '1.9.0' }) as CustomAppCatalogEntry, [{ id: item.appId, fingerprint: fp('b'), version: '2.0', source: 'file' }])).toBe('update');
    expect(customAppCatalogInstallState(entry({ version: '1.9.0' }) as CustomAppCatalogEntry, [{ id: item.appId, fingerprint: fp('b'), version: '2.0', source: 'reviewed' }])).toBe('installed');
    iosPackage.on = false;
  });

  it('还没算过指纹的按版本号比', () => {
    expect(customAppCatalogInstallState(item, [{ id: item.appId, version: '1.0.0' }])).toBe('installed');
    expect(customAppCatalogInstallState(item, [{ id: item.appId, version: '0.9' }])).toBe('update');
  });
});
