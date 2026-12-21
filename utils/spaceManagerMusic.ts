import { DB, openDB } from './db';
import { CONTENT_FAVORITES_INDEX_ASSET_ID } from './contentFavorites';
import { flushLocalDocuments } from './localDocuments';
import { LS_LOCAL_ALBUM_KEY as ALBUM, LS_STATE_KEY as QUEUE } from './musicStorage';

const MIRROR = 'ls_mirror_v1';

export interface MusicCover {
    key: string;
    title: string;
    charId?: string;
    value: string;
    source: string;
}

interface MusicDocument {
    key: string;
    mirror: boolean;
    original: string;
    body: unknown;
}

interface CoverSlot {
    cover: MusicCover;
    song: { albumPic: string };
    document: MusicDocument;
}

// Use the session's storage facade and DB. In particular, the queue as displayed
// on iOS omits tracks which must survive a round trip back to the web.
function slots(mirrorData?: Record<string, string>): Map<string, CoverSlot[]> {
    const result = new Map<string, CoverSlot[]>();
    for (const mirror of [false, true]) {
        for (const key of [ALBUM, QUEUE]) {
            const original = mirror ? mirrorData?.[key] : localStorage.getItem(key);
            if (typeof original !== 'string') continue;
            let body;
            try { body = JSON.parse(original); } catch { continue; }
            const songs = key === QUEUE ? body?.queue : body;
            if (!Array.isArray(songs)) continue;
            const document = { key, mirror, original, body };
            const label = key === ALBUM ? '一起写的歌' : '播放队列';
            const seen = new Map<string, number>();
            for (const [index, song] of songs.entries()) {
                if (!song || typeof song !== 'object') continue;
                // The same song can occur more than once in the queue. Count
                // even entries without artwork so clearing one never shifts keys.
                const id = Number.isSafeInteger(song.id) ? song.id : 'row-' + index;
                const stem = key + ':' + id;
                const occurrence = seen.get(stem) ?? 0;
                seen.set(stem, occurrence + 1);
                const value = song.albumPic;
                if (typeof value !== 'string' || !/^(?:blobref:|blob:|data:image\/)/i.test(value)) continue;
                const title = typeof song.name === 'string' && song.name.trim() ? song.name : '未命名歌曲';
                const charId = Array.isArray(song.customAuthorCharIds) && typeof song.customAuthorCharIds[0] === 'string'
                    ? song.customAuthorCharIds[0] : undefined;
                let slot = stem + ':' + occurrence;
                const live = result.get(slot)?.[0]?.cover;
                // If the original disappeared or changed, the mirror is a
                // separately selectable reference. Never copy it back into LS.
                const separate = mirror && (!live || live.value !== value || live.title !== title || live.charId !== charId);
                if (separate) slot += ':mirror';
                const cover = { key: slot, title, charId, value, source: separate ? label + '（本地镜像）' : label };
                const entries = result.get(slot) ?? [];
                entries.push({ cover, document, song });
                result.set(slot, entries);
            }
        }
    }
    return result;
}

export async function listMusicCovers(): Promise<MusicCover[]> {
    const mirror = await DB.getAssetRaw(MIRROR);
    return Array.from(slots(mirror?.data).values(), entries => entries[0].cover);
}

/** Remove only the selected cover references. The shared files, lyrics, audio
 * and playback positions belong to their own owners and are never deleted. */
export async function clearMusicCovers(
    items: MusicCover[],
    allowFavorites?: (index: unknown) => boolean,
): Promise<number> {
    if (!items.length) return 0;
    const db = await openDB();
    return new Promise<number>((resolve, reject) => {
        const tx = db.transaction('assets', 'readwrite');
        const store = tx.objectStore('assets');
        // Requests run in order. Keep the index and mirror under the same write lock.
        const favorites = allowFavorites ? store.get(CONTENT_FAVORITES_INDEX_ASSET_ID) : undefined;
        const get = store.get(MIRROR);
        const writes: { key: string; before: string; after: string }[] = [];
        let count = 0;
        let failure: unknown;
        get.onsuccess = () => {
            try {
                if (allowFavorites && !allowFavorites(favorites?.result?.data)) return;
                const mirror = get.result;
                const current = slots(mirror?.data?.data);
                const changed = new Set<MusicDocument>();
                for (const item of items) {
                    const entries = current.get(item.key);
                    const latest = entries?.[0]?.cover;
                    if (!entries || !latest || item.value !== latest.value || item.title !== latest.title
                        || item.charId !== latest.charId) continue;
                    current.delete(item.key);
                    for (const { song, document } of entries) {
                        song.albumPic = '';
                        changed.add(document);
                    }
                    count++;
                }
                let mirrorChanged = false;
                for (const document of changed) {
                    const { key, original } = document;
                    const after = JSON.stringify(document.body);
                    if (document.mirror) {
                        mirror.data.data[key] = after;
                        mirrorChanged = true;
                    } else {
                        localStorage.setItem(key, after);
                        writes.push({ key, before: original, after });
                    }
                }
                if (mirrorChanged) store.put(mirror);
            } catch (error) {
                failure = error;
                tx.abort();
            }
        };
        tx.onabort = () => {
            // localStorage is outside IndexedDB. Undo only our own writes on a
            // failed commit, never a newer queue written by another window.
            for (const { key, before, after } of writes) {
                try {
                    if (localStorage.getItem(key) === after) localStorage.setItem(key, before);
                } catch { /* Preserve the original failure. */ }
            }
            reject(failure ?? tx.error ?? new Error('音乐封面清理失败'));
        };
        tx.oncomplete = async () => {
            try { if (writes.length) await flushLocalDocuments(); }
            catch (error) { reject(error); return; }
            // Same-window writes do not dispatch a native storage event.
            if (typeof window !== 'undefined' && typeof StorageEvent !== 'undefined') {
                for (const { key } of writes) window.dispatchEvent(new StorageEvent('storage', { key }));
            }
            resolve(count);
        };
    });
}
