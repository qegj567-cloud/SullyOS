import { isLargeValueReadError, scanStoreByKey } from './indexedDbRead';

/** Stores whose IDs refer to each other must be read at the same point in time. */
export const memoryGraphStores = ['memory_nodes', 'memory_vectors', 'memory_links'] as const;
export type BackupRowConsumer = (value: any, key: IDBValidKey) => unknown;
export type BackupStoreScan = (store: string, consume: BackupRowConsumer, acceptKey?: (key: IDBValidKey) => boolean) => Promise<void>;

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

    const scan: BackupStoreScan = (store, consume, acceptKey) => new Promise<void>((resolve, reject) => {
        if (closing || rejectScan) { reject(failure ?? new Error('备份快照必须依次读取各表')); return; }
        rejectScan = reject;
        resume = () => {
            const source = tx.objectStore(store);
            const finish = () => { rejectScan = undefined; resolve(); advance(); };
            let last: IDBValidKey | undefined;
            const visit = (value: any, key: IDBValidKey, next: () => void) => {
                try {
                    const writing = consume(value, key);
                    last = key;
                    if (writing instanceof Promise) {
                        writing.then(() => { resume = next; }, abort);
                        advance();
                    } else next();
                } catch (error) { abort(error); }
            };
            // Only handle the failing read request. Keep the same snapshot, resume
            // after the last consumed row and never replay a ZIP write.
            const retry = (event: Event) => {
                const error = (event.target as IDBRequest).error;
                if (!isLargeValueReadError(error)) { abort(error); return; }
                event.preventDefault();
                event.stopPropagation();
                try { scanStoreByKey(source, last, visit, finish, abort, source.keyPath === 'id' ? acceptKey : undefined); }
                catch (error) { abort(error); }
            };
            if (store === 'memory_links' && source.keyPath === 'id') {
                // Links have inline primary keys and small scalar fields. Fetch one bounded
                // page in this same snapshot; disk backpressure also pauses within a page.
                const readPage = (after?: IDBValidKey) => {
                    const query = after === undefined ? undefined : IDBKeyRange.lowerBound(after, true);
                    const request = source.getAll(query, 256);
                    request.onerror = retry;
                    request.onsuccess = () => {
                        const rows = request.result;
                        let index = 0;
                        const drain = () => {
                            try {
                                // Check the exclusive lower bound before handing a batch to
                                // the writer. A repeated range would otherwise loop forever.
                                if (!index && after !== undefined && rows.length && indexedDB.cmp(rows[0].id, after) <= 0) {
                                    throw new Error('导出备份时记忆关联的读取顺序异常，请重新打开应用后重试。');
                                }
                                while (index < rows.length) {
                                    const row = rows[index++];
                                    const pending = consume(row, row.id);
                                    last = row.id;
                                    if (pending instanceof Promise) {
                                        pending.then(() => { resume = drain; }, abort);
                                        advance();
                                        return;
                                    }
                                }
                                if (rows.length === 256) readPage(rows[rows.length - 1].id);
                                else finish();
                            } catch (error) { abort(error); }
                        };
                        drain();
                    };
                };
                readPage();
                return;
            }
            const request = source.openCursor();
            request.onerror = retry;
            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor) { finish(); return; }
                visit(cursor.value, cursor.primaryKey, () => cursor.continue());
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
