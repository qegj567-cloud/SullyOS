import type { CharacterProfile, ScheduleSlot } from '../types';
import { getScheduleDateKey } from './scheduleTime';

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

/** 今日日程只由用户手动生成。没有设过的按自动。 */
export const isScheduleManual = (char: Pick<CharacterProfile, 'scheduleGenerationMode'> | null | undefined): boolean =>
    char?.scheduleGenerationMode === 'manual';

/**
 * 角色 id → 用户最近一次停止日程生成是哪一天（角色当地）。按用户空间各存一份；说的是这台设备上点过停止，不进备份、不随迁入新用户带走。
 * 不从代跑登记表推断：只在本机生成的没有登记，而登记里的「撤回」也可能是换风格、跨天被取代，不是用户停的。
 */
export const SCHEDULE_STOPPED_KEY = 'schedule_generation_stopped_v1';

const readStoppedDays = (): Record<string, string> => {
    try {
        const parsed = JSON.parse(localStorage.getItem(SCHEDULE_STOPPED_KEY) || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
        console.warn('[Schedule] 停止生成的记录无法读取，按没有停止过处理', error);
        return {};
    }
};

type ScheduleDayOwner = Pick<CharacterProfile, 'id' | 'customTimezoneEnabled' | 'customTimezone'>;

export const isScheduleStoppedToday = (char: ScheduleDayOwner): boolean => readStoppedDays()[char.id] === getScheduleDateKey(char);

/** 用户点了停止键时调用。 */
export const markScheduleStoppedToday = (char: ScheduleDayOwner): void => {
    // 各地日期最多差一天，更早的不会再用到
    const oldest = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const recent = Object.entries(readStoppedDays()).filter(([, date]) => date >= oldest);
    try {
        localStorage.setItem(SCHEDULE_STOPPED_KEY, JSON.stringify({ ...Object.fromEntries(recent), [char.id]: getScheduleDateKey(char) }));
    } catch (error) {
        console.warn('[Schedule] 停止生成的记录无法保存，今天可能还会自动生成', error);
    }
};

/**
 * 时段 key 的实现住在 utils/scheduleInjection.ts —— 那是日程渲染的纯叶子，
 * 浏览器和 Cloudflare Worker（主动消息到点生成）共用同一份。这里转发一道，
 * 让「日程开关」这个入口继续能一次取到需要的两样。
 */
export { getFlowNarrativeKey } from './scheduleInjection';
