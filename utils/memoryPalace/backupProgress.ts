import { backupRecallReceipts, RECALL_RECEIPT_PREFIX } from './recallReceipts';

const progressPrefixes = ['mp_digestRounds_', 'mp_lastDigest_', RECALL_RECEIPT_PREFIX];
const isProgressKey = (key: string) => progressPrefixes.some(prefix => key.startsWith(prefix) && key.length > prefix.length);

export function validatedProgressEntries(values: unknown): [string, string][] {
    const entries: [string, string][] = [];
    if (!values || typeof values !== 'object' || Array.isArray(values)) return entries;
    for (const [key, value] of Object.entries(values)) {
        if (!isProgressKey(key) || typeof value !== 'string') continue;
        if (key.startsWith(RECALL_RECEIPT_PREFIX)) {
            const receipts = backupRecallReceipts(value);
            if (receipts !== undefined) entries.push([key, receipts]);
        } else if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
            entries.push([key, value]);
        }
    }
    return entries;
}

function storedProgressKeys(): string[] {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && isProgressKey(key)) keys.push(key);
    }
    return keys;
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
