// 把读包得到的三样重新打成 App 包（zip）。包的格式见 docs/custom-apps.md「App 包」。
// 两处用同一份打法：应用里导出、送审已装的 App；审核 Worker 收到送审后打出规范包，审核人看的和用户装的都是它（见「审核后端」）。
// 打出来的包重新导入要算回同一个指纹（过审的 App 导出再传，对方装上照样是过审的），所以只放指纹覆盖的三样，
// 并且每样都还原成读包之后的原样：校验过的 manifest、app.js 原文、包里的图标。
import type { CustomAppPackage, InstalledCustomApp } from './types';
import { PACKAGE_MANIFEST_MAX_BYTES } from './limits';
import { packageIconFileName } from './package';

export interface CustomAppPackageExport {
  fileName: string;
  blob: Blob;
}

/**
 * 包里每个文件的时间都写成它：同样的内容打出来的字节要完全相同，审核 Worker 按哈希核对审的和发布的是不是同一份。
 * 改这个值、压缩方式或文件的先后，都会让正在排队的送审核对不上、需要重新送审；packageExport.test.ts 钉着一份样本的哈希。
 */
const ENTRY_DATE = new Date(Date.UTC(2026, 0, 1));

/** 读包时图标存成 `data:<格式>;base64,<字节>`；这里反过来还原成文件名和字节。认不出的格式返回 null，不放图标。 */
function iconFile(dataUrl: string): { name: string; bytes: Uint8Array } | null {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl);
  const name = match && packageIconFileName(match[1]);
  if (!match || !name) return null;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { name, bytes };
}

/** manifest 缩进好读；缩进后超过读包的上限时不缩进，否则打出来的包装不回去。 */
function manifestBytes(manifest: CustomAppPackage['manifest']): Uint8Array {
  const encode = (indent?: number) => new TextEncoder().encode(`${JSON.stringify(manifest, null, indent)}\n`);
  const readable = encode(2);
  return readable.length <= PACKAGE_MANIFEST_MAX_BYTES ? readable : encode();
}

/** 打成 zip。同样的内容得到同样的字节。 */
export async function packCustomApp(pkg: CustomAppPackage): Promise<Uint8Array<ArrayBuffer>> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  // 文字先自己编码成字节：JSZip 按 16 KB 一段编码字符串，正好跨在两段之间的 emoji 会写坏
  const add = (name: string, bytes: Uint8Array) => zip.file(name, bytes, { date: ENTRY_DATE });
  add('manifest.json', manifestBytes(pkg.manifest));
  // 读包会去掉开头的一个 BOM；原文自己还以 BOM 开头时补上一个，读回来才是原文
  add('app.js', new TextEncoder().encode(pkg.code.startsWith('\uFEFF') ? `\uFEFF${pkg.code}` : pkg.code));
  const icon = iconFile(pkg.icon);
  if (icon) add(icon.name, icon.bytes);
  return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) as Uint8Array<ArrayBuffer>;
}

export async function buildCustomAppPackageExport(app: Pick<InstalledCustomApp, 'manifest' | 'code' | 'icon' | 'packageIcon'>): Promise<CustomAppPackageExport> {
  // 用户换过图标的，放包里原来那张
  const bytes = await packCustomApp({ manifest: app.manifest, code: app.code, icon: app.packageIcon ?? app.icon });
  return {
    // 文件名用包的标识，不用名字：名字来自包、不可信，标识装进来时校验过，只有小写字母、数字、点和横线
    fileName: `${app.manifest.id}.zip`,
    blob: new Blob([bytes], { type: 'application/zip' }),
  };
}
