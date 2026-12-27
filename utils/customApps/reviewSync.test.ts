// 过审与否由审核名单决定：安装、打开、拉到新名单时按包的指纹核对，撤销的要先弹提示，降回未审时「不再询问」作废。
// 设计见 docs/custom-apps.md「审核」。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('../analytics', async (orig) => ({ ...(await orig<object>()), trackEvent }));

import { DB } from '../db';
import { customAppFingerprint, type CustomAppReviewList } from './review';
import { applyCustomAppReview, getInstalledCustomAppsSnapshot, installCustomApp, setCustomAppGrants, setCustomAppIcon } from './installed';
import {
  CUSTOM_APP_REVIEW_LIST_KEY,
  CUSTOM_APP_REVOKE_ACK_KEY,
  acknowledgeCustomAppRevoke,
  fetchCustomAppReviewList,
  loadCustomAppReviewListForLaunch,
  readStoredCustomAppReviewList,
} from './reviewList';
import { checkCustomAppBeforeLaunch, refreshCustomAppReview } from './reviewSync';
import type { CustomAppPackage } from './types';

let nextId = 0;
const pkg = (code = 'sully.storage.get("k");'): CustomAppPackage => {
  const id = `test.review-${++nextId}`;
  return {
    manifest: { id, name: '小明的记账本', version: '1.0.0', author: '小明', description: '', api: 1, permissions: ['write'], modelPurposes: [], writePurposes: [{ id: 'say', label: '发消息', target: 'chat.text', as: 'user', trigger: 'user' }] },
    code,
    icon: 'data:image/png;base64,iVBORw0KGgo=',
  };
};
const listOf = (reviewed: string[], revoked: Record<string, string> = {}, restricted: CustomAppReviewList['restricted'] = {}): CustomAppReviewList => ({ v: 1, reviewed, restricted, revoked, owners: {} });
const okFetch = (list: unknown) => vi.fn(async () => new Response(JSON.stringify(list), { status: 200 }));
const failFetch = () => vi.fn(async () => { throw new TypeError('Failed to fetch'); });
const store = (list: CustomAppReviewList) => localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify(list));
const summaryOf = (id: string) => getInstalledCustomAppsSnapshot().apps.find((app) => app.id === id);
/** 写授权、密钥时要带上是哪一版包，这里就是列表里的那一版。 */
const versionOf = (id: string) => summaryOf(id)!;
const events = (name: string) => trackEvent.mock.calls.filter(([event]) => event === name).map(([, data]) => data);
/** 等后台那次整表核对跑完：它排在同一条队里，往队尾再排一个就等到了。 */
const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await applyCustomAppReview('test.none', null); };

beforeEach(() => {
  localStorage.removeItem(CUSTOM_APP_REVIEW_LIST_KEY);
  localStorage.removeItem(CUSTOM_APP_REVOKE_ACK_KEY);
  trackEvent.mockClear();
});
afterEach(async () => {
  await settle();
  vi.unstubAllGlobals();
});

describe('安装时按本机存的名单定来源', () => {
  it('指纹在过审名单里算过审，不在、被撤销或没有名单都算未审，指纹存进行里', async () => {
    const reviewed = pkg();
    const plain = pkg();
    const revoked = pkg();
    const [fpReviewed, fpRevoked] = await Promise.all([customAppFingerprint(reviewed), customAppFingerprint(revoked)]);
    store(listOf([fpReviewed], { [fpRevoked]: '偷偷联网' }));
    expect((await installCustomApp(reviewed)).source).toBe('reviewed');
    expect((await installCustomApp(plain)).source).toBe('file');
    expect((await installCustomApp(revoked)).source).toBe('file');
    expect((await DB.getCustomApp(reviewed.manifest.id))!.fingerprint).toBe(fpReviewed);

    localStorage.removeItem(CUSTOM_APP_REVIEW_LIST_KEY);
    const another = pkg();
    expect((await installCustomApp(another)).source).toBe('file');
  });

  it('改过 manifest 的包（多登记一个写入入口）对不上过审的指纹', async () => {
    const original = pkg();
    store(listOf([await customAppFingerprint(original)]));
    const tampered = { ...original, manifest: { ...original.manifest, writePurposes: [...original.manifest.writePurposes!, { id: 'more', label: '多写一笔', target: 'memory.daily' as const, trigger: 'auto' as const }] } };
    expect((await installCustomApp(tampered)).source).toBe('file');
  });
});

