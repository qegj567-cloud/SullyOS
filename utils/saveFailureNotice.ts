// 资料写库失败的提示归属：调用方自己接住失败，就由它给出更具体的提示；
// 没人接、冒成未处理拒绝时，全局处理器只弹这里登记的一条通用提示，不进「查看报错」。
// 规则见 docs/dev-debug.md「写库失败只提示一次」。

const notices = new WeakMap<object, string>();
// 配额满时后台会接连写失败，同一句 3 秒内（提示条停留时长）只弹一次。
const REPEAT_WINDOW_MS = 3000;
let lastShown = { message: '', at: 0 };

/** 给写库失败登记通用提示，返回原错误（不是对象时包成 Error），调用方照常拿它 reject。 */
export function markSaveFailure(error: unknown, message: string): object {
    const reason = typeof error === 'object' && error !== null ? error : new Error(String(error));
    notices.set(reason, message);
    return reason;
}

/**
 * 未处理拒绝是登记过的写库失败时，返回要弹的提示；同一句刚弹过返回空串（不弹也不进日志）。
 * 不是这类失败返回 undefined，交给原来的报错流程。
 */
export function claimSaveFailureNotice(reason: unknown, now = Date.now()): string | undefined {
    if (typeof reason !== 'object' || reason === null) return undefined;
    const message = notices.get(reason);
    if (message === undefined) return undefined;
    if (message === lastShown.message && now - lastShown.at < REPEAT_WINDOW_MS) return '';
    lastShown = { message, at: now };
    return message;
}
