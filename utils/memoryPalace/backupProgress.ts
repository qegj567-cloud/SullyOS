import { backupRecallReceipts, RECALL_RECEIPT_PREFIX } from './recallReceipts';
import { storageKeys } from '../storageKeyList';

const markPrefixes = ['mp_plateBootstrapped_', 'mp_plateBootstrapBatch_', 'mp_manualStep_'];
const progressPrefixes = ['mp_digestRounds_', 'mp_lastDigest_', RECALL_RECEIPT_PREFIX, ...markPrefixes];

/**
 * 说的是「本机这份数据处理过没有」的标记：远端向量升级核对、表结构探测和旧图床链接改写。不进备份；
 * 数据被备份整个替换后要清掉，否则旧结论会用到新换进来的数据上。
 */
export const isDataMarkKey = (key: string): boolean => key === 'sharkpan_assets_migrated_v1'
    || key.startsWith('palace_vector_upgrade_v1:') || key.startsWith('palace_vector_layout_v1:');
export function clearDataMarks(storage: Storage): void {
    for (const key of storageKeys(storage)) if (isDataMarkKey(key)) storage.removeItem(key);
}
export const isMemoryProgressKey = (key: string) => progressPrefixes.some(prefix => key.startsWith(prefix) && key.length > prefix.length);

export function validatedProgressEntries(values: unknown): [string, string][] {
    const entries: [string, string][] = [];
    if (!values || typeof values !== 'object' || Array.isArray(values)) return entries;
    for (const [key, value] of Object.entries(values)) {
        if (!isMemoryProgressKey(key) || typeof value !== 'string') continue;
        if (key.startsWith(RECALL_RECEIPT_PREFIX)) {
            const receipts = backupRecallReceipts(value);
            if (receipts !== undefined) entries.push([key, receipts]);
        } else if (markPrefixes.some(prefix => key.startsWith(prefix))) {
            entries.push([key, value]);
        } else if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
            entries.push([key, value]);
        }
    }
    return entries;
}

function storedProgressKeys(): string[] {
    return storageKeys(localStorage).filter(isMemoryProgressKey);
}

export function collectMemoryPalaceProgress(): Record<string, string> {
    const values = Object.fromEntries(storedProgressKeys().map(key => [key, localStorage.getItem(key)]));
    return Object.fromEntries(validatedProgressEntries(values));
}

export function restoreMemoryPalaceProgress(values: unknown) {
    const saved = new Map(validatedProgressEntries(values));
    for (const key of storedProgressKeys()) {
        if (!saved.has(key)) localStorage.removeItem(key);
    }
    for (const [key, value] of saved) localStorage.setItem(key, value);
}
