// 导出时按字节封页读一张表：每页一个独立的只读事务，游标逐条读，到预算就结束事务，下一页从上一页最后一个主键接着读。
// 只读事务跨不过异步写盘（一回到事件循环就自动提交），所以没有整表快照；代价见 docs/backup-pipeline.md「取舍」第 1 条。

import type { BackupStoreScan } from './backupReadSnapshot';
import { isLargeValueReadError, scanStoreByKey } from './indexedDbRead';
import { RELOAD } from './platformWording';

/** 一页的字节预算。单条超过预算时独占一页。 */
export const PAGE_BYTE_BUDGET = 4 * 1024 * 1024;
/** 一页的条数上限。内存由字节预算管住，这条只防小记录很多的表一页塞进几十万条；
 * 设得太小，上百万行的表（如记忆关联）会分出上万页：导出上万个只读事务和压缩包条目，恢复上万个写事务。 */
export const PAGE_ROW_LIMIT = 1000;

// 记忆网络可有数百万行。仍按字节封页，小记录才会用到较高的条数上限。
export const backupPageRowLimit = (table: string, defaultLimit: number) =>
    table === 'memory_links' || table === 'memory_nodes' ? 8192 : table === 'messages' ? 2048 : defaultLimit;

/** 记录体积的粗估，只用来封页：字符串按码元数，二进制按字节数，其余每项按 8 字节。 */
export function approxRecordBytes(value: unknown): number {
    if (typeof value === 'string') return value.length;
    if (value instanceof Blob) return value.size;
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value.byteLength;
    if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + approxRecordBytes(item), 8);
    if (value && typeof value === 'object') {
        let sum = 8;
        for (const [key, item] of Object.entries(value)) sum += key.length + approxRecordBytes(item);
        return sum;
    }
    return 8;
}

export interface StorePage {
    rows: any[]; /** 表读完了 */ done: boolean; firstKey?: IDBValidKey; lastKey?: IDBValidKey;
    /** 这一页的粗估字节数，以及最大的一条有多大、主键是什么；导出留痕和概况用来定位特别大的行 */
    bytes: number; maxRowBytes: number; maxRowKey?: IDBValidKey;
}

/** 读主键大于 after 的下一页。放不下的那一条留给下一页（游标不前进），所以页数超预算只会出现在单条独占时。 */
export function readStorePage(db: IDBDatabase, table: string, after?: IDBValidKey,
    rowLimit = backupPageRowLimit(table, PAGE_ROW_LIMIT), acceptKey?: (key: IDBValidKey) => boolean): Promise<StorePage> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table);
        const source = tx.objectStore(table);
        const request = source.openCursor(after === undefined ? undefined : IDBKeyRange.lowerBound(after, true));
        const page: StorePage = { rows: [], done: false, bytes: 0, maxRowBytes: 0 };
        const finish = () => { page.done = true; };
        const visit = (row: any, key: IDBValidKey, next: () => void) => {
            const size = approxRecordBytes(row);
            if (page.rows.length && page.bytes + size > PAGE_BYTE_BUDGET) return;
            if (!page.rows.length) page.firstKey = key;
            page.rows.push(row);
            page.bytes += size;
            if (size > page.maxRowBytes) { page.maxRowBytes = size; page.maxRowKey = key; }
            page.lastKey = key;
            if (page.rows.length < rowLimit && page.bytes < PAGE_BYTE_BUDGET) next();
        };
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) { finish(); return; }
            visit(cursor.value, cursor.primaryKey, () => cursor.continue());
        };
        request.onerror = event => {
            // Only a cancelable request error leaves this snapshot usable.
            // Otherwise let the caller retry in a new transaction.
            if (!event?.cancelable || !isLargeValueReadError(request.error)) {
                reject(request.error ?? tx.error ?? new Error(`读取 ${table} 失败`));
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            try { scanStoreByKey(source, page.lastKey ?? after, visit, finish, reject, source.keyPath === 'id' ? acceptKey : undefined); }
            catch (error) { reject(error); }
        };
        tx.oncomplete = () => resolve(page);
        tx.onerror = event => reject((event.target as IDBRequest).error ?? tx.error ?? new Error(`读取 ${table} 失败`));
        tx.onabort = () => reject(tx.error ?? new Error(`读取 ${table} 失败`));
    });
}

/** 翻页护栏用：导出前取的总条数和报错里称呼这张表的名字。 */
export interface StorePageGuard { total: number; label: string }

/** Vector, node and link pages share a transaction. The producer waits for each
 * completed page to reach disk before consuming the following rows. */
export async function forEachSnapshotPage(scan: BackupStoreScan, table: string,
    visit: (rows: any[], index: number, page: StorePage) => Promise<void> | void) {
    const empty = (): StorePage => ({ rows: [], bytes: 0, maxRowBytes: 0, done: false });
    const limit = backupPageRowLimit(table, PAGE_ROW_LIMIT);
    let page = empty(), index = 0;
    await scan(table, (row, key) => {
        const size = approxRecordBytes(row);
        const append = () => {
            if (!page.rows.length) page.firstKey = key;
            page.lastKey = key;
            page.rows.push(row);
            page.bytes += size;
            if (size > page.maxRowBytes) { page.maxRowBytes = size; page.maxRowKey = key; }
        };
        if (page.rows.length && (page.rows.length >= limit || page.bytes + size > PAGE_BYTE_BUDGET)) {
            const full = page;
            page = empty();
            return Promise.resolve(visit(full.rows, index++, full)).then(append);
        }
        append();
    });
    page.done = true;
    await visit(page.rows, index, page);
}

const RETRY_HINT = `请${RELOAD}后重试；如仍出现此问题，请将此信息发送给开发者。`;

/**
 * 逐页读整张表，visit 处理完一页才开下一页的事务。visit 返回时那一页可能还在后台写进归档，积压由归档写入器限制。
 * 两道闸只拦「翻页走不到头」：下一页必须从上一页之后开始；给了 guard 时，读到的条数不能远超开读前的总数。
 * 导出期间表会被并发写入，条数略有出入是正常的，所以阈值放宽到两倍再加 1000。
 */
export async function forEachStorePage(db: IDBDatabase, table: string, visit: (rows: any[], index: number, page: StorePage) => Promise<void> | void, guard?: StorePageGuard, acceptKey?: (key: IDBValidKey) => boolean): Promise<void> {
    let after: IDBValidKey | undefined;
    let read = 0;
    for (let index = 0; ; index++) {
        const page = await readStorePage(db, table, after, undefined, acceptKey);
        // 正好封满一页时，要再开一次游标才能知道已到表尾。
        // 探测出的空页不交给 visit。空表仍交一次空的第一页：调用方不写文件，只在清单里留下空列表，供覆盖恢复清空旧行。
        if (index > 0 && page.done && !page.rows.length) return;
        read += page.rows.length;
        const label = guard?.label ?? table;
        if (after !== undefined && page.firstKey !== undefined && indexedDB.cmp(page.firstKey, after) <= 0) {
            throw new Error(`导出备份时读取「${label}」的顺序出错：第 ${index + 1} 页未接续上一页（已读 ${read} 条）。${RETRY_HINT}`);
        }
        if (guard && read > guard.total * 2 + 1000) {
            throw new Error(`导出备份时读取「${label}」未能结束：已读 ${read} 条，表中仅有 ${guard.total} 条。${RETRY_HINT}`);
        }
        await visit(page.rows, index, page);
        if (page.done) return;
        after = page.lastKey;
    }
}
