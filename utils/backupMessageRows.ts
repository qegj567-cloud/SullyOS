import { hasLegacyPicture } from './backupBlobs';
import { approxRecordBytes, PAGE_BYTE_BUDGET } from './backupPageReader';

/** Common messages contain only scalars and a shallow metadata object. Keep
 * the full recursive media handling for nested records or format-specific values. */
export function isPlainBackupMessage(row: any, textOnly: boolean, spaceFormat = false): boolean {
    const plainString = (s: string, key: string) => {
        if (spaceFormat) return key !== 'assetId' && !s.startsWith('data:') && !s.includes('blobref:') && !/^\s*[\[{]/.test(s);
        return textOnly ? !s.startsWith('data:image') && !s.startsWith('blobref:') : !s.startsWith('data:image/');
    };
    if (!row || typeof row !== 'object') return false;
    for (const key in row) {
        if (!Object.hasOwn(row, key)) continue;
        const value = row[key];
        if (typeof value === 'string') {
            if (!plainString(value, key)) return false;
        } else if (value && typeof value === 'object') {
            if (key !== 'metadata' || Object.getPrototypeOf(value) !== Object.prototype) return false;
            for (const name in value) {
                if (!Object.hasOwn(value, name)) continue;
                const item = value[name];
                if ((!spaceFormat && textOnly && name === 'cameraSnapshotRef')
                    || (item && typeof item === 'object') || (typeof item === 'string' && !plainString(item, name))) return false;
            }
        }
    }
    return true;
}


/** Resolve old assets/ references before comparing a message. Bound expanded
 * data URLs by bytes and release their source slots as the archive page drains. */
export async function* prepareMessageBatches(pages: AsyncIterable<any[]>,
    prepare?: (rows: any[]) => Promise<void>, legacyOnly = false) {
    for await (const page of pages) {
        const legacy = hasLegacyPicture(page);
        if (legacy && prepare && legacyOnly) {
            let batch: any[] = [], bytes = 0;
            for (let i = 0; i < page.length; i++) {
                const row = page[i];
                page[i] = undefined;
                if (hasLegacyPicture(row)) await prepare([row]);
                const size = 2 * approxRecordBytes(row);
                if (batch.length && (batch.length >= 512 || bytes + size > PAGE_BYTE_BUDGET)) {
                    yield batch;
                    batch = []; bytes = 0;
                }
                batch.push(row);
                bytes += size;
                if (bytes >= PAGE_BYTE_BUDGET) {
                    yield batch;
                    batch = []; bytes = 0;
                }
            }
            if (batch.length) yield batch;
            continue;
        }
        const limit = legacy ? 50 : 512;
        for (let i = 0; i < page.length; i += limit) {
            const batch = page.slice(i, i + limit);
            page.fill(undefined, i, i + batch.length);
            if (prepare && (!legacyOnly || legacy)) await prepare(batch);
            yield batch;
        }
    }
}


/** Unsharded JSON has already been decoded by the legacy reader. Use the same
 * bounded write path and let go of its original row references as it drains. */
export async function openLegacyMessageRows(rows: any[]) {
    let previous = -Infinity, sorted = true, lastTurn = performance.now();
    for (let i = 0; i < rows.length; i++) {
        const id = rows[i]?.id;
        if (typeof id !== 'number' || !Number.isFinite(id) || id <= previous) { sorted = false; break; }
        previous = id;
        if (i % 2048 === 0 && performance.now() - lastTurn >= 8) {
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            lastTurn = performance.now();
        }
    }
    async function* pages() {
        for (let i = 0; i < rows.length; i += 512) {
            const page = rows.slice(i, i + 512);
            rows.fill(undefined, i, i + page.length);
            yield page;
        }
    }
    return { orderedRows: sorted, pages };
}
