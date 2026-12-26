import { groupGraphWrites, writeBackupPage } from './backupPageWriter';

function sameBackupValue(actual: unknown, saved: unknown): boolean {
    if (Object.is(actual, saved)) return true;
    if (actual instanceof Uint8Array && saved instanceof Uint8Array) {
        if (actual.length !== saved.length) return false;
        for (let i = 0; i < saved.length; i++) if (actual[i] !== saved[i]) return false;
        return true;
    }
    if (!actual || !saved || typeof actual !== 'object' || typeof saved !== 'object') return false;
    if (Array.isArray(actual) !== Array.isArray(saved)) return false;
    if (Object.getPrototypeOf(actual) !== Object.getPrototypeOf(saved)) return false;
    const proto = Object.getPrototypeOf(saved);
    if (proto !== Object.prototype && proto !== Array.prototype && proto !== null) return false;
    if (Array.isArray(actual) && actual.length !== (saved as unknown[]).length) return false;
    const keys = Object.keys(saved);
    if (keys.length !== Object.keys(actual).length) return false;
    for (const key of keys) {
        if (!Object.prototype.hasOwnProperty.call(actual, key)
            || !sameBackupValue((actual as Record<string, unknown>)[key], (saved as Record<string, unknown>)[key])) return false;
    }
    return true;
}

/** 本机现有的一条（没有时是 undefined）与包里同编号的一条，返回要写进库的。 */
type MergeRow = (local: any, row: any) => any;

// A put during cursor traversal invalidates Chromium's cursor prefetch.
// Remember only indexes into the current batch and disjoint gaps, never old
// message bodies. The incoming IDs and upper bound are finite numbers, so
// every stored key visited here is numeric and has a next incoming ID.
// 恢复文字包时 merge 把本机那条的图带进包里的记录。旧消息可能内嵌几 MB 的图，合并结果比完就丢，写入前再读一次。
function reconcileMessages(store: IDBObjectStore, range: IDBKeyRange, rows: any[], abort: (error: unknown) => void, merge?: MergeRow) {
    const edits: (number | IDBKeyRange)[] = [];
    let next = 0, written = 0;
    function flush() {
        try {
            const end = Math.min(written + 128, edits.length);
            while (written < end) {
                const edit = edits[written++];
                const last = written === end && end < edits.length;
                if (typeof edit === 'number' && merge) {
                    const read = store.get(rows[edit].id);
                    read.onsuccess = () => {
                        try {
                            const request = store.put(merge(read.result, rows[edit]));
                            if (last) request.onsuccess = flush;
                        } catch (error) { abort(error); }
                    };
                    continue;
                }
                const request = typeof edit === 'number' ? store.put(rows[edit]) : store.delete(edit);
                if (last) request.onsuccess = flush;
            }
        } catch (error) { abort(error); }
    }
    const read = store.openCursor(range);
    read.onsuccess = () => {
        try {
            const cursor = read.result;
            if (!cursor) {
                while (next < rows.length) edits.push(next++);
                flush();
                return;
            }
            const id = cursor.primaryKey as number;
            while (rows[next].id < id) edits.push(next++);
            if (id === rows[next].id) {
                const local = cursor.value;
                if (!sameBackupValue(local, merge ? merge(local, rows[next]) : rows[next])) edits.push(next);
                next++;
                cursor.continue();
            } else {
                // All records before the next saved key are outside the backup.
                edits.push(IDBKeyRange.bound(id, rows[next].id, false, true));
                cursor.continue(rows[next].id);
            }
        } catch (error) { abort(error); }
    };
}

