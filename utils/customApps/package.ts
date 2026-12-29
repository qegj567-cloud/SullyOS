// 读取并校验用户导入的 App 包（zip）。包的格式见 docs/custom-apps.md「App 包」。
import { parse } from 'acorn';
import type { JSZipObject } from 'jszip';
import { PACKAGE_CODE_MAX_BYTES, PACKAGE_ICON_MAX_BYTES, PACKAGE_MANIFEST_MAX_BYTES, PACKAGE_MAX_BYTES } from './limits';
import { validateManifest } from './manifest';
import type { CustomAppPackage } from './types';

const MAX_ENTRIES = 32;

/** 图标按这个顺序取第一个存在的；文件头必须对得上扩展名声明的位图格式。 */
const ICON_FORMATS: { name: string; mime: string; matches: (head: Uint8Array) => boolean }[] = (() => {
  const startsWith = (head: Uint8Array, bytes: number[], offset = 0) => bytes.every((byte, i) => head[offset + i] === byte);
  const ascii = (text: string) => [...text].map(char => char.charCodeAt(0));
  const png = (head: Uint8Array) => startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const jpeg = (head: Uint8Array) => startsWith(head, [0xff, 0xd8, 0xff]);
  const webp = (head: Uint8Array) => startsWith(head, ascii('RIFF')) && startsWith(head, ascii('WEBP'), 8);
  const gif = (head: Uint8Array) => startsWith(head, ascii('GIF87a')) || startsWith(head, ascii('GIF89a'));
  return [
    { name: 'icon.png', mime: 'image/png', matches: png },
    { name: 'icon.jpg', mime: 'image/jpeg', matches: jpeg },
    { name: 'icon.jpeg', mime: 'image/jpeg', matches: jpeg },
    { name: 'icon.webp', mime: 'image/webp', matches: webp },
    { name: 'icon.gif', mime: 'image/gif', matches: gif },
  ];
})();

/** 包里认得的图标文件名，按取用顺序；开发文档的打包说明照这份写。 */
export const PACKAGE_ICON_NAMES = ICON_FORMATS.map(format => format.name);

/** 按文件头认出图片格式（png、jpeg、webp、gif 之一），认不出返回 undefined。审核 Worker 校验截图也用这一份。 */
export const sniffImageMime = (head: Uint8Array): string | undefined => ICON_FORMATS.find(format => format.matches(head))?.mime;

/** 某种图片格式在包里用的文件名（同一格式有两个名字时取先认的那个）；包里不认的格式返回 undefined。 */
export const packageIconFileName = (mime: string): string | undefined => ICON_FORMATS.find(format => format.mime === mime)?.name;

/**
 * 边解压边累计实际读出的字节数，超过上限立刻中止。
 * zip 里声明的解压大小可以造假，所以不能信它，也不能先整个解出来再量。
 */
function readEntryCapped(entry: JSZipObject, maxBytes: number, tooLargeMessage: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    // JSZip 运行时有这个流式接口，但类型声明里没有。
    interface ByteStream { on(event: 'data', callback: (chunk: Uint8Array) => void): ByteStream; on(event: 'error', callback: (error: Error) => void): ByteStream; on(event: 'end', callback: () => void): ByteStream; pause(): void; resume(): void }
    const stream = (entry as unknown as { internalStream(type: 'uint8array'): ByteStream }).internalStream('uint8array');
    const chunks: Uint8Array[] = [];
    let total = 0;
    stream.on('data', chunk => {
      total += chunk.byteLength;
      if (total > maxBytes) { stream.pause(); reject(new Error(tooLargeMessage)); }
      else chunks.push(chunk);
    }).on('error', () => reject(new Error(`${entry.name} 解压失败，包可能已经损坏`))).on('end', () => {
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      resolve(bytes);
    }).resume();
  });
}

