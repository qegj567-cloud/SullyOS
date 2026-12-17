/** Chromium reports an internal large-value read failure as UnknownError. It
 * can be transient. Never use this predicate to authorize a repair or deletion. */
export function isLargeValueReadError(error: unknown): boolean {
    // exportSystem wraps the original DOMException with a localized Error.
    for (let depth = 0; depth < 5 && error && typeof error === 'object'; depth++) {
        const { name, message, cause } = error as { name?: string; message?: string; cause?: unknown };
        if ((!name || name === 'UnknownError' || name === 'Error') && typeof message === 'string'
            && /^Failed to read large IndexedDB value(?: \[\d+\])?$/i.test(message)) return true;
        error = cause;
    }
    return false;
}

/** Fall back to a key-only cursor and one get at a time, without giving up the
 * readonly transaction. The caller may pause for the ZIP writer before next().
 * An unhandled get error aborts the transaction. Never treat it as an empty row. */
export function scanStoreByKey(
    source: IDBObjectStore, after: IDBValidKey | undefined,
    visit: (row: any, key: IDBValidKey, next: () => void) => void,
    finish: () => void, onError: (error: unknown) => void, acceptKey?: (key: IDBValidKey) => boolean,
) {
    const request = source.openKeyCursor(after === undefined ? undefined : IDBKeyRange.lowerBound(after, true));
    request.onerror = () => onError(request.error);
    request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { finish(); return; }
        const key = cursor.primaryKey;
        if (acceptKey && !acceptKey(key)) { cursor.continue(); return; }
        try {
            const get = source.get(key);
            get.onerror = () => onError(get.error);
            get.onsuccess = () => visit(get.result, key, () => cursor.continue());
        } catch (error) { onError(error); }
    };
}

/** Retry a failed getAll page in a fresh snapshot. GC callers depend on a short
 * page meaning end of store, so preserve the requested row limit exactly. */
export function readStoreByKey(db: IDBDatabase, table: string, after: IDBValidKey | undefined, limit: number) {
    return new Promise<{ rows: any[]; last?: IDBValidKey; done: boolean }>((resolve, reject) => {
        const tx = db.transaction(table, 'readonly');
        const rows: any[] = [];
        let last: IDBValidKey | undefined, done = false;
        tx.onabort = () => reject(tx.error ?? new Error('读取本机数据时事务中断'));
        tx.oncomplete = () => resolve({ rows, last, done });
        scanStoreByKey(tx.objectStore(table), after, (row, key, next) => {
            rows.push(row);
            last = key;
            if (rows.length < limit) next();
        }, () => { done = true; }, reject);
    });
}
