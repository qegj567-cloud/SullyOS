export type ImportSnapshot = {
    message: string;
    progress: number;
    itemDone?: number;
    itemTotal?: number;
};

/** Only the visible progress dialog needs to re-render for each batch.
 * Keep this per import so a late callback cannot replace another operation. */
export function createImportProgress() {
    let snapshot: ImportSnapshot = { message: '', progress: 0 };
    const listeners = new Set<() => void>();
    return {
        startedAt: performance.now(),
        getSnapshot: () => snapshot,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        publish(next: ImportSnapshot) {
            snapshot = next;
            listeners.forEach(listener => listener());
        },
    };
}

export type ImportProgress = ReturnType<typeof createImportProgress>;
