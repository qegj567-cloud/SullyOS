// 拿审核名单核对已装的 App：打开应用管理、进安装页、打开 App 时各拉一次。设计见 docs/custom-apps.md「审核」。
import { applyCustomAppReview, loadInstalledCustomApps, reviewSourceOf, type CustomAppReviewResult } from './installed';
import { fetchCustomAppReviewList, isCustomAppRevokeAcknowledged, loadCustomAppReviewListForLaunch } from './reviewList';
import type { CustomAppReviewList } from './review';
import { packageHas } from '../iosPackage';
import type { InstalledCustomApp } from './types';
import { trackCustomAppReviewListLoaded, trackCustomAppReviewSourceChanged } from '../customAppAnalytics';

const reportChange = (result: CustomAppReviewResult | null) => {
  if (result?.changed) trackCustomAppReviewSourceChanged(result.changed);
};

/** 每拉到一份新名单，所有已装 App 都对一遍。指纹存过、结果没变的不读整行（行里带着整份代码）。 */
async function reconcileAll(list: CustomAppReviewList): Promise<void> {
  for (const app of await loadInstalledCustomApps()) {
    if (app.fingerprint !== undefined && reviewSourceOf(app.fingerprint, list) === app.source) continue;
    reportChange(await applyCustomAppReview(app.id, list).catch(() => null));
  }
}

/** 拉一次名单，拉到了就核对全部已装 App。拉不到什么都不改：沿用上次的结果。 */
export async function refreshCustomAppReview(): Promise<void> {
  const list = await fetchCustomAppReviewList();
  if (list) await reconcileAll(list);
}

export interface CustomAppLaunchCheck {
  app: InstalledCustomApp;
  /** 这个 App 的审核被撤销了、用户还没确认过：要先弹撤销提示，App 的代码等用户选完再启动。 */
  revoked?: { fingerprint: string; reason: string };
  /** iOS 包：这个 App 没过审或核对不了，不启动，运行页画一张宿主自己的提示。 */
  blocked?: true;
  /** 拦下的原因，运行页按它选提示：带敏感标签的过审包是 restricted，其余是 unreviewed。 */
  blockedReason?: 'unreviewed' | 'restricted';
}

/**
 * 打开 App 前的核对：名单最多等 REVIEW_LIST_LAUNCH_WAIT_MS，过时用本机存的，再没有就当作没有任何过审的包。
 * 来源按这次的结果更新之后再启动。名单迟到了照样存进本机、核对全部已装 App（库里的行），已经在跑的这一次不打断。
 * 核对失败（读写库出错）就按打开时读到的那一行启动：拦下 App 不是这里该做的事，下次打开再对。
 * iOS 包例外，只放行这次核对确认过审的，见函数里那道闸。
 */
export async function checkCustomAppBeforeLaunch(app: InstalledCustomApp): Promise<CustomAppLaunchCheck> {
  // App Store 构建一个都不运行，也不拿本机存的旧名单改写这一行：行和授权原样留给别的版本用
  if (!packageHas('customApps')) return { app, blocked: true, blockedReason: 'unreviewed' };
  void refreshCustomAppReview().catch(() => {});
  const { list, freshness } = await loadCustomAppReviewListForLaunch();
  trackCustomAppReviewListLoaded(freshness);
  const result = await applyCustomAppReview(app.id, list).catch(() => null);
  reportChange(result);
  // iOS 包只运行过审的 App（docs/ios-package.md，审核指南 4.7）。宿主要对它跑的每个 App 负责，
  // 所以在这里拦：没有名单、核对失败、没过审都不启动。撤销的照样弹撤销提示，只是不给「继续使用」
  const reviewedOnly = !packageHas('unreviewedCustomApps');
  const unreviewed = { blocked: true as const, blockedReason: 'unreviewed' as const };
  if (!result) return reviewedOnly ? { app, ...unreviewed } : { app };
  const reason = result.status === 'revoked' && list ? list.revoked[result.fingerprint] : undefined;
  if (reason !== undefined && !isCustomAppRevokeAcknowledged(result.fingerprint)) {
    // iOS 包同时带上 blocked：撤销提示里本来就没有「继续使用」，这里再拦一道，提示改动时也漏不出去
    return { app: result.app, revoked: { fingerprint: result.fingerprint, reason }, ...(reviewedOnly ? unreviewed : {}) };
  }
  // 来源已按平台定过：带标的在 iOS 包里是未审。名单在打开这一刻才变成带标时，应用管理还没来得及置灰，这里兜住
  if (!reviewedOnly || result.app.source === 'reviewed') return { app: result.app };
  return { app: result.app, blocked: true, blockedReason: result.status === 'restricted' ? 'restricted' : 'unreviewed' };
}
