/**
 * 仅媒体备份的图片补丁（docs/backup-pipeline.md「媒体包按值带图」）。
 *
 * 文字包把图片置空，媒体包按同一条规则（isBackupImage）把这些图片连同所在位置收成补丁，恢复时填回本机同一条记录里空着的位置。
 * 只看值，不看表名和字段名：新增图片字段、数据表或本地设置不用在这里登记。
 */
import { isBackupImage, isBackupMedia, isEmptiedMedia, parseJsonText, spliceJsonText } from './backupExport';
import { patchRowsInPlace } from './backupMessageRows';
import { isChatDraft, MUSIC_DOCUMENT_KEYS } from './localDocumentBackup';

/** 不收补丁的表，每条写明理由。协同工作库的表带 collab_ 前缀。 */
export const IMAGE_PATCH_EXEMPT: Readonly<Record<string, string>> = {
    blob_assets: '图片二进制本身，按引用走共享素材',
    api_call_log: '本机调用记录，不进任何备份',
    memory_nodes: '记录只有文字和数值，没有图片字段；可达上百万行，扫描代价高',
    memory_links: '记录只有编号和权重，没有图片字段；可达上百万行，扫描代价高',
    memory_vectors: '记录只有编号和向量，没有图片字段；体积最大的一张表',
    collab_assets: '文字包不带附件，整行随媒体包走',
    custom_apps: '只有图标会被置空，由已有的图标字段带走；恢复时要重新核对审核状态，不能直接填回',
    custom_app_data: '第三方 App 写的任意文本，各种备份都原样带走，不收集引用',
    custom_app_writes: '同上，内容原文由第三方 App 给出',
};
export const isImagePatchStore = (store: string) => !Object.hasOwn(IMAGE_PATCH_EXEMPT, store);

/**
 * 编号可能被另一条记录重用的表，恢复时还要核对这些字段：自增编号的表必须登记（backupMediaComplete.test.ts 核对）；
 * 相册和表情沿用已有的补图核对条件。
 */
export const IMAGE_PATCH_IDENTITY: Readonly<Record<string, readonly string[]>> = {
    messages: ['charId', 'groupId', 'role', 'type', 'timestamp'],
    gallery: ['charId', 'timestamp', 'sourceMessageId'],
    emojis: ['contentHash'],
};

export interface ImagePatch {
    store: string;
    key: IDBValidKey;
    /** 与原记录同形的树，只留通往图片的那些路径。 */
    images: unknown;
    identity?: Record<string, unknown>;
}

/** 补丁落到本机的情况。只有表名和数量，不带内容。 */
export interface PatchReport {
    /** 表名 → 没填上的处数：记录不在、编号已被另一条记录重用、数组元素对不上。 */
    skipped: Record<string, number>;
    /** 包里有图、本机没有对应编号的角色。 */
    missingCharacters: Set<string>;
}
export const createPatchReport = (): PatchReport => ({ skipped: {}, missingCharacters: new Set() });
const noteSkipped = (report: PatchReport, store: string, count: number) => {
    if (count) report.skipped[store] = (report.skipped[store] ?? 0) + count;
};
export function logPatchReport({ skipped }: PatchReport): void {
    const stores = Object.entries(skipped);
    if (stores.length) console.warn(`[backup] 媒体备份有图片在本机没有对应的位置，未恢复：${stores.map(([store, count]) => `${store} ${count} 处`).join('、')}`);
}

const hasOwn = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
/** 存着图片的字段会被文字包清空，不管叫什么名字都不能当身份。 */
const itemId = (item: any, key = 'id'): string | number | undefined => {
    const id = item && typeof item === 'object' ? item[key] : undefined;
    return typeof id === 'string' && id !== '' && !isBackupImage(id) || typeof id === 'number' ? id : undefined;
};
/** 数组元素的身份字段不叫 id 时，补丁在这一项里记下它的名字。 */
const ID_FIELD = '#id';
/** 像身份的字段名：id 结尾的（_libraryId、assetId、uid），以及 hash、key、code。 */
const isIdentityName = (key: string) => /(?:^|_)(?:u?id|uuid)$|Id$|^(?:hash|key|code)$/.test(key);
/** 一组元素用哪个字段认：优先 id，其次每个元素都有、且互不相同的身份字段。按值认，新的字段名不用登记。 */
function identityField(items: readonly unknown[]): string | undefined {
    if (items.some(item => itemId(item) !== undefined)) return 'id';
    const [first] = items;
    if (!first || typeof first !== 'object') return undefined;
    return Object.keys(first).find(key => isIdentityName(key) && items.every(item => itemId(item, key) !== undefined)
        && new Set(items.map(item => itemId(item, key))).size === items.length);
}

