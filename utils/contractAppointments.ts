import type { Anniversary, CharacterProfile, DailySchedule, ScheduleSlot, Task } from '../types';
import { parseLocalDateKey } from './localDate';
import { annualAnniversaryDate, describeAnniversary } from './timeContract';
import { resolveCharTimeZone } from './timezone';

export const CONTRACT_APPOINTMENTS_CHANGED = 'sully-contract-appointments-changed';
export const CONTRACT_CONFLICT_MESSAGE = '该角色在此时间已有固定约定，请更换时间。';
type RecordWithAppointment = Task | Anniversary;
type Appointment = NonNullable<Task['appointment']>;
type Clock = Pick<CharacterProfile, 'customTimezoneEnabled' | 'customTimezone'>;
const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const deviceContractTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const clocks = new Map<string, Intl.DateTimeFormat>();

// 只读 IANA 时区的日历字段。用 UTC 作数值运算，设备当地恰好跳过这一小时也不影响另一地的钟。
function zonedMinute(stamp: number, zone: string): { date: string; time: string } | null {
    if (!Number.isFinite(stamp) || !zone) return null;
    try {
        let clock = clocks.get(zone);
        if (!clock) {
            clock = new Intl.DateTimeFormat('en-CA', {
                timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
                hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
            });
            clocks.set(zone, clock);
        }
        const fields = Object.fromEntries(clock.formatToParts(stamp).map(part => [part.type, part.value]));
        return { date: `${fields.year}-${fields.month}-${fields.day}`, time: `${fields.hour}:${fields.minute}` };
    } catch { return null; }
}

export function contractTimestamp(date: string, time: string, zone: string): number {
    if (!parseLocalDateKey(date) || !clockPattern.test(time)) return NaN;
    const expected = Date.parse(`${date}T${time}:00Z`);
    // 前后各取一个偏移；回拨重叠小时统一取第一次，春季跳过的分钟不接受。
    const candidates = new Set<number>();
    for (const near of [expected - 86400000, expected + 86400000]) {
        const wall = zonedMinute(near, zone);
        if (!wall) return NaN;
        const offset = Date.parse(`${wall.date}T${wall.time}:00Z`) - near;
        const candidate = expected - offset;
        const check = zonedMinute(candidate, zone);
        if (check?.date === date && check.time === time) candidates.add(candidate);
    }
    return candidates.size ? Math.min(...candidates) : NaN;
}

export function previewContractAppointment(date: string, appointment: Appointment, char: Clock) {
    return zonedMinute(contractTimestamp(date, appointment.time, appointment.timeZone), resolveCharTimeZone(char) || deviceContractTimeZone());
}

export function deviceContractMinute(timestamp: number) {
    return zonedMinute(timestamp, deviceContractTimeZone());
}

const recordDate = (record: RecordWithAppointment) => 'date' in record ? record.date : record.deadline?.slice(0, 10) || '';
const annual = (record: RecordWithAppointment) => 'kind' in record && record.kind === 'annual';
const active = (record: RecordWithAppointment) => !!record.appointment && !('isCompleted' in record && record.isCompleted);
const sourceKey = (record: RecordWithAppointment) => ('supervisorId' in record ? 'task:' : 'anniversary:') + record.id;
const occurrence = (record: RecordWithAppointment, year: number) => annual(record)
    ? annualAnniversaryDate(recordDate(record), year) : recordDate(record);

export function nextContractDate(record: RecordWithAppointment): string {
    if (!('date' in record) || record.kind !== 'annual' || !record.appointment) return recordDate(record);
    const today = zonedMinute(Date.now(), record.appointment.timeZone);
    return today ? describeAnniversary(record, today.date).date : '';
}

function coincides(record: RecordWithAppointment, date: string, other: RecordWithAppointment): boolean {
    const first = record.appointment!, second = other.appointment!;
    const stamp = contractTimestamp(date, first.time, first.timeZone);
    const wall = zonedMinute(stamp, second.timeZone);
    if (!wall || wall.time !== second.time || wall.date !== occurrence(other, +wall.date.slice(0, 4))) return false;
    return stamp === contractTimestamp(wall.date, second.time, second.timeZone);
}

function annualDatesCanMeet(first: string, second: string): boolean {
    // 任意两个 IANA 时区最多相隔 26 小时；多留一天给 2/29 在平年的回退。
    const left = Date.parse('2000-' + first.slice(5));
    const right = Date.parse('2000-' + second.slice(5));
    const delta = Math.abs(left - right) / 86400000;
    return Math.min(delta, 366 - delta) <= 3;
}

