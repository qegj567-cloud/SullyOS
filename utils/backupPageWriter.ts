/** Keep the entire page atomic, including an optional initial clear. Schedule
 * the next group from a completed request, leaving room for paint and input
 * without letting IndexedDB auto-commit the transaction between groups. */
export function writeBackupPage(db: IDBDatabase, table: string, rows: any[], replace = false): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, 'readwrite');
        const store = tx.objectStore(table);
        let failure: unknown;
        let index = 0;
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
                        request.onsuccess = writeGroup;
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
