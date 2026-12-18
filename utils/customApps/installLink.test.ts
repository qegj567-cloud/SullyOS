// 链接安装：认链接、先拉名单再下载、下载到的包重算指纹、边读边数字节。设计见 docs/custom-apps.md「安装的几条路」。
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomAppLinkError, fetchReviewedCustomAppPackage, parseCustomAppInstallInput, takeCustomAppInstallParam } from './installLink';
import { CUSTOM_APP_REVIEW_LIST_KEY } from './reviewList';
import { customAppFingerprint, customAppInstallLink, customAppPackageUrl } from './review';
import { readCustomAppPackage } from './package';

const FP = 'ab'.repeat(32);

describe('parseCustomAppInstallInput', () => {
  it('认官方链接、任何域名的链接、带多余参数的、没写协议的、夹在一段话里的', () => {
    for (const input of [
      customAppInstallLink(FP),
      `https://example.org/sully/?install-app=${FP}`,
      `https://friedsully.com/canary/?x=1&install-app=${FP}&y=2#top`,
      `friedsully.com/?install-app=${FP}`,
      `  安装链接：https://friedsully.com/?install-app=${FP} 快去装  `,
      `http://localhost:5173/?install-app=${FP.toUpperCase()}`,
    ]) expect(parseCustomAppInstallInput(input)).toBe(FP);
  });

  it('直接粘指纹也行，大小写不论，前后空白去掉', () => {
    expect(parseCustomAppInstallInput(FP)).toBe(FP);
    expect(parseCustomAppInstallInput(` ${FP.toUpperCase()}\n`)).toBe(FP);
  });

  it('格式不对的不认', () => {
    for (const input of [
      '',
      FP.slice(1),
      `${FP}0`,
      'z'.repeat(64),
      `https://friedsully.com/?install-app=${FP.slice(1)}`,
      `https://friedsully.com/?install-app=${FP}0`,
      `https://friedsully.com/?other=${FP}`,
      `https://friedsully.com/#install-app=${FP}`,
      `看这个 ${FP} 指纹`,
    ]) expect(parseCustomAppInstallInput(input)).toBeNull();
  });
});

