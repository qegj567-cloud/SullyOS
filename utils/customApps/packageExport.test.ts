// 导出的包重新导入必须算回同一个指纹：过审的 App 导出再传给别人，对方导入仍然是过审的。
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildCustomAppPackageExport } from './packageExport';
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
