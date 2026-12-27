import { effectiveRegion, type StoreRegions } from './storeRegion';

/**
 * 求助卡片按哪个地区走。取舍见 docs/in-use-notices.md「求助卡片」。
 *
 * 显示哪一组热线：用户手动选的 → 商店地区 → 系统地区。
 * 分不分两档、关闭后多久再弹：只看商店地区 → 系统地区，手动选的不影响。
 * 计不计数：只看真的读到的商店地区，见 selfHarmNoticeCount.ts。
 */
export type SelfHarmRegions = StoreRegions;

/** 用户手动选的显示地区。设备状态，不进备份（userSpaceBackup.ts 的 privateLocalExcluded）。 */
export const SELF_HARM_REGION_KEY = 'sullyos_notice_self_harm_region_v1';
/** 手动选「其他地区」时存的值：不对应任何收录地区，查热线得到 null。 */
export const SELF_HARM_OTHER_REGION = 'OTHER';

export const isUsRegion = (region: string): boolean => region === 'USA' || region === 'US';
export const isUsNoticeRegion = (regions: SelfHarmRegions): boolean => isUsRegion(effectiveRegion(regions));
export const selfHarmDisplayRegion = (regions: SelfHarmRegions, manual: string): string => manual || effectiveRegion(regions);

/** 没选过时是空串。 */
export function loadManualRegion(): string {
    try {
        return localStorage.getItem(SELF_HARM_REGION_KEY) ?? '';
    } catch (error) {
        console.warn('[self-harm-notice] 读取所选地区失败', error);
        return '';
    }
}

/** 空串是改回自动。 */
export function saveManualRegion(region: string): void {
    try {
        if (region) localStorage.setItem(SELF_HARM_REGION_KEY, region);
        else localStorage.removeItem(SELF_HARM_REGION_KEY);
    } catch (error) {
        console.warn('[self-harm-notice] 保存所选地区失败，仅对当前显示生效', error);
    }
}
