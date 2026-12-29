import { afterEach, expect, it, vi } from 'vitest';
import type { Anniversary, Task } from '../types';
import { DB } from './db';
import { addDailyScheduleSlot, editDailyScheduleSlot, getLocalDailySchedule, updateShownSchedule } from './dailySchedule';
import { CONTRACT_APPOINTMENTS_CHANGED, contractSlotsForDay, contractTimestamp, findContractConflict, previewContractAppointment } from './contractAppointments';
import { ChatParser } from './chatParser';
import { applyScheduleChanges } from './scheduleChange';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const make = (id: string, charId = 'clock'): Anniversary => ({
    id, title: '我的私人标题', charId, date: '2028-01-02',
    appointment: { charId, time: '00:30', timeZone: 'Asia/Shanghai', activity: '一起看电影' },
});

it('按记录时区确定真实时刻，处理跨年、夏令时跳过和重复的分钟', () => {
    const entry = make('a');
    expect(previewContractAppointment(entry.date, entry.appointment!, { customTimezoneEnabled: true, customTimezone: 'America/Los_Angeles' }))
        .toEqual({ date: '2028-01-01', time: '08:30' });
    expect(contractTimestamp('2026-03-08', '02:30', 'America/New_York')).toBeNaN();
    expect(contractTimestamp('2026-11-01', '01:30', 'America/New_York')).toBe(Date.parse('2026-11-01T05:30Z'));
    const annual: Anniversary = { ...entry, date: '2024-02-29', kind: 'annual' };
    expect(contractSlotsForDay([annual, { ...annual, kind: 'elapsed', id: 'elapsed' }], 'clock', '2027-02-27', 'America/Los_Angeles'))
        .toEqual([expect.objectContaining({ activity: '一起看电影', startTime: '08:30', contractSourceId: 'anniversary:a' })]);
});

it('同一时刻跨区占位冲突，跨年对应的年约也参与校验', () => {
    const entry = { ...make('a'), date: '2028-01-01', kind: 'annual' as const };
    const other = { ...make('b'), date: '2031-12-31', appointment: { ...entry.appointment!, timeZone: 'UTC', time: '16:30' } };
    expect(findContractConflict(other, [], [entry])).toBe(true);
    expect(findContractConflict(entry, [], [other])).toBe(true);
    expect(findContractConflict({ ...other, appointment: { ...other.appointment, charId: 'other' } }, [], [entry])).toBe(false);
});

it('固定时段按读取时的约定覆盖，改期/取消准确还原被遮住的普通时段', async () => {
    const entry = make('overlay', 'overlay-role');
    const after = new Date('2028-01-01T16:31Z');
    const read = () => getLocalDailySchedule(entry.charId, after, 'America/Los_Angeles');
    await DB.saveAnniversary(entry);
    expect((await read())?.generatedAt).toBe(0);
    const base = { id: 'overlay-role_2028-01-01', date: '2028-01-01', generatedAt: after.getTime(), charId: entry.charId,
        slots: [{ startTime: '08:30', activity: '早餐' }, { startTime: '16:00', activity: '散步' }] };
    await DB.saveDailySchedule(base);
    const projected = (await read())!;
    expect(projected.slots.map(s => s.activity)).toEqual(['一起看电影', '散步']);
    expect(applyScheduleChanges(projected, [{startTime:'08:30', activity:'睡觉'}], { customTimezoneEnabled: true, customTimezone: 'America/Los_Angeles' }, after).rejectedCount).toBe(1);
    await DB.saveDailySchedule({ ...projected, coverImage: 'new cover' });
    await DB.saveAnniversary({ ...entry, appointment: { ...entry.appointment!, time: '01:30' } });
    expect((await read())?.slots.map(s => s.activity)).toEqual(['早餐', '一起看电影', '散步']);
    await DB.deleteAnniversary(entry.id);
    expect(await read()).toEqual({ ...base, coverImage: 'new cover' });
});

it('面板上删除时段按库里最新的改：固定约定不写进日程，被它占住的时段还在', async () => {
    const entry = make('shown-edit', 'shown-edit-role');
    const at = new Date('2028-01-01T16:31Z');
    const read = () => getLocalDailySchedule(entry.charId, at, 'America/Los_Angeles');
    const covered = { startTime: '08:30', activity: '早餐' }, walk = { startTime: '16:00', activity: '散步' }, dinner = { startTime: '19:00', activity: '晚饭' };
    await DB.saveAnniversary(entry);
    await DB.saveDailySchedule({ id: entry.charId + '_2028-01-01', date: '2028-01-01', charId: entry.charId, generatedAt: at.getTime(), slots: [covered, walk, dinner] });
    const updated = await updateShownSchedule((await read())!, latest => ({ ...latest, slots: latest.slots.filter(slot => slot.activity !== '散步') }));
    expect(updated).toEqual(await read());
    expect(updated!.slots.map(slot => slot.activity)).toEqual(['一起看电影', '晚饭']);
    expect((await DB.getDailySchedule(entry.charId, '2028-01-01'))!.slots).toEqual([covered, dinner]);
});