// The archive preflight has verified strictly increasing IDs. Compare and
// write under the same transaction so an intervening edit cannot invalidate a skip.
function reconcilePage(db: IDBDatabase, table: string, after: string | number | undefined, rows: any[], merge?: MergeRow): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, 'readwrite');
        const store = tx.objectStore(table);
        const key = String(store.keyPath);
        // Compare several short link ranges in a single transaction. Cap each
        // callback even when every old key is outside the incoming range.
        const step = table === 'memory_links' ? 512 : rows.length;
        let stop = Math.min(step, rows.length);
        let end = rows[stop - 1][key];
        // Local messages can contain multi-megabyte legacy images. A cursor
        // releases each existing value before reading the next.
        const limit = table === 'memory_links' ? 256 : 16;
        let index = 0;
        let failure: unknown;
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('备份分片写入中断'));
        const compare = (old: any) => {
            const storedKey = old[key];
            while (index < stop) {
                const incoming = rows[index][key];
                if (typeof storedKey === typeof incoming ? incoming >= storedKey : indexedDB.cmp(incoming, storedKey) >= 0) break;
                store.put(rows[index++]);
            }
            if (index < stop && storedKey === rows[index][key]) {
                const row = rows[index++];
                if (!sameBackupValue(old, row)) store.put(row);
            } else store.delete(storedKey);
        };
        const finish = () => {
            while (index < stop) store.put(rows[index++]);
            if (stop === rows.length) return;
            const from = end;
            stop = Math.min(rows.length, stop + step);
            end = rows[stop - 1][key];
            read(from);
        };
        const abort = (error: unknown) => { failure = error; tx.abort(); };
        function read(from: IDBValidKey | undefined) {
            const range = from === undefined ? IDBKeyRange.upperBound(end) : IDBKeyRange.bound(from, end, true, false);
            if (table === 'messages') return reconcileMessages(store, range, rows, abort, merge);
            const request = store.getAll(range, limit);
            request.onsuccess = () => {
                try {
                    const existing = request.result;
                    for (const old of existing) compare(old);
                    const last = existing[existing.length - 1]?.[key];
                    if (existing.length === limit && last !== end) read(last);
                    else finish();
                } catch (error) { abort(error); }
            };
        }
        read(after);
    });
}

export async function restoreBackupTablePages(db: IDBDatabase, table: string, pages: AsyncIterable<any[]>,
    sorted: boolean, progress: (done: number) => void,
    retry: (write: () => Promise<void>) => Promise<void> = write => write(),
    /** 只用于按编号排好序的聊天记录。 */ mergeMessage?: MergeRow): Promise<void> {
    const existing = sorted && await new Promise<boolean>((resolve, reject) => {
        const request = db.transaction(table).objectStore(table).openKeyCursor();
        request.onsuccess = () => resolve(!!request.result);
        request.onerror = () => reject(request.error);
    });
    let written = 0;
    let after: string | number | undefined;
    const key = table === 'memory_vectors' ? 'memoryId' : 'id';
    // Vector pages already respect a byte budget, including a single oversized vector.
    const groups = table === 'memory_links' || table === 'memory_nodes' ? groupGraphWrites(pages) : pages;
    for await (const rows of groups) {
        if (!rows.length) continue;
        if (existing) {
            // Bound the number of incoming writes per callback even in a sparse range.
            const limit = table === 'memory_links' ? 4096 : table === 'messages' ? 512 : 128;
            for (let i = 0; i < rows.length; i += limit) {
                const part = rows.slice(i, i + limit);
                await retry(() => reconcilePage(db, table, after, part, mergeMessage));
                after = part[part.length - 1][key];
                if (i + part.length < rows.length) progress(written + i + part.length);
            }
        } else {
            await retry(() => writeBackupPage(db, table, rows, written === 0, done => progress(written + done)));
        }
        written += rows.length;
        progress(written);
    }
    // Unsorted legacy archives retain their original last-write-wins behavior.
    if (!written || (existing && after !== undefined)) {
        await retry(async () => {
            const tx = db.transaction(table, 'readwrite');
            const store = tx.objectStore(table);
            if (!written) store.clear();
            else if (after !== undefined) store.delete(IDBKeyRange.lowerBound(after, true));
            await new Promise<void>((resolve, reject) => {
                tx.oncomplete = () => resolve();
                tx.onabort = () => reject(tx.error ?? new Error('备份数据清理中断'));
            });
        });
    }
}
