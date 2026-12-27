/**
 * 用药和饮水提醒：客户端与 Worker 共用的约定（见 docs/life-reminders.md）。
 *
 * 每个提醒在云端有一份记录（client_state），每个钟点有一条每天重复的任务。到点时 Worker 读记录
 * 判断这一次要不要响：关掉了、今天不用服药、已经打卡、水已喝够，都安静跳过。
 *
 * 会打进 Worker bundle，不能引入浏览器依赖。
 */
import type { LifeRecord, LifeRecordSettings, MedPlan } from '../types';
import { buildMedSchedule, medPlanStart } from './medSchedule';

/** 云端记录所在的命名空间，key 是提醒编号。 */
export const LIFE_REMINDER_NAMESPACE = 'amsg:life-reminder';
/** 应用通知的 emitResult 结果名。通知本身就是全部内容，客户端收到只需销账。 */
export const LIFE_REMINDER_RESULT_KIND = 'life-reminder';
/**
 * 应用通知占用推送里「角色编号」那一格的目标。各平台点通知时只带得回这一格，
 * 客户端认出前缀就打开生活记录对应的一页，不当角色找。
 */
export const LIFE_REMINDER_TARGET_PREFIX = 'app:life_record:';
export const lifeReminderTarget = (type: LifeReminderType): string => LIFE_REMINDER_TARGET_PREFIX + type;
export const parseLifeReminderTarget = (target: unknown): LifeReminderType | null =>
  target === lifeReminderTarget('med') ? 'med' : target === lifeReminderTarget('water') ? 'water' : null;

export const LIFE_REMINDER_NOTICE_TITLE = '生活记录';
export const LIFE_REMINDER_DEFAULT_TEXT: Record<LifeReminderType, string> = {
  // 锁屏上谁都看得到，默认不写药名。
  med: '已到用药时间，请查看药盒。',
  water: '已到饮水时间，请补充水分。',
};
export const LIFE_REMINDER_TEXT_MAX = 100;

export type LifeReminderType = 'med' | 'water';
/** 应用自己发通知，或者交给某个角色（值是角色编号）。 */
export type LifeReminderSender = 'app' | string;

export const DEFAULT_WATER_GOAL_ML = 1600;
export const WATER_REMINDER_INTERVALS = [60, 90, 120, 180, 240] as const;
export const DEFAULT_WATER_REMINDER = { start: '09:00', end: '21:00', intervalMinutes: 120 } as const;

