import { describe, expect, it } from 'vitest';
import type { LifeRecord, LifeRecordSettings, MedPlan } from '../types';
import {
  LIFE_REMINDER_DEFAULT_TEXT, buildLifeReminderDrafts, evaluateLifeReminder, parseLifeReminderRecord,
  parseLifeReminderTarget, waterReminderTimes, type LifeReminderRecord,
} from './lifeReminderCore';
import { classifyTaskRow } from './amsgTaskKinds';

const TODAY = '2026-12-10';
const plan = (extra: Partial<MedPlan> = {}): MedPlan => ({
  id: 'p1', name: '维生素D', time: '08:00', enabled: true, createdAt: 0, startDate: '2026-12-01',
  reminder: { sender: 'app' }, ...extra,
});
const taken = (date: string, extra: Partial<LifeRecord> = {}): LifeRecord => ({
  id: `t-${date}`, module: 'med', kind: 'taken', date, timestamp: 1, payload: { name: '维生素D', planId: 'p1' },
  recordedBy: 'user', reviewStatus: 'confirmed', ...extra,
});
const drink = (amountMl: number, extra: Partial<LifeRecord> = {}): LifeRecord => ({
  id: `w-${amountMl}`, module: 'water', kind: 'drink', date: TODAY, timestamp: 1, payload: { amountMl },
  recordedBy: 'user', reviewStatus: 'confirmed', ...extra,
});
const water = (extra: Partial<LifeRecordSettings> = {}): LifeRecordSettings => ({
  id: 'main', waterReminder: { enabled: true, sender: 'app', start: '09:00', end: '21:00', intervalMinutes: 120 }, ...extra,
});
const drafts = (input: { plans?: MedPlan[]; settings?: LifeRecordSettings | null; records?: LifeRecord[]; known?: string[] }) =>
  buildLifeReminderDrafts({
    scope: 'default', plans: input.plans ?? [], settings: input.settings ?? null, records: input.records ?? [], today: TODAY,
    resolveSender: sender => (input.known ?? []).includes(sender) ? sender : 'app',
  });
/** 走一遍真实的上传形状：序列化再解析，和 Worker 读到的一样。 */
const onCloud = (input: Parameters<typeof drafts>[0]): LifeReminderRecord => {
  const { times: _times, ...facts } = drafts(input)[0];
  return parseLifeReminderRecord(JSON.stringify({ ...facts, taskUuids: ['t1'], tzId: 'Asia/Shanghai' }))!;
};

describe('waterReminderTimes', () => {
  it('含起止两头，末尾不足一个间隔就停在前一次', () => {
    expect(waterReminderTimes('09:00', '21:00', 120)).toEqual(['09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00']);
    expect(waterReminderTimes('09:30', '12:00', 90)).toEqual(['09:30', '11:00']);
  });
  it('时间填反、格式不对或间隔太密时没有提醒', () => {
    expect(waterReminderTimes('21:00', '09:00', 120)).toEqual([]);
    expect(waterReminderTimes('', '21:00', 120)).toEqual([]);
    expect(waterReminderTimes('09:00', '21:00', 0)).toEqual([]);
  });
});

describe('该有哪些提醒', () => {
  it('没开、停用、疗程已结束、时间不是钟点的计划都没有提醒', () => {
    expect(drafts({ plans: [
      plan({ reminder: undefined }), plan({ enabled: false }), plan({ time: '午饭后' }),
      plan({ planKind: 'course', endDate: '2026-12-09' }),
    ] })).toEqual([]);
  });
  it('收起便签后对应的提醒一起停', () => {
    expect(drafts({ plans: [plan()], settings: water({ hiddenModules: ['med', 'water'] }) })).toEqual([]);
  });
  it('选的角色不可用时换成应用通知', () => {
    const plans = [plan({ reminder: { sender: 'c1' } })];
    expect(drafts({ plans, known: ['c1'] })[0].sender).toBe('c1');
    expect(drafts({ plans })[0].sender).toBe('app');
  });
  it('默认通知不写药名，锁屏上看不出用的什么药', () => {
    expect(drafts({ plans: [plan()] })[0].text).toBe(LIFE_REMINDER_DEFAULT_TEXT.med);
    expect(LIFE_REMINDER_DEFAULT_TEXT.med).not.toContain('维生素D');
  });
  it('备注不上传', () => {
    expect(JSON.stringify(drafts({ plans: [plan({ note: '私人备注' })] }))).not.toContain('私人备注');
  });
});

