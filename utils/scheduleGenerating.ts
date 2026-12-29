/**
 * 日程正在为谁生成，以及这期间角色知道的日程。
 *
 * 单独一个文件：拼提示词的地方都要问「正在生成吗」，而生成器自己又要用提示词组装器，放在生成器里会成环。
 */

import type { CharacterProfile, DailySchedule } from '../types';
import { listCloudGenJobs, subscribeCloudGenJobs } from './cloudGen/registry';
import type { CloudGenJobRecord } from './cloudGen/types';
import { getDailyScheduleForChar } from './dailySchedule';
import { getScheduleDateKey } from './scheduleTime';

/** 云端日程里的「同一件事」：同一天、同一种风格。换了风格就不拿上一份顶替。 */
export const scheduleSubject = (date: string, char: Pick<CharacterProfile, 'scheduleStyle'>): string => `${date}#${char.scheduleStyle || 'lifestyle'}`;

export type ScheduleOwner = Pick<CharacterProfile, 'id' | 'scheduleStyle' | 'customTimezoneEnabled' | 'customTimezone'>;
/** 现在要的那一份：角色当地今天、现在的风格。 */
export const currentScheduleSubject = (char: ScheduleOwner): string => scheduleSubject(getScheduleDateKey(char), char);

export const scheduleCloudJobs = (charId: string): CloudGenJobRecord[] => listCloudGenJobs().filter(r => r.purpose === 'schedule' && r.charId === charId);

/** 今天这份日程的云端登记。别的日期、别的风格的不算：它们落地时会被丢弃，界面也不显示。 */
export const getScheduleCloudJob = (char: ScheduleOwner | null | undefined): CloudGenJobRecord | null => {
    if (!char) return null;
    const subject = currentScheduleSubject(char);
    return scheduleCloudJobs(char.id).filter(r => r.subject === subject).pop() ?? null;
};

/**
 * 本机正在生成日程的角色和那一轮。按角色分开记：聊天组件切角色时是复用的，一个共用标记会让第二个角色直接被跳过。
 * 云端在飞的那份不在这里，看代跑登记表。
 */
export interface ScheduleRound {
    subject: string; result: Promise<DailySchedule | null>; waiting: number; shownBy: number; signal: AbortSignal; abandon: () => void;
    /** 没有人在原处等的那一轮（自动生成）怎么停，见 scheduleStopper。 */
    stop?: () => void;
}
export const localGenerating = new Map<string, ScheduleRound>();
const gateListeners = new Set<() => void>();
export const notifyGate = () => { for (const cb of gateListeners) cb(); };

/** 这个角色今天的日程是不是正在生成（本机在跑，或云端有一份在飞）。 */
export const isScheduleGeneratingFor = (char: ScheduleOwner | null | undefined): boolean =>
    !!char && (localGenerating.get(char.id)?.subject === currentScheduleSubject(char) || getScheduleCloudJob(char)?.status === 'running');

export const subscribeScheduleGenerating = (cb: () => void): (() => void) => {
    gateListeners.add(cb);
    const unsubscribeJobs = subscribeCloudGenJobs(cb);
    return () => { gateListeners.delete(cb); unsubscribeJobs(); };
};

/** 有日程正在生成的角色（本机和云端），给要跟着起止做事的地方比对。 */
export const generatingScheduleCharIds = (): Set<string> => new Set([
    ...localGenerating.keys(),
    ...listCloudGenJobs().filter(r => r.purpose === 'schedule' && r.status === 'running').map(r => r.charId),
]);

/**
 * 角色此刻知道的日程，凡是写进提示词的都从这里取。
 *
 * 重新生成一开始，旧日程对角色就作废了，新的还没到：这时和当天没生成过一样，只剩时光契约的固定约定。
 * 否则角色拿着旧日程说话、改时段，新生成的那份会因为日程变过而整份不写入。
 * 库里的旧日程不删，停止或失败后照旧用它；界面上看的是 getDailyScheduleForChar。
 */
export async function getScheduleKnownToChar(char: ScheduleOwner): Promise<DailySchedule | null> {
    const schedule = await getDailyScheduleForChar(char);
    if (!schedule || !isScheduleGeneratingFor(char)) return schedule;
    const fixed = schedule.slots.filter(slot => slot.contractSourceId).map(({ contractReplacedSlots: _, ...slot }) => slot);
    return fixed.length ? { id: schedule.id, charId: schedule.charId, date: schedule.date, slots: fixed, generatedAt: 0 } : null;
}
