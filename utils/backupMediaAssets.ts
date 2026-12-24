/**
 * assets 表什么都放。媒体包按行带：本机没有的整行补上，已有的只填空位，只导媒体包也能搬走美化和素材；
 * 记忆水位线这类进度不带，补进旧的会让已经处理过的内容重来一遍（docs/backup-pipeline.md「媒体包按值带图」）。
 */
import { closetPictureOwner, isActivityTextAsset } from './activityBackup';
import { calibratedDeliveryPrefix } from './chatDeliveryReceipts';
import { addOrFill } from './backupImagePatch';
import { FONT_LIBRARY_INDEX_ID, isFontLibraryAsset } from './fontLibrary';
import { HELP_HISTORY_KEY, restoreHelpMedia } from './sullyHelpBackup';
import { VOICE_FAVORITES_INDEX_ASSET_ID } from './voiceFavorites';
import { mayIncludeVoiceAsset } from './voiceMessageBackup';
import { isUnsetWallpaper } from './wallpaperCompat';

/** 界面设置里的图片和列表：单用户格式把它们放进主题、图标、外观预设等字段，不放进 assets 清单。 */
export const isSettingsAsset = (id: string): boolean => id === 'wallpaper' || id === 'lock_wallpaper' || id === 'launcherWidgetImage' || id === 'custom_font_data'
    || id === 'spark_social_profile' || id === 'spark_user_bg' || id === 'room_custom_assets_list'
    || /^(?:widget_|deco_|icon_|appearance_preset_)/.test(id);

/** 描述「处理到哪了」的行：记忆水位线、家园策略、投递记录。只随文字和整合备份走。 */
export const isProgressAsset = (id: string): boolean => id.startsWith('mp_hwm_') || id.startsWith('home_policy_') || id.startsWith(calibratedDeliveryPrefix);

const hasBlob = (value: unknown): boolean => value instanceof Blob
    || !!value && typeof value === 'object' && !ArrayBuffer.isView(value) && Object.values(value).some(hasBlob);
/** 只看编号就能排除的：本机镜像、语音、字体、衣柜贴图。游标读坏时也用它决定要不要单独取值。 */
export const mayBeTextAsset = (id: unknown): id is string => typeof id === 'string' && id !== 'ls_mirror_v1' && id !== 'user_spaces_catalog_v1'
    && mayIncludeVoiceAsset(id, false) && !isFontLibraryAsset(id) && !closetPictureOwner(id);
/** 文字包带走的行。直接存着二进制的（生成的歌曲、录音）置空后没有意义，不进文字包。 */
export const isTextAsset = (row: any): boolean => mayBeTextAsset(row?.id) && !hasBlob(row);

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

/** 媒体包里的一行 assets 该怎么落到本机，不用动时返回 undefined。hasOwner：衣柜贴图所属的藏品还在不在。 */
export function restoreMediaAsset(current: any, saved: any, hasOwner: boolean, theme?: any): any | undefined {
    if (saved?.id === HELP_HISTORY_KEY) return current && { id: saved.id, data: restoreHelpMedia(current.data, saved.data) };
    if (typeof saved?.id !== 'string' || isActivityTextAsset(saved.id) || isProgressAsset(saved.id)) return undefined;
    // 主题已经用着别的图时，单独存的那一行不能补，补了会盖过它
    if (!current && isThemeSlot(saved.id) && !emptyThemeAsset(theme ?? {})(saved.id)) return undefined;
    if (closetPictureOwner(saved.id) && !hasOwner) return undefined;
    if (current && (saved.id === FONT_LIBRARY_INDEX_ID || saved.id === VOICE_FAVORITES_INDEX_ASSET_ID)) return mergeIndex(saved.id, current, saved);
    return addOrFill(current, saved);
}

export function restoreMediaAssets(db: IDBDatabase, rows: readonly any[], theme?: any): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('assets', 'readwrite'), store = tx.objectStore('assets');
        let failure: unknown;
        for (const saved of rows) {
            const owner = typeof saved?.id === 'string' ? closetPictureOwner(saved.id) : undefined;
            const read = store.get(saved.id), owned = store.getKey(owner ?? saved.id);
            owned.onsuccess = () => {
                try {
                    const next = restoreMediaAsset(read.result, saved, !owner || owned.result !== undefined, theme);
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
