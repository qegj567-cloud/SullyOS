/**
 * 本机记着的「云端已经排好哪些提醒」。描述的是这台设备和当前 Worker，不进备份；
 * 按用户空间各存一份（localStorage 视图自带空间隔离）。
 *
 * 单独成文件：状态同步要靠它判断角色有没有提醒，不能把排任务那一套引过去。
 */
export const LIFE_REMINDER_MARKS_KEY = 'amsg2_life_reminders_v1';

export interface LifeReminderMark {
  /** 上次写上去的云端记录原文，一样就不重传。空串表示正在改、或上次没改完，下次一定重写。 */
  value: string;
  sender: string;
  /** 云端可能还在的任务，没改完时新旧都算，只用来在改完后取消。建没建好看 value 里的编号。 */
  taskUuids: string[];
}
export interface LifeReminderMarks {
  workerUrl: string;
  /** 上次整套核对的时刻。隔一天重新写一遍，补上云端被清空或换设备后对不上的部分。 */
  checkedAt: number;
  reminders: Record<string, LifeReminderMark>;
}

export const parseLifeReminderMarks = (value: string | null | undefined): LifeReminderMarks => {
  try {
    const raw = JSON.parse(value || 'null');
    if (raw && typeof raw === 'object' && raw.reminders && typeof raw.reminders === 'object') return raw;
  } catch { /* 读不出来按没排过处理：重写一遍是幂等的 */ }
  return { workerUrl: '', checkedAt: 0, reminders: {} };
};

export const readLifeReminderMarks = (): LifeReminderMarks => {
  // 纯函数测试等没有 localStorage 的环境里就是没有提醒。
  if (typeof localStorage === 'undefined') return parseLifeReminderMarks(null);
  return parseLifeReminderMarks(localStorage.getItem(LIFE_REMINDER_MARKS_KEY));
};

export const writeLifeReminderMarks = (marks: LifeReminderMarks): void => {
  try {
    if (Object.keys(marks.reminders).length === 0) localStorage.removeItem(LIFE_REMINDER_MARKS_KEY);
    else localStorage.setItem(LIFE_REMINDER_MARKS_KEY, JSON.stringify(marks));
  } catch (error) {
    console.warn('[LifeReminder] 本机记录未能保存，下次会重新核对', error);
  }
  listeners.forEach(listener => listener());
};

const listeners = new Set<() => void>();
export const subscribeLifeReminderMarks = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** 界面用：这个提醒有没有在云端排上。 */
export const isLifeReminderScheduled = (id: string): boolean => !!readLifeReminderMarks().reminders[id]?.value;

/** 别的流程动过云端（清空、恢复、停用角色）之后调用：下次核对时整套重写。 */
export const expireLifeReminderMarks = (): void => {
  const marks = readLifeReminderMarks();
  if (Object.keys(marks.reminders).length > 0) writeLifeReminderMarks({ ...marks, checkedAt: 0 });
};

/** 这个角色有没有负责提醒。有的话聊完要把最新上下文传上去，到点才接得上话。 */
export const hasLifeReminderForChar = (charId: string): boolean =>
  Object.values(readLifeReminderMarks().reminders).some(mark => mark.sender === charId);
