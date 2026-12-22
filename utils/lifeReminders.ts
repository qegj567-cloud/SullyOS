/**
 * 用药和饮水提醒的客户端一侧：把「现在该有哪些提醒」对齐到用户自己的 Worker（见 docs/life-reminders.md）。
 *
 * 提醒由药盒计划、生活记录设置和打卡记录推导，这几样一变就重算一次。云端记录和任务编号都由内容
 * 决定，重复写是幂等的；本机记着上次写成什么样，没变就不发请求。
 */
import type { APIConfig, ActiveMsg2GlobalConfig, CharacterProfile, GroupProfile, RealtimeConfig, UserProfile } from '../types';
import { ActiveMsgClient } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import { isAmsg2EnabledForChar } from './amsg2Tasks';
import { isAmsg2WorkerActive } from './amsgGlobalGate';
import { DB } from './db';
import {
  LIFE_REMINDER_OFF_VALUE, buildLifeReminderDrafts, type LifeReminderDraft, type LifeReminderRecord,
} from './lifeReminderCore';
import { readLifeReminderMarks, writeLifeReminderMarks, type LifeReminderMarks } from './lifeReminderMarks';
import { getLocalDateKey } from './localDate';
import { SESSION_SPACE_ID } from './userSpaces';

/** 药盒计划、饮水设置或打卡变了。由 DB 写入处派发，OSContext 收到后调 syncLifeReminders。 */
export { LIFE_REMINDER_INPUTS_CHANGED } from './lifeReminderEvents';

/** 隔这么久整套重写一遍，补上云端被清空、或别的设备改过之后对不上的部分。 */
const RECHECK_MS = 24 * 3600_000;

export type LifeReminderReadiness = 'ready' | 'no-worker' | 'worker-outdated' | 'unreachable';

/** 能不能开提醒。开关打开前问一次，问不到时说清楚是哪一种。 */
export const checkLifeReminderReadiness = async (): Promise<LifeReminderReadiness> => {
  if (!isAmsg2WorkerActive(await ActiveMsgStore.getGlobalConfig())) return 'no-worker';
  const support = await ActiveMsgClient.probeLifeReminderSupport();
  return support === 'supported' ? 'ready' : support === 'unsupported' ? 'worker-outdated' : 'unreachable';
};

/** 下一次到这个钟点的时刻。留一分钟余量：上游只收未来的时间。 */
export const nextOccurrence = (time: string, now = new Date()): string => {
  const [hour, minute] = time.split(':').map(Number);
  const at = new Date(now);
  at.setHours(hour, minute, 0, 0);
  if (at.getTime() <= now.getTime() + 60_000) at.setDate(at.getDate() + 1);
  return at.toISOString();
};

/** 同一个提醒、同一钟点、同一发送方、同一时区，任务编号就相同。 */
export const lifeReminderTaskUuid = async (parts: string[]): Promise<string> => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts))));
  digest[6] = (digest[6] & 0x0f) | 0x40;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = [...digest.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
};

export interface LifeReminderDeps {
  characters: CharacterProfile[];
  apiConfig: APIConfig;
  userProfile: UserProfile;
  groups: GroupProfile[];
  realtimeConfig: RealtimeConfig;
}

interface Desired { draft: LifeReminderDraft; record: LifeReminderRecord; value: string }

const buildDesired = async (deps: LifeReminderDeps, tzId: string): Promise<Desired[]> => {
  const [plans, settings] = await Promise.all([DB.getAllMedPlans(), DB.getLifeRecordSettings()]);
  // 一个提醒都没开时不去读整张生活记录表。
  if (!settings?.waterReminder?.enabled && !plans.some(plan => plan.reminder)) return [];
  const drafts = buildLifeReminderDrafts({
    scope: SESSION_SPACE_ID, plans, settings, records: await DB.getAllLifeRecords(), today: getLocalDateKey(),
    resolveSender: sender => {
      const char = deps.characters.find(c => c.id === sender);
      return char && isAmsg2EnabledForChar(char) ? sender : 'app';
    },
  });
  return Promise.all(drafts.map(async draft => {
    const { times, ...facts } = draft;
    const taskUuids = await Promise.all(times.map(time => lifeReminderTaskUuid([draft.id, time, draft.sender, tzId])));
    const record: LifeReminderRecord = { ...facts, taskUuids, tzId };
    return { draft, record, value: JSON.stringify(record) };
  }));
};

const scheduleOne = async (deps: LifeReminderDeps, { draft, record }: Desired, missing: Set<string>, tzId: string) => {
  const char = deps.characters.find(c => c.id === draft.sender);
  let packReady = false;
  for (const [index, time] of draft.times.entries()) {
    const uuid = record.taskUuids[index];
    if (!missing.has(uuid)) continue;
    if (char?.activeMsg2Config) {
      await ActiveMsgClient.scheduleCharacterTask({
        char,
        config: char.activeMsg2Config,
        task: {
          mode: 'auto', firstSendTime: nextOccurrence(time), recurrenceType: 'daily', expirePolicy: 'force',
          lifeReminder: { id: draft.id, uuid, tzId, packReady },
        },
        userProfile: deps.userProfile, groups: deps.groups, realtimeConfig: deps.realtimeConfig, apiConfig: deps.apiConfig,
      });
    } else {
      if (!packReady) await ActiveMsgClient.registerPushSubscription();
      await ActiveMsgClient.scheduleAppReminderTask({ id: draft.id, uuid, type: draft.type, firstSendTime: nextOccurrence(time), tzId });
    }
    packReady = true;
  }
};

