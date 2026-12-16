// 把已装的 App 重新打成 App 包（zip），用来传给别人。包的格式见 docs/custom-apps.md「App 包」。
// 打出来的包重新导入要算回同一个指纹（过审的 App 导出再传，对方装上照样是过审的），所以只放指纹覆盖的三样，
// 并且每样都还原成读包之后的原样：校验过的 manifest、app.js 原文、包里原来的图标（用户换过的不算）。
import type { InstalledCustomApp } from './types';
import { packageIconFileName } from './package';

export interface CustomAppPackageExport {
  fileName: string;
  blob: Blob;
}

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

export async function buildCustomAppPackageExport(app: Pick<InstalledCustomApp, 'manifest' | 'code' | 'icon' | 'packageIcon'>): Promise<CustomAppPackageExport> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file('manifest.json', `${JSON.stringify(app.manifest, null, 2)}\n`);
  zip.file('app.js', app.code);
  const icon = iconFile(app.packageIcon ?? app.icon);
  if (icon) zip.file(icon.name, icon.bytes);
  return {
    // 文件名用包的标识，不用名字：名字来自包、不可信，标识装进来时校验过，只有小写字母、数字、点和横线
    fileName: `${app.manifest.id}.zip`,
    blob: await zip.generateAsync({ type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE' }),
  };
}