/** 不靠 id 认的数组元素在补丁里带这两项：元素里图片以外的文字的摘要，和算进摘要的字段名，用来确认是不是同一个元素。 */
const TEXT_DIGEST = '#', DIGEST_KEYS = '#k';
/** 只看文字，不看数字和开关；空串和图片都不算文字。 */
function textDigest(value: unknown): string | undefined {
    let hash = 0x811c9dc5, found = false;
    const visit = (current: unknown, path: string) => {
        if (typeof current === 'string') {
            if (!current || isBackupImage(current)) return;
            const parsed = parseJsonText(current);
            if (parsed !== undefined) return visit(parsed, path);
            found = true;
            const text = path + '\n' + current + '\n';
            for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
        } else if (Array.isArray(current)) current.forEach((item, index) => visit(item, `${path}/${index}`));
        else if (current && typeof current === 'object') for (const key of Object.keys(current).sort()) visit((current as any)[key], `${path}/${key}`);
    };
    visit(value, '');
    return found ? (hash >>> 0).toString(36) : undefined;
}

/** 只算导出时就有的字段：恢复和应用读出旧记录时会补编号、补默认值，不能因此当成换了元素。 */
const onlyKeys = (item: unknown, keys: unknown) => item && typeof item === 'object' && Array.isArray(keys)
    ? Object.fromEntries(keys.filter(key => hasOwn(item, key)).map(key => [key, (item as any)[key]])) : item;

/**
 * 取出 value 里会被文字包置空的图片和二进制，保留路径：对象只留通往图片的键；数组保持原长度，没有图的位置为 null，
 * 元素有 id 或别的身份字段的带上它，没有的带上文字摘要；字符串里嵌的 JSON 拆开继续找。没有图片时返回 undefined。
 * blobs 为 false 时不收二进制，旧的单用户格式的补丁是纯 JSON，带不走。
 * onText 收到其余含有 blobref: 的字符串（令牌夹在正文、样式或 JSON 里，文字包原样保留），调用方据此把对应的二进制也带上。
 */
export function pickImages(value: unknown, onText?: (text: string) => void, blobs = true): unknown {
    if (isBackupMedia(value)) return blobs || typeof value === 'string' ? value : undefined;
    if (typeof value === 'string') {
        const refs = value.includes('blobref:');
        if (refs) onText?.(value);
        return refs || value.includes('data:') ? pickImages(parseJsonText(value)) : undefined;
    }
    if (!value || typeof value !== 'object') return undefined;
    if (Array.isArray(value)) {
        let found = false;
        const field = identityField(value);
        const items = value.map(item => {
            const images = pickImages(item, onText, blobs);
            if (images === undefined) return null;
            found = true;
            if (!images || isBackupMedia(images) || typeof images !== 'object' || Array.isArray(images) || !item || typeof item !== 'object') return images;
            const id = field && itemId(item, field);
            if (id !== undefined && field === 'id') return { id, ...images };
            // 摘要不含身份字段：它是在本机没有这个字段时用来核对的
            const keys = Object.keys(item).filter(key => key !== field && textDigest((item as any)[key]) !== undefined);
            return { ...(id !== undefined && { [ID_FIELD]: field, [field!]: id }), ...(keys.length && { [TEXT_DIGEST]: textDigest(onlyKeys(item, keys)), [DIGEST_KEYS]: keys }), ...images };
        });
        return found ? items : undefined;
    }
    const entries: [string, unknown][] = [];
    for (const [key, item] of Object.entries(value)) {
        const images = pickImages(item, onText, blobs);
        if (images !== undefined) entries.push([key, images]);
    }
    if (!entries.length) return undefined;
    // 造型作品（带 project 的对象）按保存时间分版本，图片只能补回同一版，恢复时据此核对。
    if ('project' in value && 'updatedAt' in value) entries.push(['updatedAt', value.updatedAt]);
    return Object.fromEntries(entries);
}

