// 药盒排期的纯推导。生活记录页、聊天摘要和 Worker 到点的用药提醒共用这一份，
// 所以这里不能引入浏览器依赖（数据库、React）。
import type { LifeRecord, MedPlan } from '../types';
import { addLocalDays as addDays, getCalendarDayDifference, getLocalDateKey } from './localDate';

const diffDays = (from: string, to: string): number => getCalendarDayDifference(from, to) ?? 0;

export const medPlanStart = (plan: MedPlan) => plan.startDate || getLocalDateKey(new Date(plan.createdAt));

/** 总览、药盒、聊天和定时快照共用。只推导，不改写起点或补造历史。 */
export function buildMedSchedule(plans: MedPlan[], records: LifeRecord[], date: string, today = date) {
    const asOf = date < today ? date : today;
    const byId = new Map(plans.map(p => [p.id, p]));
    // 旧记录和角色代记可能只有名字。同名早晚两项不能靠一次打卡一起推进。
    const uniqueNames = new Map<string, MedPlan | undefined>();
    for (const p of plans) uniqueNames.set(p.name, uniqueNames.has(p.name) ? undefined : p);
    const latest = new Map<string, string>();
    const taken = new Map<string, LifeRecord>();
    const otherRecords: LifeRecord[] = [];
    for (const r of records) {
        if (r.module !== 'med' || r.reviewStatus === 'rejected' || r.date > asOf) continue;
        const p = r.payload.planId ? byId.get(r.payload.planId) : uniqueNames.get(r.payload.name);
        if (!p || !p.enabled || r.date < medPlanStart(p)
            || (p.planKind === 'course' && p.endDate && r.date > p.endDate)) {
            if (r.date === date) otherRecords.push(r);
            continue;
        }
        if (r.date === date) {
            if (!taken.has(p.id)) taken.set(p.id, r);
            else otherRecords.push(r);
        } else if (r.date > (latest.get(p.id) || '')) {
            latest.set(p.id, r.date);
        }
    }
    const entries = plans.filter(p => p.enabled).map(plan => {
        const end = plan.planKind === 'course' ? plan.endDate : undefined;
        const interval = Math.max(1, plan.intervalDays || 1);
        const rolling = plan.carryForward === true;
        const last = latest.get(plan.id);
        const first = rolling && last ? addDays(last, interval) : medPlanStart(plan);
        // 日期选择器预览未来时，最多将未打卡项顺延到现实的今天，再按间隔预排。
        const anchor = rolling && first < asOf ? asOf : first;
        const days = diffDays(anchor, date);
        const hit = days >= 0 && days % interval === 0;
        const record = taken.get(plan.id);
        const due = (!end || date <= end) && (hit || (rolling && !!record));
        if (record && !due) otherRecords.push(record);
        // 今天已打卡的顺延计划直接从今天起算。固定计划始终沿用原来的周期。
        let nextDate = anchor;
        if (rolling && record) nextDate = addDays(date, interval);
        else if (days >= 0) nextDate = hit && !record ? date : addDays(date, interval - days % interval);
        return {
            plan, due, taken: due ? record : undefined,
            carried: due && rolling && interval > 1 && !record && first < date && date === asOf,
            nextDate: end && nextDate > end ? undefined : nextDate,
        };
    });
    return { entries, otherRecords };
}