function decodeUtf8(bytes: Uint8Array, notTextMessage: string): string {
  try {
    // 默认会去掉开头的 BOM。
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(notTextMessage);
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // 分段拼，避免一次给 fromCharCode 传太多参数撑爆调用栈。
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * 按沙盒真实运行形态核对 app.js 的 JavaScript 语法。
 * 审核后端跑在 Cloudflare Worker 上，平台禁止 new Function / eval 动态编译字符串；
 * 而且沙盒里以 `${runtimeSource}\n;${app.code}` 作为普通 Worker 脚本运行（非 ES Module、非函数体），
 * 用 acorn 按 script 模式且关闭首行 #! 解析，才能和真实运行环境的语法边界一致。
 */
function checkCustomAppSyntax(code: string): string | null {
  // 三个反引号在 JS 语法上会被当成空模板字面量的标签模板调用，解析能过但运行时必报 TypeError，提前单拦。
  const fenceMatch = /^\s*```/.exec(code);
  if (fenceMatch) {
    const line = code.slice(0, fenceMatch.index + fenceMatch[0].length - 3).split('\n').length;
    return `app.js 第 ${line} 行有语法错误：混入了 Markdown 代码块标记（\`\`\`），请只保留纯 JavaScript 代码`;
  }
  try {
    parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: false });
    return null;
  } catch (error) {
    if (!(error instanceof SyntaxError)) return 'app.js 嵌套过深，无法解析';
    const { loc, pos, message } = error as SyntaxError & { loc?: { line: number; column: number }; pos?: number };
    const line = loc?.line ?? 1;
    const column = (loc?.column ?? 0) + 1;
    if (message.includes("'import' and 'export'")) {
      return `app.js 第 ${line} 行有语法错误：不支持 import / export 模块语法，请写成普通脚本`;
    }
    if (message.includes("'return' outside of function")) {
      return `app.js 第 ${line} 行有语法错误：return 不能写在函数外`;
    }
    if (typeof pos === 'number' && /\bawait[ \t]+$/.test(code.slice(0, pos))) {
      return `app.js 第 ${line} 行有语法错误：await 仅可用于 async 函数内`;
    }
    if (typeof pos === 'number' && pos >= code.trimEnd().length) {
      return `app.js 在第 ${line} 行末尾意外结束，代码可能没有写完`;
    }
    return `app.js 第 ${line} 行第 ${column} 列有语法错误`;
  }
}

/** app.js 原文的检查，zip 导入和协同工作做的 App 共用；合格时返回 null，否则返回给用户看的报错。 */
export function validateCustomAppCode(code: string): string | null {
  if (!code.trim()) return 'app.js 内容为空';
  if (new TextEncoder().encode(code).byteLength > PACKAGE_CODE_MAX_BYTES) return `app.js 最多 ${PACKAGE_CODE_MAX_BYTES / 1024 / 1024} MB`;
  return checkCustomAppSyntax(code);
}

/** 读取 App 包；不合规时抛出给用户看的中文错误。 */
export const readCustomAppPackage = async (file: Blob): Promise<CustomAppPackage> => (await openCustomAppPackage(file)).pkg;

/**
 * 读包，另外给出 app.js 的条目和解压后的字节：审核 Worker 打规范包时沿用这个条目里压好的数据。
 * readEntry 是怎么解压一个条目，审核 Worker 换成平台自带的解压。
 */
export async function openCustomAppPackage(file: Blob, readEntry = readEntryCapped): Promise<{ pkg: CustomAppPackage; codeEntry: JSZipObject; codeBytes: Uint8Array }> {
  if (file.size > PACKAGE_MAX_BYTES) throw new Error('App 包最多 20 MB');
  const signature = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (signature[0] !== 0x50 || signature[1] !== 0x4b) throw new Error('该文件不是 App 包，App 包应为 zip 文件');

  const { default: JSZip } = await import('jszip');
  let zip: InstanceType<typeof JSZip>;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new Error('无法打开 App 包，文件可能已损坏');
  }
  if (Object.keys(zip.files).length > MAX_ENTRIES) throw new Error(`App 包内的文件过多，最多 ${MAX_ENTRIES} 个`);

  // zip.file() 只返回文件、不返回目录，且这里只按根目录下的确切名字查。
  const manifestEntry = zip.file('manifest.json');
  if (!manifestEntry) throw new Error('App 包里缺少 manifest.json');
  const codeEntry = zip.file('app.js');
  if (!codeEntry) throw new Error('App 包里缺少 app.js');

  const manifestText = decodeUtf8(
    await readEntry(manifestEntry, PACKAGE_MANIFEST_MAX_BYTES, `manifest.json 最多 ${PACKAGE_MANIFEST_MAX_BYTES / 1024} KB`),
    'manifest.json 不是 UTF-8 文本',
  );
  let rawManifest: unknown;
  try { rawManifest = JSON.parse(manifestText); } catch { throw new Error('manifest.json 不是合法的 JSON'); }
  const validation = validateManifest(rawManifest);
  if (!validation.ok) throw new Error(validation.error);

  const codeBytes = await readEntry(codeEntry, PACKAGE_CODE_MAX_BYTES, `app.js 解压后超过 ${PACKAGE_CODE_MAX_BYTES / 1024 / 1024} MB`);
  const code = decodeUtf8(codeBytes, 'app.js 不是 UTF-8 文本');
  const codeError = validateCustomAppCode(code);
  if (codeError) throw new Error(codeError);

  let icon = '';
  for (const format of ICON_FORMATS) {
    const iconEntry = zip.file(format.name);
    if (!iconEntry) continue;
    const bytes = await readEntry(iconEntry, PACKAGE_ICON_MAX_BYTES, `图标最多 ${PACKAGE_ICON_MAX_BYTES / 1024 / 1024} MB`);
    if (!format.matches(bytes)) throw new Error(`${format.name} 的内容不是 ${format.mime.slice('image/'.length).toUpperCase()} 图片`);
    icon = `data:${format.mime};base64,${toBase64(bytes)}`;
    break;
  }

  return { pkg: { manifest: validation.manifest, code, icon }, codeEntry, codeBytes };
}
