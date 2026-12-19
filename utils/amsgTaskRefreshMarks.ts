/**
 * 主动消息 2.0 任务行「上次写成什么样」的留底，只给启动补传省请求用。
 *
 * 任务清单里看不到温度、输出上限这些模型参数，光看清单判断不了要不要重写。所以每次写成功后
 * 记下两样：云端回的更新时刻，和写进去的内容。云端对一条任务的任何改动（别的设备改过、到点
 * 领取、失败重试、推进到下一次）都会换掉更新时刻，两样都对得上才说明那一行还是这里写的样子；
 * 对不上、没记过、云端不报更新时刻，都按要重写处理。
 *
 * 只记用凭据引用的任务：写进去的是凭据名和模型参数，不含 API Key。
 */

/** `sullyos_notice_` 前缀让各用户空间共用；只描述本机写过什么，不进备份（userSpaceBackup 的 privateLocalExcluded）。 */
export const AMSG_TASK_REFRESH_MARKS_KEY = 'sullyos_notice_amsg_task_refresh_v1';

const readMarks = (): Record<string, string> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(AMSG_TASK_REFRESH_MARKS_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const writeMarks = (marks: Record<string, string>): void => {
  // 写不进去只是下次启动多写一遍任务行。
  try {
    if (Object.keys(marks).length === 0) localStorage.removeItem(AMSG_TASK_REFRESH_MARKS_KEY);
    else localStorage.setItem(AMSG_TASK_REFRESH_MARKS_KEY, JSON.stringify(marks));
  } catch { /* 见上 */ }
};

const markOf = (updatedAt: string, updates: Record<string, unknown>): string => `${updatedAt}|${JSON.stringify(updates)}`;

export const isTaskRefreshCurrent = (uuid: string, updatedAt: unknown, updates: Record<string, unknown>): boolean =>
  typeof updatedAt === 'string' && !!updatedAt && readMarks()[uuid] === markOf(updatedAt, updates);

export const rememberTaskRefresh = (uuid: string, updatedAt: string, updates: Record<string, unknown>): void =>
  writeMarks({ ...readMarks(), [uuid]: markOf(updatedAt, updates) });

/** 云端清单里已经没有的任务不再留底。 */
export const pruneTaskRefreshMarks = (remoteUuids: string[]): void => {
  const marks = readMarks();
  const kept = Object.entries(marks).filter(([uuid]) => remoteUuids.includes(uuid));
  if (kept.length < Object.keys(marks).length) writeMarks(Object.fromEntries(kept));
};
