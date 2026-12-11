import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./db', () => ({
    DB: {
        getDailySchedule: vi.fn(),
        getContractRecords: vi.fn(async () => []),
        saveDailySchedule: vi.fn(),
        deleteDailySchedule: vi.fn(),
    },
}));

import { DB } from './db';
import { editDailyScheduleSlot, getDailyScheduleForChar, getLocalDailySchedule } from './dailySchedule';
import { resolveScheduleSlots } from './scheduleInjection';
import type { CharacterProfile, DailySchedule } from '../types';

const originalTimeZone = process.env.TZ;
const getSchedule = vi.mocked(DB.getDailySchedule);
const saveSchedule = vi.mocked(DB.saveDailySchedule);
const deleteSchedule = vi.mocked(DB.deleteDailySchedule);

afterAll(() => {
    if (originalTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimeZone;
});

beforeEach(() => {
    process.env.TZ = 'Asia/Shanghai';
    getSchedule.mockReset();
    saveSchedule.mockReset();
    deleteSchedule.mockReset();
});

const schedule = (date: string, generatedAt: number): DailySchedule => ({
    id: `char-1_${date}`,
    charId: 'char-1',
    date,
    slots: [{ startTime: '08:00', activity: '早餐' }],
    generatedAt,
});

describe('local daily schedule compatibility', () => {
    const losAngelesChar = {
        id: 'char-1',
        customTimezoneEnabled: true,
        customTimezone: 'America/Los_Angeles',
    } as CharacterProfile;

    it('loads the character-local date key instead of the phone date', async () => {
        const at = new Date('2026-07-20T16:30:00.000Z'); // 北京 7/21 00:30，洛杉矶 7/20 09:30
        const current = schedule('2026-07-20', at.getTime());
        getSchedule.mockResolvedValueOnce(current);

        await expect(getDailyScheduleForChar(losAngelesChar, at)).resolves.toBe(current);
        expect(getSchedule).toHaveBeenCalledWith('char-1', '2026-07-20');
    });

    it('rekeys a phone-date record when generatedAt belongs to the character-local day', async () => {
        const at = new Date('2026-07-20T16:30:00.000Z');
        const phoneKeyed = schedule('2026-07-21', at.getTime());
        getSchedule.mockResolvedValueOnce(null).mockResolvedValueOnce(phoneKeyed);

        const result = await getDailyScheduleForChar(losAngelesChar, at);
        expect(getSchedule).toHaveBeenNthCalledWith(1, 'char-1', '2026-07-20');
        expect(getSchedule).toHaveBeenNthCalledWith(2, 'char-1', '2026-07-21');
        expect(result?.date).toBe('2026-07-20');
        expect(saveSchedule).toHaveBeenCalledWith(expect.objectContaining({
            id: 'char-1_2026-07-20',
            date: '2026-07-20',
        }));
    });

    it('loads the China-local key directly', async () => {
        const at = new Date('2026-07-20T16:30:00.000Z'); // 北京 7/21 00:30
        const current = schedule('2026-07-21', at.getTime());
        getSchedule.mockResolvedValueOnce(current);

        await expect(getLocalDailySchedule('char-1', at)).resolves.toBe(current);
        expect(getSchedule).toHaveBeenCalledWith('char-1', '2026-07-21');
        expect(saveSchedule).not.toHaveBeenCalled();
    });

    it('读取旧乱序日程时恢复聊天的当前与下一项，同一时间保留原顺序', async () => {
        const at = new Date(2026, 6, 21, 10, 30);
        const current = schedule('2026-07-21', at.getTime());
        const evening = { startTime: '19:00', activity: '晚饭' };
        const early = { startTime: '8:00', activity: '早餐' };
        const walk = { startTime: '10:00', activity: '散步' };
        const park = { startTime: '10:00', activity: '到公园' };
        current.slots = [evening, walk, park, early];
        getSchedule.mockResolvedValueOnce(current);

        const result = await getLocalDailySchedule('char-1', at);
        expect(result?.slots).toEqual([early, walk, park, evening]);
        expect(resolveScheduleSlots(result, at)).toEqual({ current: park, next: evening });
        expect(current.slots).toEqual([evening, walk, park, early]);
        expect(saveSchedule).not.toHaveBeenCalled();
    });

    it('编辑开始时间立即移到对应位置，同行的地点、独白和小剧场仍跟随活动', () => {
        const current = schedule('2026-07-21', 1);
        const outing = { startTime: '07:00', activity: '看展', location: '美术馆', innerThought: '想去看画',
            theater: { lines: [], generatedAt: 1 } };
        const lunch = { startTime: '12:00', activity: '午餐' };
        current.slots = [outing, lunch];

        const later = editDailyScheduleSlot(current, 0, { startTime: '18:00', activity: '看展' });
        expect(later.slots).toEqual([lunch, { ...outing, startTime: '18:00' }]);
        expect(resolveScheduleSlots(later, new Date(2026, 6, 21, 13))).toEqual({ current: lunch, next: later.slots[1] });
        const earlier = editDailyScheduleSlot(later, 1, { startTime: '06:30', activity: '晨跑' });
        expect(earlier.slots).toEqual([{ startTime: '06:30', activity: '晨跑', location: '美术馆' }, lunch]);
        expect(current.slots).toEqual([outing, lunch]);
    });

    it('rekeys a legacy UTC record only when generated on the current local day', async () => {
        const at = new Date('2026-07-20T16:30:00.000Z');
        const legacy = schedule('2026-07-20', at.getTime());
        getSchedule.mockResolvedValueOnce(null).mockResolvedValueOnce(legacy);

        const result = await getLocalDailySchedule('char-1', at);
        expect(result?.date).toBe('2026-07-21');
        expect(result?.id).toBe('char-1_2026-07-21');
        expect(saveSchedule).toHaveBeenCalledWith(expect.objectContaining({
            id: 'char-1_2026-07-21',
            date: '2026-07-21',
        }));
    });

    it('迁移是搬走旧 key，不是留一份副本', async () => {
        const at = new Date('2026-07-20T16:30:00.000Z');
        const phoneKeyed = schedule('2026-07-21', at.getTime());
        getSchedule.mockResolvedValueOnce(null).mockResolvedValueOnce(phoneKeyed);

        await getDailyScheduleForChar(losAngelesChar, at);

        // 留着 char-1_2026-07-21 的话，等洛杉矶日历翻到 7/21 会被再取一次，
        // 同一份日程就被当成 7/20 和 7/21 两天用了。
        expect(deleteSchedule).toHaveBeenCalledWith('char-1', '2026-07-21');
    });

    it('key 撞上了但内容是角色那边昨天生成的，不能直接拿来用', async () => {
        // 开自定义时区之前按手机日写下 char-1_2026-07-21：
        // 写入那刻北京是 7/21 00:30，洛杉矶还是 7/20 09:30。
        const writtenAt = new Date('2026-07-20T16:30:00.000Z');
        const staleButSameKey = schedule('2026-07-21', writtenAt.getTime());
        // 读取时洛杉矶已经翻到 7/21，localKey 正好等于那份残留记录的 key。
        const readAt = new Date('2026-07-21T18:00:00.000Z'); // 洛杉矶 7/21 11:00
        getSchedule.mockResolvedValue(staleButSameKey);

        await expect(getDailyScheduleForChar(losAngelesChar, readAt)).resolves.toBeNull();
        expect(saveSchedule).not.toHaveBeenCalled();
    });

    it('does not rewrite a genuinely historical legacy record', async () => {
        const at = new Date('2026-07-20T16:30:00.000Z');
        const historical = schedule('2026-07-20', new Date('2026-07-20T02:00:00.000Z').getTime());
        getSchedule.mockResolvedValueOnce(null).mockResolvedValueOnce(historical);

        await expect(getLocalDailySchedule('char-1', at)).resolves.toBeNull();
        expect(saveSchedule).not.toHaveBeenCalled();
    });
});
