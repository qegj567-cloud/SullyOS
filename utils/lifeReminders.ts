/**
 * 用药和饮水提醒的客户端一侧：把「现在该有哪些提醒」对齐到用户自己的 Worker（见 docs/life-reminders.md）。
 *
 * 提醒由药盒计划、生活记录设置和打卡记录推导，这几样一变就重算一次。云端记录和任务编号都由内容
 * 决定，重复写是幂等的；本机记着上次写成什么样，没变就不发请求。
 */
import type { APIConfig, CharacterProfile, GroupProfile, RealtimeConfig, UserProfile } from '../types';
import { ActiveMsgClient } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import { isAmsg2EnabledForChar } from './amsg2Tasks';
import { isAmsg2WorkerActive } from './amsgGlobalGate';
import { resolveDialogueApi } from './characterApi';
import { DB } from './db';
import {
  LIFE_REMINDER_OFF_VALUE, buildLifeReminderDrafts, parseLifeReminderRecord, type LifeReminderDraft, type LifeReminderRecord,
} from './lifeReminderCore';
import { readLifeReminderMarks, writeLifeReminderMarks, type LifeReminderMark, type LifeReminderMarks } from './lifeReminderMarks';
import { getLocalDateKey } from './localDate';
import { hasProviderConsent, ProviderConsentDeclinedError, providerHostOf } from './providerConsent';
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

interface Item { draft: LifeReminderDraft; record: LifeReminderRecord; value: string }
interface Desired extends Item {
  /** 选了角色时，角色排不上就由它顶上：同一套钟点改由应用通知。编号含发送方，所以另算一份。 */
  standIn: Item | null;
}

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
  return Promise.all(drafts.map(async draft => ({
    ...await buildItem(draft, tzId),
    standIn: draft.sender === 'app' ? null : await buildItem({ ...draft, sender: 'app' }, tzId),
  })));
};

const buildItem = async (draft: LifeReminderDraft, tzId: string): Promise<Item> => {
  const { times, ...facts } = draft;
  const taskUuids = await Promise.all(times.map(time => lifeReminderTaskUuid([draft.id, time, draft.sender, tzId])));
  const record: LifeReminderRecord = { ...facts, taskUuids, tzId };
  return { draft, record, value: JSON.stringify(record) };
};

const scheduleTasks = async (deps: LifeReminderDeps, { draft, record }: Item, tzId: string, confirmed: string[]) => {
  const char = deps.characters.find(c => c.id === draft.sender);
  let packReady = false;
  for (const [index, time] of draft.times.entries()) {
    const uuid = record.taskUuids[index];
    if (confirmed.includes(uuid)) continue;
    if (char?.activeMsg2Config) {
      // 自动对齐，用户没在发东西：未同意这家服务商就不弹卡，抛给上层照「角色排不了」改由应用通知。
      const { baseUrl } = resolveDialogueApi(deps.apiConfig, char);
      if (!hasProviderConsent(baseUrl)) throw new ProviderConsentDeclinedError(providerHostOf(baseUrl)!);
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
      if (!packReady) await ActiveMsgClient.registerPushTarget();
      await ActiveMsgClient.scheduleAppReminderTask({ id: draft.id, uuid, type: draft.type, firstSendTime: nextOccurrence(time), tzId });
    }
    packReady = true;
  }
};

/**
 * 已经确认建好的任务：以写成功的那份云端记录为准。mark.taskUuids 是「可能还在」的，里面会有排到一半
 * 没建成的，只能用来取消；拿它判断建没建好，会跳过没建成的任务、再把正在响的那条取消掉。
 */
const confirmedTaskUuids = (mark: LifeReminderMark | undefined): string[] =>
  parseLifeReminderRecord(mark?.value)?.taskUuids ?? [];

const union = (...lists: string[][]): string[] => [...new Set(lists.flat())];

/** 写一条本机记录，其余提醒的原样保留。 */
const patchMark = (id: string, mark: LifeReminderMark | null): void => {
  const marks = readLifeReminderMarks();
  const { [id]: _previous, ...rest } = marks.reminders;
  writeLifeReminderMarks({ ...marks, reminders: mark ? { ...rest, [id]: mark } : rest });
};

/**
 * 把一个提醒对齐到云端：先排新任务，再写记录，最后取消旧任务。
 *
 * 到点以记录为准，记录写成功之前旧提醒照常响，新任务因为不在记录里会自己跳过，所以停在任何
 * 一步都不会变成「新旧都不响」。动手之前先把本机记录的 value 置空：中途断网或页面被关掉后，
 * 即使用户又改回了原来的设置，下次也一定会重写，不会误判成没有变化。
 */
const applyOne = async (deps: LifeReminderDeps, item: Item, tzId: string, trusted: LifeReminderMark | undefined) => {
  const { id, sender, taskUuids } = item.record;
  const touched = union(readLifeReminderMarks().reminders[id]?.taskUuids ?? [], taskUuids);
  patchMark(id, { value: '', sender, taskUuids: touched });
  await scheduleTasks(deps, item, tzId, confirmedTaskUuids(trusted));
  await ActiveMsgClient.putLifeReminderRecords([{ id, value: item.value }]);
  await cancelAll(touched.filter(uuid => !taskUuids.includes(uuid)));
  patchMark(id, { value: item.value, sender, taskUuids });
};

const removeOne = async (id: string, mark: LifeReminderMark) => {
  patchMark(id, { ...mark, value: '' });
  await ActiveMsgClient.putLifeReminderRecords([{ id, value: LIFE_REMINDER_OFF_VALUE }]);
  await cancelAll(mark.taskUuids);
  patchMark(id, null);
};

