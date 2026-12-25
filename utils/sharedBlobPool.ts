import { hashBlob } from '@rei-standard/blob-store';
import { indexSizeMatches, ownBlobBytes } from './blobBytes';
import { openSpaceDB } from './db';

export const sharedBlobId = (hash: string) => `pool_${hash.replace(/[^a-zA-Z0-9_]/g, '')}`;

/** hash 是内容的 SHA-256，已经算过就带上，省得把文件再读回来算一遍。 */
type SharedPicture = { id: string; blob: Blob; hash?: string };

export async function hashBytes(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export const storeSharedBlob = (id: string, blob: Blob) => storePictures([{ id, blob }]);

/** Only independent aliases can share the read phase of a write transaction.
 * Old IDs may name a pool row or repeat, so keep their original serial order. */
export async function restoreSharedPictures(rows: readonly SharedPicture[]): Promise<void> {
    if (rows.length > 4 || rows.reduce((sum, row) => sum + row.blob.size, 0) > 1024 * 1024
        || new Set(rows.map(row => row.id)).size !== rows.length || rows.some(row => row.id.startsWith('pool_'))) {
        for (const row of rows) await storeSharedBlob(row.id, row.blob);
        return;
    }
    if (rows.length) await storePictures(rows);
}

async function storePictures(rows: readonly SharedPicture[]): Promise<void> {
    const prepared = await Promise.all(rows.map(async ({ id, blob: source, hash: known }) => {
        const blob = await ownBlobBytes(source);
        const [hash, old] = await Promise.all([known ?? hashBlob(blob), readSharedBlob(id)]);
        // Never materialize a large existing file just to reject a smaller one.
        if (old && (!indexSizeMatches(old.size, blob.size) || await hashBlob(old) !== hash)) {
            throw new Error('素材编号已对应另一份文件，请保存为新素材，不能覆盖共享文件');
        }
        return { id, blob, canonical: sharedBlobId(hash) };
    }));
    const db = await openSpaceDB('default');
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('blob_assets', 'readwrite'), table = tx.objectStore('blob_assets');
        const creating = new Set<string>();
        for (const { id, blob, canonical } of prepared) {
            const req = table.get(canonical);
            const alias = table.get(id);
            alias.onsuccess = () => {
                // Recheck under the write lock. IDB processes the reads in request order.
                if (alias.result?.sharedBlobId && alias.result.sharedBlobId !== canonical) { tx.abort(); return; }
                if (!req.result && !creating.has(canonical)) {
                    creating.add(canonical);
                    table.put({ id: canonical, blob, preferredId: id });
                }
                if (id !== canonical && (alias.result?.sharedBlobId !== canonical || alias.result.type !== blob.type)) {
                    table.put({ id, sharedBlobId: canonical, type: blob.type });
                }
            };
        }
        tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error || new Error('共享素材编号冲突，文件未覆盖'));
    });
}

export async function removeSharedBlob(id: string): Promise<void> {
    const db = await openSpaceDB('default');
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('blob_assets', 'readwrite'), table = tx.objectStore('blob_assets'), req = table.get(id);
        req.onsuccess = () => {
            const canonical = req.result?.sharedBlobId;
            table.delete(id);
            if (!canonical) return;
            let referenced = false;
            const cursor = table.openCursor();
            cursor.onsuccess = () => {
                const row = cursor.result;
                if (row) { if (row.value?.sharedBlobId === canonical) referenced = true; row.continue(); }
                else if (!referenced) table.delete(canonical);
            };
        };
        tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error);
    });
}
export const readSharedBlob = async (id: string): Promise<Blob | null> => (await readSharedPicture(id))?.blob ?? null;

/** hash 是内容的 SHA-256，取自图片池的编号，不用把文件读一遍；直接存着文件的旧记录没有。 */
export async function readSharedPicture(id: string): Promise<{ blob: Blob; hash?: string } | null> {
    const db = await openSpaceDB('default');
    const picture = (blob: Blob | undefined, canonical: string) => blob ? { blob, hash: /^pool_([0-9a-f]{64})$/.exec(canonical)?.[1] } : null;
    return new Promise((resolve, reject) => {
        const tx = db.transaction('blob_assets'), table = tx.objectStore('blob_assets');
        const req = table.get(id);
        req.onsuccess = () => {
            if (req.result?.sharedBlobId) {
                const shared = table.get(req.result.sharedBlobId);
                shared.onsuccess = () => {
                    const blob = shared.result?.blob as Blob | undefined;
                    resolve(picture(blob && typeof req.result.type === 'string' && blob.type !== req.result.type ? blob.slice(0, blob.size, req.result.type) : blob, req.result.sharedBlobId));
                }; shared.onerror = () => reject(shared.error);
            } else resolve(picture(req.result?.blob, id));
        };
        req.onerror = () => reject(req.error);
    });
}
