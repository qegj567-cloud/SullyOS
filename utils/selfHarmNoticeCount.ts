import { sendSelfHarmCardCount } from './analytics';
import { getIosReleaseStatus } from './iosAppIdentity';
import { isUsRegion, type SelfHarmRegions } from './selfHarmRegion';
import { readStoreRegion } from './storeRegion';

/**
 * 完整的求助卡片出现一次，计一次。只有真的读到商店地区是美国、
 * 并且从 App Store 正式下载的包才报；沿用旧值或由系统地区推出来的美国、判断不出安装来源时都不报。
 * 不受使用统计开关控制，没点告知弹窗也报；只有这一项这样。
 * 不带任何属性：不知道是谁、在哪个会话、因为哪句话。口径见 docs/analytics.md「求助卡片」。
 */
export async function countSelfHarmCard(regions: SelfHarmRegions): Promise<void> {
    try {
        // 弹卡片最多等 1 秒，启动后第一次读取常常赶不上。计数不挡界面，没赶上就不限时再读一次，免得漏计
        const store = regions.storeFresh ? regions.store : await readStoreRegion();
        if (!isUsRegion(store)) return;
        const { release, error } = await getIosReleaseStatus();
        if (error) console.warn('[self-harm-notice] StoreKit 未给出安装来源', error);
        if (release) await sendSelfHarmCardCount();
    } catch (error) {
        console.warn('[self-harm-notice] 本次没有计数', error);
    }
}
