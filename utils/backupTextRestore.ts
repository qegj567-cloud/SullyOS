/**
 * 恢复仅文字备份：文字换成包里的，本机现有的图片和其他媒体不动（docs/backup-pipeline.md「恢复文字包」）。
 *
 * 包里图片的位置都是空的。同一条记录本机有图的留着，读出本机记录、填好、写回在同一个事务里，已写的几页里图也还在，
 * 中断后用同一文件重试即可。包里没有的记录等所有表写完再删，不先清表；其中本身就是图片素材的留着。
 */
import { closetPictureOwner } from './activityBackup';
import { fillImages, isImagePatchLocalKey, isImagePatchStore, matchingIndex, pickImages, sameImageOwner } from './backupImagePatch';
import { isBackupMedia, isEmptiedMedia, parseJsonText, spliceJsonText } from './backupExport';
import { isMediaAsset, MATERIAL_STORES, mayBeTextAsset, ownerInKey } from './backupMediaAssets';
import { patchRowsInPlace } from './backupMessageRows';
import { isUnreadableRecordError } from './characterSafetySnapshots';
import { mergeRestoredCustomAppIcon } from './customApps/restoredApps';
import { readBackupField } from './backupFormat';
import { withLocalCovers } from './localDocumentBackup';

/** 整张表都是文件，文字包不带；以前的多用户文字包带着内容置空的行，只补本机没有的。 */
const ATTACHMENTS = 'collab_assets';
/** 恢复文字包时要先读本机记录的表。其余的没有图（记忆三表）或原样进出，照整表替换。 */
export const keepsLocalMedia = (store: string): boolean => isImagePatchStore(store) || store === 'custom_apps' || store === ATTACHMENTS;

const hasMedia = (value: unknown): boolean => pickImages(value) !== undefined;
/** 按保存时间分版本的造型作品：工程（或部件选择）和成品图是一体的，不能拿一版的图配另一版的工程。 */
const isDesign = (value: any): boolean => 'updatedAt' in value && ('project' in value || 'state' in value && 'img' in value);

/**
 * 包里的值带上本机同一处的图：空位填上；包里没有这个字段的，本机那个字段里有图就整个带上，
 * 只补图片的路径会得到缺了名字、缺了列表的半截对象，界面读到会出错。
 */
function keep(row: any, local: any): any {
    if (isBackupMedia(local)) return isEmptiedMedia(row, local) ? local : row;
    // 字符串里嵌的 JSON 可能是用户写的正文，只填空位，不新增字段
    if (typeof row === 'string' || typeof local === 'string') return fillImages(row, pickImages(local));
    if (!row || !local || typeof row !== 'object' || typeof local !== 'object' || Array.isArray(row) !== Array.isArray(local)) return row;
    let next = row;
    const change = () => next === row ? next = Array.isArray(row) ? [...row] : { ...row } : next;
    if (Array.isArray(local)) {
        if (local.length && local.every(isBackupMedia) && row.every((item: unknown) => item === '' || item === null)) return local;
        const images = pickImages(local) as unknown[] | undefined;
        images?.forEach((saved, index) => {
            const at = saved === null ? -1 : matchingIndex(row, images, index);
            if (at < 0) return;
            const kept = keep(row[at], local[index]);
            if (kept !== row[at]) change()[at] = kept;
        });
        return next;
    }
    if (isDesign(local) && row.updatedAt !== local.updatedAt && hasMedia(local)) return local;
    for (const [key, value] of Object.entries(local)) {
        if (row[key] === undefined || row[key] === null) {
            if (!hasMedia(value)) continue;
            change()[key] = value;
            if (key === 'cameraSnapshotRef') delete next.cameraSnapshotExpired; // 旧的单用户文字包删掉通话截图、改记「已过期」
        } else {
            const kept = keep(row[key], value);
            if (kept !== row[key]) change()[key] = kept;
        }
    }
    return next;
}
/** 设置和应用数据整项存成 JSON 文本，由应用写，不是用户的正文：拆开最外一层再处理。 */
function keepJson(row: string, local: string, merge: (row: any, local: any) => any = keep): string {
    const [saved, current] = [parseJsonText(row), parseJsonText(local)];
    return saved === undefined || current === undefined ? keep(row, local) : spliceJsonText(row, saved, merge(saved, current));
}

const identity = (item: any) => item?.id ?? item?._libraryId ?? item?.name;
/** 一组图片素材：包里有的按上面的规则，本机多出来的留着，与单独成行的素材一样。 */
function keepSet(row: any, local: any): any {
    if (!Array.isArray(row) || !Array.isArray(local)) return keep(row, local);
    const packed = new Set(row.map(identity));
    const added = local.filter(item => identity(item) !== undefined && !packed.has(identity(item)));
    return added.length ? [...added, ...keep(row, local)] : keep(row, local);
}