describe('打开时比对', () => {
  it('限时内拉到名单就用新的：过审的升上来，撤销的降下去并要弹提示，确认过的不再弹', async () => {
    const good = pkg();
    const bad = pkg();
    const appGood = await installCustomApp(good);
    store(listOf([await customAppFingerprint(bad)]));
    const appBad = await installCustomApp(bad);
    expect(appBad.source).toBe('reviewed');

    const fpGood = await customAppFingerprint(good);
    const fpBad = await customAppFingerprint(bad);
    vi.stubGlobal('fetch', okFetch(listOf([fpGood], { [fpBad]: '按日期切换行为' })));

    const checkedGood = await checkCustomAppBeforeLaunch(appGood);
    expect(checkedGood.app.source).toBe('reviewed');
    expect(checkedGood.revoked).toBeUndefined();

    const checkedBad = await checkCustomAppBeforeLaunch(appBad);
    expect(checkedBad.app.source).toBe('file');
    expect(checkedBad.revoked).toEqual({ fingerprint: fpBad, reason: '按日期切换行为' });

    acknowledgeCustomAppRevoke(fpBad);
    const again = await checkCustomAppBeforeLaunch(checkedBad.app);
    expect(again.revoked).toBeUndefined();
    expect(again.app.source).toBe('file');

    expect(events('自定义 App 打开时取审核名单')).toContainEqual({ 结果: '新拉到的' });
    expect(events('自定义 App 审核状态变化')).toEqual(expect.arrayContaining([{ 变化: '升为过审' }, { 变化: '降为未审' }]));
  });

  it('请求不带参数和标识，iOS 以外的平台才发', async () => {
    const fetchMock = okFetch(listOf([]));
    vi.stubGlobal('fetch', fetchMock);
    await fetchCustomAppReviewList();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/list$/);
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(init.body).toBeUndefined();
  });

  it('拉取失败用本机存的那份；本机也没有就当作没有任何过审的包', async () => {
    const app = pkg();
    const installed = await installCustomApp(app);
    store(listOf([await customAppFingerprint(app)]));
    vi.stubGlobal('fetch', failFetch());
    expect((await checkCustomAppBeforeLaunch(installed)).app.source).toBe('reviewed');
    expect(events('自定义 App 打开时取审核名单')).toEqual([{ 结果: '本机存的' }]);

    localStorage.removeItem(CUSTOM_APP_REVIEW_LIST_KEY);
    trackEvent.mockClear();
    expect((await checkCustomAppBeforeLaunch(installed)).app.source).toBe('file');
    expect(events('自定义 App 打开时取审核名单')).toEqual([{ 结果: '没有' }]);
  });

  it('格式不对的名单不要，本机那份不被冲掉', async () => {
    store(listOf(['a'.repeat(64)]));
    vi.stubGlobal('fetch', okFetch({ v: 2, reviewed: [] }));
    expect(await fetchCustomAppReviewList()).toBeNull();
    expect(readStoredCustomAppReviewList()).toEqual(listOf(['a'.repeat(64)]));
  });

  it('超时就用本机存的；迟到的名单照样存进本机', async () => {
    store(listOf([]));
    let respond!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { respond = resolve; })));
    const loaded = await loadCustomAppReviewListForLaunch(5);
    expect(loaded).toEqual({ list: listOf([]), freshness: 'stored' });

    const late = listOf(['b'.repeat(64)]);
    respond(new Response(JSON.stringify(late), { status: 200 }));
    await fetchCustomAppReviewList();
    expect(readStoredCustomAppReviewList()).toEqual(late);
  });

  it('换过图标的 App 按包里原来的图标算指纹', async () => {
    const app = pkg();
    await installCustomApp(app);
    await setCustomAppIcon(app.manifest.id, 'data:image/png;base64,AAAA');
    // 丢掉存着的指纹，逼它按行重新算
    const { fingerprint: _drop, ...row } = (await DB.getCustomApp(app.manifest.id))!;
    await DB.saveCustomApp({ ...row, source: 'file' });
    const result = await applyCustomAppReview(app.manifest.id, listOf([await customAppFingerprint(app)]));
    expect(result!.app.source).toBe('reviewed');
    expect(result!.app.icon).toBe('data:image/png;base64,AAAA');
  });
});

