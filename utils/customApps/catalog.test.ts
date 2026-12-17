import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canMigrateLocalKey } from '../independentUserRemap';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';
import {
  CATALOG_MAX_APPS,
  CATALOG_MAX_SCREENSHOTS,
  CUSTOM_APP_CATALOG_KEY,
  customAppCatalogInstallState,
  fetchCustomAppCatalog,
  parseCustomAppCatalog,
  readStoredCustomAppCatalog,
  type CustomAppCatalogEntry,
} from './catalog';

const fp = (char: string) => char.repeat(64);
const entry = (over: Record<string, unknown> = {}) => ({
  fingerprint: fp('a'), appId: 'com.example.diary', name: '日记', version: '1.0.0', author: '小明', description: '写日记', zipBytes: 1234, approvedAt: 100, screenshots: [], ...over,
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

  it('还没算过指纹的按版本号比', () => {
    expect(customAppCatalogInstallState(item, [{ id: item.appId, version: '1.0.0' }])).toBe('installed');
    expect(customAppCatalogInstallState(item, [{ id: item.appId, version: '0.9' }])).toBe('update');
  });
});
