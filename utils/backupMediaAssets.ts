/**
 * assets 表什么都放。媒体包按行带：自己带着图片或二进制的行默认都算素材，本机没有就整行补上，已有的只填空位，
 * 新加的键不用登记。正文、进度和缓存留在文字包里（docs/backup-pipeline.md「媒体包按值带图」）。
 */
import { closetPictureOwner, isActivityTextAsset } from './activityBackup';
import { addOrFill, isImagePatchStore, pickImages, type PatchReport } from './backupImagePatch';
import { patchRowsInPlace } from './backupMessageRows';
import { FONT_LIBRARY_INDEX_ID, isFontLibraryAsset } from './fontLibrary';
import { HELP_HISTORY_KEY, restoreHelpMedia } from './sullyHelpBackup';
import { VOICE_FAVORITES_INDEX_ASSET_ID } from './voiceFavorites';
import { mayIncludeVoiceAsset } from './voiceMessageBackup';
import { categoryOfAssetKey, type StorageCategoryKey } from './storageStats';
import { isUnsetWallpaper } from './wallpaperCompat';

/** 界面设置里的图片和列表：单用户格式把它们放进主题、图标、外观预设等字段，不放进 assets 清单。 */
export const isSettingsAsset = (id: string): boolean => id === 'wallpaper' || id === 'lock_wallpaper' || id === 'launcherWidgetImage' || id === 'custom_font_data'
    || id === 'spark_social_profile' || id === 'spark_user_bg' || id === 'room_custom_assets_list'
    || /^(?:widget_|deco_|icon_|appearance_preset_)/.test(id);

const hasBlob = (value: unknown): boolean => value instanceof Blob
    || !!value && typeof value === 'object' && !ArrayBuffer.isView(value) && Object.values(value).some(hasBlob);
/** 只看编号就能排除的：本机镜像、语音、字体、衣柜贴图。游标读坏时也用它决定要不要单独取值。 */
export const mayBeTextAsset = (id: unknown): id is string => typeof id === 'string' && id !== 'ls_mirror_v1' && id !== 'user_spaces_catalog_v1'
    && mayIncludeVoiceAsset(id, false) && !isFontLibraryAsset(id) && !closetPictureOwner(id);
/** 文字包带走的行。直接存着二进制的（生成的歌曲、录音）置空后没有意义，不进文字包。 */
export const isTextAsset = (row: any): boolean => mayBeTextAsset(row?.id) && !hasBlob(row);

/** 装着正文的类别，按存储用量的分类登记判断（docs/storage-usage.md）。 */
const BODY_CATEGORIES: ReadonlySet<StorageCategoryKey> = new Set<StorageCategoryKey>(['chat', 'favorites', 'friendFeed', 'help']);
/** 行里可能没有图、本身却是美化作品的：外观预设、装扮和白框收藏、作品来源、各角色选用的部件、像素形象的搭配、像素小屋的主题。 */
const BEAUTY_WORK = /^(?:appearance_preset_|chat_decoration_presets_v1$|chrome_css_presets$|beauty_source_|decoration_origin_|decoration_slots_|pixel_char_|pixel_home_theme_)/;
/** 媒体包带走的行，也是本机没有时可以由媒体包补上的行。文字包不带的行（字体、语音、歌曲）只有这里带。 */
export const isMediaAsset = (row: any): boolean => {
    const id = row?.id;
    if (typeof id !== 'string' || id === 'ls_mirror_v1' || id === 'user_spaces_catalog_v1') return false;
    if (!isTextAsset(row) || BEAUTY_WORK.test(id)) return true;
    return !isActivityTextAsset(id) && !BODY_CATEGORIES.has(categoryOfAssetKey(id)) && pickImages(row) !== undefined;
};

/**
 * 整张表都是美化或素材的表：协同附件、表情和它们的分类、气泡主题、手账贴纸、捏人部件、像素家具和像素小屋的布置。只导入媒体包时，
 * 本机没有的行整行补上；assets 表混着各种内容，再逐行用 isMediaAsset 判断。其余的表是正文，媒体包只填图、不新建。
 * 新加的表归哪一类，由 backupMediaComplete.test.ts 逼着做出选择。
 */