/** missing：有提醒没排上；fallback：选的角色排不了，已改由应用通知。界面按这两样决定要不要告诉用户。 */
export class LifeReminderSyncError extends Error {
  constructor(message: string, readonly missing: boolean, readonly fallback: boolean, cause: unknown) {
    super(message, { cause });
    this.name = 'LifeReminderSyncError';
  }
}

const runSync = async (deps: LifeReminderDeps): Promise<void> => {
  const config = await ActiveMsgStore.getGlobalConfig();
  // 总开关关着：本机记录原样留着，重新打开后再对齐。
  if (!isAmsg2WorkerActive(config)) return;
  const tzId = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const desired = await buildDesired(deps, tzId);
  const marks = readLifeReminderMarks();
  if (desired.length === 0 && Object.keys(marks.reminders).length === 0) return;

  const recheck = marks.workerUrl !== config.workerUrl || Date.now() - marks.checkedAt > RECHECK_MS;
  const trusted = recheck ? {} : marks.reminders;
  const wanted = new Set(desired.map(item => item.record.id));
  const changed = desired.filter(item => trusted[item.record.id]?.value !== item.value);
  const removed = Object.keys(marks.reminders).filter(id => !wanted.has(id));
  if (changed.length === 0 && removed.length === 0) return;

  const isConfirmed = (item: Item | null) => !!item
    && item.record.taskUuids.every(uuid => confirmedTaskUuids(marks.reminders[item.record.id]).includes(uuid));
  /** 选的角色没排上，但这套钟点已有应用通知在响。 */
  const isStoodIn = (item: Desired) => !isConfirmed(item) && isConfirmed(item.standIn);
  /** 钟点或发送方变了却没排上，和只是打卡进度没传上去，对用户是两回事。 */
  const isMissing = (item: Desired) => !isConfirmed(item) && !isConfirmed(item.standIn);

  if (changed.length > 0) {
    const support = await ActiveMsgClient.probeLifeReminderSupport();
    if (support !== 'supported') {
      const reason = support === 'unsupported' ? 'Worker 版本过旧，不支持提醒' : '无法确认 Worker 是否支持提醒';
      throw new LifeReminderSyncError(reason, changed.some(isMissing), changed.some(isStoodIn), support);
    }
  }

  // 一个提醒出问题不能挡住其余的，逐个做完再把第一个错误抛出去。
  let missing = false;
  let fallback = false;
  /** 有没有哪一项停在了半路；角色换成应用通知的算处理完了。 */
  let incomplete = false;
  let firstError: unknown;
  for (const item of changed) {
    const id = item.record.id;
    try {
      await applyOne(deps, item, tzId, trusted[id]);
    } catch (error) {
      firstError ??= error;
      const stand = item.standIn;
      if (!stand) { incomplete = true; missing ||= isMissing(item); continue; }
      try {
        // 角色这条建不起来（没有可用的 API、上下文打包失败等）：先由应用通知顶上，下次再试角色。
        // 上次就是应用通知顶着、内容也没变：云端不用再写，只把本机记录恢复成写完的样子。
        if (trusted[id]?.value === stand.value) patchMark(id, { ...readLifeReminderMarks().reminders[id], value: stand.value, sender: 'app' });
        else await applyOne(deps, stand, tzId, trusted[id]);
        fallback = true;
      } catch (fallbackError) {
        console.warn('[LifeReminder] 改用应用通知也没有排上', fallbackError);
        incomplete = true;
        missing ||= isMissing(item);
        fallback ||= isStoodIn(item);
      }
    }
  }
  for (const id of removed) {
    try {
      await removeOne(id, marks.reminders[id]);
    } catch (error) {
      incomplete = true;
      firstError ??= error;
    }
  }
  if (!incomplete) {
    writeLifeReminderMarks({
      ...readLifeReminderMarks(), workerUrl: config.workerUrl || '', checkedAt: recheck ? Date.now() : marks.checkedAt,
    });
  }
  if (firstError) {
    throw new LifeReminderSyncError(firstError instanceof Error ? firstError.message : String(firstError), missing, fallback, firstError);
  }
};

/** 取消失败只留日志：云端记录已经不认这些任务，到点会直接跳过。 */
const cancelAll = async (uuids: string[], options?: { allowWhenDisabled?: boolean }): Promise<void> => {
  for (const uuid of uuids) {
    try {
      await ActiveMsgClient.cancelTask(uuid, options);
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

/**
 * 删除用户空间时停掉它的提醒。云端没关掉就抛错，由调用方中止删除，否则提醒会一直响、再也没有
 * 地方能关。总开关关着时（多半是后台已经弃用）只尽力而为，不拦删除，与角色的云端清理同一口径。
 */
export const retireLifeReminders = async (marks: LifeReminderMarks): Promise<void> => {
  const ids = Object.keys(marks.reminders);
  if (ids.length === 0) return;
  const config = await ActiveMsgStore.getGlobalConfig();
  if (!config.workerUrl?.trim() || config.workerUrl !== marks.workerUrl) return;
  const options = { allowWhenDisabled: true };
  try {
    await ActiveMsgClient.putLifeReminderRecords(ids.map(id => ({ id, value: LIFE_REMINDER_OFF_VALUE })), options);
  } catch (error) {
    if (isAmsg2WorkerActive(config)) throw error;
    console.warn('[LifeReminder] 总开关已关闭，且云端提醒没有关掉', error);
    return;
  }
  await cancelAll(Object.values(marks.reminders).flatMap(mark => mark.taskUuids), options);
};
