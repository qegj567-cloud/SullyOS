import { readStorePage, type StorePage } from './backupPageReader';
import { isUnreadableRecordError } from './characterSafetySnapshots';
import { openDB } from './db';

// 大值读取失败也可能只是暂时的，不能据此触发角色回滚或判定原记录已损坏。
export function isOptimizeReadError(error: unknown): boolean {
    const message = (error as { message?: unknown } | null)?.message;
    return isUnreadableRecordError(error) || (typeof message === 'string' && /Failed to read large IndexedDB value/i.test(message));
}

const PAGE_SIZE = 200;

function readOne<T>(db: IDBDatabase, table: string, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, 'readonly');
        const req = request(tx.objectStore(table));
        req.onerror = () => reject(req.error);
        tx.onabort = () => reject(tx.error ?? new Error('本地存储读取中断'));
        tx.oncomplete = () => resolve(req.result);
    });
}

/**
 * 只用于优化。按字节和条数封页，遇到大值错误时从上个已交付的主键接着读。
 * 主键索引单独读，每条值各开一个事务，避免一条大记录让同页其他记录一起失败。
 * 没有显式接收跳过通知时必须完整读取，尤其是检查哪些图片不能合并时。
 * 主键索引错误、其他事务异常一律上抛。孤儿回收、正常备份不走这里。
 */
export async function* optimizationPages(table: string, onUnreadable?: () => void): AsyncGenerator<unknown[]> {
    const db = await openDB();
    if (!db.objectStoreNames.contains(table)) return;
    let after: IDBValidKey | undefined;
    for (;;) {
        let page: StorePage;
        try {
            page = await readStorePage(db, table, after, PAGE_SIZE);
        } catch (error) {
            if (!isOptimizeReadError(error)) throw error;
            const range = after === undefined ? undefined : IDBKeyRange.lowerBound(after, true);
            const keys = await readOne(db, table, store => store.getAllKeys(range, PAGE_SIZE));
            for (const key of keys) {
                let row: unknown;
                try {
                    row = await readOne(db, table, store => store.get(key));
                } catch (singleError) {
                    if (!onUnreadable || !isOptimizeReadError(singleError)) throw singleError;
                    onUnreadable();
                    continue;
                }
                // 取键后可能有人删了这一条，不写占位值。
                if (row !== undefined) yield [row];
            }
            if (keys.length < PAGE_SIZE) return;
            after = keys.at(-1);
            continue;
        }
        if (page.rows.length) yield page.rows;
        if (page.done) return;
        after = page.lastKey;
    }
}
