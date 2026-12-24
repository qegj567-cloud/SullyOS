/**
 * 仅媒体备份的图片补丁（docs/backup-pipeline.md「媒体包按值带图」）。
 *
 * 文字包把图片置空，媒体包按同一条规则（isBackupImage）把这些图片连同所在位置收成补丁，恢复时填回本机同一条记录里空着的位置。
 * 只看值，不看表名和字段名：新增图片字段、数据表或本地设置不用在这里登记。
 */
import { isBackupImage } from './backupExport';
import { patchRowsInPlace } from './backupMessageRows';
import { isChatDraft, MUSIC_DOCUMENT_KEYS } from './localDocumentBackup';

/** 不收补丁的表，每条写明理由。协同工作库的表带 collab_ 前缀。 */
export const IMAGE_PATCH_EXEMPT: Readonly<Record<string, string>> = {
    blob_assets: '图片二进制本身，按引用走共享素材',
    api_call_log: '本机调用记录，不进任何备份',
    memory_nodes: '记录只有文字和数值，没有图片字段；可达上百万行，扫描代价高',
    memory_links: '记录只有编号和权重，没有图片字段；可达上百万行，扫描代价高',
    memory_vectors: '记录只有编号和向量，没有图片字段；体积最大的一张表',
    collab_assets: '附件整行随媒体包走，没有需要填补的位置',
    custom_apps: '只有图标会被置空，由已有的图标字段带走；恢复时要重新核对审核状态，不能直接填回',
    custom_app_data: '第三方 App 写的任意文本，各种备份都原样带走，不收集引用',
    custom_app_writes: '同上，内容原文由第三方 App 给出',
};
export const isImagePatchStore = (store: string) => !Object.hasOwn(IMAGE_PATCH_EXEMPT, store);

/**
 * 编号可能被另一条记录重用的表，恢复时还要核对这些字段：自增编号的表必须登记（backupMediaComplete.test.ts 核对）；
 * 相册沿用已有的补图核对条件。
 */
export const IMAGE_PATCH_IDENTITY: Readonly<Record<string, readonly string[]>> = {
    messages: ['charId', 'groupId', 'role', 'type', 'timestamp'],
    gallery: ['charId', 'timestamp', 'sourceMessageId'],
};

export interface ImagePatch {
    store: string;
    key: IDBValidKey;
    /** 与原记录同形的树，只留通往图片的那些路径。 */
    images: unknown;
    identity?: Record<string, unknown>;
}

