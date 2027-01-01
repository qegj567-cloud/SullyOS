/**
 * Committed message writes call this small module directly. No listeners on
 * storage, no React state changes, no timer when the ready queue is empty.
 * Only the current space's unfinished character IDs survive a reload.
 */
export const MEMORY_CHECKS_KEY = 'mp_pending_auto_checks_v1';
type Check = (id: string) => Promise<'done' | 'later'>;
type Queue = { claim(id: string): (() => void) | undefined; handles(id: string): boolean; commit(id: string): void; wake(id: string): void; stop(): void };
let active: Queue | undefined;

export function noteTimelineWrite(charId: string) {
    // An optional check must never turn a committed message into a rejected send.
    try { if (charId) active?.commit(charId); } catch (error) { console.warn('[MemoryPalace] 登记新消息失败', error); }
}

/** Already queued by the committed card. Non-automatic palace users keep
 * the original per-activity extraction path. */
export function hasTimelineCheck(id: string) {
    return !!active?.handles(id);
}

/** A foreground reply is about to read the same range. Claim the outstanding
 * check and acknowledge it only on success. Later writes receive a new token. */
export function claimTimelineCheck(id: string) {
    return active?.claim(id);
}

export function noteMessageWrite(message: {charId: string; groupId?: string; type: string}) {
    if (!message.groupId && message.type !== 'emoji' && message.type !== 'image') noteTimelineWrite(message.charId);
}

/** A cloud result or the end of a competing job can unblock a pending write. */
export function resumeTimelineCheck(charId: string) {
    active?.wake(charId);
}

function saved(): Map<string,string> {
    try {
        const rows = JSON.parse(localStorage.getItem(MEMORY_CHECKS_KEY) || '[]');
        return new Map(rows.filter((r: unknown) => Array.isArray(r) && typeof r[0] === 'string' && r[0].length > 0 && typeof r[1] === 'string'));
    } catch { return new Map(); }
}
function persist(rows: Map<string,string>) {
    try {
        if (rows.size) localStorage.setItem(MEMORY_CHECKS_KEY, JSON.stringify([...rows]));
        else localStorage.removeItem(MEMORY_CHECKS_KEY);
    } catch { /* The in-memory queue and the authoritative message history still work. */ }
}

export function startTimelineChecks(enabled: (id: string) => boolean, check: Check) {
    active?.stop();
    const pending = saved();
    const ready = new Set(pending.keys());
    let timer: ReturnType<typeof setTimeout> | undefined;
    let idle: number | undefined;
    let running = false, stopped = false;

    function schedule(delay: number) {
        if (stopped || running || timer !== undefined || idle !== undefined || !ready.size) return;
        timer = setTimeout(() => {
            timer = undefined;
            if (typeof globalThis.requestIdleCallback === 'function') {
                idle = globalThis.requestIdleCallback(() => { idle = undefined; void drain(); }, {timeout: 2500});
            } else void drain();
        }, delay);
    }
    function claim(id: string) {
        if (!ready.delete(id)) return;
        const token = pending.get(id);
        return () => {
            if (stopped || pending.get(id) !== token || ready.has(id)) return;
            pending.delete(id);
            const rows = saved();
            if (rows.get(id) === token) { rows.delete(id); persist(rows); }
        };
    }
    async function drain() {
        if (stopped || running) return;
        const id = ready.values().next().value;
        if (!id) return;
        running = true;
        const complete = claim(id);
        try {
            const result = enabled(id) ? await check(id) : 'done';
            if (result === 'done') complete?.();
        } catch (error) {
            // No interval or retry loop. Another write or the next launch can retry.
            console.warn('[MemoryPalace] 稍后再检查新增记录', error);
        } finally {
            running = false;
            schedule(120);
        }
    }
    const queue: Queue = {
        claim,
        handles: id => pending.has(id) && enabled(id),
        commit(id) {
            if (stopped || ready.has(id) || !enabled(id)) return;
            const token = Date.now().toString(36) + Math.random().toString(36).slice(2);
            pending.set(id, token);
            persist(saved().set(id, token));
            ready.add(id);
            schedule(1500);
        },
        wake(id) {
            if (stopped || !pending.has(id)) return;
            ready.add(id);
            schedule(1500);
        },
        stop() {
            stopped = true;
            clearTimeout(timer);
            if (idle !== undefined) globalThis.cancelIdleCallback?.(idle);
            if (active === queue) active = undefined;
        },
    };
    active = queue;
    schedule(2000);
    return queue.stop;
}
