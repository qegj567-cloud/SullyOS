/**
 * 用药和饮水提醒到点这一步（见 docs/life-reminders.md）。
 *
 * 应用通知在这里发完就结束，不调模型；选了角色的，这里只判断该不该响，生成走聊天主干。
 * 角色没说成（关了 2.0、生成失败、没写出内容）时也由这里用应用通知兜底：用药提醒不能悄悄没有。
 */
import { dayKeyInZone } from '../../../utils/amsgLimits';
import { AMSG_LIFE_REMINDER_META } from '../../../utils/amsgTaskKinds';
import {
  LIFE_REMINDER_NAMESPACE,
  LIFE_REMINDER_NOTICE_TITLE,
  LIFE_REMINDER_RESULT_KIND,
  evaluateLifeReminder,
  lifeReminderTarget,
  parseLifeReminderRecord,
  type LifeReminderRecord,
} from '../../../utils/lifeReminderCore';

type ReadState = (namespace: string, options?: { key: string }) => Promise<Array<{ key: string; value: string }>>;
type EmitResult = (payload: Record<string, unknown>) => Promise<{ pushed: boolean }>;

export const readLifeReminderId = (metadata: Record<string, unknown> | null | undefined): string | null => {
  const id = metadata?.[AMSG_LIFE_REMINDER_META];
  return typeof id === 'string' && id ? id : null;
};

const loadRecord = async (readState: ReadState, id: string): Promise<LifeReminderRecord | null> => {
  const rows = await readState(LIFE_REMINDER_NAMESPACE, { key: id });
  return parseLifeReminderRecord(rows.find(row => row.key === id)?.value);
};

/**
 * 返回通知有没有真的推出去。上游推送失败时不抛错，只回 pushed: false。
 * 同一次触发重跑时 messageId 由上游按任务和触发时刻定，补收端只会见到一条。
 */
const emitNotice = async (emitResult: EmitResult | undefined, record: LifeReminderRecord): Promise<boolean> => {
  if (!emitResult) throw new Error('这台 Worker 不支持发送应用通知，请更新 Worker');
  const { pushed } = await emitResult({
    resultKind: LIFE_REMINDER_RESULT_KIND,
    charId: lifeReminderTarget(record.type),
    metadata: { charId: lifeReminderTarget(record.type) },
    notification: {
      title: LIFE_REMINDER_NOTICE_TITLE,
      body: record.text,
      show: 'always',
      tag: `life-reminder:${record.id}`,
      renotify: true,
    },
  });
  return pushed;
};

export type LifeReminderFire =
  | { done: true; reason: string }
  | { done: false; instruction: string; record: LifeReminderRecord };

/** 到点：不该响或已经用应用通知发完返回 done；轮到角色说时返回这次的指令。 */
export const fireLifeReminder = async (args: {
  reminderId: string;
  taskUuid: string | null | undefined;
  occurrenceMs: number;
  readState: ReadState;
  emitResult?: EmitResult;
}): Promise<LifeReminderFire> => {
  const record = await loadRecord(args.readState, args.reminderId);
  if (!record) return { done: true, reason: 'off' };
  if (!args.taskUuid || !record.taskUuids.includes(args.taskUuid)) return { done: true, reason: 'superseded' };
  const verdict = evaluateLifeReminder(record, dayKeyInZone(args.occurrenceMs, record.tzId));
  if (!verdict.due) return { done: true, reason: verdict.reason };
  if (record.sender !== 'app') return { done: false, instruction: verdict.instruction, record };
  // 没推出去就抛错，交给上游按 2、4、6 分钟重试：当成发过的话，这一次就悄悄没了。
  if (!await emitNotice(args.emitResult, record)) throw new Error('应用通知没有推送出去，稍后重试');
  return { done: true, reason: 'notified' };
};

/** 角色这次没说成，换应用通知。发不出去只留日志，不连累收尾的其他动作。 */
export const fallbackLifeReminder = async (args: {
  reminderId: string;
  readState?: ReadState;
  emitResult?: EmitResult;
  reason: string;
}): Promise<void> => {
  try {
    const record = args.readState ? await loadRecord(args.readState, args.reminderId) : null;
    if (!record) return;
    console.warn('[amsg:life-reminder] 角色没有说成，改发应用通知', { reminder: record.type, reason: args.reason });
    // 这里已经是收尾，没有下一次重试，当场多试一次。
    if (!await emitNotice(args.emitResult, record) && !await emitNotice(args.emitResult, record)) {
      console.warn('[amsg:life-reminder] 应用通知没有推送出去', { reminder: record.type });
    }
  } catch (error) {
    console.warn('[amsg:life-reminder] 应用通知没发出去', error);
  }
};
