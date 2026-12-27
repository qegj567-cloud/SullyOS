/**
 * 系统样式在这台设备上的状态：保存后待确认的那一次、桌面自检提醒后仍选择保留的那一份、还原时撤下的文本。见 docs/system-style.md。
 * 设备状态，不进备份（userSpaceBackup.ts 的 privateLocalExcluded）；每个用户空间各一份，和主题一致。
 */
import { useSyncExternalStore } from 'react';
import { trackSystemStyleRejected } from './beautyAnalytics';

export const SYSTEM_STYLE_STATE_KEY = 'sullyos_system_style_state_v1';
/** applied 用来认出它：主题里的样式被别处换掉（还原、应用预设、恢复备份）之后，待确认的记录就不再算数。 */
interface SystemStyleState { pending?: { previous: string; applied: string }; kept?: string; reverted?: string }

let state: SystemStyleState | undefined;
/** 注入时没通过校验或复核的那一份原文。只在内存里：每次启动都会重新校验。 */
let rejected: string | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
function readState(): SystemStyleState {
    if (state) return state;
    const raw = localStorage.getItem(SYSTEM_STYLE_STATE_KEY);
    try {
        const value = raw && JSON.parse(raw);
        state = {
            ...(typeof value?.pending?.previous === 'string' && typeof value.pending.applied === 'string' ? { pending: { previous: value.pending.previous, applied: value.pending.applied } } : {}),
            ...(typeof value?.kept === 'string' ? { kept: value.kept } : {}),
            ...(typeof value?.reverted === 'string' ? { reverted: value.reverted } : {}),
        };
    } catch (error) {
        console.warn('[systemStyle] 本机状态无法解析，已忽略', error);
        state = {};
    }
    return state;
}
function writeState(next: SystemStyleState) {
    if (next.pending || next.kept || next.reverted) localStorage.setItem(SYSTEM_STYLE_STATE_KEY, JSON.stringify(next));
    else localStorage.removeItem(SYSTEM_STYLE_STATE_KEY);
    state = next;
    notify();
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export const systemCssText = (value: unknown): string => (typeof value === 'string' ? value : '');
/** 只用来认出「还是同一份样式」，不涉及安全。 */
const fingerprint = (css: string) => {
    let hash = 5381;
    for (let i = 0; i < css.length; i++) hash = (Math.imul(hash, 33) ^ css.charCodeAt(i)) >>> 0;
    return `${css.length}:${hash.toString(36)}`;
};

/**
 * 把系统样式从 current 换成 next 之前调用。连着保存几次都没确认时，始终退回最后一次确认过的样式。
 * 返回撤销函数：主题没存成时用它放回原来的记录，否则上一次还没确认的样式会丢掉确认条。
 */
export function markSystemStylePending(current: unknown, next: unknown): () => void {
    const from = systemCssText(current), applied = systemCssText(next);
    if (from === applied) return () => {};
    const before = readState();
    const { pending, ...rest } = before;
    const previous = pending?.applied === from ? pending.previous : from;
    // 清空或改回确认过的样式，没有需要退回的内容
    writeState({ ...rest, ...(applied.trim() && previous !== applied ? { pending: { previous, applied } } : {}) });
    return () => {
        try { writeState(before); }
        catch (error) { console.warn('[systemStyle] 放回待确认记录失败', error); }
    };
}
/** 这份样式是否在等用户点「保留」。 */
export const isSystemStylePending = (css: string) => readState().pending?.applied === css;
/** 点「保留」。despiteWarning：看过「桌面无法显示」的提醒仍选择保留，同一份样式不再提醒。 */
export const keepSystemStyle = (css: string, despiteWarning: boolean) => writeState({ kept: despiteWarning ? fingerprint(css) : readState().kept });
/** 还原成功后留下被撤下的文本，编辑页可以载回来接着改。存不下只记日志：样式已经还原，不能因此算失败。 */
export function rememberRevertedStyle(css: string) {
    if (!css.trim()) return;
    try { writeState({ ...readState(), reverted: css }); }
    catch (error) { console.warn('[systemStyle] 未能留存还原前的样式', error); }
}
/** 注入时没通过。主界面和锁屏各挂一处，同一份只计一次。 */
export function rejectSystemStyle(css: string, reason: 'invalid' | 'loaded') {
    if (rejected === css) return;
    rejected = css;
    trackSystemStyleRejected(reason);
    notify();
}

/**
 * previous 不为 null 表示当前样式还没确认，值是可退回的样式（可能是空串）；kept 表示提醒过、用户选择了保留；
 * reverted 是最近一次还原撤下的文本；rejected 表示这份样式没通过校验，没有生效。
 */
export function useSystemStyleState(css: string): { previous: string | null; kept: boolean; reverted: string; rejected: boolean } {
    const { pending, kept, reverted = '' } = useSyncExternalStore(subscribe, readState, readState);
    const refused = useSyncExternalStore(subscribe, () => rejected, () => rejected);
    return { previous: pending?.applied === css ? pending.previous : null, kept: !!kept && kept === fingerprint(css), reverted, rejected: refused !== null && refused === css };
}
/** 丢掉内存里的那份，下次从存储重新读，相当于刷新页面。 */
export const resetSystemStyleStateForTest = () => { state = undefined; rejected = null; };
