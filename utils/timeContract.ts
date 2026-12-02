import type { Anniversary, ContractPactKind, Task } from '../types';
import { getCalendarDayDifference, getLocalDateKey, parseLocalDateKey } from './localDate';

export const TIME_CONTRACT_THEMES = ['system', 'cyber', 'soft', 'minimal'] as const;
export type TimeContractTheme = typeof TIME_CONTRACT_THEMES[number];

/** Existing per-space preference remains readable; new choices live in OSTheme and its backups. */
export function resolveTimeContractTheme(value?: string): TimeContractTheme {
    if (TIME_CONTRACT_THEMES.includes(value as TimeContractTheme)) return value as TimeContractTheme;
    try {
        const legacy = localStorage.getItem('schedule_app_theme');
        if (TIME_CONTRACT_THEMES.includes(legacy as TimeContractTheme)) return legacy as TimeContractTheme;
    } catch { /* Storage may be unavailable in previews. */ }
    return 'system';
}

export function shiftCalendarMonth(month: string, amount: number): string {
    const date = parseLocalDateKey(`${month}-01`);
    if (!date) return month;
    date.setMonth(date.getMonth() + amount);
    return getLocalDateKey(date).slice(0, 7);
}

export interface TimeContractEntry {
    id: string;
    kind: 'anniversary' | 'task';
    title: string;
    date: string;
    characterId: string;
    personal?: boolean;
}

/** 年度纪念日从原始日期开始；2 月 29 日在平年按 2 月 28 日过。 */
export function annualAnniversaryDate(originalDate: string, year: number): string {
    if (!parseLocalDateKey(originalDate) || year < Number(originalDate.slice(0, 4))) return '';
    const occurrence = `${year}-${originalDate.slice(5)}`;
    if (parseLocalDateKey(occurrence)) return occurrence;
    return originalDate.endsWith('-02-29') ? `${year}-02-28` : '';
}

export interface AnniversaryDescription {
    label: string;
    days: number;
    date: string;
    state: 'past' | 'today' | 'future' | 'elapsed';
}

export function describeAnniversary(anniversary: Anniversary, today: string): AnniversaryDescription {
    let date = anniversary.date;
    if (anniversary.kind === 'annual' && date < today) {
        const year = Number(today.slice(0, 4));
        date = annualAnniversaryDate(anniversary.date, year);
        if (date && date < today) date = annualAnniversaryDate(anniversary.date, year + 1);
    }
    const days = getCalendarDayDifference(today, date);
    if (days === null) return { date: '', days: 0, state: 'past', label: '日期无效' };
    if (anniversary.kind === 'elapsed' && days <= 0) {
        return { date, days: Math.abs(days), state: 'elapsed', label: days === 0 ? '从今天开始' : `已累计 ${Math.abs(days)} 天` };
    }
    if (days === 0) return { date, days, state: 'today', label: '就是今天' };
    if (days < 0) return { date, days, state: 'past', label: `已过去 ${-days} 天` };
    return { date, days, state: 'future', label: `${anniversary.kind === 'elapsed' ? '距开始还有' : '还有'} ${days} 天` };
}

export function taskDeadlineLabel(task: Pick<Task, 'deadline' | 'isCompleted'>, today: string): string {
    const date = task.deadline?.slice(0, 10);
    if (!date) return '未设截止日期';
    const days = getCalendarDayDifference(today, date);
    if (days === null) return '截止日期无效';
    if (days === 0) return '今天截止';
    if (days < 0 && task.isCompleted) return `截止日已过 ${-days} 天`;
    return days > 0 ? `还有 ${days} 天截止` : `已逾期 ${-days} 天`;
}

export const pactLabels = { goal: '陪跑目标', habit: '习惯打卡', capsule: '时光胶囊', appointment: '日程相约' } as const;

export function resolveTaskPactKind(task: Task): ContractPactKind {
    if (task.pactKind) return task.pactKind;
    if (!task.supervisorId && !task.appointment) return 'personal';
    if (task.targetCount || task.checkInDates?.length) return 'habit';
    if (task.appointment) return 'appointment';
    return 'goal';
}
export const isPersonalTodo = (task: Task) => resolveTaskPactKind(task) === 'personal';
export function todoCoversDate(task: Task, day: string): boolean {
    const end = task.deadline?.slice(0, 10) || task.startDate;
    const start = task.startDate || end;
    return isPersonalTodo(task) && !task.isCompleted && !!start && !!end && start <= day && day <= end;
}

export const isContractPact = (task: Task) => !isPersonalTodo(task);
export const pactCharId = (task: Task) => task.appointment?.charId || task.supervisorId || '';
export const isCapsuleUnlocked = (task: Task, today: string) => resolveTaskPactKind(task) === 'capsule'
    && !!task.deadline && task.deadline.slice(0, 10) <= today;
export const canCheckInToday = (task: Task, today: string) => resolveTaskPactKind(task) === 'habit'
    && !task.isCompleted && !task.checkInDates?.includes(today);

export function applyHabitCheckIn(task: Task, today: string, now = Date.now()): Task {
    if (!canCheckInToday(task, today)) return task;
    const checkInDates = [...new Set([...(task.checkInDates || []), today])];
    const finished = checkInDates.length >= Math.max(1, task.targetCount || 1);
    return { ...task, checkInDates, ...(finished && { isCompleted: true, completedAt: now }) };
}

export function pickFeaturedAnniversary(records: Anniversary[], today: string, scope: string,
    active?: string | null, pins?: Record<string, string>): Anniversary | undefined {
    const matches = records.filter(a => scope === 'all' || a.charId === scope);
    const pinned = matches.find(a => a.id === pins?.[scope]);
    if (pinned) return pinned;
    const dated = matches.map(record => ({record, info: describeAnniversary(record, today)}))
        .sort((a, b) => a.info.date.localeCompare(b.info.date));
    const elapsed = dated.filter(a => a.info.state === 'elapsed');
    return (elapsed.find(a => a.record.charId === active) || elapsed[0]
        || dated.find(a => a.info.state === 'today' || a.info.state === 'future'))?.record || dated[dated.length - 1]?.record;
}

export function calendarEntries(anniversaries: Anniversary[], tasks: Task[], month?: string): TimeContractEntry[] {
    return [
        ...anniversaries.map(a => ({
            id: a.id, kind: 'anniversary' as const, title: a.title, characterId: a.charId,
            date: month && a.kind === 'annual' ? annualAnniversaryDate(a.date, Number(month.slice(0, 4))) : a.date,
        })),
        ...tasks.filter(t => !t.isCompleted && t.deadline).map(t => ({ id: t.id, kind: 'task' as const, title: t.title, date: t.deadline!.slice(0, 10), characterId: pactCharId(t), personal: isPersonalTodo(t) })),
    ].filter(entry => (!month || entry.date?.startsWith(month + '-')) && parseLocalDateKey(entry.date))
        .sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}

export function notifyTimeContractChanged(): void {
    window.dispatchEvent(new Event('time-contract-changed'));
}
