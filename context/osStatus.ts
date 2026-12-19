import type { ImportProgress } from '../utils/backupImportProgress';
import { createContext, useContext, useSyncExternalStore, type SetStateAction } from 'react';
import type { SystemLog, Toast } from '../types';
import type { ErrorAdvice } from '../utils/errorSelfCheck';

/**
 * 提示条、报错弹窗、系统操作进度和错误日志。它们变得很频繁：每条 console.error 写一次日志，
 * 恢复备份时每一步进度写一次，每个提示条出现、消失各一次；而读它们的只有外壳、状态栏和几处进度显示。
 * 放在 OSProvider 的 state 里会让订阅 useOS() 的整棵树跟着重渲染，所以单独放进这个 store，
 * 由 OSProvider 写、用 useOSStatus 按需读，变了不触发 OSProvider 重渲染。
 */
export interface OSStatus {
  toasts: Toast[];
  errorDialog: { title: string; details: string; advice?: ErrorAdvice } | null;
  sysOperation: { status: 'idle' | 'processing'; message: string; progress: number; importProgress?: ImportProgress };
  systemLogs: SystemLog[];
}

const initialStatus: OSStatus = {
  toasts: [],
  errorDialog: null,
  sysOperation: { status: 'idle', message: '', progress: 0 },
  systemLogs: [],
};

export const createOSStatusStore = () => {
  let state = initialStatus;
  const listeners = new Set<() => void>();
  // 和 useState 的 setter 同样接受值或更新函数；更新函数立即执行，拿到的就是最新值。
  const setter = <K extends keyof OSStatus>(key: K) => (action: SetStateAction<OSStatus[K]>) => {
    const next = typeof action === 'function' ? (action as (prev: OSStatus[K]) => OSStatus[K])(state[key]) : action;
    if (Object.is(next, state[key])) return;
    state = { ...state, [key]: next };
    listeners.forEach(listener => listener());
  };
  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setToasts: setter('toasts'),
    setErrorDialog: setter('errorDialog'),
    setSysOperation: setter('sysOperation'),
    setSystemLogs: setter('systemLogs'),
  };
};

export type OSStatusStore = ReturnType<typeof createOSStatusStore>;

// 没有 OSProvider 的静态预览读到的是一份永远空闲的状态。
export const OSStatusContext = createContext<OSStatusStore>(createOSStatusStore());

/**
 * 按需读一项状态。select 只挑用得到的那一小块（比如 `s => s.sysOperation.status`），
 * 返回值没变就不重渲染；返回的必须是 store 里原有的值或基本类型，不要每次新建对象。
 */
export function useOSStatus<T>(select: (status: OSStatus) => T): T {
  const store = useContext(OSStatusContext);
  const read = () => select(store.get());
  return useSyncExternalStore(store.subscribe, read, read);
}
