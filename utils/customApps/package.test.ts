import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { PACKAGE_CODE_MAX_BYTES, PACKAGE_MAX_BYTES } from './limits';
import { readCustomAppPackage } from './package';

const manifest = {
  id: 'com.example.diary',
  name: '小明的日记',
  version: '1.0.0',
  author: '小明',
  description: '',
  api: 1,
  permissions: [],
  requiredPermissions: [],
  modelPurposes: [],
};
const code = 'document.body.textContent = "你好";\n';
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const GIF_BYTES = new TextEncoder().encode('GIF89a\x01\x00\x01\x00');

type ZipContent = string | Uint8Array;

async function makeZip(files: Record<string, ZipContent>): Promise<Blob> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return new Blob([await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })]);
}

const validFiles = (): Record<string, ZipContent> => ({ 'manifest.json': JSON.stringify(manifest), 'app.js': code });

describe('readCustomAppPackage', () => {
  it('合规的包，不带图标', async () => {
    const pack = await readCustomAppPackage(await makeZip({ ...validFiles(), 'README.md': '说明', 'assets/icon.png': PNG_BYTES }));
    expect(pack).toEqual({ manifest, code, icon: '' });
  });

  it('合规的包，带图标，按名单顺序取第一个', async () => {
    const pack = await readCustomAppPackage(await makeZip({ ...validFiles(), 'icon.gif': GIF_BYTES, 'icon.png': PNG_BYTES }));
    expect(pack.icon).toBe(`data:image/png;base64,${Buffer.from(PNG_BYTES).toString('base64')}`);
  });

  it('manifest 里的未知字段被丢掉', async () => {
    const pack = await readCustomAppPackage(await makeZip({ ...validFiles(), 'manifest.json': JSON.stringify({ ...manifest, homepage: 'x' }) }));
    expect(pack.manifest).toEqual(manifest);
  });

  it('超过 20 MB', async () => {
    const tooLarge = new Blob([new Uint8Array(PACKAGE_MAX_BYTES + 1)]);
    await expect(readCustomAppPackage(tooLarge)).rejects.toThrow('最多 20 MB');
  });

  it('不是 zip', async () => {
    await expect(readCustomAppPackage(new Blob(['{"id":"x"}']))).rejects.toThrow('zip');
  });

  it('文件头是 PK 但解不开', async () => {
    await expect(readCustomAppPackage(new Blob(['PK 其实不是压缩包']))).rejects.toThrow('无法打开');
  });

  it('缺 manifest.json', async () => {
    await expect(readCustomAppPackage(await makeZip({ 'app.js': code }))).rejects.toThrow('缺少 manifest.json');
  });

  it('manifest.json 放在子目录里不算', async () => {
    await expect(readCustomAppPackage(await makeZip({ 'app/manifest.json': JSON.stringify(manifest), 'app.js': code }))).rejects.toThrow('缺少 manifest.json');
  });

  it('缺 app.js', async () => {
    await expect(readCustomAppPackage(await makeZip({ 'manifest.json': JSON.stringify(manifest) }))).rejects.toThrow('缺少 app.js');
  });

  it('manifest 不是合法 JSON', async () => {
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'manifest.json': '{ id: ' }))).rejects.toThrow('不是合法的 JSON');
  });

  it('manifest 不合规时报出校验的那句话', async () => {
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'manifest.json': JSON.stringify({ ...manifest, api: 99 }) }))).rejects.toThrow('需要更高版本');
  });

  it('app.js 是空的', async () => {
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': '  \n' }))).rejects.toThrow('app.js 内容为空');
  });

  it('app.js 不是 UTF-8', async () => {
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': new Uint8Array([0x61, 0xff, 0xfe]) }))).rejects.toThrow('不是 UTF-8');
  });

  it('app.js 末尾截断或混入非代码文字时报出具体行号', async () => {
    const truncated = 'const a = 1;\nfunction run() {\n  console.log(a);';
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': truncated }))).rejects.toThrow(/app\.js.*第 3 行.*没有写完/);

    const withChatTail = 'const a = 1;\n[1, 2].forEach(n => {\n  console.log(n);\n});\n好的，我已经帮你修改完了！';
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': withChatTail }))).rejects.toThrow(/app\.js 第 5 行.*语法错误/);
  });

  it('app.js 外层裹着 Markdown 代码块围栏时拦下', async () => {
    // 三个反引号在 JS 语法上会被解析成空模板字面量的标签模板调用，运行时必炸，必须在验包时直接拦住。
    const fenced = '```javascript\ndocument.body.textContent = "你好";\n```';
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': fenced }))).rejects.toThrow(/app\.js.*Markdown 代码块/);
  });

  it('app.js 用了经典 Worker 脚本不支持的语法时指明原因和行号', async () => {
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': 'import { x } from "./x.js";\nconsole.log(x);' }))).rejects.toThrow(/app\.js 第 1 行.*import \/ export/);
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': 'export const x = 1;' }))).rejects.toThrow(/app\.js 第 1 行.*import \/ export/);
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': 'const d = await sully.storage.get("k");' }))).rejects.toThrow(/app\.js 第 1 行.*await.*async/);
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': 'if (!self.sully) return;' }))).rejects.toThrow(/app\.js 第 1 行.*return/);
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': '#!/usr/bin/env node\nconsole.log(1);' }))).rejects.toThrow(/app\.js 第 1 行.*语法错误/);
  });

  it('现代普通脚本语法正常放行', async () => {
    const modern = '(async () => {\n  const x = globalThis?.sully ?? null;\n  if (!x) return;\n  await x.storage.get("k");\n})();\n';
    const pack = await readCustomAppPackage(await makeZip({ ...validFiles(), 'app.js': modern }));
    expect(pack.code).toBe(modern);
  });

  it('条目超过 32 个', async () => {
    const extra = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`extra/${i}.txt`, 'x']));
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), ...extra }))).rejects.toThrow('最多 32 个');
  });

  it('图标扩展名和内容对不上', async () => {
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'icon.png': GIF_BYTES }))).rejects.toThrow('不是 PNG 图片');
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    await expect(readCustomAppPackage(await makeZip({ ...validFiles(), 'icon.webp': svg }))).rejects.toThrow('不是 WEBP 图片');
  });

  it('高压缩比的 zip 炸弹按实际解压出的字节数拦下', async () => {
    const zipBytes = new Uint8Array(await (await makeZip({ ...validFiles(), 'app.js': new Uint8Array(PACKAGE_CODE_MAX_BYTES + 1) })).arrayBuffer());
    expect(zipBytes.byteLength).toBeLessThan(1024 * 1024);
    // 把 app.js 在本地文件头和中央目录里声明的解压大小都改成 100 字节，只信声明大小的实现会放行。
    const view = new DataView(zipBytes.buffer);
    for (let offset = 0; offset < zipBytes.byteLength - 4; offset++) {
      const signature = view.getUint32(offset, true);
      if (signature !== 0x04034b50 && signature !== 0x02014b50) continue;
      const isLocal = signature === 0x04034b50;
      const nameLength = view.getUint16(offset + (isLocal ? 26 : 28), true);
      const nameStart = offset + (isLocal ? 30 : 46);
      if (new TextDecoder().decode(zipBytes.subarray(nameStart, nameStart + nameLength)) !== 'app.js') continue;
      view.setUint32(offset + (isLocal ? 22 : 24), 100, true);
    }
    const loaded = await JSZip.loadAsync(zipBytes);
    expect((loaded.file('app.js') as unknown as { _data: { uncompressedSize: number } })._data.uncompressedSize).toBe(100);

    await expect(readCustomAppPackage(new Blob([zipBytes]))).rejects.toThrow('app.js 解压后超过 20 MB');
  });
});
