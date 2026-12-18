import type { CharacterProfile, ScheduleSlot } from '../types';

/** 旧格式或漏项时覆盖午夜，不把稍后的活动、位置或睡眠提前。 */
export const UNPLANNED_MIDNIGHT_SLOT: Readonly<ScheduleSlot> = {
    startTime: '00:00',
    activity: '自由安排',
    unplanned: true,
};

/**
 * 日程 / 情绪 buff 总开关判定。
 * - 显式为 true / false 时直接使用。
 * - undefined 时走向后兼容：老用户若已选了 scheduleStyle，视为开启；否则默认关闭。
 * 任何副 API 调用、情绪评估、日程注入之前都应先过此闸门。
 */
export function isScheduleFeatureOn(
    char: Pick<CharacterProfile, 'scheduleFeatureEnabled' | 'scheduleStyle'> | null | undefined,
): boolean {
    if (!char) return false;
    if (char.scheduleFeatureEnabled === true) return true;
    if (char.scheduleFeatureEnabled === false) return false;
    return !!char.scheduleStyle;
}

/**
 * 时段 key 的实现住在 utils/scheduleInjection.ts —— 那是日程渲染的纯叶子，
 * 浏览器和 Cloudflare Worker（主动消息到点生成）共用同一份。这里转发一道，
 * 让「日程开关」这个入口继续能一次取到需要的两样。
 */
export { getFlowNarrativeKey } from './scheduleInjection';