const runSync = async (deps: LifeReminderDeps): Promise<void> => {
  const config = await ActiveMsgStore.getGlobalConfig();
  // 总开关关着：本机记录原样留着，重新打开后再对齐。
  if (!isAmsg2WorkerActive(config)) return;
  const tzId = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const desired = await buildDesired(deps, tzId);
  const marks = readLifeReminderMarks();
  if (desired.length === 0 && Object.keys(marks.reminders).length === 0) return;

  const recheck = marks.workerUrl !== config.workerUrl || Date.now() - marks.checkedAt > RECHECK_MS;
  const known = recheck ? {} : marks.reminders;
  const wanted = new Set(desired.map(item => item.record.id));
  const changed = desired.filter(item => known[item.record.id]?.value !== item.value);
  const removed = Object.keys(marks.reminders).filter(id => !wanted.has(id));
  if (changed.length === 0 && removed.length === 0) return;

  try {
    await applyChanges({ deps, config, tzId, marks, known, changed, removed, recheck });
  } catch (error) {
    // 钟点或发送方变了却没排上，和只是打卡进度没传上去，对用户是两回事，标出来由调用方决定要不要说。
    const reminderMissing = changed.some(item => item.record.taskUuids.some(uuid => !marks.reminders[item.record.id]?.taskUuids.includes(uuid)));
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { reminderMissing });
  }
};

const applyChanges = async (plan: {
  deps: LifeReminderDeps;
  config: ActiveMsg2GlobalConfig;
  tzId: string;
  marks: LifeReminderMarks;
  known: LifeReminderMarks['reminders'];
  changed: Desired[];
  removed: string[];
  recheck: boolean;
}): Promise<void> => {
  const { deps, config, tzId, known, changed, removed, recheck } = plan;
  let marks = plan.marks;
  if (changed.length > 0) {
    const support = await ActiveMsgClient.probeLifeReminderSupport();
    if (support !== 'supported') throw new Error(support === 'unsupported' ? 'Worker 版本过旧，不支持提醒' : '无法确认 Worker 是否支持提醒');
  }

  // 先写记录：到点以记录为准，写成功的那一刻旧任务就不会再响，之后的取消只是清理。
  await ActiveMsgClient.putLifeReminderRecords([
    ...changed.map(item => ({ id: item.record.id, value: item.value })),
    ...removed.map(id => ({ id, value: LIFE_REMINDER_OFF_VALUE })),
  ]);
  for (const item of changed) {
    const { id, sender, taskUuids } = item.record;
    const before = known[id]?.taskUuids ?? [];
    await scheduleOne(deps, item, new Set(taskUuids.filter(uuid => !before.includes(uuid))), tzId);
    await cancelAll((marks.reminders[id]?.taskUuids ?? []).filter(uuid => !taskUuids.includes(uuid)));
    marks = { ...marks, reminders: { ...marks.reminders, [id]: { value: item.value, sender, taskUuids } } };
    writeLifeReminderMarks(marks);
  }
  for (const id of removed) {
    await cancelAll(marks.reminders[id].taskUuids);
    const { [id]: _gone, ...rest } = marks.reminders;
    marks = { ...marks, reminders: rest };
    writeLifeReminderMarks(marks);
  }
  writeLifeReminderMarks({ ...marks, workerUrl: config.workerUrl || '', ...(recheck ? { checkedAt: Date.now() } : {}) });
};

/** 取消失败只留日志：云端记录已经不认这些任务，到点会直接跳过。 */
const cancelAll = async (uuids: string[]): Promise<void> => {
  for (const uuid of uuids) {
    try {
      await ActiveMsgClient.cancelTask(uuid);
    } catch (error) {
      console.warn('[LifeReminder] 旧任务没有取消掉，到点会自动跳过', error);
    }
  }
};

let chain: Promise<unknown> = Promise.resolve();
/** 按调用顺序一次一趟，后一趟总能看到前一趟写下的结果。失败会抛给调用方。 */
export const syncLifeReminders = (deps: LifeReminderDeps): Promise<void> => {
  const run = chain.then(() => runSync(deps));
  chain = run.catch(() => {});
  return run;
};

/** 删除用户空间时停掉它的提醒。云端记录没关掉就抛错，由调用方中止删除。 */
export const retireLifeReminders = async (marks: LifeReminderMarks): Promise<void> => {
  const ids = Object.keys(marks.reminders);
  if (ids.length === 0) return;
  const config = await ActiveMsgStore.getGlobalConfig();
  if (!config.workerUrl?.trim() || config.workerUrl !== marks.workerUrl) return;
  await ActiveMsgClient.putLifeReminderRecords(ids.map(id => ({ id, value: LIFE_REMINDER_OFF_VALUE })));
  await cancelAll(Object.values(marks.reminders).flatMap(mark => mark.taskUuids));
};
