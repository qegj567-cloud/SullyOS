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
            const source = tx.objectStore(store);
            if (store === 'memory_links' && source.keyPath === 'id') {
                // Links have inline primary keys and small scalar fields. Fetch one bounded
                // page in this same snapshot; disk backpressure also pauses within a page.
                const readPage = (after?: IDBValidKey) => {
                    const query = after === undefined ? undefined : IDBKeyRange.lowerBound(after, true);
                    const request = source.getAll(query, 256);
                    request.onsuccess = () => {
                        const rows = request.result;
                        let index = 0;
                        const drain = () => {
                            try {
                                while (index < rows.length) {
                                    const row = rows[index++];
                                    const pending = consume(row, row.id);
                                    if (pending instanceof Promise) {
                                        pending.then(() => { resume = drain; }, abort);
                                        advance();
                                        return;
                                    }
                                }
                                if (rows.length === 256) readPage(rows[rows.length - 1].id);
                                else { rejectScan = undefined; resolve(); advance(); }
                            } catch (error) { abort(error); }
                        };
                        drain();
                    };
                };
                readPage();
                return;
            }
            const request = source.openCursor();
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

/** Only skip a restore when the complete stored JSON rows agree. Unexpected
 * structured-clone types take the regular replacement path. */
function sameBackupValue(actual: unknown, saved: unknown): boolean {
    if (Object.is(actual, saved)) return true;
    if (!actual || !saved || typeof actual !== 'object' || typeof saved !== 'object') return false;
    if (Array.isArray(actual) !== Array.isArray(saved)) return false;
    if (Object.getPrototypeOf(actual) !== Object.getPrototypeOf(saved)) return false;
    const proto = Object.getPrototypeOf(saved);
    if (proto !== Object.prototype && proto !== Array.prototype && proto !== null) return false;
    if (Array.isArray(actual) && actual.length !== (saved as unknown[]).length) return false;
    const keys = Object.keys(saved);
    if (keys.length !== Object.keys(actual).length) return false;
    return keys.every(key => Object.prototype.hasOwnProperty.call(actual, key)
        && sameBackupValue((actual as Record<string, unknown>)[key], (saved as Record<string, unknown>)[key]));
}

export async function matchesStoredGraph(db: IDBDatabase, table: string, total: number,
    pages: () => AsyncIterable<any[]>, progress: (done: number) => void): Promise<boolean> {
    const count = await new Promise<number>((resolve, reject) => {
        const request = db.transaction(table).objectStore(table).count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    if (!total || count !== total) return false;
    const snapshot = openBackupReadSnapshot(db, [table]);
    const iterator = pages()[Symbol.asyncIterator]();
    const mismatch = new Error('Graph differs');
    let page: any[] = [], pos = 0, seen = 0;
    const check = (row: unknown) => {
        if (!sameBackupValue(row, page[pos++])) throw mismatch;
        seen++;
    };
    try {
        await snapshot.scan(table, row => {
            if (pos < page.length) return check(row);
            return (async () => {
                progress(seen);
                do {
                    const next = await iterator.next();
                    if (next.done) throw mismatch;
                    page = next.value;
                } while (!page.length);
                pos = 0;
                check(row);
            })();
        });
        if (seen !== total || pos !== page.length) return false;
        for (let next = await iterator.next(); !next.done; next = await iterator.next()) {
            if (next.value.length) return false;
        }
        return true;
    } catch (error) {
        if (error !== mismatch) throw error;
        return false;
    } finally {
        try { await iterator.return?.(); }
        finally { await snapshot.close().catch(error => { if (error !== mismatch) throw error; }); }
    }
}