export const MATERIAL_STORES: ReadonlySet<string> = new Set(['assets', 'collab_assets', 'emojis', 'emoji_categories', 'themes', 'journal_stickers', 'cc_custom_parts', 'pixel_home_assets', 'pixel_home_layouts']);

/** 包里有、本机没有的角色。 */
export const absentCharacters = (db: IDBDatabase, ids: readonly string[]): Promise<string[]> => new Promise((resolve, reject) => {
    const request = db.transaction('characters').objectStore('characters').getAllKeys();
    request.onsuccess = () => { const local = new Set(request.result); resolve(ids.filter(id => !local.has(id))); };
    request.onerror = () => reject(request.error);
});
/** 主键里带着哪个不在本机的角色的编号，如 pixel_char_<角色编号>、[角色编号, 房间]。带着就不新建，记进 report。 */
const isOrphan = (key: IDBValidKey, { absent = [], report }: MaterialOptions): boolean => {
    const owner = (Array.isArray(key) ? key : [key]).flatMap(part => absent.filter(character => {
        const id = String(part), at = id.lastIndexOf(character);
        return at >= 0 && !/[A-Za-z0-9]/.test(id[at - 1] ?? '') && !/[\w-]/.test(id[at + character.length] ?? '');
    }))[0];
    if (owner !== undefined) report?.missingCharacters.add(owner);
    return owner !== undefined;
};

/** 素材的名单：每项指向一份单独存的文件，名单不合并，补回来的文件就没有入口。本机的在前，同编号以本机为准。 */
function mergeIndex(id: string, current: any, saved: any): any | undefined {
    const merge = (local: any[], extra: any[]) => {
        const known = new Set(local.map(item => item?.id));
        const added = extra.filter(item => item?.id && !known.has(item.id));
        return added.length ? [...local, ...added] : undefined;
    };
    if (id === FONT_LIBRARY_INDEX_ID) {
        try {
            const items = merge(JSON.parse(current.data), JSON.parse(saved.data));
            return items && { ...current, data: JSON.stringify(items) };
        } catch (error) { console.warn('[backup] 字体名单无法合并，保留本机的', error); return undefined; }
    }
    if (!Array.isArray(current.data?.items) || !Array.isArray(saved.data?.items)) return undefined;
    const items = merge(current.data.items, saved.data.items);
    return items && { ...current, data: { ...current.data, items } };
}

/** absent：包里有、本机没有的角色，它们的素材不新建，记进 report。stickers：恢复开始前本机已有的表情图。 */
export interface MaterialOptions { theme?: unknown; absent?: readonly string[]; stickers?: ReadonlySet<string>; report?: PatchReport }

const stickerPictures = (row: any): string[] => [row?.contentHash, row?.url].filter((value): value is string => typeof value === 'string' && value !== '');
/** 本机已有的表情图。表情以名字为主键，改过名字的要按图认，免得按原名再多出一份；包里自己同图不同名的不受影响，所以只在开始时取一次。 */
export const localStickers = (db: IDBDatabase): Promise<Set<string>> => new Promise((resolve, reject) => {
    const request = db.transaction('emojis').objectStore('emojis').getAll();
    request.onsuccess = () => resolve(new Set(request.result.flatMap(stickerPictures)));
    request.onerror = () => reject(request.error);
});

