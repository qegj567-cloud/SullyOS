import { hasLegacyPicture, legacyPictureBytes } from './backupBlobs';
import type { GalleryImage, Message } from '../types';
import { patchSentSticker } from './emojiBackup';
import { patchStickerCard } from './desktopPet/stickerCard';
import { approxRecordBytes, PAGE_BYTE_BUDGET } from './backupPageReader';
import { stripBackupImages } from './backupExport';

function patchMessageMedia(current: Message | undefined, saved: Message): Message | undefined {
    if (!current || (!saved.charId && !saved.groupId) || !saved.role || !Number.isFinite(saved.timestamp)
        || current.id !== saved.id || current.charId !== saved.charId || current.groupId !== saved.groupId
        || current.type !== saved.type || current.role !== saved.role || current.timestamp !== saved.timestamp) return;
    let patched = saved.type === 'emoji' ? patchSentSticker(current, saved)
        : saved.type === 'score_card' ? patchStickerCard(current, saved) : undefined;
    if (saved.type === 'image' && !current.content && saved.content) patched = { ...current, content: saved.content };
    const ref = saved.metadata?.cameraSnapshotRef;
    if (typeof ref === 'string' && ref && !current.metadata?.cameraSnapshotRef) {
        const metadata = { ...current.metadata, cameraSnapshotRef: ref };
        delete metadata.cameraSnapshotExpired;
        patched = { ...(patched ?? current), metadata };
    }
    return patched;
}

function patchGalleryMedia(current: GalleryImage | undefined, saved: GalleryImage): GalleryImage | undefined {
    if (!current || current.url || !saved.url || typeof saved.url !== 'string'
        || !saved.id || !saved.charId || !Number.isFinite(saved.timestamp)
        || current.id !== saved.id || current.charId !== saved.charId
        || current.timestamp !== saved.timestamp || current.sourceMessageId !== saved.sourceMessageId) return;
    // A text backup retains the row with an empty URL. Preserve any reviews added since then.
    return { ...current, url: saved.url };
}

export function restoreMessageMedia(db: IDBDatabase, rows: readonly Message[]): Promise<void> {
    return patchRowsInPlace(db, 'messages', rows, row => row.id, patchMessageMedia);
}

export function restoreGalleryMedia(db: IDBDatabase, rows: readonly GalleryImage[]): Promise<void> {
    return patchRowsInPlace(db, 'gallery', rows, row => row.id, patchGalleryMedia);
}

/** Match and patch under the same lock, including successive entries with the same ID. */
export function patchRowsInPlace<Saved, Row>(
    db: IDBDatabase, table: string, rows: readonly Saved[],
    keyOf: (saved: Saved) => IDBValidKey,
    patchRow: (current: Row | undefined, saved: Saved) => Row | undefined,
): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, 'readwrite'), store = tx.objectStore(table);
        let index = 0, failure: unknown;
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(failure ?? tx.error ?? new Error(`补图中断：${table}`));
        function next() {
            if (index === rows.length) return;
            // Pipeline independent key lookups only. Local rows may be much
            // larger than their missing-media counterparts in this archive.
            // Never retain a result across callbacks or cross a repeated ID
            // until all preceding puts are queued in the same transaction.
            const seen = new Set<string>();
            let bytes = 0, pending = 0;
            try {
                while (index < rows.length && pending < 4) {
                    const saved = rows[index];
                    const size = 2 * approxRecordBytes(saved);
                    const key = keyOf(saved), id = JSON.stringify(key);
                    if (pending && (seen.has(id) || bytes + size > 512 * 1024)) break;
                    index++;
                    bytes += size;
                    seen.add(id);
                    pending++;
                    const request = store.get(key);
                    request.onsuccess = () => {
                        try {
                            const patch = patchRow(request.result, saved);
                            if (patch) store.put(patch);
                            if (--pending === 0) next();
                        } catch (error) { failure = error; tx.abort(); }
                    };
                }
            } catch (error) { failure = error; tx.abort(); }
        }
        next();
    });
}

/** Common messages contain only scalars and a shallow metadata object. Keep
 * the full recursive media handling for nested records or format-specific values. */
export function isPlainBackupMessage(row: any, textOnly: boolean, spaceFormat = false): boolean {
    const plainString = (s: string, key: string) => {
        if (spaceFormat) return key !== 'assetId' && !s.startsWith('data:') && !s.includes('blobref:') && !/^\s*[\[{]/.test(s);
        return textOnly ? stripBackupImages(s) === s : !s.startsWith('data:image/');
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
    prepare?: (rows: any[]) => Promise<void>, legacyOnly = false,
    sizeOf?: (path: string) => number | undefined) {
    for await (const page of pages) {
        const legacy = hasLegacyPicture(page);
        if (legacy && legacyOnly && (prepare || sizeOf)) {
            let batch: any[] = [], bytes = 0, hydrate = false;
            for (let i = 0; i < page.length; i++) {
                const row = page[i];
                page[i] = undefined;
                // Group by expanded size before opening ZIP entries. This lets
                // the image reader deduplicate and pipeline adjacent pictures.
                const extra = sizeOf ? legacyPictureBytes(row, sizeOf) : 0;
                if (!sizeOf && hasLegacyPicture(row)) await prepare?.([row]);
                const size = 2 * approxRecordBytes(row) + extra;
                if (batch.length && (batch.length >= 512 || bytes + size > PAGE_BYTE_BUDGET)) {
                    if (hydrate) await prepare?.(batch);
                    yield batch;
                    batch = []; bytes = 0; hydrate = false;
                }
                batch.push(row);
                if (extra) hydrate = true;
                bytes += size;
                if (bytes >= PAGE_BYTE_BUDGET) {
                    if (hydrate) await prepare?.(batch);
                    yield batch;
                    batch = []; bytes = 0; hydrate = false;
                }
            }
            if (hydrate) await prepare?.(batch);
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