/** 角色的立绘套装、上传的陪伴形象和导入的模型都是成组的素材，存在角色记录里。 */
function keepCharacter(row: any, local: any): any {
    const { videoAvatar, videoAvatarWardrobe, ...rest } = local, next = { ...keep(row, rest) };
    if (row.dateSkinSets && rest.dateSkinSets) next.dateSkinSets = keepSet(row.dateSkinSets, rest.dateSkinSets);
    if (row.companionAvatar?.imageWardrobe && rest.companionAvatar?.imageWardrobe) {
        next.companionAvatar = { ...next.companionAvatar, imageWardrobe: keepSet(row.companionAvatar.imageWardrobe, rest.companionAvatar.imageWardrobe) };
    }
    // 本机正在用的模型继续用：跨格式换模型会删掉原来那个的文件，换回包里的就没有模型可显示了。
    // 模型按文件编号认，同一个的设置以包里的为准、带上本机的图。
    const current = [videoAvatar, ...videoAvatarWardrobe ?? []].filter(model => model?.assetId);
    if (!current.length) return next;
    const packed = [row.videoAvatar, ...row.videoAvatarWardrobe ?? []].filter(model => model?.assetId);
    const pool = new Map<string, any>(packed.map(model => [model.assetId, model]));
    for (const model of current) pool.set(model.assetId, pool.has(model.assetId) ? keep(pool.get(model.assetId), model) : model);
    next.videoAvatar = pool.get((videoAvatar ?? row.videoAvatar)?.assetId);
    // 其余的收进衣柜。衣柜只列与当前模型同一格式的（companionWardrobe.ts），包里另一种格式的收了也看不到
    const owned = new Set(current.map(model => model.assetId));
    const wardrobe = [...pool.values()].filter(model => model !== next.videoAvatar
        && (owned.has(model.assetId) || !next.videoAvatar || model.format === next.videoAvatar.format));
    // 备份里没有衣柜、也没有要收的模型时不添空名单，文字与备份保持一致
    if (row.videoAvatarWardrobe || wardrobe.length) next.videoAvatarWardrobe = wardrobe;
    return next;
}

/** 包里的一条记录，带上本机同一条记录的图。store 是包里的表名，协同库的带 collab_ 前缀。 */
export function withLocalMedia<T>(store: string, local: any, row: T): T {
    if (!local || !row) return row;
    // 图标算在 App 的指纹里，换过版本的不是同一份图标，留着会让媒体包补不回原来那张、审核状态也核对不上
    if (store === 'custom_apps') return local.code === (row as any).code ? mergeRestoredCustomAppIcon(row as any, local) as T : row;
    if (!keepsLocalMedia(store)) return row;
    // 同一个名字换了另一张图的表情，就是本机的那一份素材；其余的是编号被另一条记录重用
    if (!sameImageOwner(store, local, row)) return MATERIAL_STORES.has(store) && hasMedia(local) ? local : row;
    if (store === 'characters') return keepCharacter(row, local);
    if (store !== 'assets') return keep(row, local);
    const { data } = row as any, merge = isMediaAsset(local) ? keepSet : keep;
    const kept = typeof data === 'string' && typeof local.data === 'string' ? keepJson(data, local.data, merge) : merge(data, local.data);
    return kept === data ? row : { ...row, data: kept };
}

/** 本机的一条记录坏了、确认读不出来：图救不回来，不能让它一直挡住恢复。其余的读取错误可能是暂时的，照常中止，重试时图还在。 */
const skipUnreadable = (store: string) => (error: unknown): boolean => {
    if (!isUnreadableRecordError(error)) return false;
    console.warn(`[backup] 本机记录无法读取，原有图片未能保留：${store}`, error);
    return true;
};

