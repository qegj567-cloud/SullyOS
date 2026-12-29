import { CharacterProfile, DailySchedule, ScheduleSlot } from '../types';
import { byStartTime, contractSlotsForDay, overlayContractSlots, stripContractSlots } from './contractAppointments';
import { DB } from './db';
import { getLocalDateKey } from './localDate';
import { fnv1a32Hex } from './memoryPalace/trace';
import { nowInTimeZone, resolveCharTimeZone } from './timezone';

/**
 * Load a schedule for the requested calendar timezone (device time by default).
 *
 * Older builds keyed schedules by UTC date or by the phone's date. If the target
 * key is absent, a legacy record is reused only when its generatedAt belongs to
 * today in the requested timezone. Historical records are deliberately untouched.
 */
async function readGeneratedSchedule(
    charId: string,
    at: Date = new Date(),
    timeZone?: string,
): Promise<DailySchedule | null> {
    const localKey = getLocalDateKey(nowInTimeZone(timeZone, at));
    /** 这份日程是不是「今天」在角色当地生成的。 */
    const belongsToToday = (record: DailySchedule): boolean =>
        Number.isFinite(record.generatedAt)
        && getLocalDateKey(nowInTimeZone(timeZone, new Date(record.generatedAt))) === localKey;

    const current = await DB.getDailySchedule(charId, localKey);
    // 命中也要验 generatedAt：开启自定义时区之前按手机日写下的记录，
    // 其 key 可能正好等于今天的角色当地日，但内容是角色那边前一天的。
    // 不验就会把昨天的日程当成今天的接着用，而且当天不会再重新生成。
    if (current && belongsToToday(current)) return current;

    // 兼容两类旧 key：
    // 1) 更早版本按 UTC 日写入；
    // 2) 角色时区支持接入前按手机日写入。
    // 只有 generatedAt 在角色当地确实属于“今天”时才迁移，历史日程绝不挪动。
    const legacyKeys = [
        getLocalDateKey(at),
        at.toISOString().slice(0, 10),
    ].filter((key, index, all) => key !== localKey && all.indexOf(key) === index);

    for (const legacyKey of legacyKeys) {
        const legacy = await DB.getDailySchedule(charId, legacyKey);
        if (!legacy || !belongsToToday(legacy)) continue;

        const migrated: DailySchedule = {
            ...legacy,
            id: `${charId}_${localKey}`,
            charId,
            date: localKey,
        };
        await DB.saveDailySchedule(migrated);
        // 搬走而不是复制：留着旧 key 的话，等角色当地日历翻到那个日期时会被
        // 上面的命中分支再取一次，同一份日程就被当成两天用了。
        await DB.deleteDailySchedule(charId, legacyKey);
        return migrated;
    }
    return null;
}

export async function getLocalDailySchedule(charId: string, at: Date = new Date(), timeZone?: string): Promise<DailySchedule | null> {
    const day = getLocalDateKey(nowInTimeZone(timeZone, at));
    const [base, records] = await Promise.all([readGeneratedSchedule(charId, at, timeZone), DB.getContractRecords(charId)]);
    const fixed = contractSlotsForDay(records, charId, day, timeZone);
    if (!base && !fixed.length) return null;
    // 即使还没调过模型，已确认的约定也能查看。generatedAt=0 的投影不冒充已经生成的整日作息。
    return overlayContractSlots(base || { id: `${charId}_${day}`, charId, date: day, slots: [], generatedAt: 0 }, fixed);
}

/** 按角色自己的日历日读取日程；未开启自定义时区时保持原本的手机时间行为。 */
export function getDailyScheduleForChar(
    char: Pick<CharacterProfile, 'id' | 'customTimezoneEnabled' | 'customTimezone'>,
    at: Date = new Date(),
): Promise<DailySchedule | null> {
    return getLocalDailySchedule(char.id, at, resolveCharTimeZone(char));
}

/**
 * 这份日程此刻的版本：哪一次生成的、各时段写了什么。用来认出等生成结果期间日程有没有动过：用户手改、删时段、
 * 角色自己改、另外生成过一份都会变。小剧场、看板图和时光契约的固定约定不算。还没生成过的是空串。
 */
export const scheduleRevision = (schedule: DailySchedule | null): string => schedule?.generatedAt
    ? `${schedule.generatedAt}:${fnv1a32Hex(JSON.stringify(stripContractSlots(schedule).slots.map(({ theater: _theater, ...slot }) => slot)))}` : '';

/**
 * 用户在日程面板上的修改：在库里最新的那份上改，不把界面手里的整份写回。等确认、选图期间小剧场可能刚写好，角色也可能改过日程。
 * change 拿到的和返回的都带固定约定，与界面看到的一致；返回 null 表示要改的已经不在，不写入。
 */
export async function updateShownSchedule(shown: DailySchedule, change: (latest: DailySchedule) => DailySchedule | null): Promise<DailySchedule | null> {
    const fixed = shown.slots.filter(slot => slot.contractSourceId).map(({ contractReplacedSlots: _, ...slot }) => slot);
    const saved = await DB.updateDailySchedule(shown.charId, shown.date, current => {
        const changed = change(overlayContractSlots(current, fixed));
        return changed && stripContractSlots(changed);
    });
    return saved && overlayContractSlots(saved, fixed);
}

/**
 * 用户手动添加的普通时段，按开始时间归位。同一时刻已有时段（含固定约定）时返回 null：
 * 「正在进行」只认同一时刻的最后一条，固定约定会盖住普通时段，加进去也看不到或不生效。
 */
export function addDailyScheduleSlot(schedule: DailySchedule, slot: ScheduleSlot): DailySchedule | null {
    if (schedule.slots.some(existing => byStartTime(existing, slot) === 0)) return null;
    return { ...schedule, slots: [...schedule.slots, slot].sort(byStartTime) };
}

export function editDailyScheduleSlot(schedule: DailySchedule, index: number, edits: ScheduleSlot): DailySchedule {
    const previous = schedule.slots[index];
    if (!previous || previous.contractSourceId) return schedule;
    const slot = { ...previous, ...edits };
    if (slot.activity !== previous.activity || slot.description !== previous.description
        || slot.location !== previous.location || slot.homePosition !== previous.homePosition) {
        delete slot.innerThought;
        delete slot.theater;
    }
    const slots = [...schedule.slots];
    slots[index] = slot;
    // 移到已有约定的时刻时，和下次从库中读取一样，立即由固定约定占位。
    return overlayContractSlots({ ...schedule, slots }, slots.filter(s => s.contractSourceId));
}
