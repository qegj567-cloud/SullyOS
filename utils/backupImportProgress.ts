export type ImportSnapshot = {
    message: string;
    progress: number;
    /** 计时起点。等待用户确认的时间不算，每次确认完往后推。 */
    startedAt: number;
    itemDone?: number;
    itemTotal?: number;
};

/** Only the visible progress dialog needs to re-render for each batch.
 * Keep this per import so a late callback cannot replace another operation. */
export function createImportProgress() {
    let snapshot: ImportSnapshot = { message: '', progress: 0, startedAt: performance.now() };
    const listeners = new Set<() => void>();
    return {
        getSnapshot: () => snapshot,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        publish(next: Omit<ImportSnapshot, 'startedAt'>) {
            snapshot = { ...next, startedAt: snapshot.startedAt };
            listeners.forEach(listener => listener());
        },
        /** 等用户确认：这段时间不计入用时。 */
        async waitFor<T>(answer: T | Promise<T>): Promise<T> {
            const since = performance.now();
            try { return await answer; }
            finally {
                snapshot = { ...snapshot, startedAt: snapshot.startedAt + performance.now() - since };
                listeners.forEach(listener => listener());
            }
        },
    };
}

export type ImportProgress = ReturnType<typeof createImportProgress>;
