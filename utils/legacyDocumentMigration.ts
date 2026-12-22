import { openDB } from './db';
import { flushLocalDocuments } from './localDocuments';

export type LegacyDocument = {
    key: string;
    raw: string;
    row: { id: string; data?: string; config?: unknown; entries?: unknown[] };
};

/**
 * 仅补空缺。区分「没有记录」与用户主动清空后的 null / []，后者不能被旧数据复活。
 * 检查、插入和回读在一个事务内，直到事务提交才准清理仍与快照一致的旧值。
 */
export async function copyMissingLegacyRows(table: 'assets' | 'vr_settings', items: LegacyDocument[]) {
    if (!items.length) return;
    const db = await openDB();
    const verified: LegacyDocument[] = [];
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(table, 'readwrite');
        const store = tx.objectStore(table);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || Error('旧版数据迁移未能保存'));
        for (const item of items) {
            const { row } = item;
            const matches = (saved: typeof row) => table === 'assets'
                ? saved?.data === row.data : JSON.stringify(saved) === JSON.stringify(row);
            const read = store.get(row.id);
            read.onsuccess = () => {
                if (read.result !== undefined) {
                    if (matches(read.result)) verified.push(item);
                    return;
                }
                try {
                    store.add(row);
                    const check = store.get(row.id);
                    check.onsuccess = () => {
                        if (matches(check.result)) verified.push(item);
                        else tx.abort();
                    };
                } catch (error) { tx.abort(); reject(error); } // 主动 abort 后 tx.error 为空，原因要在这里交出去
            };
        }
    });
    for (const { key, raw } of verified) {
        if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
    }
    if (verified.length) await flushLocalDocuments();
}

const assetKeys = ['room_custom_assets', 'bank_custom_furniture_assets_v1', 'spark_user_bg', 'spark_social_profile'] as const;

/** 在用户尚未再打开相关应用时，备份也可通过原有资产链路带上旧图和资料。 */
export async function migrateLegacyAssetDocuments(only?: typeof assetKeys[number]) {
    const items: LegacyDocument[] = [];
    for (const key of assetKeys) {
        if (only && key !== only) continue;
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        if (key !== 'spark_user_bg') {
            try {
                const parsed = JSON.parse(raw);
                const record = (item: unknown) => !!item && typeof item === 'object' && !Array.isArray(item);
                if (key === 'spark_social_profile' ? !record(parsed)
                    : !Array.isArray(parsed) || !parsed.every(record)) continue;
            } catch { continue; } // 不用受损原文覆盖资产，原文留在文档库内。
        }
        const id = key === 'room_custom_assets' ? 'room_custom_assets_list' : key;
        items.push({ key, raw, row: { id, data: raw } });
    }
    await copyMissingLegacyRows('assets', items);
}
