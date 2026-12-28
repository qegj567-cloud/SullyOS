// 应用市场里用户屏蔽了哪些 App。设计见 docs/custom-apps.md「应用市场」。
// 只记 App 标识：新版本、改名后仍然屏蔽。它是用户的偏好，按用户空间各存一份，随备份走，不登记进 privateLocalExcluded。
export const CUSTOM_APP_MARKET_BLOCKED_KEY = 'custom_app_market_blocked_v1';

/** 屏蔽的 App 标识，后屏蔽的在前。没有或读不出来时是空的。 */
export function readBlockedMarketApps(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(CUSTOM_APP_MARKET_BLOCKED_KEY) ?? '[]');
    return Array.isArray(raw) ? [...new Set(raw.filter((id): id is string => typeof id === 'string'))] : [];
  } catch (error) {
    console.warn('[customApps] 读取应用市场的屏蔽列表失败', error);
    return [];
  }
}

/** 屏蔽或取消屏蔽，返回改好的列表。存不下时抛错，由调用方提示。 */
export function setMarketAppBlocked(appId: string, blocked: boolean): string[] {
  const rest = readBlockedMarketApps().filter((id) => id !== appId);
  const next = blocked ? [appId, ...rest] : rest;
  localStorage.setItem(CUSTOM_APP_MARKET_BLOCKED_KEY, JSON.stringify(next));
  return next;
}
