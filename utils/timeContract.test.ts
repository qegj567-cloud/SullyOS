import { beforeEach, expect, it } from 'vitest';
import { applyHabitCheckIn, canCheckInToday, isCapsuleUnlocked, isPersonalTodo, pactCharId, pickFeaturedAnniversary, resolveTaskPactKind, calendarEntries, describeAnniversary, resolveTimeContractTheme, shiftCalendarMonth, taskDeadlineLabel } from './timeContract';
import { DB } from './db';
import type { Anniversary, Task } from '../types';

it('兼容旧待办、监督目标及相约；打卡同日幂等、达标后封册', () => {
    const task: Task = {id:'p',title:'读一页',supervisorId:'',tone:'gentle',createdAt:0,isCompleted:false};
    expect(isPersonalTodo(task)).toBe(true);
    expect(isPersonalTodo({...task,checkInDates:['2026-12-01']})).toBe(true);
    expect(resolveTaskPactKind({...task,supervisorId:'old'})).toBe('goal');
    const booking = {...task,appointment:{charId:'role',time:'09:30',activity:'出发',timeZone:'UTC'}};
    expect(resolveTaskPactKind(booking)).toBe('appointment');
    expect(pactCharId(booking)).toBe('role');
    const first = applyHabitCheckIn({...task,pactKind:'habit',targetCount:2}, '2026-12-01');
    expect(applyHabitCheckIn(first,'2026-12-01')).toBe(first);
    const done = applyHabitCheckIn(first,'2026-12-02',42);
    expect(done).toMatchObject({isCompleted:true,completedAt:42,checkInDates:['2026-12-01','2026-12-02']});
    expect(canCheckInToday(done,'2026-12-03')).toBe(false);
    const capsule = {...task,pactKind:'capsule' as const,deadline:'2026-12-02'};
    expect(isCapsuleUnlocked(capsule,'2026-12-01')).toBe(false);
    expect(isCapsuleUnlocked(capsule,'2026-12-02')).toBe(true);
});

it('只采用本分册的有效置顶，失效时回到自动封面', () => {
    const a: Anniversary = {id:'a',charId:'one',title:'初见',date:'2020-01-01',kind:'elapsed'};
    const b = {...a,id:'b',charId:'two',kind:'once' as const};
    const choose = (scope:string,pins:Record<string,string>)=>pickFeaturedAnniversary([a,b],'2026-12-02',scope,'one',pins)?.id;
    expect(choose('all',{all:'b'})).toBe('b');
    expect(choose('one',{one:'b'})).toBe('a');
    expect(choose('all',{all:'gone'})).toBe('a');
});

beforeEach(() => localStorage.clear());

it('uses calendar months across year boundaries and leap February', () => {
    expect(shiftCalendarMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftCalendarMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftCalendarMonth('2024-03', -1)).toBe('2024-02');
});

it('keeps dated pending tasks and anniversaries separate, excluding invalid/undated/completed tasks', () => {
    const anniversaries = [{ id: 'a', title: '纪念日', date: '2024-02-29', charId: '' }, { id: 'bad', date: '2026-02-29' }] as Anniversary[];
    const tasks = [{ id: 't', title: '待办', deadline: '2024-02-29', isCompleted: false }, { id: 'done', deadline: '2024-02-29', isCompleted: true }, { id: 'undated' }] as Task[];
    expect(calendarEntries(anniversaries, tasks).map(e => [e.id, e.kind, e.date])).toEqual([
        ['a', 'anniversary', '2024-02-29'], ['t', 'task', '2024-02-29'],
    ]);
    expect(tasks).toHaveLength(3);
});

it('honors unified appearance before legacy settings and rejects free-form values', () => {
    localStorage.setItem('schedule_app_theme', 'soft');
    expect(resolveTimeContractTheme()).toBe('soft');
    expect(resolveTimeContractTheme('minimal')).toBe('minimal');
    expect(resolveTimeContractTheme('system')).toBe('system');
    localStorage.setItem('schedule_app_theme', 'private-user-theme');
    expect(resolveTimeContractTheme('secret-url')).toBe('system');
});