/** 恢复后还在的角色、随这次恢复清掉的角色，和还在的表情分类。 */
interface Survivors { characters?: ReadonlySet<IDBValidKey>; removed: readonly string[]; stickerGroups: ReadonlySet<IDBValidKey> }
const keysOf = (db: IDBDatabase, table: string): Promise<IDBValidKey[]> => !db.objectStoreNames.contains(table) ? Promise.resolve([]) : new Promise((resolve, reject) => {
    const request = db.transaction(table).objectStore(table).getAllKeys();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

/** 相册里都是图片，但媒体包不新建它的记录（只补图），所以不在 MATERIAL_STORES 里。 */
const ALBUM = 'gallery';
/**
 * 包里没有的一条本机记录是不是图片素材，是就留着。什么算素材只看媒体包的判断（MATERIAL_STORES、isMediaAsset），另加相册；
 * 属于已清掉的角色的不留。
 */
function isKeptMaterial(store: string, key: IDBValidKey, row: any, { characters, removed, stickerGroups }: Survivors): boolean {
    if (ownerInKey(key, removed) !== undefined) return false;
    if (store === 'assets') return isMediaAsset(row) || isBackupMedia(row.data);
    if (store === ALBUM) return !removed.includes(row.charId);
    if (store === 'emojis') return !row.categoryId || stickerGroups.has(row.categoryId);
    if (store === 'emoji_categories') return row.isSystem || !characters || !row.allowedCharacterIds?.length || row.allowedCharacterIds.some((id: string) => characters.has(id));
    return MATERIAL_STORES.has(store);
}

/** 一张表的恢复：逐批 write，最后由 finishTextTables 删掉包里没有的。内存里只留写过的主键。 */
export class TextTableRestore {
    readonly written = new Set<IDBValidKey>();
    private readonly keyOf: (row: any) => IDBValidKey;
    constructor(private readonly db: IDBDatabase, readonly store: string, private readonly table: string) {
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
    /** 删掉包里没有的记录，图片素材除外。 */
    removeRest(survivors: Survivors): Promise<void> {
        if (this.store === ATTACHMENTS) return Promise.resolve();
        const readsRow = MATERIAL_STORES.has(this.store) || this.store === ALBUM;
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(this.table, 'readwrite'), store = tx.objectStore(this.table);
            /** 贴图留着的藏品：贴图离开藏品就没有入口。贴图的编号排在藏品前面，走到藏品时已经知道。 */
            const pictured = new Set<IDBValidKey>();
            let failure: unknown;
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(failure ?? tx.error ?? new Error(`清理备份之外的记录时中断：${this.store}`));
            const request = store.openKeyCursor();
            request.onsuccess = () => {
                try {
                    const cursor = request.result;
                    if (!cursor) return;
                    const key = cursor.primaryKey, next = () => cursor.continue();
                    const item = this.store === 'assets' && typeof key === 'string' ? closetPictureOwner(key) : undefined;
                    if (item) pictured.add(item);
                    if (this.written.has(TextTableRestore.id(key)) || pictured.has(key)) return next();
                    // 语音、字体、贴图看编号就知道是媒体，不读内容
                    if (this.store === 'assets' && !mayBeTextAsset(key) && ownerInKey(key, survivors.removed) === undefined) return next();
                    if (!readsRow) { store.delete(key); return next(); }
                    const read = store.get(key); // 要看内容才分得清，一次只读一条
                    read.onsuccess = () => {
                        try {
                            if (!isKeptMaterial(this.store, key, read.result, survivors)) store.delete(key);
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

/**
 * 所有表写完后删掉包里没有的。角色表排最后：中途失败再来一次时，还认得出哪些素材属于要清掉的角色；
 * 表情分类排最前，后面据此认出无主的表情。
 */
export async function finishTextTables(tables: readonly TextTableRestore[], db: IDBDatabase): Promise<void> {
    const characters = tables.find(({ store }) => store === 'characters')?.written;
    const removed = characters ? (await keysOf(db, 'characters')).filter((id): id is string => typeof id === 'string' && !characters.has(id)) : [];
    const order = ({ store }: TextTableRestore) => store === 'emoji_categories' ? 0 : store === 'characters' ? 2 : 1;
    let stickerGroups: ReadonlySet<IDBValidKey> = new Set();
    for (const table of [...tables].sort((a, b) => order(a) - order(b))) {
        if (table.store === 'emojis') stickerGroups = new Set(await keysOf(db, 'emoji_categories'));
        await table.removeRest({ characters, removed, stickerGroups });
    }
}

type Settings = Record<string, string>;
/** 主题里的图片贴纸也是素材，本机多出来的留着：图在 deco_ 那一行里，主题里没有它就没有入口。 */
function themeWithLocalMedia(row: any, local: any): any {
    const next = keep(row, local), stickers = local?.desktopDecorations?.filter?.((item: any) => item?.type === 'image');
    return stickers?.length ? { ...next, desktopDecorations: keepSet(row?.desktopDecorations ?? [], stickers) } : next;
}
/** 包里的设置带上本机同一项里的图。本地作品的封面按歌曲编号和录音核对，沿用媒体包补封面的规则。 */
export function settingsWithLocalMedia(entries: Settings, storage: Pick<Storage, 'getItem'>): Settings {
    return withLocalCovers(Object.fromEntries(Object.entries(entries).map(([key, value]) => {
        const local = storage.getItem(key);
        return [key, local !== null && isImagePatchLocalKey(key) ? keepJson(value, local, key === 'os_theme' ? themeWithLocalMedia : keep) : value];
    })), storage);
}
/** 包里没有、恢复文字包时也留在本机的设置：整项就是一张图。 */
export const settingStaysOnTextRestore = (value: string | null): boolean => isBackupMedia(value);

/** 旧的单用户文字包：不在表里、按字段存的外观和设置，写库前填好本机同一处的图。local 与 data 同形，值也可以是 JSON 文本。 */
export async function fillSingleBackupMedia(data: Record<string, any>, local: Record<string, unknown>): Promise<void> {
    for (const [field, value] of Object.entries(local)) {
        const saved = await readBackupField(data[field]);
        if (saved) data[field] = (field === 'theme' ? themeWithLocalMedia : keepSet)(saved, typeof value === 'string' ? parseJsonText(value) : value);
    }
}