export interface LifeReminderRecord {
  v: 1;
  id: string;
  type: LifeReminderType;
  sender: LifeReminderSender;
  /** 应用通知的正文；角色没说成时也用它兜底。 */
  text: string;
  /** 现在有效的任务。改时间、换发送方后没取消掉的旧任务不在里面，到点直接跳过。 */
  taskUuids: string[];
  /** 判断「今天」用的时区：排任务时的设备时区。 */
  tzId: string;
  med?: { plan: MedPlan; takenDates: string[] };
  water?: { goalMl: number; date: string; ml: number };
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const toMinutes = (time: string): number | null => {
  const m = TIME_RE.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const isReminderTime = (time: unknown): time is string => typeof time === 'string' && TIME_RE.test(time);

/** 饮水提醒每天响的钟点，含起止两头；时间填得不对时返回空。 */
export const waterReminderTimes = (start: string, end: string, intervalMinutes: number): string[] => {
  const from = toMinutes(start);
  const to = toMinutes(end);
  if (from === null || to === null || to < from || !(intervalMinutes >= WATER_REMINDER_INTERVALS[0])) return [];
  const times: string[] = [];
  for (let at = from; at <= to; at += intervalMinutes) {
    times.push(`${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`);
  }
  return times;
};

/** 还没定任务编号的提醒：由药盒、生活记录设置和打卡记录推导，不单独存。 */
export interface LifeReminderDraft extends Omit<LifeReminderRecord, 'taskUuids' | 'tzId'> {
  times: string[];
}

const cleanText = (text: string | undefined, type: LifeReminderType): string =>
  text?.trim().slice(0, LIFE_REMINDER_TEXT_MAX) || LIFE_REMINDER_DEFAULT_TEXT[type];

/**
 * 按当前的计划和打卡算出该有哪些提醒。
 * resolveSender：选的角色已删除或关掉 2.0 时换回 'app'，提醒照样响。
 */
export const buildLifeReminderDrafts = (input: {
  scope: string;
  plans: MedPlan[];
  settings: LifeRecordSettings | null;
  records: LifeRecord[];
  today: string;
  resolveSender: (sender: LifeReminderSender) => LifeReminderSender;
}): LifeReminderDraft[] => {
  const { scope, plans, settings, records, today, resolveSender } = input;
  const hidden = settings?.hiddenModules ?? [];
  const drafts: LifeReminderDraft[] = [];

  if (!hidden.includes('med')) {
    const dates = [...new Set(records.filter(r => r.module === 'med' && r.date <= today).map(r => r.date))].sort().reverse();
    for (const plan of plans) {
      if (!plan.enabled || !plan.reminder || !isReminderTime(plan.time)) continue;
      if (plan.planKind === 'course' && plan.endDate && plan.endDate < today) continue;
      const takenOn = (date: string) =>
        !!buildMedSchedule(plans, records, date).entries.find(e => e.plan.id === plan.id)?.taken;
      // 顺延只看今天之前最近的那一次；今天的打卡决定今天还响不响。
      const last = dates.find(date => date < today && takenOn(date));
      const { note: _note, reminder: _reminder, ...facts } = plan;
      drafts.push({
        v: 1, id: `${scope}:med:${plan.id}`, type: 'med',
        sender: resolveSender(plan.reminder.sender), text: cleanText(plan.reminder.text, 'med'), times: [plan.time],
        // 没填起始日的旧计划按创建那天算；那一天要在设备时区里定下来，Worker 跑在 UTC。
        med: {
          plan: { ...facts, startDate: medPlanStart(plan) },
          takenDates: [...(last ? [last] : []), ...(takenOn(today) ? [today] : [])],
        },
      });
    }
  }

  const water = settings?.waterReminder;
  if (water?.enabled && !hidden.includes('water')) {
    const times = waterReminderTimes(water.start, water.end, water.intervalMinutes);
    if (times.length > 0) {
      const ml = records
        .filter(r => r.module === 'water' && r.date === today && r.reviewStatus !== 'rejected')
        .reduce((sum, r) => sum + (Number(r.payload.amountMl) || 0), 0);
      drafts.push({
        v: 1, id: `${scope}:water`, type: 'water',
        sender: resolveSender(water.sender), text: cleanText(water.text, 'water'), times,
        water: { goalMl: settings?.waterDailyGoalMl || DEFAULT_WATER_GOAL_ML, date: today, ml },
      });
    }
  }
  return drafts;
};

export const parseLifeReminderRecord = (value: string | undefined): LifeReminderRecord | null => {
  try {
    const r = JSON.parse(value || 'null') as Partial<LifeReminderRecord> | null;
    if (r?.v !== 1 || typeof r.id !== 'string' || typeof r.sender !== 'string' || typeof r.text !== 'string'
      || typeof r.tzId !== 'string' || !Array.isArray(r.taskUuids)) return null;
    if (r.type === 'med' ? !r.med?.plan || !Array.isArray(r.med.takenDates) : r.type !== 'water' || !r.water) return null;
    return r as LifeReminderRecord;
  } catch {
    return null; // 已关闭的提醒写成 {}，读坏了也按没有处理：宁可少响一次，不乱响。
  }
};

/** 记录关掉后留在云端的空壳：HTTP 接口没有统一可用的删除，写空壳就读不出提醒。 */
export const LIFE_REMINDER_OFF_VALUE = '{}';

/** 到点这一次还该不该响。date 是提醒所在时区的当天日期。 */
export const evaluateLifeReminder = (
  record: LifeReminderRecord, date: string,
): { due: false; reason: string } | { due: true; instruction: string } => {
  if (record.med) {
    const { plan, takenDates } = record.med;
    const records = takenDates.map((day): LifeRecord => ({
      id: day, module: 'med', kind: 'taken', date: day, timestamp: 0,
      payload: { planId: plan.id, name: plan.name }, recordedBy: 'user', reviewStatus: 'confirmed',
    }));
    const entry = buildMedSchedule([plan], records, date).entries[0];
    if (!entry?.due) return { due: false, reason: 'not-scheduled' };
    if (entry.taken) return { due: false, reason: 'done' };
    return { due: true, instruction: buildMedInstruction(plan, entry.carried) };
  }
  const { goalMl, date: day, ml } = record.water!;
  const drunk = day === date ? ml : 0;
  if (drunk >= goalMl) return { due: false, reason: 'done' };
  return { due: true, instruction: buildWaterInstruction(drunk, goalMl) };
};

const REMINDER_MANNER = [
  '这次一定要发出消息，把提醒的事说清楚，按你的人设和你们的关系自然地说一到两句，不要像系统通知。',
  '对方手机上的记录可能还没同步，别断言对方忘了或没做，也不要责备。不要提到定时、任务或打卡系统。',
];

const buildMedInstruction = (plan: MedPlan, carried: boolean): string => [
  `对方请你在这个时间提醒 TA 用药：${plan.name}${plan.dosage ? `（${plan.dosage}）` : ''}。`,
  ...(carried ? ['之前计划的那天没有记录，提醒顺延到今天。没有记录不代表漏服，请对方先核对。'] : []),
  ...REMINDER_MANNER,
  '只提醒，不要建议补服、加量或调整用法。',
].join('\n');

const buildWaterInstruction = (drunk: number, goalMl: number): string => [
  `对方请你在这个时间提醒 TA 喝水。今天记录了 ${drunk}ml，目标 ${goalMl}ml。`,
  ...REMINDER_MANNER,
  '不用报数字，也别每次都用同一种说法。',
].join('\n');