it('projects annual dates from the first occurrence, including past months and leap-day anniversaries', () => {
    const event: Anniversary = { id: 'a', charId: '', title: '生日', date: '2020-02-29', kind: 'annual' };
    expect(describeAnniversary(event, '2025-02-28')).toMatchObject({ state: 'today', date: '2025-02-28', days: 0 });
    expect(describeAnniversary(event, '2027-03-01')).toMatchObject({ state: 'future', date: '2028-02-29', days: 365 });
    expect(calendarEntries([event], [], '2024-02')[0]?.date).toBe('2024-02-29');
    expect(calendarEntries([event], [], '2025-02')[0]?.date).toBe('2025-02-28');
    expect(calendarEntries([event], [], '2019-02')).toEqual([]);
    expect(describeAnniversary({ ...event, kind: undefined }, '2025-03-01').state).toBe('past');
});

it('counts elapsed calendar days across a DST weekend and displays the start only once in the calendar', () => {
    const event: Anniversary = { id: 'e', charId: '', title: '相识', date: '2025-03-08', kind: 'elapsed' };
    expect(describeAnniversary(event, '2025-03-07')).toMatchObject({ state: 'future', days: 1 });
    expect(describeAnniversary(event, event.date)).toMatchObject({ state: 'elapsed', days: 0, label: '从今天开始' });
    expect(describeAnniversary(event, '2025-03-10')).toMatchObject({ state: 'elapsed', days: 2 });
    expect(calendarEntries([event], [], '2025-03').map(e => e.date)).toEqual([event.date]);
    expect(calendarEntries([event], [], '2025-04')).toEqual([]);
});

it('describes deadlines by local calendar days, and only marks unfinished tasks overdue', () => {
    const task = { deadline: '2026-11-01', isCompleted: false };
    expect(taskDeadlineLabel(task, '2026-10-30')).toBe('还有 2 天截止');
    expect(taskDeadlineLabel(task, '2026-11-01')).toBe('今天截止');
    expect(taskDeadlineLabel(task, '2026-11-02')).toBe('已逾期 1 天');
    expect(taskDeadlineLabel({ ...task, isCompleted: true }, '2026-11-02')).toBe('截止日已过 1 天');
    expect(taskDeadlineLabel({ isCompleted: false }, '2026-11-01')).toBe('未设截止日期');
});

it('同一份打卡状态只能提交一次，见证与私聊通知一起落库，过期结果不会复活已删除的任务', async () => {
    const task: Task = {id:'witness-check', title:'共读', tone:'gentle', supervisorId:'witness-role',
        pactKind:'habit', targetCount:1, isCompleted:false, createdAt:1};
    await DB.saveTask(task);
    const next = applyHabitCheckIn(task,'2026-12-02',2);
    const writes = await Promise.allSettled([DB.saveTask(next,task), DB.saveTask(next,task)]);
    expect(writes.filter(w=>w.status === 'fulfilled')).toHaveLength(1);
    expect(await DB.saveTaskWitness(next,'读完了','witness-role','见证通知')).toBe(true);
    expect(await DB.saveTaskWitness(next,'重复','witness-role','重复通知')).toBe(false);
    const saved = (await DB.getAllTasks()).find(t=>t.id===task.id)!;
    expect(saved.witnessNote).toBe('读完了');
    await DB.deleteTask(task.id);
    expect(await DB.saveTaskWitness(saved,'迟到','witness-role','迟到通知')).toBe(false);
    const messages = await DB.getMessagesByCharId('witness-role',true);
    expect(messages.map(m=>[m.type,m.metadata.contractCard.body])).toEqual([['contract_card','读完了']]);
    for (const m of messages) await DB.deleteMessage(m.id!);
});

it('persists and deletes completed tasks and anniversaries before resolving', async () => {
    const task = { id: 'contract-completed', title: '已完成', supervisorId: '', tone: 'gentle', isCompleted: true, createdAt: 1, deadline: '2026-11-27' } as Task;
    await DB.saveTask(task);
    expect((await DB.getAllTasks()).find(t => t.id === task.id)).toEqual(task);
    await DB.deleteTask(task.id);
    expect((await DB.getAllTasks()).some(t => t.id === task.id)).toBe(false);
    const event = { id: 'contract-event', title: '纪念日', date: '2026-11-27', charId: '' };
    await DB.saveAnniversary(event);
    expect((await DB.getAllAnniversaries()).find(a => a.id === event.id)).toEqual(event);
    await DB.deleteAnniversary(event.id);
    expect((await DB.getAllAnniversaries()).some(a => a.id === event.id)).toBe(false);
});
