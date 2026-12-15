import type { DailySchedule } from '../types';

// 角色 ID 可能互为前缀，缩小游标范围后仍要核对归属。空字符串表示明确移除，不能再翻出更早的图。
function findCover(store: IDBObjectStore, charId: string, done: (value: string | undefined) => void) {
    const range = IDBKeyRange.bound(charId + '_', charId + '_\uffff');
    const request = store.openCursor(range, 'prev');
    request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return done(undefined);
        const row = cursor.value as DailySchedule;
        if (row.charId === charId && typeof row.coverImage === 'string') return done(row.coverImage);
        cursor.continue();
    };
    return request;
}

export function readScheduleCover(db: IDBDatabase, charId: string): Promise<string | null> {
    if (!db.objectStoreNames.contains('daily_schedule')) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
        const store = db.transaction('daily_schedule').objectStore('daily_schedule');
        const request = findCover(store, charId, value => resolve(value || null));
        request.onerror = () => reject(request.error);
    });
}

/** 图片转存不能跨越 IDB 写事务。先准备旧图，再在日程或串门事务里核对最新的封面。 */
export async function prepareScheduleWrite(db: IDBDatabase, schedule: DailySchedule) {
    const candidate = schedule.coverImage ?? await readScheduleCover(db, schedule.charId);
    let converted: string | undefined;
    if (typeof candidate === 'string' && /^data:image\//i.test(candidate)) {
        try {
            // 使用新上传编号，图片池按内容共享文件。旧记录保持原样，后续日期只继承编号。
            const { dataUrlToBlob, putImageBlob } = await import('./blobRef');
            converted = await putImageBlob(dataUrlToBlob(candidate));
        } catch { /* 旧图无法转换时保留原值 */ }
    }
    return (store: IDBObjectStore) => {
        const put = (value: string | undefined) => {
            const coverImage = converted && value === candidate ? converted : value;
            store.put(coverImage === undefined ? schedule : { ...schedule, coverImage });
        };
        if (schedule.coverImage !== undefined) put(schedule.coverImage);
        else findCover(store, schedule.charId, put);
    };
}
