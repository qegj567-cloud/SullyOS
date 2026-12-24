import { DB, openDB } from '../db';
import type { Message } from '../../types';

const LOCAL_KEY = (charId: string) => `mp_lastMsgId_${charId}`;
export const highWaterMarkKey = (charId: string) => `mp_hwm_v1_${charId}`;

interface HighWaterMarkMirror {
    version: 1;
    charId: string;
    msgId: number;
    updatedAt: number;
}

function normalizeMessageId(value: unknown): number {
    const parsed = typeof value === 'number' ? value : parseInt(String(value ?? ''), 10);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

/** 仅用于只读扫描。沿用旧版数字镜像与对象镜像，不校准、不补写本地值。 */
export async function readMemoryPalaceMirror(charId: string): Promise<number> {
    const mirror: Partial<HighWaterMarkMirror> | number | null = await DB.getAssetRaw(highWaterMarkKey(charId));
    return normalizeMessageId(typeof mirror === 'number' ? mirror : mirror?.msgId);
}

/** 同步读取供聊天上下文过滤使用；后台管线会再用 IndexedDB 镜像校准。 */
export function getLocalMemoryPalaceHighWaterMark(charId: string): number {
    try {
        return normalizeMessageId(localStorage.getItem(LOCAL_KEY(charId)));
    } catch {
        return 0;
    }
}

/**
 * 读取 localStorage 与 IndexedDB 中较新的水位线。
 *
 * 部分第三方移动浏览器会只清理/隔离 localStorage，却保留 IndexedDB 中的消息。
 * 水位线是单调递增值，因此取两者最大值既能修复这种驱逐，也不会覆盖更新的数据。
 */
export async function getReliableMemoryPalaceHighWaterMark(charId: string): Promise<number> {
    try {
        const db = await openDB();
        // 与 saveMessage 的镜像自愈共享 assets 事务锁。不能在 await 前缓存本地旧值，
        // 也不能读完后再另开事务写回：中间可能已经落入新消息并清掉失效水位。
        return await new Promise<number>((resolve, reject) => {
            const tx = db.transaction('assets', 'readwrite');
            const assets = tx.objectStore('assets');
            const request = assets.get(highWaterMarkKey(charId));
            let reliableValue = 0;
            request.onsuccess = () => {
                const mirror = request.result?.data as Partial<HighWaterMarkMirror> | number | null;
                const mirroredValue = normalizeMessageId(typeof mirror === 'number' ? mirror : mirror?.msgId);
                const localValue = getLocalMemoryPalaceHighWaterMark(charId);
                reliableValue = Math.max(localValue, mirroredValue);
                if (reliableValue > mirroredValue) {
                    assets.put({ id: highWaterMarkKey(charId), data: {
                        version: 1, charId, msgId: reliableValue, updatedAt: Date.now(),
                    } satisfies HighWaterMarkMirror });
                }
            };
            tx.oncomplete = () => {
                if (reliableValue > getLocalMemoryPalaceHighWaterMark(charId)) {
                    try { localStorage.setItem(LOCAL_KEY(charId), String(reliableValue)); } catch { /* 镜像仍可用 */ }
                }
                resolve(reliableValue);
            };
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('水位读取事务中止'));
        });
    } catch {
        // 失败后读取当前本地值，不恢复进入函数前的旧快照。
        return getLocalMemoryPalaceHighWaterMark(charId);
    }
}

export class WaterlineChangedError extends Error {}

type CalibrationReview = { previous: number; messages: Message[] };

