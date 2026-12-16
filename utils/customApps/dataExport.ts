// 把一个 App 自己存的数据（custom_app_data 里它名下的键值）导成一个 JSON 文件。撤销审核的提示上「导出数据并停用」用它。
// 只有 App 自己的数据，不含包和授权：用户要的是 App 里攒下的东西，包本身是别人给的。
import { DB } from '../db';
import type { InstalledCustomApp } from './types';

export interface CustomAppDataExport {
  /** 文件名里不放 App 的名字：名字来自包，不可信，拼进文件名还得处理各种非法字符。 */
  fileName: string;
  blob: Blob;
}

export async function buildCustomAppDataExport(app: Pick<InstalledCustomApp, 'id' | 'manifest'>, now = Date.now()): Promise<CustomAppDataExport> {
  const data: Record<string, unknown> = {};
  for (const key of await DB.listCustomAppDataKeys(app.id)) {
    const record = await DB.getCustomAppData(app.id, key);
    if (!record) continue;
    // 存的是 JSON 文本，解开放进去导出的文件才好读；解不开（不该出现）就原样放文本
    try { data[key] = JSON.parse(record.value); } catch { data[key] = record.value; }
  }
  const payload = { app: { id: app.id, name: app.manifest.name, version: app.manifest.version }, exportedAt: new Date(now).toISOString(), data };
  const date = new Date(now);
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return {
    fileName: `SullyOS-App数据-${stamp}.json`,
    blob: new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }),
  };
}
