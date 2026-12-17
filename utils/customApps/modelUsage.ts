// 每个自定义 App 今天调了多少次模型、单独召回了多少次记忆、自动写入了多少次的本机计数。规则见 docs/custom-apps.md「调模型」「召回记忆的次数」「写入」。
//
// 记在 localStorage：要跨启动保留（否则重开一次 App 就清零），又不值得为它每次调用重写一遍带着整份代码的那一行。
// 它是这台设备上今天花了多少的记录：sullyos_notice_ 前缀让各用户空间共用（同一个 App 在几个空间里合用一份，
// 只会更保守）、不随迁入独立用户带走，备份由 userSpaceBackup.ts 的 privateLocalExcluded 排除。
// 「今天」按用户这台设备的日期算，换了一天整份作废。
import type { CustomAppModelUsage } from './hostApi';

export const CUSTOM_APP_MODEL_USAGE_KEY = 'sullyos_notice_custom_app_model_usage_v1';

interface Counts { auto: number; user: number; recall?: number; autoWrite?: number }
interface Stored { day: string; apps: Record<string, Counts> }

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
};
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);

/** 读出今天的计数；不是今天的、读不出来的、形状不对的都当作全新的一天。 */
function read(): Stored {
  const fresh: Stored = { day: today(), apps: {} };
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CUSTOM_APP_MODEL_USAGE_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return fresh;
    const { day, apps } = value as Record<string, unknown>;
    if (day !== fresh.day || typeof apps !== 'object' || apps === null) return fresh;
    for (const [id, counts] of Object.entries(apps as Record<string, unknown>)) {
      const { auto, user, recall, autoWrite } = (typeof counts === 'object' && counts !== null ? counts : {}) as Record<string, unknown>;
      fresh.apps[id] = {
        auto: count(auto),
        user: count(user),
        ...(count(recall) ? { recall: count(recall) } : {}),
        ...(count(autoWrite) ? { autoWrite: count(autoWrite) } : {}),
      };
    }
  } catch { /* 当作全新的一天 */ }
  return fresh;
}

export function getCustomAppModelUsage(appId: string): Counts {
  const apps = read().apps;
  return Object.prototype.hasOwnProperty.call(apps, appId) ? apps[appId] : { auto: 0, user: 0 };
}

export const customAppModelUsage = (appId: string): CustomAppModelUsage => ({
  get: () => getCustomAppModelUsage(appId),
  add(kind) {
    const stored = read();
    const counts = getCustomAppModelUsage(appId);
    // 用 defineProperty 写，App 的标识叫 __proto__ 也只是一个普通的键
    Object.defineProperty(stored.apps, appId, { value: { ...counts, [kind]: (counts[kind] ?? 0) + 1 }, enumerable: true, configurable: true, writable: true });
    try {
      localStorage.setItem(CUSTOM_APP_MODEL_USAGE_KEY, JSON.stringify(stored));
    } catch {
      // 写不进去就少记一次；同一时间只有一个请求、用户触发另有频率上限，不会因此失控。
    }
  },
});
