/**
 * 生活类桌面组件专用的数据库读法（utils/db.ts 里没有、又不值得加进去的那几个）。
 */
import type { GalleryImage } from '../../types';
import { openDB } from '../db';
import { hourlyPickIndex } from '../launcherWidgetData/life';

/** 与 utils/db.ts 的 STORE_GALLERY 一致。 */
const STORE_GALLERY = 'gallery';

/**
 * 角色相册里这一小时该显示的那张（挑法见 hourlyPickIndex）。
 * 先按 charId 索引只取主键，挑中后只读那一条：相册里可能是整张 base64 的旧图，不把整本相册读进内存。
 * 主键按字典序排，同一本相册的顺序是稳定的。没有照片返回 null。
 */
export async function getHourlyGalleryImage(charId: string, now: Date = new Date()): Promise<GalleryImage | null> {
    const db = await openDB();
    if (!db.objectStoreNames.contains(STORE_GALLERY)) return null;
    return new Promise((resolve, reject) => {
        const store = db.transaction(STORE_GALLERY, 'readonly').objectStore(STORE_GALLERY);
        const keysRequest = store.index('charId').getAllKeys(IDBKeyRange.only(charId));
        keysRequest.onsuccess = () => {
            const keys = keysRequest.result || [];
            const index = hourlyPickIndex(keys.length, now);
            if (index < 0) { resolve(null); return; }
            const request = store.get(keys[index]);
            request.onsuccess = () => resolve((request.result as GalleryImage | undefined) || null);
            request.onerror = () => reject(request.error);
        };
        keysRequest.onerror = () => reject(keysRequest.error);
    });
}
