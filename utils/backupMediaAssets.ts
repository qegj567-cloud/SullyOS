/**
 * assets 表什么都放，按编号分三类决定媒体包怎么恢复（docs/backup-pipeline.md「媒体包按值带图」）：
 *  1. 用户的记录和设置：文字包会带走，媒体包只用图片补丁填空位，本机没有的不新建；
 *  2. 字体、收藏语音等素材：文字包不带，媒体包整行补上，本机已有的不覆盖；
 *  3. 咨询记录和衣柜贴图：依附于别的记录，沿用各自的核对规则。
 */
import { closetPictureOwner, isActivityTextAsset } from './activityBackup';
import { fillImages, pickImages } from './backupImagePatch';
import { FONT_LIBRARY_INDEX_ID } from './fontLibrary';
import { HELP_HISTORY_KEY, restoreHelpMedia } from './sullyHelpBackup';
import { VOICE_FAVORITES_INDEX_ASSET_ID } from './voiceFavorites';
import { isUnsetWallpaper } from './wallpaperCompat';

/** 界面设置里的图片和列表：单用户格式把它们放进主题、图标、外观预设等字段，不放进 assets 清单。 */
export const isSettingsAsset = (id: string): boolean => id === 'wallpaper' || id === 'lock_wallpaper' || id === 'launcherWidgetImage' || id === 'custom_font_data'
    || id === 'spark_social_profile' || id === 'spark_user_bg' || id === 'room_custom_assets_list'
    || /^(?:widget_|deco_|icon_|appearance_preset_)/.test(id);

const isRecordAsset = (id: string) => isActivityTextAsset(id) || id === 'content_favorites_index_v1';
/** 第 1 类。 */
export const isPatchedAsset = (id: unknown): id is string => typeof id === 'string' && (isSettingsAsset(id) || isRecordAsset(id));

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
export function restoreMediaAsset(current: any, saved: any, hasOwner: boolean): any | undefined {
    if (saved?.id === HELP_HISTORY_KEY) return current && { id: saved.id, data: restoreHelpMedia(current.data, saved.data) };
    if (typeof saved?.id !== 'string' || isPatchedAsset(saved.id)) return undefined;
    if (closetPictureOwner(saved.id) && !hasOwner) return undefined;
    if (!current) return saved;
    if (saved.id === FONT_LIBRARY_INDEX_ID || saved.id === VOICE_FAVORITES_INDEX_ASSET_ID) return mergeIndex(saved.id, current, saved);
    const next = fillImages(current, pickImages(saved));
    return next === current ? undefined : next;
}

export function restoreMediaAssets(db: IDBDatabase, rows: readonly any[]): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('assets', 'readwrite'), store = tx.objectStore('assets');
        let failure: unknown;
        for (const saved of rows) {
            const owner = typeof saved?.id === 'string' ? closetPictureOwner(saved.id) : undefined;
            const read = store.get(saved.id), owned = store.getKey(owner ?? saved.id);
            owned.onsuccess = () => {
                try {
                    const next = restoreMediaAsset(read.result, saved, !owner || owned.result !== undefined);
                    if (next) store.put(next);
                } catch (error) { failure = error; tx.abort(); }
            };
        }
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('素材恢复中断'));
    });
}

/**
 * 壁纸、贴纸等大图单独存成 assets 里的一行，主题里对应的位置记空值；主题没有自己的图时这一行会被删掉。
 * 主题说那里空着、行又不在，就是一个可以填的空位，给出空行；主题已经指向别的图时不能补，补了会盖过它。
 */
export function emptyThemeAsset(theme: any): (key: IDBValidKey) => { id: string; data: string } | undefined {
    return key => {
        if (typeof key !== 'string' || !theme) return undefined;
        const empty = key === 'wallpaper' ? isUnsetWallpaper(theme?.wallpaper, theme?.desktopVariant)
            : key === 'lock_wallpaper' ? !theme?.lockWallpaper
            : key === 'custom_font_data' ? theme?.customFont === ''
            : key.startsWith('widget_') ? theme?.launcherWidgets?.[key.slice('widget_'.length)] === ''
            : key.startsWith('deco_') ? theme?.desktopDecorations?.some((item: any) => 'deco_' + item?.id === key && item.content === '')
            : false;
        return empty ? { id: key, data: '' } : undefined;
    };
}
export function readThemeSetting(storage: Pick<Storage, 'getItem'>): unknown {
    try { return JSON.parse(storage.getItem('os_theme') || '{}'); }
    catch (error) { console.warn('[backup] 主题设置无法读取，只补已有的图片行', error); return undefined; }
}