/**
 * 补丁数组里第 index 个元素对应本机数组的哪一个，对不上返回 -1。
 * 两边元素都有 id（或补丁记下的身份字段）时按它找，同一个 id 出现多次时只认下标也对得上的那个；
 * 没有时用文字摘要认：同一下标的摘要相同就是它，挪动过的找唯一一个摘要相同的。既没有身份又没有文字的只能按下标，两边长度要相同。
 */
function matchingIndex(local: unknown[], images: unknown[], index: number): number {
    const field = (images[index] as any)?.[ID_FIELD] ?? 'id', id = itemId(images[index], field);
    if (id !== undefined && local.some(item => itemId(item, field) !== undefined)) {
        const same = (items: unknown[]) => items.flatMap((item, at) => itemId(item, field) === id ? [at] : []);
        const matches = same(local);
        return matches.length === 1 && same(images).length === 1 ? matches[0] : matches.includes(index) ? index : -1;
    }
    const saved = images[index] as any, digest = saved?.[TEXT_DIGEST];
    // 记过身份、本机却没有这个字段，又没有文字可核对：说不准是哪个，不填
    if (digest === undefined) return local.length === images.length && saved?.[ID_FIELD] === undefined ? index : -1;
    const matches = (item: unknown) => textDigest(onlyKeys(item, saved[DIGEST_KEYS])) === digest;
    if (local.length === images.length && matches(local[index])) return index;
    const found = local.flatMap((item, at) => matches(item) ? [at] : []);
    return found.length === 1 && images.filter((item: any) => item?.[TEXT_DIGEST] === digest).length === 1 ? found[0] : -1;
}

/** 旧的单用户文字包删掉通话截图、改记「已过期」，没有空串可填；补回截图时把标记一起去掉。 */
const isExpiredSnapshot = (current: any, key: string) => key === 'cameraSnapshotRef' && !current[key] && current.cameraSnapshotExpired === true;

/**
 * 把 images 填进 local 里文字包留下的空位（isEmptiedMedia）。不新增键和元素，不动已有内容；没有变化时返回 local 本身。
 * onSkip 在图片找不到对应位置时调用；那里已经有别的图不算。
 * addMissing：直接存着图的字段这边没有时也补上，纯图片的数组整组保留。只给恢复文字备份时留住本机的图用（backupTextRestore.ts）；
 * 字符串里嵌的 JSON 可能是用户写的正文，里面仍然只填空位。
 */
export function fillImages<T>(local: T, images: unknown, onSkip?: () => void, addMissing = false): T {
    const fill = (current: any, saved: any, add: boolean): any => {
        if (typeof saved === 'string' || saved instanceof Blob) return isBackupMedia(saved) && isEmptiedMedia(current, saved) ? saved : current;
        if (!saved || typeof saved !== 'object') return current;
        if (typeof current === 'string') {
            const parsed = parseJsonText(current);
            if (parsed === undefined) { onSkip?.(); return current; }
            return spliceJsonText(current, parsed, fill(parsed, saved, false));
        }
        if (!current || typeof current !== 'object' || Array.isArray(current) !== Array.isArray(saved)) { onSkip?.(); return current; }
        let next = current;
        const change = () => { if (next === current) next = Array.isArray(current) ? [...current] : { ...current }; return next; };
        if (Array.isArray(saved)) {
            if (add && saved.every(isBackupMedia) && current.every((item: unknown) => item === '' || item === null)) return saved;
            saved.forEach((item, index) => {
                if (item === null) return;
                const at = matchingIndex(current, saved, index);
                if (at < 0) { onSkip?.(); return; }
                const filled = fill(current[at], item, add);
                if (filled !== current[at]) change()[at] = filled;
            });
        } else {
            if (hasOwn(saved, 'updatedAt') && saved.updatedAt !== current.updatedAt) { onSkip?.(); return current; }
            for (const key of Object.keys(saved)) {
                if (key === 'id' && !isBackupMedia(saved.id) || key === 'updatedAt' || key === TEXT_DIGEST || key === DIGEST_KEYS || key === ID_FIELD || key === saved[ID_FIELD]) continue;
                if (isExpiredSnapshot(current, key) && typeof saved[key] === 'string') {
                    delete change().cameraSnapshotExpired;
                    next[key] = saved[key];
                } else if (hasOwn(current, key)) {
                    const filled = fill(current[key], saved[key], add);
                    if (filled !== current[key]) change()[key] = filled;
                } else if (add && isBackupMedia(saved[key])) change()[key] = saved[key];
                else onSkip?.();
            }
        }
        return next;
    };
    return fill(local, images, addMissing);
}

