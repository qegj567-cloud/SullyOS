import { useSyncExternalStore } from 'react';
import { runInputsVersion, subscribeRunInputs } from '../utils/memoryRuns';

/**
 * 订阅 utils/memoryRuns.ts 里留着的输入和说明：它们可能在停止之后、或由已经卸载的那份页面更新，
 * 只靠生成状态变化触发的那次重画会停在旧值上。
 */
export const useRunInputs = (): void => { useSyncExternalStore(subscribeRunInputs, runInputsVersion, runInputsVersion); };