describe('网页版：带敏感标签的按过审算', () => {
  it('装上记为过审，「不再询问」留得住，打开不拦', async () => {
    const app = pkg();
    const fp = await customAppFingerprint(app);
    store(listOf([], {}, { [fp]: ['adult'] }));
    expect((await installCustomApp(app)).source).toBe('reviewed');
    await setCustomAppGrants(versionOf(app.manifest.id), { characters: ['c1'], writeNoAsk: ['say|c1'] });
    vi.stubGlobal('fetch', okFetch(listOf([], {}, { [fp]: ['adult', 'gore'] })));
    const checked = await checkCustomAppBeforeLaunch((await DB.getCustomApp(app.manifest.id))!);
    expect(checked.blocked).toBeUndefined();
    expect(checked.app.source).toBe('reviewed');
    expect(checked.app.grants).toEqual({ characters: ['c1'], writeNoAsk: ['say|c1'] });
  });

  it('无标改成带标：来源不变，「不再询问」不作废', async () => {
    const app = pkg();
    const fp = await customAppFingerprint(app);
    store(listOf([fp]));
    await installCustomApp(app);
    await setCustomAppGrants(versionOf(app.manifest.id), { writeNoAsk: ['say|c1'] });
    vi.stubGlobal('fetch', okFetch(listOf([], {}, { [fp]: ['sensitive'] })));
    await refreshCustomAppReview();
    const row = (await DB.getCustomApp(app.manifest.id))!;
    expect(row.source).toBe('reviewed');
    expect(row.grants).toEqual({ writeNoAsk: ['say|c1'] });
  });

  it('从 iOS 包导回来的带标 App（记作未审）拉到名单后恢复过审', async () => {
    const app = pkg();
    const fp = await customAppFingerprint(app);
    await installCustomApp(app);
    expect((await DB.getCustomApp(app.manifest.id))!.source).toBe('file');
    vi.stubGlobal('fetch', okFetch(listOf([], {}, { [fp]: ['adult'] })));
    await refreshCustomAppReview();
    expect((await DB.getCustomApp(app.manifest.id))!.source).toBe('reviewed');
  });
});

describe('拉到新名单时核对全部已装 App', () => {
  it('降回未审：写入的「不再询问」、识图和语音合成的「不再提醒」、同意过连接的主机整份作废，之后重新过审也不恢复；未审的 App 写不进这几项', async () => {
    const app = pkg();
    const fp = await customAppFingerprint(app);
    store(listOf([fp]));
    await installCustomApp(app);
    await setCustomAppGrants(versionOf(app.manifest.id), { characters: ['c1'], writeNoAsk: ['say|c1'], mediaNoAsk: ['read|c1'], networkHosts: ['api.example.com'] });
    expect(summaryOf(app.manifest.id)!.grants.networkHosts).toEqual(['api.example.com']);
    expect(summaryOf(app.manifest.id)!.grants.writeNoAsk).toEqual(['say|c1']);
    expect(summaryOf(app.manifest.id)!.grants.mediaNoAsk).toEqual(['read|c1']);

    vi.stubGlobal('fetch', okFetch(listOf([], { [fp]: '' })));
    await refreshCustomAppReview();
    const downgraded = (await DB.getCustomApp(app.manifest.id))!;
    expect(downgraded.source).toBe('file');
    expect(downgraded.grants).toEqual({ characters: ['c1'] });
    expect(summaryOf(app.manifest.id)!.grants).toEqual({ characters: ['c1'] });

    // 运行中的那一次手里还拿着旧授权，写回来时「不再询问」「不再提醒」不进库
    await setCustomAppGrants(versionOf(app.manifest.id), { characters: ['c1'], writeNoAsk: ['say|c1'], mediaNoAsk: ['read|c1'], networkHosts: ['api.example.com'] });
    expect((await DB.getCustomApp(app.manifest.id))!.grants).toEqual({ characters: ['c1'] });

    vi.stubGlobal('fetch', okFetch(listOf([fp])));
    await refreshCustomAppReview();
    const restored = (await DB.getCustomApp(app.manifest.id))!;
    expect(restored.source).toBe('reviewed');
    expect(restored.grants).toEqual({ characters: ['c1'] });
  });

  it('拉不到名单时什么都不改', async () => {
    const app = pkg();
    store(listOf([await customAppFingerprint(app)]));
    await installCustomApp(app);
    localStorage.removeItem(CUSTOM_APP_REVIEW_LIST_KEY);
    vi.stubGlobal('fetch', failFetch());
    await refreshCustomAppReview();
    expect((await DB.getCustomApp(app.manifest.id))!.source).toBe('reviewed');
  });
});
