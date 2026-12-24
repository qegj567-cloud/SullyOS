// 审核名单在本机这一侧：拉取、存一份、记下用户确认过的撤销。设计见 docs/custom-apps.md「审核」。
//
// 名单整份拉回本机比对，请求不带任何参数和标识：逐个把指纹发给服务器，服务器就会知道某个 IP 几点开了哪个 App。
// 两个键都是设备状态：sullyos_notice_ 前缀让各用户空间共用、不随迁入独立用户带走，
// 备份由 userSpaceBackup.ts 的 privateLocalExcluded 排除（名单下次拉取就有；确认过的撤销恢复后再弹一次可以接受）。
import { packageHas } from '../iosPackage';
import { CUSTOM_APP_REVIEW_URL, FINGERPRINT_PATTERN, parseCustomAppReviewList, type CustomAppReviewList } from './review';

export const CUSTOM_APP_REVIEW_LIST_KEY = 'sullyos_notice_custom_app_review_list_v1';
export const CUSTOM_APP_REVOKE_ACK_KEY = 'sullyos_notice_custom_app_revoke_ack_v1';

/** 打开 App 时最多等名单这么久，超时用本机存的那份：拉名单不能把打开拖成白屏。 */
export const REVIEW_LIST_LAUNCH_WAIT_MS = 2500;

/** 本机存的那份；没有或读不出来时是 null。存进去之前校验过，读出来照样当不可信输入再过一遍。 */
export function readStoredCustomAppReviewList(): CustomAppReviewList | null {
  try {
    return parseCustomAppReviewList(JSON.parse(localStorage.getItem(CUSTOM_APP_REVIEW_LIST_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

let inflight: Promise<CustomAppReviewList | null> | null = null;

/**
 * 拉一次名单，成功就存进本机。失败、格式不对返回 null，本机那份不动（沿用上次的，撤销等下次拉到再生效）。
 * 同时只发一个请求，几处同时要的共用这一个。App Store 构建不带自定义 App，不发请求。
 */
export function fetchCustomAppReviewList(): Promise<CustomAppReviewList | null> {
  if (!packageHas('customApps')) return Promise.resolve(null);
  inflight ??= (async () => {
    try {
      const response = await fetch(`${CUSTOM_APP_REVIEW_URL}/list`, {
        // 走缓存但每次找服务器确认有没有变：撤销要尽快生效，名单没变时又不必整份重下
        cache: 'no-cache',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        // 拉不到就用本机那份，不进全局的报错提示
        __sullyHandlesFailure: true,
      } as RequestInit);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const list = parseCustomAppReviewList(await response.json());
      if (!list) console.warn('[customApps] 审核名单格式不对，沿用本机那份');
      else {
        try { localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify(list)); } catch { /* 存不下只是下次没有备用的那份 */ }
      }
      return list;
    } catch (error) {
      console.warn('[customApps] 审核名单拉取失败，沿用本机那份', error);
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export type CustomAppReviewListFreshness = 'fresh' | 'stored' | 'none';

/**
 * 打开 App 时用的名单：限时内拉到的用新的，否则用本机存的，本机也没有就是 null（当作没有任何过审的包）。
 * 超时后请求照常跑完，拉到的照样存进本机（下一次打开就用上），不影响这一次。
 */
export async function loadCustomAppReviewListForLaunch(waitMs = REVIEW_LIST_LAUNCH_WAIT_MS): Promise<{ list: CustomAppReviewList | null; freshness: CustomAppReviewListFreshness }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), waitMs); });
  const fresh = await Promise.race([fetchCustomAppReviewList(), timeout]);
  clearTimeout(timer);
  if (fresh) return { list: fresh, freshness: 'fresh' };
  const stored = readStoredCustomAppReviewList();
  return stored ? { list: stored, freshness: 'stored' } : { list: null, freshness: 'none' };
}

function readAcks(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CUSTOM_APP_REVOKE_ACK_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && FINGERPRINT_PATTERN.test(item)) : [];
  } catch {
    return [];
  }
}

/**
 * 用户在撤销提示上点过「继续作为未审 App 使用」的指纹，以后打开不再弹。
 * iOS 包只运行过审的 App（docs/ios-package.md），没有「继续使用」这一选项，在网页版确认过的也不算数。
 */
export const isCustomAppRevokeAcknowledged = (fingerprint: string): boolean =>
  packageHas('unreviewedCustomApps') && readAcks().includes(fingerprint);

export function acknowledgeCustomAppRevoke(fingerprint: string): void {
  const acks = readAcks();
  if (acks.includes(fingerprint)) return;
  // 写不进去就是下次再弹一次
  try { localStorage.setItem(CUSTOM_APP_REVOKE_ACK_KEY, JSON.stringify([...acks, fingerprint])); } catch { /* 同上 */ }
}
