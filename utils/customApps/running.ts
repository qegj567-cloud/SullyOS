// 「某个自定义 App 正在前台运行」的本机标记。设计见 docs/custom-apps.md「生命周期和资源上限」。
//
// App 把内存撑爆会连整个页面一起崩，当场没法提示；所以启动前记一笔、正常退出时清掉，
// 下次启动应用时这笔还在，就说明上次是连页面一起崩的。
// 它记的是这台设备上次有没有正常退出：sullyos_notice_ 前缀让各用户空间共用、不随迁入独立用户带走，
// 多用户备份由 userSpaceBackup.ts 的 privateLocalExcluded 排除，单用户备份本来就只带白名单。

import { packageHas } from '../iosPackage';

export const CUSTOM_APP_RUNNING_KEY = 'sullyos_notice_custom_app_running_v1';

// 同站点的页面共用这笔标记（正式版和 canary 也同源）。运行期间再持有一把共享锁：页面崩溃或关闭时浏览器自动放锁，
// 启动时拿得到排斥锁才说明没有别的页面在跑，标记才算上次留下的。没有 navigator.locks 的环境只看标记。
const RUNNING_LOCK = 'sullyos_custom_app_running';
// shortcut: 多个页面同时跑 App 时共用一笔标记，先正常退出的会把它清掉，之后另一个崩了不会提示；要按页面分别记时再改成每页一个键
let releaseLock: (() => void) | null = null;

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
  if (releaseLock || typeof navigator === 'undefined' || !navigator.locks) return;
  // 锁批下来之前就清掉的话，回调拿到的是已经兑现的 promise，锁随即放掉。
  const held = new Promise<void>((resolve) => { releaseLock = resolve; });
  navigator.locks.request(RUNNING_LOCK, { mode: 'shared' }, () => held).catch(() => {});
}

export function clearCustomAppRunning(): void {
  try {
    localStorage.removeItem(CUSTOM_APP_RUNNING_KEY);
  } catch { /* 同上 */ }
  releaseLock?.();
  releaseLock = null;
}

/**
 * 读出并清掉上次留下的标记。内容不是合法的 { id, name } 时当作没有。
 * 标记在调用时当场读下；别的页面正有 App 在跑时返回 null，标记留给那个页面。
 * App Store 构建不带自定义 App，不提示。
 */
export async function takeCustomAppRunning(): Promise<RunningCustomApp | null> {
  if (!packageHas('customApps')) return null;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(CUSTOM_APP_RUNNING_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  if (typeof navigator !== 'undefined' && navigator.locks) {
    const othersRunning = await navigator.locks
      .request(RUNNING_LOCK, { ifAvailable: true }, (lock) => lock === null)
      .catch(() => false);
    if (othersRunning) return null;
  }
  try {
    // 等锁这一下里本页可能已经打开了 App、写了新标记，那一笔不能清
    if (localStorage.getItem(CUSTOM_APP_RUNNING_KEY) === raw) localStorage.removeItem(CUSTOM_APP_RUNNING_KEY);
  } catch { /* 清不掉只会下次再提示一遍 */ }
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { id, name } = value as Record<string, unknown>;
    return typeof id === 'string' && id && typeof name === 'string' ? { id, name } : null;
  } catch {
    return null;
  }
}
