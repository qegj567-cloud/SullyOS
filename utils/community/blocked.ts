// 在问题反馈里屏蔽的用户：他们的帖子和回复不显示，也不算进新回复提示。名单只在本机，不发给中转，由各处显示前自己筛。
// 在 Discord 里屏蔽了谁，机器人读不到，所以应用里另有一份（iOS 审核指南 1.2 也要求能在应用里屏蔽）。
// sullyos_notice_ 前缀让各用户空间共用；和已读记录不同，这是用户亲手定的，照常随备份走。
import { useSyncExternalStore } from 'react';

export const FEEDBACK_BLOCKED_KEY = 'sullyos_notice_feedback_blocked_v1';

/** Discord 用户编号 → 屏蔽时的昵称，用来在名单里认出是谁。 */
export type BlockedUsers = Readonly<Record<string, string>>;

const listeners = new Set<() => void>();
let snapshot: BlockedUsers | null = null;

function load(): BlockedUsers {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(FEEDBACK_BLOCKED_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, string] => /^\d{1,20}$/.test(entry[0]) && typeof entry[1] === 'string'));
  } catch (error) {
    console.warn('[community] 已屏蔽的用户名单无法读取，按没有屏蔽处理', error);
    return {};
  }
}

export const readBlockedUsers = (): BlockedUsers => snapshot ??= load();

function save(next: BlockedUsers) {
  localStorage.setItem(FEEDBACK_BLOCKED_KEY, JSON.stringify(next)); // 存不下就抛给界面：不能显示成已屏蔽，重开又出现
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export const blockUser = (userId: string, name: string): void => save({ ...readBlockedUsers(), [userId]: name });
export function unblockUser(userId: string): void {
  const { [userId]: _gone, ...rest } = readBlockedUsers();
  save(rest);
}

/** userId 为空是后端没查到发布者，照常显示。 */
export const isBlocked = (blocked: BlockedUsers, userId: string): boolean => !!userId && Object.prototype.hasOwnProperty.call(blocked, userId);

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useBlockedUsers = (): BlockedUsers => useSyncExternalStore(subscribe, readBlockedUsers, readBlockedUsers);
