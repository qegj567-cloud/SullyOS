// 导出的包重新导入必须算回同一个指纹：过审的 App 导出再传给别人，对方导入仍然是过审的。
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { PACKAGE_MANIFEST_MAX_BYTES } from './limits';
import { buildCustomAppPackageExport, packCustomApp } from './packageExport';
import { readCustomAppPackage } from './package';
import { customAppFingerprint } from './review';
import { installedCustomAppFingerprint } from './installed';
import type { InstalledCustomApp } from './types';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const GIF_BYTES = new TextEncoder().encode('GIF89a\x01\x00\x01\x00');

/** 按导入文件的路子装进来：读 zip、记下来，就是已装 App 里的那三样。 */
const imported = async (files: Record<string, string | Uint8Array>): Promise<InstalledCustomApp> => {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  const pkg = await readCustomAppPackage(new Blob([await zip.generateAsync({ type: 'uint8array' }) as BlobPart]));
  return { id: pkg.manifest.id, ...pkg, source: 'reviewed', installedAt: 1, updatedAt: 1, disabled: false };
};

const manifest = JSON.stringify({
  id: 'com.example.diary',
  version: '1.0.0',
  name: '小明的日记',
  author: '小明',
  api: 1,
  permissions: ['model'],
  modelPurposes: [{ id: 'summary', label: '总结', trigger: 'user' }],
  description: '记点东西',
});
// 开头带 BOM：读包时会去掉，导出的是去掉之后的原文
const code = '\uFEFFsully.storage.get("k");\n// 中文注释 \u{1F600}\n';

const roundTrip = async (app: InstalledCustomApp) => {
  const { blob, fileName } = await buildCustomAppPackageExport(app);
  return { fileName, zip: await JSZip.loadAsync(await blob.arrayBuffer()), pkg: await readCustomAppPackage(blob) };
};

describe('buildCustomAppPackageExport', () => {
  it('带图标：导出再导入算回同一个指纹，图标照原格式放回去', async () => {
    const app = await imported({ 'manifest.json': manifest, 'app.js': code, 'icon.png': PNG_BYTES });
    const { fileName, zip, pkg } = await roundTrip(app);
    expect(fileName).toBe('com.example.diary.zip');
    expect(Object.keys(zip.files).sort()).toEqual(['app.js', 'icon.png', 'manifest.json']);
    expect(await customAppFingerprint(pkg)).toBe(await installedCustomAppFingerprint(app));
    // manifest 缩进好读
    expect(await zip.file('manifest.json')!.async('string')).toContain('\n  "id": "com.example.diary"');
  });

  it('不带图标：包里也不放图标，指纹不变', async () => {
    const app = await imported({ 'manifest.json': manifest, 'app.js': code });
    const { zip, pkg } = await roundTrip(app);
    expect(Object.keys(zip.files).sort()).toEqual(['app.js', 'manifest.json']);
    expect(await customAppFingerprint(pkg)).toBe(await installedCustomAppFingerprint(app));
  });

  it('用户换过图标：放的是包里原来那张，指纹不变；原来没图标的换过也不放', async () => {
    const withIcon = await imported({ 'manifest.json': manifest, 'app.js': code, 'icon.gif': GIF_BYTES });
    const customized = { ...withIcon, icon: 'data:image/png;base64,iVBORw0KGgo=', packageIcon: withIcon.icon };
    const first = await roundTrip(customized);
    expect(Object.keys(first.zip.files).sort()).toEqual(['app.js', 'icon.gif', 'manifest.json']);
    expect(first.pkg.icon).toBe(withIcon.icon);
    expect(await customAppFingerprint(first.pkg)).toBe(await installedCustomAppFingerprint(customized));

    const noIcon = await imported({ 'manifest.json': manifest, 'app.js': code });
    const customizedNoIcon = { ...noIcon, icon: 'data:image/png;base64,iVBORw0KGgo=', packageIcon: '' };
    const second = await roundTrip(customizedNoIcon);
    expect(Object.keys(second.zip.files).sort()).toEqual(['app.js', 'manifest.json']);
    expect(await customAppFingerprint(second.pkg)).toBe(await installedCustomAppFingerprint(customizedNoIcon));
  });
});

describe('packCustomApp', () => {
  const sha256 = async (bytes: Uint8Array<ArrayBuffer>) => Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');

  it('同样的内容打出同样的字节：和原包怎么压、什么时候打、文件先后都无关', async () => {
    const files = { 'manifest.json': manifest, 'app.js': code, 'icon.png': PNG_BYTES };
    const app = await imported(files);
    const packed = await packCustomApp(app);
    // 样本的哈希变了，说明打法变了：审核后端里正在排队的送审会核对不上，部署前先审完，或请作者重新送审
    expect(await sha256(packed)).toBe('c706f0e36d4e90adec6893e0a5794063dcd6021ef11b354a24c456950add48e1');

    const other = new JSZip();
    other.file('多余的说明.txt', '不进规范包');
    for (const [name, content] of Object.entries(files).reverse()) other.file(name, content, { date: new Date(Date.UTC(2001, 1, 3)) });
    const repacked = await readCustomAppPackage(new Blob([await other.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 1 } }) as BlobPart]));
    expect(await packCustomApp(repacked)).toEqual(packed);
    expect(await packCustomApp(await readCustomAppPackage(new Blob([packed])))).toEqual(packed);
  });

  it.each([
    // JSZip 按 16 KB 一段编码字符串，emoji 的两半正好分在两段里
    ['emoji 跨在 16 KB 的分段处', `//${'a'.repeat(16 * 1024 - 3)}\u{1F600}\n`],
    ['原文以两个 BOM 开头', '\uFEFF\uFEFFsully.storage.get("k");\n'],
  ])('%s：再读回来原文和指纹都不变', async (_name, source) => {
    const app = await imported({ 'manifest.json': manifest, 'app.js': new Uint8Array(new TextEncoder().encode(source)) });
    expect(app.code).toBe(source.replace('\uFEFF', ''));
    const pkg = await readCustomAppPackage(new Blob([await packCustomApp(app)]));
    expect(pkg.code).toBe(app.code);
    expect(await customAppFingerprint(pkg)).toBe(await customAppFingerprint(app));
  });

  it('manifest 缩进后超过读包的上限时不缩进，打出来的包仍装得回去', async () => {
    const body = { list: Array.from({ length: 1500 }, () => [1]) };
    const requests = Array.from({ length: 10 }, (_, i) => ({ id: `r${i}`, label: '提交', method: 'POST', url: 'https://api.example.com/v1', body }));
    const app = await imported({ 'manifest.json': JSON.stringify({ ...JSON.parse(manifest), api: 3, permissions: ['network'], modelPurposes: undefined, requests }), 'app.js': code });
    expect(new TextEncoder().encode(JSON.stringify(app.manifest, null, 2)).length).toBeGreaterThan(PACKAGE_MANIFEST_MAX_BYTES);
    const pkg = await readCustomAppPackage(new Blob([await packCustomApp(app)]));
    expect(await customAppFingerprint(pkg)).toBe(await customAppFingerprint(app));
  });
});
