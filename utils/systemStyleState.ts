/**
 * 系统样式在这台设备上的状态：保存后待确认的那一次，和桌面自检提醒后仍选择保留的那一份。见 docs/system-style.md。
 * 设备状态，不进备份（userSpaceBackup.ts 的 privateLocalExcluded）；每个用户空间各一份，和主题一致。
 */
import { useSyncExternalStore } from 'react';

export const SYSTEM_STYLE_STATE_KEY = 'sullyos_system_style_state_v1';
/** applied 用来认出它：主题里的样式被别处换掉（还原、应用预设、恢复备份）之后，待确认的记录就不再算数。 */
interface SystemStyleState { pending?: { previous: string; applied: string }; kept?: string }

let state: SystemStyleState | undefined;
const listeners = new Set<() => void>();
function readState(): SystemStyleState {
    if (state) return state;
    const raw = localStorage.getItem(SYSTEM_STYLE_STATE_KEY);
    try {
        const value = raw && JSON.parse(raw);
        state = {
            ...(typeof value?.pending?.previous === 'string' && typeof value.pending.applied === 'string' ? { pending: { previous: value.pending.previous, applied: value.pending.applied } } : {}),
            ...(typeof value?.kept === 'string' ? { kept: value.kept } : {}),
        };
    } catch (error) {
        console.warn('[systemStyle] 本机状态无法解析，已忽略', error);
        state = {};
    }
    return state;
}
function writeState(next: SystemStyleState) {
    if (next.pending || next.kept) localStorage.setItem(SYSTEM_STYLE_STATE_KEY, JSON.stringify(next));
    else localStorage.removeItem(SYSTEM_STYLE_STATE_KEY);
    state = next;
    listeners.forEach(listener => listener());
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export const systemCssText = (value: unknown): string => (typeof value === 'string' ? value : '');
/** 只用来认出「还是同一份样式」，不涉及安全。 */
const fingerprint = (css: string) => {
    let hash = 5381;
    for (let i = 0; i < css.length; i++) hash = (Math.imul(hash, 33) ^ css.charCodeAt(i)) >>> 0;
    return `${css.length}:${hash.toString(36)}`;
};

/** 把系统样式从 current 换成 next 之前调用。连着保存几次都没确认时，始终退回最后一次确认过的样式。 */
export function markSystemStylePending(current: unknown, next: unknown) {
    const from = systemCssText(current), applied = systemCssText(next);
    if (from === applied) return;
    const { pending, kept } = readState();
    const previous = pending?.applied === from ? pending.previous : from;
    // 清空或改回确认过的样式，没有需要退回的内容
    writeState({ kept, ...(applied.trim() && previous !== applied ? { pending: { previous, applied } } : {}) });
}
/** 点「保留」。despiteWarning：看过「桌面无法显示」的提醒仍选择保留，同一份样式不再提醒。 */
export const keepSystemStyle = (css: string, despiteWarning: boolean) => writeState({ kept: despiteWarning ? fingerprint(css) : readState().kept });

/** previous 不为 null 表示当前样式还没确认，值是可退回的样式（可能是空串）；kept 表示提醒过、用户选择了保留。 */
export function useSystemStyleState(css: string): { previous: string | null; kept: boolean } {
    const { pending, kept } = useSyncExternalStore(subscribe, readState, readState);
    return { previous: pending?.applied === css ? pending.previous : null, kept: !!kept && kept === fingerprint(css) };
}
/** 丢掉内存里的那份，下次从存储重新读，相当于刷新页面。 */
export const resetSystemStyleStateForTest = () => { state = undefined; };
