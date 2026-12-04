// 「某个自定义 App 正在前台运行」的本机标记。设计见 docs/custom-apps.md「生命周期和资源上限」。
//
// App 把内存撑爆会连整个页面一起崩，当场没法提示；所以启动前记一笔、正常退出时清掉，
// 下次启动应用时这笔还在，就说明上次是连页面一起崩的。
// 它记的是这台设备上次有没有正常退出：sullyos_notice_ 前缀让各用户空间共用、不随迁入独立用户带走，
// 多用户备份由 userSpaceBackup.ts 的 privateLocalExcluded 排除，单用户备份本来就只带白名单。

export const CUSTOM_APP_RUNNING_KEY = 'sullyos_notice_custom_app_running_v1';

export interface RunningCustomApp {
  id: string;
  name: string;
}

export function markCustomAppRunning(app: RunningCustomApp): void {
  try {
    localStorage.setItem(CUSTOM_APP_RUNNING_KEY, JSON.stringify({ id: app.id, name: app.name }));
  } catch {
    // 写不进去只是少一次崩溃提示，App 照常运行。
  }
}

export function clearCustomAppRunning(): void {
  try {
    localStorage.removeItem(CUSTOM_APP_RUNNING_KEY);
  } catch { /* 同上 */ }
}

/** 读出并清掉上次留下的标记。内容不是合法的 { id, name } 时当作没有。 */
export function takeCustomAppRunning(): RunningCustomApp | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(CUSTOM_APP_RUNNING_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  clearCustomAppRunning();
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { id, name } = value as Record<string, unknown>;
    return typeof id === 'string' && id && typeof name === 'string' ? { id, name } : null;
  } catch {
    return null;
  }
}