/** 校准和自动提取共用同事务比较，另一标签页晚结束的整理只能向前推进。 */
async function advanceWaterline(charId: string, target: number, review?: CalibrationReview) {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(review ? ['assets', 'messages'] : ['assets'], 'readwrite');
        const assets = tx.objectStore('assets');
        const mirror = assets.get(highWaterMarkKey(charId));
        let committed = 0;
        const changed = () => {
            tx.abort();
            reject(new WaterlineChangedError('水位或聊天记录已变化，请重新打开校准并核对范围。'));
        };
        tx.onabort = () => reject(tx.error || new Error('水位保存中止'));
        tx.onerror = () => reject(tx.error);
        tx.oncomplete = () => {
            try {
                if (committed > getLocalMemoryPalaceHighWaterMark(charId)) localStorage.setItem(LOCAL_KEY(charId), String(committed));
            } catch { /* IndexedDB holds the committed value. */ }
            resolve();
        };
        mirror.onsuccess = () => {
            const data = mirror.result?.data;
            const current = Math.max(getLocalMemoryPalaceHighWaterMark(charId), normalizeMessageId(typeof data === 'number' ? data : data?.msgId));
            committed = Math.max(target, current);
            const save = () => assets.put({ id: highWaterMarkKey(charId), data: {
                version: 1, charId, msgId: committed, updatedAt: Date.now(),
            } satisfies HighWaterMarkMirror });
            if (!review) { save(); return; }
            if (current !== review.previous || target <= current) { changed(); return; }
            const cursor = tx.objectStore('messages').index('charId').openCursor(charId);
            let index = 0;
            cursor.onsuccess = () => {
                const row = cursor.result;
                if (!row || Number(row.primaryKey) > target) {
                    if (index !== review.messages.length) changed();
                    else save();
                    return;
                }
                if (Number(row.primaryKey) <= current) {
                    row.continuePrimaryKey(charId, current + 1);
                    return;
                }
                const message: Message = row.value;
                if (!message.groupId) {
                    const expected = review.messages[index++];
                    if (!expected || expected.charId !== charId || expected.groupId || expected.id !== message.id ||
                        expected.timestamp !== message.timestamp || expected.content !== message.content ||
                        expected.type !== message.type || expected.role !== message.role) { changed(); return; }
                }
                row.continue();
            };
        };
    });
}

export function commitWaterlineCalibration(charId: string, review: CalibrationReview) {
    return advanceWaterline(charId, review.messages.at(-1)?.id || 0, review);
}

/** 从备份还原指定的水位，允许恢复到较早的位置。 */
export async function setReliableMemoryPalaceHighWaterMark(charId: string, msgId: number): Promise<void> {
    const normalized = normalizeMessageId(msgId);

    try {
        localStorage.setItem(LOCAL_KEY(charId), String(normalized));
    } catch {
        // 继续尝试 IndexedDB。
    }

    try {
        await DB.saveAssetRaw(highWaterMarkKey(charId), {
            version: 1,
            charId,
            msgId: normalized,
            updatedAt: Date.now(),
        } satisfies HighWaterMarkMirror);
    } catch {
        // 与旧行为一致：持久化故障不抹掉已经成功写入的记忆。
    }
}

export async function advanceProcessedWaterline(charId: string, msgId: number): Promise<void> {
    const target = normalizeMessageId(msgId);
    try {
        await advanceWaterline(charId, target);
    } catch {
        // Preserve the automatic writer's local fallback when IndexedDB is unavailable.
        try { if (target > getLocalMemoryPalaceHighWaterMark(charId)) localStorage.setItem(LOCAL_KEY(charId), String(target)); } catch { /* unavailable */ }
    }
}

/**
 * 启动自愈：扫描 IndexedDB assets 表里的 mp_hwm_v1_* 镜像，
 * 把在 localStorage 中缺失的 mp_lastMsgId_* 水位线回填回去，
 * 防止浏览器清除 localStorage 后角色首次回复把全量历史（几千条）读进上下文。
 */
export async function healAllMemoryPalaceHighWaterMarks(): Promise<string[]> {
    try {
        const db = await openDB();
        if (!db.objectStoreNames.contains('assets')) return [];
        return await new Promise<string[]>((resolve) => {
            const tx = db.transaction('assets', 'readonly');
            const store = tx.objectStore('assets');
            const range = IDBKeyRange.bound('mp_hwm_v1_', 'mp_hwm_v1_\uffff');
            const req = store.getAll(range);
            const restored: string[] = [];
            req.onsuccess = () => {
                const rows = Array.isArray(req.result) ? req.result : [];
                for (const row of rows) {
                    const id = typeof row?.id === 'string' ? row.id : '';
                    if (!id.startsWith('mp_hwm_v1_')) continue;
                    const charId = id.slice('mp_hwm_v1_'.length);
                    if (!charId) continue;
                    const mirror = row?.data as Partial<HighWaterMarkMirror> | number | null;
                    const mirroredValue = normalizeMessageId(typeof mirror === 'number' ? mirror : mirror?.msgId);
                    if (mirroredValue <= 0) continue;
                    const localKey = LOCAL_KEY(charId);
                    try {
                        if (localStorage.getItem(localKey) === null) {
                            localStorage.setItem(localKey, String(mirroredValue));
                            restored.push(localKey);
                        }
                    } catch { /* ignore */ }
                }
            };
            tx.oncomplete = () => resolve(restored);
            tx.onerror = () => resolve(restored);
            tx.onabort = () => resolve(restored);
        });
    } catch {
        return [];
    }
}
