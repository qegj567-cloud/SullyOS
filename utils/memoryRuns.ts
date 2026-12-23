/**
 * 角色记忆类任务共用的几样东西：状态键、失败说明，以及重试要用的输入。
 * 停止、进度、离开再回来仍可见由 utils/generationRuns.ts 负责。
 */
import { describeGenerationError } from './generationRuns';

export const memoryRunKey = {
    refineMonth: (charId: string, month: string) => `character:${charId}:refine:${month}`,
    summarizeDay: (charId: string, date: string) => `character:${charId}:day:${date}`,
    summarizeRange: (charId: string) => `character:${charId}:batch`,
    importText: (charId: string) => `character:${charId}:import`,
    impression: (charId: string) => `character:${charId}:impression`,
    personality: (charId: string) => `palace:${charId}:personality`,
    historySync: (charId: string) => `palace:${charId}:sync`,
    chatRange: (charId: string) => `palace:${charId}:range`,
    migrate: (charId: string) => `palace:${charId}:migrate`,
    digest: (charId: string) => `palace:${charId}:digest`,
    plates: (charId: string) => `palace:${charId}:plates`,
    externalImport: (charId: string) => `palace:${charId}:external`,
    maintenance: (charId: string) => `palace:${charId}:maintenance`,
    eventBox: (boxId: string) => `palace:box:${boxId}`,
};

// 失败提示跟着状态键留在模块里，重试要用的输入也得一起留：离开页面再回来时，组件里那份已经没了。
const runInputs = new Map<string, unknown>();
const listeners = new Set<() => void>();
let version = 0;
/** 界面用 hooks/useRunInputs.ts 订阅 */
export const runInputsVersion = (): number => version;
export function subscribeRunInputs(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
/** 记下重试要用的输入；传 undefined 清掉。 */
export function rememberRunInput(key: string, input: unknown): void {
    if (input === undefined) runInputs.delete(key);
    else runInputs.set(key, input);
    version++;
    listeners.forEach(listener => listener());
}
export const recallRunInput = <T>(key: string): T | undefined => runInputs.get(key) as T | undefined;

/** 失败原因写成一段话，接在别的说明后面用。 */
export function failureText(error: unknown): string {
    const { title, action } = describeGenerationError(error) ?? { title: '请求已中断', action: '' };
    return `${title.replace(/[。.]$/, '')}。${action}`;
}

/** 多步任务里有几步失败时抛给 runGeneration 的说明：完成几步、失败几步、哪几步、什么原因。 */
export function partialFailure({ done, failed, unit, error, which = [] }: {
    done: number; failed: number; unit: string; error: unknown; which?: string[];
}): Error {
    const listed = which.length ? `未完成：${which.slice(0, 5).join('、')}${which.length > 5 ? ' 等' : ''}。` : '';
    return new Error(`${done ? `已完成 ${done} ${unit}，失败 ${failed} ${unit}` : `全部 ${failed} ${unit}未完成`}。${listed}原因：${failureText(error)}`);
}
