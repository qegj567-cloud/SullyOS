/** A transfer holds a shared lease from reading its source through committing references.
 * Deletion waits for all leases, then scans references again. Web Locks span tabs. */
const LOCK = 'sully-shared-asset-references-v1';
let tail: Promise<unknown> = Promise.resolve();
/** 遇到独占请求就让路的后台任务（iOS 自动备份）。 */
const yielders = new Set<AbortController>();

/**
 * 登记一个「有人要独占就让路」的后台任务：之后任何独占请求都会先中止它，
 * 用户点的导入、一键优化、删图不必等一份几分钟的后台备份写完。返回注销函数。
 * 只管同一页面；iOS 安装包只有一个页面。
 */
export function yieldToExclusiveLease(controller: AbortController): () => void {
    yielders.add(controller);
    return () => { yielders.delete(controller); };
}

export async function withSharedAssetLock<T>(mode: 'shared' | 'exclusive', action: () => Promise<T>): Promise<T> {
    if (mode === 'exclusive') {
        for (const controller of yielders) controller.abort(new DOMException('有独占操作要执行，后台备份让路', 'AbortError'));
        yielders.clear();
    }
    if (typeof navigator !== 'undefined' && navigator.locks?.request) return navigator.locks.request(LOCK, { mode }, action);
    const run = tail.then(action, action);
    tail = run.catch(() => undefined);
    return run;
}
export const canCoordinateAssetDeletion = () => typeof window === 'undefined' || typeof navigator !== 'undefined' && !!navigator.locks?.request;