describe('用药提醒到点判断', () => {
  it('今天没打卡就响，打过卡就不响，第二天恢复', () => {
    expect(evaluateLifeReminder(onCloud({ plans: [plan()] }), TODAY).due).toBe(true);
    const done = onCloud({ plans: [plan()], records: [taken(TODAY)] });
    expect(evaluateLifeReminder(done, TODAY)).toEqual({ due: false, reason: 'done' });
    expect(evaluateLifeReminder(done, '2026-12-11').due).toBe(true);
  });
  it('被否决的代记不算打卡', () => {
    expect(evaluateLifeReminder(onCloud({ plans: [plan()], records: [taken(TODAY, { reviewStatus: 'rejected' })] }), TODAY).due).toBe(true);
  });
  it('每 3 天一次的计划只在计划日响', () => {
    const record = onCloud({ plans: [plan({ intervalDays: 3 })] }); // 12-01、04、07、10
    expect(evaluateLifeReminder(record, '2026-12-10').due).toBe(true);
    expect(evaluateLifeReminder(record, '2026-12-11')).toEqual({ due: false, reason: 'not-scheduled' });
    expect(evaluateLifeReminder(record, '2026-12-13').due).toBe(true);
  });
  it('顺延的计划按最近一次打卡重算，漏了就每天提醒到打卡为止', () => {
    const record = onCloud({ plans: [plan({ intervalDays: 3, carryForward: true })], records: [taken('2026-12-05'), taken('2026-12-08')] });
    expect(evaluateLifeReminder(record, '2026-12-10').due).toBe(false); // 08 打过卡，下次 11
    expect(evaluateLifeReminder(record, '2026-12-11').due).toBe(true);
    const late = evaluateLifeReminder(record, '2026-12-12');
    expect(late.due && late.instruction).toContain('没有记录不代表漏服');
  });
  it('疗程过了结束日不再响', () => {
    expect(evaluateLifeReminder(onCloud({ plans: [plan({ planKind: 'course', endDate: TODAY })] }), '2026-12-11').due).toBe(false);
  });
});

describe('饮水提醒到点判断', () => {
  it('喝够目标当天不再响，第二天重新算', () => {
    const record = onCloud({ settings: water(), records: [drink(1000), drink(600)] });
    expect(evaluateLifeReminder(record, TODAY)).toEqual({ due: false, reason: 'done' });
    const next = evaluateLifeReminder(record, '2026-12-11');
    expect(next.due && next.instruction).toContain('今天记录了 0ml');
  });
  it('没喝够时把进度告诉角色，被否决的不算', () => {
    const result = evaluateLifeReminder(onCloud({ settings: water(), records: [drink(500), drink(1500, { reviewStatus: 'rejected' })] }), TODAY);
    expect(result.due && result.instruction).toContain('今天记录了 500ml，目标 1600ml');
  });
});

it('关掉后留下的空壳和坏数据都读不出提醒', () => {
  for (const value of ['{}', '', undefined, 'x', '{"v":1,"type":"med"}']) expect(parseLifeReminderRecord(value)).toBeNull();
});
it('提醒任务不进主动消息清单、不占名额', () => {
  expect(classifyTaskRow({ messageSubtype: 'life-reminder' })).toBe('background-job');
  expect(classifyTaskRow({ metadata: { amsgLifeReminder: 'default:water' } })).toBe('background-job');
});
it('只认自己的通知目标', () => {
  expect(parseLifeReminderTarget('app:life_record:med')).toBe('med');
  expect(parseLifeReminderTarget('app:life_record:other')).toBeNull();
  expect(parseLifeReminderTarget('char-1')).toBeNull();
});
