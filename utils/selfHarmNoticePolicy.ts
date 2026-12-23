/**
 * 求助提示弹不弹、关掉之后多久能再弹。取舍见 docs/in-use-notices.md「求助卡片」。
 *
 * 美国区按次数退避，次数和静默截止时间存本机；其他地区关一次，这次运行里不再弹，只记在内存里。
 * 时间都从外面传入。
 */

/** 第 n 次弹出并关掉之后静默多少分钟；第 10 次起封顶。 */
const BACKOFF_MINUTES = [0, 0, 1, 3, 5, 10, 15, 30, 60, 120];
const RESET_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 设备状态：`sullyos_notice_` 前缀让它各用户空间共用，不进备份（userSpaceBackup.ts 的 privateLocalExcluded）。
 * 只有次数和静默截止时间两个数，不存原文。
 */
export const SELF_HARM_BACKOFF_KEY = 'sullyos_notice_self_harm_backoff_v1';

export interface SelfHarmBackoff { count: number; quietUntil: number }
const FRESH: SelfHarmBackoff = { count: 0, quietUntil: 0 };

const quietMs = (count: number) => count < 1 ? 0 : BACKOFF_MINUTES[Math.min(count, BACKOFF_MINUTES.length) - 1] * 60_000;

/** 连续 7 天没有弹出过就从头算。上次关闭的时刻由截止时间倒推，不另存。 */
const settle = (state: SelfHarmBackoff, now: number): SelfHarmBackoff =>
    now - (state.quietUntil - quietMs(state.count)) >= RESET_AFTER_MS ? FRESH : state;

export function isSelfHarmQuiet(state: SelfHarmBackoff, now: number): boolean {
    const left = state.quietUntil - now;
    // 剩余时间比这一档还长，只可能是系统时钟往回调过，不能因此一直不弹。
    return left > 0 && left <= quietMs(state.count);
}

/** 关掉一张 shownAt 弹出的卡片。清零看的是弹出的时刻：卡片挂过了 7 天的界线再关，次数接着算。 */
export function nextSelfHarmBackoff(state: SelfHarmBackoff, shownAt: number, now: number): SelfHarmBackoff {
    const count = Math.min(settle(state, shownAt).count + 1, BACKOFF_MINUTES.length);
    return { count, quietUntil: now + quietMs(count) };
}

// 写不进存储时的替身：这次运行里照样按次数退避。
let unsaved: SelfHarmBackoff | null = null;

export function loadSelfHarmBackoff(): SelfHarmBackoff {
    if (unsaved) return unsaved;
    try {
        const saved = JSON.parse(localStorage.getItem(SELF_HARM_BACKOFF_KEY) ?? 'null');
        if (Number.isFinite(saved?.count) && Number.isFinite(saved?.quietUntil)) return { count: saved.count, quietUntil: saved.quietUntil };
    } catch (error) {
        console.warn('[self-harm-notice] 读取退避记录失败，按没有记录处理', error);
    }
    return FRESH;
}

export function saveSelfHarmBackoff(state: SelfHarmBackoff): void {
    try {
        localStorage.setItem(SELF_HARM_BACKOFF_KEY, JSON.stringify(state));
        unsaved = null;
    } catch (error) {
        unsaved = state;
        console.warn('[self-harm-notice] 保存退避记录失败，仅在本次运行内生效', error);
    }
}

/** 这次运行里发生过什么，只在内存里。私聊和群聊共用一份。 */
export interface SelfHarmRun { cardSeen: boolean; cardClosed: boolean; hintSeen: boolean }

/**
 * 命中之后显示什么；null 是维持现状。美国区没有轻提示这一档，倾诉绝望也直接出完整卡片：
 * 当地法律以「表达自杀念头」为准，不要求意图明确。
 */
export function decideSelfHarmNotice(level: 'intent' | 'distress', { showing, run, us, quiet }: {
    showing: 'card' | 'hint' | null;
    run: SelfHarmRun;
    us: boolean;
    quiet: boolean;
}): 'card' | 'hint' | null {
    if (showing === 'card') return null;
    if (us || level === 'intent') return (us ? quiet : run.cardClosed) ? null : 'card';
    return run.hintSeen || run.cardSeen ? null : 'hint';
}
