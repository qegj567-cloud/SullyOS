/**
 * 用户手动部署自己的 Worker 时用到的小工具：复制站点发布的 bundle。
 * 主动消息 2.0 的设置面板在用。
 */

/**
 * 复制站点随 build 发布的某个 worker bundle 到剪贴板（Dashboard 粘贴部署用）。
 *
 * 抛出原始错误让调用方决定怎么显示 (toast / inline status / 不显示)。
 */
export async function copyWorkerBundleToClipboard(bundleName: string): Promise<void> {
  const base = import.meta.env.BASE_URL || '/';
  const res = await fetch(`${base}${bundleName}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  await navigator.clipboard.writeText(text);
}