const JSON_TEXT = /^\s*[\[{]/;
const hasOwn = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const itemId = (item: any): string | number | undefined =>
    item && typeof item === 'object' && (typeof item.id === 'string' || typeof item.id === 'number') ? item.id : undefined;

/**
 * 取出 value 里会被文字包置空的图片，保留路径：对象只留通往图片的键；数组保持原下标，空位为 null，元素有 id 的一并带上；
 * 字符串里嵌的 JSON 拆开继续找。没有图片时返回 undefined。
 * onText 收到其余含有 blobref: 的字符串（令牌夹在正文、样式或 JSON 里，文字包原样保留），调用方据此把对应的二进制也带上。
 */
export function pickImages(value: unknown, onText?: (text: string) => void): unknown {
    if (typeof value === 'string') {
        if (isBackupImage(value)) return value;
        const refs = value.includes('blobref:');
        if (refs) onText?.(value);
        if ((!refs && !value.includes('data:')) || !JSON_TEXT.test(value)) return undefined;
        let parsed: unknown;
        try { parsed = JSON.parse(value); } catch { return undefined; } // 只是以括号开头的普通文字
        return pickImages(parsed);
    }
    if (!value || typeof value !== 'object') return undefined;
    if (Array.isArray(value)) {
        let found = false;
        const items = value.map(item => {
            const images = pickImages(item, onText);
            if (images === undefined) return null;
            found = true;
            const id = itemId(item);
            return id !== undefined && images && typeof images === 'object' && !Array.isArray(images) ? { id, ...images } : images;
        });
        return found ? items : undefined;
    }
    const entries: [string, unknown][] = [];
    for (const [key, item] of Object.entries(value)) {
        const images = pickImages(item, onText);
        if (images !== undefined) entries.push([key, images]);
    }
    if (!entries.length) return undefined;
    // 造型作品（带 project 的对象）按保存时间分版本，图片只能补回同一版，恢复时据此核对。
    if ('project' in value && 'updatedAt' in value) entries.push(['updatedAt', value.updatedAt]);
    return Object.fromEntries(entries);
}

/** 数组元素两边都有 id 时按 id 找，否则按下标。同一个 id 出现多次时只认下标也对得上的那个。 */
function matchingIndex(local: unknown[], images: unknown[], index: number): number {
    const id = itemId(images[index]);
    if (id === undefined || !local.some(item => itemId(item) !== undefined)) return index;
    const same = (items: unknown[]) => items.flatMap((item, at) => itemId(item) === id ? [at] : []);
    const matches = same(local);
    return matches.length === 1 && same(images).length === 1 ? matches[0] : matches.includes(index) ? index : -1;
}

/** 把 images 填进 local 里现在为空串的同一位置。不新增键和元素，不动已有内容；没有变化时返回 local 本身。 */
export function fillImages<T>(local: T, images: unknown): T {
    const fill = (current: any, saved: any): any => {
        if (typeof saved === 'string') return current === '' && isBackupImage(saved) ? saved : current;
        if (!saved || typeof saved !== 'object' || !current) return current;
        if (typeof current === 'string') {
            if (!JSON_TEXT.test(current)) return current;
            let parsed: unknown;
            try { parsed = JSON.parse(current); } catch { return current; } // 本机这一处已不是 JSON，没有可填的位置
            const next = fill(parsed, saved);
            return next === parsed ? current : JSON.stringify(next);
        }
        if (typeof current !== 'object' || Array.isArray(current) !== Array.isArray(saved)) return current;
        let next = current;
        const put = (key: string | number, item: unknown) => {
            if (item === current[key]) return;
            if (next === current) next = Array.isArray(current) ? [...current] : { ...current };
            next[key] = item;
        };
        if (Array.isArray(saved)) {
            saved.forEach((item, index) => {
                if (item === null) return;
                const at = matchingIndex(current, saved, index);
                if (at >= 0 && at < current.length) put(at, fill(current[at], item));
            });
        } else {
            if (hasOwn(saved, 'updatedAt') && saved.updatedAt !== current.updatedAt) return current;
            for (const key of Object.keys(saved)) if (hasOwn(current, key)) put(key, fill(current[key], saved[key]));
        }
        return next;
    };
    return fill(local, images);
}

/** 一行的补丁。row 是文字包会带走、还没置空图片的那一份；没有图片时返回 undefined。 */
export function imagePatch(store: string, keyPath: string | string[] | null, row: any, onText?: (text: string) => void): ImagePatch | undefined {
    if (!isImagePatchStore(store) || !keyPath) return undefined;
    const images = pickImages(row, onText);
    if (images === undefined) return undefined;
    const fields = IMAGE_PATCH_IDENTITY[store];
    return {
        store,
        key: Array.isArray(keyPath) ? keyPath.map(field => row[field]) : row[keyPath],
        images,
        ...(fields && { identity: Object.fromEntries(fields.filter(field => row[field] !== undefined).map(field => [field, row[field]])) }),
    };
}

/** 填回一张表。读和写在同一个事务里，本机没有的记录跳过。 */
export function applyImagePatches(db: IDBDatabase, table: string, patches: readonly ImagePatch[]): Promise<void> {
    if (!patches.length || !db.objectStoreNames.contains(table)) return Promise.resolve();
    return patchRowsInPlace(db, table, patches, patch => patch.key, (current: any, patch) => {
        if (!current || IMAGE_PATCH_IDENTITY[patch.store]?.some(field => current[field] !== patch.identity?.[field])) return undefined;
        const next = fillImages(current, patch.images);
        return next === current ? undefined : next;
    });
}

/** 聊天草稿原样进出，不置空；本地作品的封面按歌曲编号和录音核对，见 localDocumentBackup.ts 的 musicCoverPatches。 */
const isImagePatchLocalKey = (key: string) => !isChatDraft(key) && !MUSIC_DOCUMENT_KEYS.includes(key);

/** 本地设置（键 → 值）的补丁。调用方先滤掉不进备份的键。 */
export function localImagePatches(entries: Record<string, string>, onText?: (text: string) => void): Record<string, unknown> | undefined {
    const picked = Object.entries(entries).flatMap(([key, value]) => {
        const images = isImagePatchLocalKey(key) ? pickImages(value, onText) : undefined;
        return images === undefined ? [] : [[key, images]];
    });
    return picked.length ? Object.fromEntries(picked) : undefined;
}

export function applyLocalImagePatches(storage: Pick<Storage, 'getItem' | 'setItem'>, patches: unknown, accepts: (key: string) => boolean): void {
    if (!patches || typeof patches !== 'object') return;
    for (const [key, images] of Object.entries(patches)) {
        if (!isImagePatchLocalKey(key) || !accepts(key)) continue;
        const current = storage.getItem(key);
        if (current === null) continue;
        const next = fillImages(current, images);
        if (next !== current) storage.setItem(key, next);
    }
}