// 同一保存要经过表单提示和跨表事务校验；只缓存时钟规则，避免把用户活动或角色资料留在内存里。
const annualClockConflicts = new Map<string, boolean>();
function annualClocksCoincide(record: RecordWithAppointment, other: RecordWithAppointment): boolean {
    const firstYear = Math.max(+recordDate(record).slice(0, 4), +recordDate(other).slice(0, 4), new Date().getFullYear());
    const clockKey = (r: RecordWithAppointment) => [recordDate(r), r.appointment!.timeZone, r.appointment!.time].join('/');
    const key = [firstYear, ...[clockKey(record), clockKey(other)].sort()].join('|');
    const known = annualClockConflicts.get(key);
    if (known !== undefined) return known;
    // 公历闰日与星期每 400 年循环，需覆盖某一年的夏令时边界恰在约定日前后的情况。
    let collision = false;
    for (let year = firstYear; year <= firstYear + 400; year++) {
        if (coincides(record, occurrence(record, year), other)) {
            collision = true;
            break;
        }
    }
    if (annualClockConflicts.size >= 128) annualClockConflicts.clear();
    annualClockConflicts.set(key, collision);
    return collision;
}

export function findContractConflict(record: RecordWithAppointment, tasks: Task[], anniversaries: Anniversary[]): boolean {
    if (!active(record)) return false;
    const booking = record.appointment!;
    return [...tasks, ...anniversaries].some(other => {
        const second = other.appointment;
        if (!second || !active(other) || second.charId !== booking.charId || sourceKey(record) === sourceKey(other)) return false;
        if (!annual(record)) return coincides(record, recordDate(record), other);
        if (!annual(other)) return coincides(other, recordDate(other), record);
        if (!annualDatesCanMeet(recordDate(record), recordDate(other))) return false;
        const sameZone = booking.timeZone === second.timeZone;
        if (sameZone) {
            if (booking.time !== second.time) return false;
            const firstMonthDay = recordDate(record).slice(5), secondMonthDay = recordDate(other).slice(5);
            return firstMonthDay === secondMonthDay || [firstMonthDay, secondMonthDay].sort().join(',') === '02-28,02-29';
        }
        return annualClocksCoincide(record, other);
    });
}

export function contractSlotsForDay(records: RecordWithAppointment[], charId: string, day: string, zone?: string): ScheduleSlot[] {
    const year = +day.slice(0, 4);
    const slots: ScheduleSlot[] = [];
    for (const record of records) {
        const appt = record.appointment;
        if (!appt || appt.charId !== charId || !active(record)) continue;
        for (const y of annual(record) ? [year - 1, year, year + 1] : [year]) {
            const date = occurrence(record, y);
            if (!date || Math.abs(Date.parse(day) - Date.parse(date)) > 2 * 86400000) continue;
            const clock = zonedMinute(contractTimestamp(date, appt.time, appt.timeZone), zone || deviceContractTimeZone());
            if (clock?.date === day) slots.push({ startTime: clock.time, activity: appt.activity, emoji: '📅', contractSourceId: sourceKey(record) });
        }
    }
    return slots.sort((a, b) => a.startTime.localeCompare(b.startTime));
}

const clockOrder = new Intl.Collator('en', { numeric: true });
export const byStartTime = (a: ScheduleSlot, b: ScheduleSlot) => clockOrder.compare(a.startTime, b.startTime);

export function stripContractSlots(schedule: DailySchedule): DailySchedule {
    const slots = schedule.slots.some(slot => slot.contractSourceId)
        ? schedule.slots.flatMap(slot => slot.contractSourceId ? slot.contractReplacedSlots || [] : [slot])
        : schedule.slots;
    // 旧的手改日程可能乱序；相同时刻保留原先的相对顺序。
    if (slots.some((slot, i) => i > 0 && byStartTime(slots[i - 1], slot) > 0)) {
        return { ...schedule, slots: [...slots].sort(byStartTime) };
    }
    return slots === schedule.slots ? schedule : { ...schedule, slots };
}

export function overlayContractSlots(schedule: DailySchedule, fixed: ScheduleSlot[]): DailySchedule {
    const base = stripContractSlots(schedule);
    if (!fixed.length) return base;
    const slots = base.slots.filter(s => !fixed.some(slot => byStartTime(s, slot) === 0));
    for (const slot of fixed) {
        const replaced = base.slots.filter(s => byStartTime(s, slot) === 0);
        slots.push(replaced.length ? { ...slot, contractReplacedSlots: replaced } : slot);
    }
    return { ...base, slots: slots.sort(byStartTime) };
}
