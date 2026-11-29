/**
 * 连续使用提醒：应用在前台可见的时间累计满 2 小时弹一次，详见 docs/in-use-notices.md。
 *
 * 计时只在内存里，不落存储：刷新或重开应用就从零开始。不依赖 React，时钟可注入，方便测试。
 * 只有开关本身存在本地设置里（跟随个人备份）。
 */

export const USAGE_REMINDER_KEY = 'os_usage_reminder_v1';
export const USAGE_REMINDER_INTERVAL_MS = 2 * 60 * 60 * 1000;
/** 页面不可见满这么久算休息过，累计清零；不足的离开既不计时也不清零。 */
export const USAGE_REMINDER_REST_MS = 15 * 60 * 1000;
/** 分钟级检查就够；累计按真实时间差算，不数 tick。 */
export const USAGE_REMINDER_CHECK_MS = 60 * 1000;

/** 默认开启；只有明确关掉时才存一个 'off'。 */
export function isUsageReminderEnabled(): boolean {
    try { return localStorage.getItem(USAGE_REMINDER_KEY) !== 'off'; } catch { return true; }
}

export function setUsageReminderEnabled(enabled: boolean): void {
    try {
        if (enabled) localStorage.removeItem(USAGE_REMINDER_KEY);
        else localStorage.setItem(USAGE_REMINDER_KEY, 'off');
    } catch { /* 存储不可写时本次运行照旧按默认开启 */ }
}

export function createUsageTimer(now: () => number = Date.now) {
    let accumulated = 0;
    let visibleSince: number | null = null;
    let hiddenSince: number | null = null;

    // 把上次记账以来的可见时间加进来。可见期间每分钟都会检查，两次之间隔了 15 分钟以上，
    // 只可能是页面被系统冻结了（合盖、锁屏没报不可见），按休息过处理。
    const settle = (t: number) => {
        if (visibleSince === null) return;
        const gap = t - visibleSince;
        accumulated = gap >= USAGE_REMINDER_REST_MS ? 0 : accumulated + Math.max(0, gap);
        visibleSince = t;
    };

    return {
        setVisible(visible: boolean) {
            const t = now();
            if (visible) {
                if (visibleSince !== null) return;
                if (hiddenSince !== null && t - hiddenSince >= USAGE_REMINDER_REST_MS) accumulated = 0;
                hiddenSince = null;
                visibleSince = t;
            } else {
                if (visibleSince === null) return;
                settle(t);
                visibleSince = null;
                hiddenSince = t;
            }
        },
        /** 到点返回 true（并重新开始累计）。关着的时候不累计。 */
        check(enabled: boolean): boolean {
            settle(now());
            if (!enabled) { accumulated = 0; return false; }
            if (accumulated < USAGE_REMINDER_INTERVAL_MS) return false;
            accumulated = 0;
            return true;
        },
    };
}
