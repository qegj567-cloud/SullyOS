/**
 * 已落地、还没被用户打开的代跑结果，按功能 + 角色各存一份。
 *
 * 有的功能生成完不直接写库，要等用户打开看完才写（梦境：播完才进 dreamLogs）。云端结果可能在
 * 页面关着、重开之后才到，内存里的进度 store 早没了，所以落地函数先把结果放在这里，入口打开时取走。
 * 梦境的本机生成也走这里，同样是看完才收走。这是这台设备上的临时数据，不进备份（见 types.ts 的 isCloudGenStorageKey）。
 */

import { CLOUD_GEN_PENDING_PREFIX, type CloudGenPurpose } from './types';

/** 除了各功能，还有一格给排队等云端的门牌整理（memoryPalace/roomPlateCloud.ts）：它不是代跑，但同样是这台设备上的临时进度。 */
type PendingSlot = CloudGenPurpose | 'memory-plate';

const keyOf = (purpose: PendingSlot, charId: string) => `${CLOUD_GEN_PENDING_PREFIX}${purpose}:${charId}`;

export const readCloudGenPending = <T>(purpose: PendingSlot, charId: string): T | null => {
  try {
    const raw = localStorage.getItem(keyOf(purpose, charId));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

/** 写不进去时抛出，让落地函数报失败、结果留在收件箱等下次再落，而不是悄悄丢掉。 */
export const writeCloudGenPending = (purpose: PendingSlot, charId: string, value: unknown): void => {
  localStorage.setItem(keyOf(purpose, charId), JSON.stringify(value));
};

/** 哪些角色有这个功能还没看的结果。 */
export const listCloudGenPendingChars = (purpose: PendingSlot): string[] => {
  const prefix = keyOf(purpose, '');
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
      .filter((key): key is string => !!key?.startsWith(prefix)).map((key) => key.slice(prefix.length));
  } catch {
    return []; // 存储不可用时与 readCloudGenPending 一样当作没有
  }
};

export const clearCloudGenPending = (purpose: PendingSlot, charId: string): void => {
  try { localStorage.removeItem(keyOf(purpose, charId)); } catch { /* 清不掉下次再清 */ }
};