it('面板上添加时段按时间归位、固定约定不写进日程；与现有时段或约定同一时刻时不写入', async () => {
    const entry = make('shown-add', 'shown-add-role');
    const at = new Date('2028-01-01T16:31Z');
    const read = () => getLocalDailySchedule(entry.charId, at, 'America/Los_Angeles');
    const early = { startTime: '7:00', activity: '看书' }, dinner = { startTime: '19:00', activity: '晚饭' }, gym = { startTime: '15:00', activity: '健身' };
    await DB.saveAnniversary(entry);
    await DB.saveDailySchedule({ id: entry.charId + '_2028-01-01', date: '2028-01-01', charId: entry.charId, generatedAt: at.getTime(), slots: [early, dinner] });
    const add = async (slot: typeof gym) => updateShownSchedule((await read())!, latest => addDailyScheduleSlot(latest, slot));

    expect((await add(gym))!.slots.map(slot => slot.activity)).toEqual(['看书', '一起看电影', '健身', '晚饭']);
    for (const startTime of ['07:00', '08:30', '15:00']) expect(await add({ startTime, activity: '重复' })).toBeNull();
    expect((await DB.getDailySchedule(entry.charId, '2028-01-01'))!.slots).toEqual([early, gym, dinner]);
});

it('跨表并发确认同一约定只成功一次，另一角色的私事不进入查询', async () => {
    const entry = make('atomic-a', 'atomic-role');
    const task: Task = { id: 'atomic-t', title: '同一时间', deadline: entry.date, supervisorId: entry.charId, tone:'gentle',
        createdAt:0, isCompleted:false, appointment: entry.appointment };
    await DB.saveAnniversary(make('unrelated', 'unrelated-role'));
    const results = await Promise.allSettled([DB.saveAnniversary(entry), DB.saveTask(task)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: expect.objectContaining({ message: expect.stringContaining('已有固定约定') }) });
    expect(await DB.getContractRecords(entry.charId)).toHaveLength(1);
});

it('手改时间与固定约定重合时，保存前后均显示约定，撤销后按时间恢复所有普通项', async () => {
    const entry = make('edit-overlap', 'edit-overlap-role');
    const at = new Date('2028-01-01T16:31Z');
    const read = () => getLocalDailySchedule(entry.charId, at, 'America/Los_Angeles');
    const early = { startTime: '07:00', activity: '看书' };
    const original = { startTime: '8:30', activity: '散步', innerThought: '今天想慢点走' };
    const late = { startTime: '12:00', activity: '午餐' };
    await DB.saveAnniversary(entry);
    await DB.saveDailySchedule({ id: entry.charId + '_2028-01-01', date: '2028-01-01', charId: entry.charId,
        generatedAt: at.getTime(), slots: [early, original, late] });

    const projected = (await read())!;
    expect(editDailyScheduleSlot(projected, 1, early)).toBe(projected);
    const moved = { ...early, startTime: '08:30' };
    const edited = editDailyScheduleSlot(projected, 0, moved);
    expect(edited.slots).toEqual([expect.objectContaining({
        activity: '一起看电影', contractReplacedSlots: [moved, original],
    }), late]);
    await DB.saveDailySchedule(edited);
    expect(await read()).toEqual(edited);
    await DB.deleteAnniversary(entry.id);
    expect((await read())?.slots).toEqual([moved, original, late]);
});

it('修改私人标题不使角色日程失效，换人时准确通知原角色和新角色', async () => {
    const target = new EventTarget(), onChange = vi.fn();
    vi.stubGlobal('window', target);
    target.addEventListener(CONTRACT_APPOINTMENTS_CHANGED, onChange);
    const entry = make('binding-change', 'initial-char');
    await DB.saveAnniversary(entry);
    expect(onChange).toHaveBeenCalledTimes(1);
    await DB.saveAnniversary({ ...entry, title: '换一个只有自己能看到的标题' });
    expect(onChange).toHaveBeenCalledTimes(1);
    await DB.saveAnniversary({ ...entry, appointment: { ...entry.appointment!, charId: 'next-char' } });
    expect(onChange.mock.calls[1][0].detail.charIds).toEqual(['initial-char', 'next-char']);
    await DB.deleteAnniversary(entry.id);
    expect(onChange.mock.calls[2][0].detail.charIds).toEqual(['next-char']);
});

it('聊天中的未来时刻在用户确认前只是一项提议，只有日期的旧标签照常记入', async () => {
    const charId = 'proposal-test';
    const receive = () => ChatParser.parseAndExecuteActions('见面吧。[[ACTION:ADD_EVENT | 看展 | 2099-05-01 13:00]][[ACTION:ADD_EVENT | 节日 | 2099-05-02]]',
        charId, 'TA', vi.fn(), undefined, 'Europe/Paris', undefined, { activeMsg2: { messageId: 'proposal-delivery' } });
    await receive();
    const events = (await DB.getAllAnniversaries()).filter(a => a.charId === charId);
    expect(events).toHaveLength(2);
    const proposal = events.find(e => e.title === '看展')!;
    expect(proposal.proposedAppointment?.activity).toBe('看展');
    expect(contractTimestamp(proposal.date, proposal.proposedAppointment!.time, proposal.proposedAppointment!.timeZone)).toBe(contractTimestamp('2099-05-01','13:00','Europe/Paris'));
    expect(await DB.getContractRecords(charId)).toEqual([]);
    await DB.saveAnniversary({ ...proposal, appointment: proposal.proposedAppointment, proposedAppointment: undefined }, true);
    await receive();
    expect(await DB.getContractRecords(charId)).toHaveLength(1);
    expect((await DB.getAllAnniversaries()).filter(a => a.charId === charId)).toHaveLength(2);
    expect(events.find(e => e.title === '节日')).toMatchObject({ date: '2099-05-02' });
});
