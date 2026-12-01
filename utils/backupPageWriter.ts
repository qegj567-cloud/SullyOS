import { approxRecordBytes } from './backupPageReader';

/** Keep the entire page atomic, including an optional initial clear. Schedule
 * the next group from a completed request, leaving room for paint and input
 * without letting IndexedDB auto-commit the transaction between groups. */
export function writeBackupPage(db: IDBDatabase, table: string, rows: any[], replace = false, onWriting?: (rows: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, 'readwrite');
        const store = tx.objectStore(table);
        let failure: unknown;
        let index = 0;
        let lastProgress = performance.now();
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(failure ?? tx.error ?? new Error(`备份分片写入失败：${table}`));
        if (replace) store.clear();
        function writeGroup() {
            const started = performance.now();
            let queued = 0;
            try {
                while (index < rows.length) {
                    const row = rows[index++];
                    if (!row) continue;
                    const request = store.put(row);
                    queued++;
                    if (index < rows.length && queued % 32 === 0 &&
                        (queued >= 1024 || performance.now() - started >= 8)) {
                        request.onsuccess = () => {
                            if (onWriting && performance.now() - lastProgress >= 250) {
                                onWriting(index);
                                lastProgress = performance.now();
                            }
                            writeGroup();
                        };
                        return;
                    }
                }
            } catch (error) {
                failure = error;
                tx.abort();
            }
        }
        writeGroup();
    });
}

/** Older ZIPs split a large graph into hundreds of small JSON entries. Keep
 * each original entry atomic while grouping small entries into a bounded write. */
export async function* groupGraphWrites(pages: AsyncIterable<any[]>) {
    const rowLimit = 8192, byteLimit = 4 * 1024 * 1024;
    let rows: any[] = [], bytes = 0;
    for await (const page of pages) {
        if (page.length >= rowLimit / 2) {
            if (rows.length) { yield rows; rows = []; bytes = 0; }
            yield page;
            continue;
        }
        const size = page.reduce((sum, row) => sum + 2 * approxRecordBytes(row), 0);
        if (rows.length && (rows.length + page.length > rowLimit || bytes + size > byteLimit)) {
            yield rows;
            rows = []; bytes = 0;
        }
        if (size >= byteLimit) yield page;
        else {
            for (const row of page) rows.push(row);
            bytes += size;
        }
    }
    if (rows.length) yield rows;
}