/** 媒体包里的一行 assets 该怎么落到本机，不用动时返回 undefined。hasOwner：衣柜贴图所属的藏品还在不在。 */
export function restoreMediaAsset(current: any, saved: any, hasOwner: boolean, options: MaterialOptions = {}): any | undefined {
    if (saved?.id === HELP_HISTORY_KEY) return current && { id: saved.id, data: restoreHelpMedia(current.data, saved.data) };
    if (typeof saved?.id !== 'string' || isActivityTextAsset(saved.id)) return undefined; // 活动文字记录的图走补丁
    if (!current) {
        if (!isMediaAsset(saved) || closetPictureOwner(saved.id) && !hasOwner) return undefined;
        // 主题已经用着别的图时，单独存的那一行不能补，补了会盖过它
        if (isThemeSlot(saved.id) && !emptyThemeAsset(options.theme ?? {})(saved.id)) return undefined;
        return isOrphan(saved.id, options) ? undefined : saved;
    }
    if (saved.id === FONT_LIBRARY_INDEX_ID || saved.id === VOICE_FAVORITES_INDEX_ASSET_ID) return mergeIndex(saved.id, current, saved);
    return addOrFill(current, saved);
}

/** 恢复 MATERIAL_STORES 里的一批行：本机没有的整行补上，已有的只填空位（收图片补丁的表由补丁去填，那边会核对身份）。table 是库里的表名，不带 collab_ 前缀。 */
export function restoreMaterials(db: IDBDatabase, store: string, table: string, rows: readonly any[], options: MaterialOptions = {}): Promise<void> {
    if (store === 'assets') return restoreAssetRows(db, rows, options);
    const { keyPath } = db.transaction(table).objectStore(table);
    const keyOf = (row: any): IDBValidKey => Array.isArray(keyPath) ? keyPath.map(field => row[field]) : row[String(keyPath)];
    return patchRowsInPlace<any, any>(db, table, rows, keyOf, (current, saved) => current === undefined
        ? isOrphan(keyOf(saved), options) || store === 'emojis' && stickerPictures(saved).some(picture => options.stickers?.has(picture)) ? undefined : saved
        : isImagePatchStore(store) ? undefined : addOrFill(current, saved));
}

function restoreAssetRows(db: IDBDatabase, rows: readonly any[], options: MaterialOptions): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('assets', 'readwrite'), store = tx.objectStore('assets');
        let failure: unknown;
        for (const saved of rows) {
            const owner = typeof saved?.id === 'string' ? closetPictureOwner(saved.id) : undefined;
            const read = store.get(saved.id), owned = store.getKey(owner ?? saved.id);
            owned.onsuccess = () => {
                try {
                    const next = restoreMediaAsset(read.result, saved, !owner || owned.result !== undefined, options);
                    if (next) store.put(next);
                } catch (error) { failure = error; tx.abort(); }
            };
        }
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('素材恢复中断'));
    });
}

const isThemeSlot = (id: string) => id === 'wallpaper' || id === 'lock_wallpaper' || id === 'custom_font_data' || id.startsWith('widget_') || id.startsWith('deco_');
/**
 * 壁纸、贴纸等大图单独存成 assets 里的一行，主题里对应的位置记空值；主题没有自己的图时这一行会被删掉。
 * 主题说那里空着、行又不在，就是一个可以填的空位，给出空行；主题已经指向别的图时不能补，补了会盖过它。
 */
export function emptyThemeAsset(theme: any): (key: IDBValidKey) => { id: string; data: string } | undefined {
    return key => {
        if (typeof key !== 'string' || !theme) return undefined;
        const empty = key === 'wallpaper' ? isUnsetWallpaper(theme?.wallpaper, theme?.desktopVariant)
            : key === 'lock_wallpaper' ? !theme?.lockWallpaper
            : key === 'custom_font_data' ? !theme?.customFont
            : key.startsWith('widget_') ? !theme?.launcherWidgets?.[key.slice('widget_'.length)]
            : key.startsWith('deco_') ? theme?.desktopDecorations?.some((item: any) => 'deco_' + item?.id === key && item.content === '')
            : false;
        return empty ? { id: key, data: '' } : undefined;
    };
}
export function readThemeSetting(storage: Pick<Storage, 'getItem'>): unknown {
    try { return JSON.parse(storage.getItem('os_theme') || '{}'); }
    catch (error) { console.warn('[backup] 主题设置无法读取，只补已有的图片行', error); return undefined; }
}
