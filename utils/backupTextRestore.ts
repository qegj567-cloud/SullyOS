/**
 * 恢复仅文字备份：文字换成包里的，本机现有的图片和其他媒体不动（docs/backup-pipeline.md「恢复文字包」）。
 *
 * 包里图片的位置都是空的。同一条记录本机有图的留着，读出本机记录、填好、写回在同一个事务里，已写的几页里图也还在，
 * 中断后用同一文件重试即可。包里没有的文字记录等整张表写完再删，不先清表。
 */
import { fillImages, isImagePatchLocalKey, isImagePatchStore, pickImages, sameImageOwner } from './backupImagePatch';
import { isBackupMedia } from './backupExport';
import { mayBeTextAsset, staysOnTextRestore } from './backupMediaAssets';
import { patchRowsInPlace } from './backupMessageRows';
import { isUnreadableRecordError } from './characterSafetySnapshots';
import { mergeRestoredCustomAppIcon } from './customApps/restoredApps';
import { readBackupField } from './backupFormat';
import { withLocalCovers } from './localDocumentBackup';

/** 整张表都是文件，文字包不带；以前的多用户文字包带着内容置空的行，只补本机没有的。 */
const ATTACHMENTS = 'collab_assets';
/** 恢复文字包时要先读本机记录的表。其余的没有图（记忆三表）或原样进出，照整表替换。 */
export const keepsLocalMedia = (store: string): boolean => isImagePatchStore(store) || store === 'custom_apps' || store === ATTACHMENTS;

/** 包里的一条记录，带上本机同一条记录的图。store 是包里的表名，协同库的带 collab_ 前缀。 */
export function withLocalMedia<T>(store: string, local: any, row: T): T {
    if (!local || !row) return row;
    // 图标算在 App 的指纹里，换过版本的不是同一份图标，留着会让媒体包补不回原来那张、审核状态也核对不上
    if (store === 'custom_apps') return local.code === (row as any).code ? mergeRestoredCustomAppIcon(row as any, local) as T : row;
    if (!keepsLocalMedia(store) || !sameImageOwner(store, local, row)) return row;
    return fillImages(row, pickImages(local), undefined, true);
}

/** 本机的一条记录坏了、确认读不出来：图救不回来，不能让它一直挡住恢复。其余的读取错误可能是暂时的，照常中止，重试时图还在。 */
const skipUnreadable = (store: string) => (error: unknown): boolean => {
    if (!isUnreadableRecordError(error)) return false;
    console.warn(`[backup] 本机记录无法读取，原有图片未能保留：${store}`, error);
    return true;
};

/** 一张表的恢复：逐批 write，最后 finish 删掉包里没有的。内存里只留写过的主键。 */
export class TextTableRestore {
    private readonly written = new Set<IDBValidKey>();
    private readonly keyOf: (row: any) => IDBValidKey;
    constructor(private readonly db: IDBDatabase, private readonly store: string, private readonly table: string) {
        const { keyPath } = db.transaction(table).objectStore(table);
        this.keyOf = row => Array.isArray(keyPath) ? keyPath.map(field => row[field]) : row[String(keyPath)];
    }
    private static id = (key: IDBValidKey) => Array.isArray(key) ? JSON.stringify(key) : key;
    /** 包里有、但这次没有写的记录（内容损坏的附件和歌曲），本机那份留着。 */
    keep(keys: readonly IDBValidKey[]): void { for (const key of keys) this.written.add(TextTableRestore.id(key)); }
    /** 写一批。onRow 收到填好图、写进库的那一条。 */
    async write(rows: readonly any[], onRow?: (row: any) => void): Promise<void> {
        await patchRowsInPlace<any, any>(this.db, this.table, rows, this.keyOf, (local, row) => {
            const next = withLocalMedia(this.store, local, row);
            onRow?.(next);
            return next;
        }, skipUnreadable(this.store));
        this.keep(rows.map(this.keyOf));
    }
    finish(): Promise<void> {
        if (this.store === ATTACHMENTS) return Promise.resolve();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(this.table, 'readwrite'), store = tx.objectStore(this.table);
            let failure: unknown;
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(failure ?? tx.error ?? new Error(`清理备份之外的记录时中断：${this.store}`));
            const request = store.openKeyCursor();
            request.onsuccess = () => {
                try {
                    const cursor = request.result;
                    if (!cursor) return;
                    const key = cursor.primaryKey, next = () => cursor.continue();
                    if (this.written.has(TextTableRestore.id(key)) || this.store === 'assets' && !mayBeTextAsset(key)) return next();
                    if (this.store !== 'assets') { store.delete(key); return next(); }
                    // 应用数据表里混着歌曲、壁纸这类媒体行，要看内容才分得清；一次只读一条
                    const read = store.get(key);
                    read.onsuccess = () => {
                        try {
                            if (!staysOnTextRestore(read.result)) store.delete(key);
                            next();
                        } catch (error) { failure = error; tx.abort(); }
                    };
                    // 分不清是不是媒体，留着
                    read.onerror = event => { if (skipUnreadable(this.store)(read.error)) { event.preventDefault(); next(); } };
                } catch (error) { failure = error; tx.abort(); }
            };
        });
    }
}

type Settings = Record<string, string>;
/** 包里的设置带上本机同一项里的图。本地作品的封面按歌曲编号和录音核对，沿用媒体包补封面的规则。 */
export function settingsWithLocalMedia(entries: Settings, storage: Pick<Storage, 'getItem'>): Settings {
    return withLocalCovers(Object.fromEntries(Object.entries(entries).map(([key, value]) =>
        [key, isImagePatchLocalKey(key) ? fillImages(value, pickImages(storage.getItem(key))) : value])), storage);
}
/** 包里没有、恢复文字包时也留在本机的设置：整项就是一张图。 */
export const settingStaysOnTextRestore = (value: string | null): boolean => isBackupMedia(value);

/**
 * 旧的单用户文字包：不在表里、按字段存的外观和设置，写库前填好本机同一处的图。local 与 data 同形，值也可以是 JSON 文本。
 */
export async function fillSingleBackupMedia(data: Record<string, any>, local: Record<string, unknown>): Promise<void> {
    for (const [field, value] of Object.entries(local)) {
        const saved = await readBackupField(data[field]);
        if (saved) data[field] = fillImages(saved, pickImages(value), undefined, true);
    }
}
