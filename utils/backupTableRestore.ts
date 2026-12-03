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
    return keys.every(key => Object.prototype.hasOwnProperty.call(actual, key)
        && sameBackupValue((actual as Record<string, unknown>)[key], (saved as Record<string, unknown>)[key]));
}

// The archive preflight has verified strictly increasing IDs. Compare and
// write under the same transaction so an intervening edit cannot invalidate a skip.
function reconcilePage(db: IDBDatabase, table: string, after: string | number | undefined, rows: any[]): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, 'readwrite');
        const store = tx.objectStore(table);
        const key = String(store.keyPath);
        const end = rows[rows.length - 1][key];
        // Local messages can contain multi-megabyte legacy images. A cursor
        // releases each existing value before reading the next.
        const limit = table === 'memory_links' ? 256 : 16;
        let index = 0;
        let failure: unknown;
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('备份分片写入中断'));
        const compare = (old: any) => {
            const storedKey = old[key];
            while (index < rows.length) {
                const incoming = rows[index][key];
                if (typeof storedKey === typeof incoming ? incoming >= storedKey : indexedDB.cmp(incoming, storedKey) >= 0) break;
                store.put(rows[index++]);
            }
            if (index < rows.length && storedKey === rows[index][key]) {
                const row = rows[index++];
                if (!sameBackupValue(old, row)) store.put(row);
            } else store.delete(storedKey);
        };
        const finish = () => { while (index < rows.length) store.put(rows[index++]); };
        const abort = (error: unknown) => { failure = error; tx.abort(); };
        function read(from: IDBValidKey | undefined) {
            const range = from === undefined ? IDBKeyRange.upperBound(end) : IDBKeyRange.bound(from, end, true, false);
            if (table === 'messages') {
                const cursor = store.openCursor(range);
                cursor.onsuccess = () => {
                    try {
                        if (!cursor.result) { finish(); return; }
                        compare(cursor.result.value);
                        cursor.result.continue();
                    } catch (error) { abort(error); }
                };
                return;
            }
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
    retry: (write: () => Promise<void>) => Promise<void> = write => write()): Promise<void> {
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
            const limit = table === 'memory_links' ? 512 : 128;
            for (let i = 0; i < rows.length; i += limit) {
                const part = rows.slice(i, i + limit);
                await retry(() => reconcilePage(db, table, after, part));
                after = part[part.length - 1][key];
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