/** 文字包不带、由媒体包整行带走的一行：本机没有就补上，有就只填空位。不用动时返回 undefined。 */
export function addOrFill<T>(current: T | undefined, saved: T): T | undefined {
    if (current === undefined) return saved;
    const next = fillImages(current, pickImages(saved));
    return next === current ? undefined : next;
}

/** 编号会被重用的表：两边是不是同一条记录。 */
export const sameImageOwner = (store: string, current: any, identity: any): boolean =>
    !IMAGE_PATCH_IDENTITY[store]?.some(field => current[field] !== identity?.[field]);

/** 一行的补丁。row 是文字包会带走、还没置空图片的那一份；没有图片时返回 undefined。 */
export function imagePatch(store: string, keyPath: string | string[] | null, row: any, onText?: (text: string) => void, blobs = true): ImagePatch | undefined {
    if (!isImagePatchStore(store) || !keyPath) return undefined;
    const images = pickImages(row, onText, blobs);
    if (images === undefined) return undefined;
    const fields = IMAGE_PATCH_IDENTITY[store];
    return {
        store,
        key: Array.isArray(keyPath) ? keyPath.map(field => row[field]) : row[keyPath],
        images,
        ...(fields && { identity: Object.fromEntries(fields.filter(field => row[field] !== undefined).map(field => [field, row[field]])) }),
    };
}

/**
 * 填回一张表。读和写在同一个事务里，本机没有的记录跳过，数量记进 report。
 * emptyRow 只给 assets 用：主题的图存在单独的行里，主题记着「这里没有图」而那一行又不在时，给出一条空行来填（themeMediaSlots.ts）。
 */
export async function applyImagePatches(db: IDBDatabase, table: string, patches: readonly ImagePatch[], report: PatchReport,
    emptyRow?: (key: IDBValidKey) => unknown): Promise<void> {
    if (!patches.length) return;
    const { store } = patches[0];
    // 更新的版本才有的表，或这一版改由别的途径恢复的表。
    if (!isImagePatchStore(store) || !db.objectStoreNames.contains(table)) return noteSkipped(report, store, patches.length);
    let skipped = 0;
    await patchRowsInPlace(db, table, patches, patch => patch.key, (existing: any, patch) => {
        const current = existing ?? emptyRow?.(patch.key);
        if (!current && store === 'characters') report.missingCharacters.add(String(patch.key));
        if (!current || !sameImageOwner(store, current, patch.identity)) { skipped++; return undefined; }
        const next = fillImages(current, patch.images, () => { skipped++; });
        return next === current ? undefined : next;
    });
    noteSkipped(report, store, skipped);
}

/** 聊天草稿原样进出，不置空；本地作品的封面按歌曲编号和录音核对，见 localDocumentBackup.ts 的 musicCoverPatches。 */
export const isImagePatchLocalKey = (key: string) => !isChatDraft(key) && !MUSIC_DOCUMENT_KEYS.includes(key);

/** 本地设置（键 → 值）的补丁。调用方先滤掉不进备份的键。 */
export function localImagePatches(entries: Record<string, string>, onText?: (text: string) => void): Record<string, unknown> | undefined {
    const picked = Object.entries(entries).flatMap(([key, value]) => {
        const images = isImagePatchLocalKey(key) ? pickImages(value, onText) : undefined;
        return images === undefined ? [] : [[key, images]];
    });
    return picked.length ? Object.fromEntries(picked) : undefined;
}

export function applyLocalImagePatches(storage: Pick<Storage, 'getItem' | 'setItem'>, patches: unknown, accepts: (key: string) => boolean, report: PatchReport): void {
    if (!patches || typeof patches !== 'object') return;
    let skipped = 0;
    for (const [key, images] of Object.entries(patches)) {
        if (!isImagePatchLocalKey(key) || !accepts(key)) continue;
        const current = storage.getItem(key);
        if (current === null) { skipped++; continue; }
        const next = fillImages(current, images, () => { skipped++; });
        if (next !== current) storage.setItem(key, next);
    }
    noteSkipped(report, '本地设置', skipped);
}
