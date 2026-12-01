/** Stores whose IDs refer to each other must be read at the same point in time. */
export const memoryGraphStores = ['memory_nodes', 'memory_vectors', 'memory_links'] as const;
export type BackupRowConsumer = (value: any, key: IDBValidKey) => unknown;
export type BackupStoreScan = (store: string, consume: BackupRowConsumer) => Promise<void>;

/** IndexedDB permits new requests only in an active transaction callback. While a
 * ZIP page drains, keep one cheap key request outstanding. On the normal fast
 * path only the cursor is outstanding. Writes to unrelated stores stay available. */
export function openBackupReadSnapshot(db: IDBDatabase, stores: readonly string[]) {
    const tx = db.transaction([...stores], 'readonly');
    const anchor = tx.objectStore(stores[0]);
    let resume: (() => void) | undefined;
    let rejectScan: ((reason: unknown) => void) | undefined;
    let closing = false;
    let failure: unknown;

    const finished = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => {
            closing = true;
            failure ??= tx.error ?? new Error('备份读事务已中断');
            rejectScan?.(failure);
            reject(failure);
        };
    });
    // A disk failure can abort the transaction between two scans.
    void finished.catch(() => undefined);
    const advance = () => {
        if (closing) return;
        const next = resume;
        resume = undefined;
        if (next) next();
        else anchor.getKey(0).onsuccess = advance;
    };
    const abort = (reason: unknown) => {
        failure = reason;
        try { tx.abort(); } catch { /* already aborted */ }
    };
    advance();

    const scan: BackupStoreScan = (store, consume) => new Promise<void>((resolve, reject) => {
        if (closing || rejectScan) { reject(failure ?? new Error('备份快照必须依次读取各表')); return; }
        rejectScan = reject;
        resume = () => {
            const request = tx.objectStore(store).openCursor();
            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor) {
                    rejectScan = undefined;
                    resolve();
                    advance();
                    return;
                }
                try {
                    const writing = consume(cursor.value, cursor.primaryKey);
                    if (writing instanceof Promise) {
                        writing.then(() => { resume = () => cursor.continue(); }, abort);
                        advance();
                    } else cursor.continue();
                } catch (error) { abort(error); }
            };
        };
    });
    return {
        scan,
        async close() {
            closing = true;
            await finished;
        },
    };
}
