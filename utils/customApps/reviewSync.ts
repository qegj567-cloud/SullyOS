// 拿审核名单核对已装的 App：打开应用管理、进安装页、打开 App 时各拉一次。设计见 docs/custom-apps.md「审核」。
import { applyCustomAppReview, loadInstalledCustomApps, reviewSourceOf, type CustomAppReviewResult } from './installed';
import { fetchCustomAppReviewList, isCustomAppRevokeAcknowledged, loadCustomAppReviewListForLaunch } from './reviewList';
import type { CustomAppReviewList } from './review';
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
}

/**
 * 打开 App 前的核对：名单最多等 REVIEW_LIST_LAUNCH_WAIT_MS，过时用本机存的，再没有就当作没有任何过审的包。
 * 来源按这次的结果更新之后再启动。名单迟到了照样存进本机、核对全部已装 App（库里的行），已经在跑的这一次不打断。
 * 核对失败（读写库出错）就按打开时读到的那一行启动：拦下 App 不是这里该做的事，下次打开再对。
 */
export async function checkCustomAppBeforeLaunch(app: InstalledCustomApp): Promise<CustomAppLaunchCheck> {
  void refreshCustomAppReview().catch(() => {});
  const { list, freshness } = await loadCustomAppReviewListForLaunch();
  trackCustomAppReviewListLoaded(freshness);
  const result = await applyCustomAppReview(app.id, list).catch(() => null);
  reportChange(result);
  if (!result) return { app };
  const reason = result.status === 'revoked' && list ? list.revoked[result.fingerprint] : undefined;
  return reason !== undefined && !isCustomAppRevokeAcknowledged(result.fingerprint)
    ? { app: result.app, revoked: { fingerprint: result.fingerprint, reason } }
    : { app: result.app };
}