describe('takeCustomAppInstallParam', () => {
  const history = { state: { guard: true } as unknown, replaceState: vi.fn() };
  const location = { href: '' };
  beforeEach(() => {
    history.replaceState.mockReset();
    history.replaceState.mockImplementation((_state: unknown, _title: string, url: string) => { location.href = new URL(url, location.href).href; });
    vi.stubGlobal('window', { location, history });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('读到就从地址栏去掉，别的参数、# 后面和 history.state 原样留着；读过一次就没了', () => {
    location.href = `https://friedsully.com/canary/?a=1&install-app=${FP.toUpperCase()}&b=2#x`;
    expect(takeCustomAppInstallParam()).toBe(FP);
    expect(history.replaceState).toHaveBeenCalledWith(history.state, '', 'https://friedsully.com/canary/?a=1&b=2#x');
    expect(takeCustomAppInstallParam()).toBeNull();
    expect(history.replaceState).toHaveBeenCalledTimes(1);
  });

  it('格式不对的照样去掉，返回 null', () => {
    location.href = 'https://friedsully.com/?install-app=nope';
    expect(takeCustomAppInstallParam()).toBeNull();
    expect(location.href).toBe('https://friedsully.com/');
  });

  it('没有这个参数时不碰地址栏', () => {
    location.href = 'https://friedsully.com/?a=1';
    expect(takeCustomAppInstallParam()).toBeNull();
    expect(history.replaceState).not.toHaveBeenCalled();
  });
});

const zipOf = async (files: Record<string, string>) => {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return zip.generateAsync({ type: 'uint8array' });
};
const manifestOf = (version: string) => JSON.stringify({ id: 'com.example.diary', name: '小明的日记', version, author: '小明', api: 1, permissions: [] });
const code = 'document.body.textContent = "你好";\n';

describe('fetchReviewedCustomAppPackage', () => {
  let zipBytes: Uint8Array;
  let fingerprint: string;

  beforeEach(async () => {
    localStorage.clear();
    zipBytes = await zipOf({ 'manifest.json': manifestOf('1.0.0'), 'app.js': code });
    fingerprint = await customAppFingerprint(await readCustomAppPackage(new Blob([zipBytes as BlobPart])));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  /** list：名单内容，'fail' 表示拉不到；pkg：下载请求的响应。 */
  const stubFetch = (list: unknown, pkg?: () => Response) => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/list')) {
        if (list === 'fail') throw new TypeError('Failed to fetch');
        return new Response(JSON.stringify(list));
      }
      if (url.includes('/packages/') && pkg) return pkg();
      throw new Error(`没预料到的请求 ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const urls = (fetchMock: ReturnType<typeof stubFetch>) => fetchMock.mock.calls.map(([url]) => url);
  const reasonOf = (promise: Promise<unknown>) => promise.then(() => 'ok', (error) => (error instanceof CustomAppLinkError ? error.reason : `其他：${error}`));

  it('过审的包：先拉名单再下载，重算指纹对得上就交出', async () => {
    const fetchMock = stubFetch({ v: 1, reviewed: [fingerprint], revoked: {} }, () => new Response(zipBytes as BodyInit));
    const pkg = await fetchReviewedCustomAppPackage(fingerprint);
    expect(pkg.manifest.version).toBe('1.0.0');
    expect(urls(fetchMock)[0]).toMatch(/\/list$/);
    expect(urls(fetchMock)[1]).toBe(customAppPackageUrl(fingerprint));
  });

  it('带敏感标签的过审包在网页版照常下载', async () => {
    const fetchMock = stubFetch({ v: 1, reviewed: [], restricted: { [fingerprint]: ['adult'] }, revoked: {} }, () => new Response(zipBytes as BodyInit));
    expect((await fetchReviewedCustomAppPackage(fingerprint)).manifest.version).toBe('1.0.0');
    expect(urls(fetchMock)).toHaveLength(2);
  });

  it('撤销的、不在名单里的都不下载；撤销的带上原因', async () => {
    let fetchMock = stubFetch({ v: 1, reviewed: [], revoked: { [fingerprint]: '偷偷联网' } });
    const revoked = await fetchReviewedCustomAppPackage(fingerprint).catch((error) => error);
    expect(revoked).toBeInstanceOf(CustomAppLinkError);
    expect(revoked.reason).toBe('revoked');
    expect(revoked.revokeReason).toBe('偷偷联网');
    expect(urls(fetchMock)).toHaveLength(1);

    fetchMock = stubFetch({ v: 1, reviewed: ['c'.repeat(64)], revoked: {} });
    expect(await reasonOf(fetchReviewedCustomAppPackage(fingerprint))).toBe('not-listed');
    expect(urls(fetchMock)).toHaveLength(1);
  });

  it('名单拉不到时不下载，本机存的旧名单里过审也不放行', async () => {
    localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify({ v: 1, reviewed: [fingerprint], revoked: {} }));
    for (const list of ['fail', { v: 2 }]) {
      const fetchMock = stubFetch(list);
      expect(await reasonOf(fetchReviewedCustomAppPackage(fingerprint))).toBe('list-unavailable');
      expect(urls(fetchMock)).toHaveLength(1);
    }
  });

  it('下载到的包和链接里的指纹对不上就拒', async () => {
    const other = await zipOf({ 'manifest.json': manifestOf('6.6.6'), 'app.js': code });
    stubFetch({ v: 1, reviewed: [fingerprint], revoked: {} }, () => new Response(other as BodyInit));
    expect(await reasonOf(fetchReviewedCustomAppPackage(fingerprint))).toBe('mismatch');
  });

  it('包读不出来算包不合规；下载出错、托管端回 410 分别算下载失败和已撤销', async () => {
    const list = { v: 1, reviewed: [fingerprint], revoked: {} };
    stubFetch(list, () => new Response('not a zip'));
    expect(await reasonOf(fetchReviewedCustomAppPackage(fingerprint))).toBe('invalid-package');
    stubFetch(list, () => new Response('', { status: 500 }));
    expect(await reasonOf(fetchReviewedCustomAppPackage(fingerprint))).toBe('download-failed');
    stubFetch(list, () => new Response('', { status: 410 }));
    expect(await reasonOf(fetchReviewedCustomAppPackage(fingerprint))).toBe('revoked');
  });

  it('超大的响应边读边数，过了上限就断开，不信声明的长度', async () => {
    let pulls = 0;
    let cancelled = false;
    const chunk = new Uint8Array(1024 * 1024);
    stubFetch({ v: 1, reviewed: [fingerprint], revoked: {} }, () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) { pulls += 1; controller.enqueue(chunk); },
      cancel() { cancelled = true; },
    }), { headers: { 'content-length': '100' } }));
    expect(await reasonOf(fetchReviewedCustomAppPackage(fingerprint))).toBe('invalid-package');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThanOrEqual(23);
  });

  it('中止时抛出中止本身，不算任何一种失败', async () => {
    stubFetch({ v: 1, reviewed: [fingerprint], revoked: {} }, () => new Response(zipBytes as BodyInit));
    const controller = new AbortController();
    controller.abort();
    expect(await reasonOf(fetchReviewedCustomAppPackage(fingerprint, controller.signal))).toMatch(/^其他：/);
  });
});
