import { DB, openDB } from './db';
import { getBlobForRef, isBlobRef, putImageBlob } from './blobRef';
import { dataUrlToBlob } from '@rei-standard/blob-store';
import sully from '../presets/appearance/sully.json';
import { sullyAssetUrl } from './builtinAppearance';

type Icons = Record<string, string>;
// Byte fingerprints of the shipped artwork, not a guess based on theme colours.
const anchors = {
    chat: '3f7a29d01156a1f02293152ed3e8c45a371c36805de10658b9820278fc7c362c',
    character: '36359153b51e0e9e59e1e11a7fffb9c106c984f92ef28b91bb305ee550fd0722',
    appearance: '05513bb64cc802fe7a0ca756e1840f4d31b09422d63218a828215298e50afa9a',
} as const;
const iconHashes = {
    friend_feed: 'c2d71035acaf4124c2a38ed081e6322ec66e05289083920facb72acb260ebfce',
    companion: '682f6a48312a9dbaa8f87113de7d07913f2adf78419a621edee429b084d99b65',
    space_manager: '29afb682fc1db57cd61a5683282a9e16e37c1443c8227791236a4f5d0af8b5f6',
    app_manager: 'd01cce64854d6f6e4424a88bfcdbabe63bac1048f594c2f6bb7fe67198492497',
    life_record: '98c728339c85c8cb4f8af2ad3f0303d5d4ea81363a2efaabaa7f44d1183fafae',
    desktop_pet: '78a61cd4c855ebd7df8b429a787a08614db7c64dbcc6d74f05f308109533e0f2',
} as const satisfies Partial<Record<keyof typeof sully.customIcons, string>>;
type IconId = keyof typeof iconHashes;
const anchorIds = Object.keys(anchors) as Array<keyof typeof anchors>;
const iconIds = Object.keys(iconHashes) as IconId[];

/** Preserve the original Bibi opt-out. Removing one icon must not disable the others. */
export function sullyIconUpgradeKey(appId: string) {
    if (!Object.prototype.hasOwnProperty.call(iconHashes, appId)) return undefined;
    return `builtin_sully_${appId === 'friend_feed' ? 'bibi' : appId}_icon_v1`;
}

async function fingerprint(blob: Blob) {
    const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

export function mergeSullyIcons(current: Icons, snapshot: Icons, added: Icons): Icons {
    if (anchorIds.some(key => current[key] !== snapshot[key])) return current;
    const next = { ...current };
    for (const [id, ref] of Object.entries(added)) {
        if (!current[id] && current[id] === snapshot[id]) next[id] = ref;
    }
    return next;
}

async function matchesOriginal(key: keyof typeof anchors, value?: string) {
    if (!value) return false;
    const path = sully.customIcons[key];
    if (value === path || value === sullyAssetUrl(path)) return true;
    // Only read local bytes. Never fetch a user's custom image URL to identify a theme.
    const blob = isBlobRef(value) ? await getBlobForRef(value) : value.startsWith('data:') ? dataUrlToBlob(value) : null;
    return blob ? await fingerprint(blob) === anchors[key] : false;
}

/** Only empty slots are eligible. Failed assets stay pending for the next launch. */
export async function upgradeBuiltinSullyIcons(snapshot: Icons): Promise<Icons> {
    const missing = iconIds.filter(id => !snapshot[id]);
    if (!missing.length || anchorIds.filter(key => snapshot[key]).length < 2) return {};
    const pending = await Promise.all(missing.map(async id => {
        const marker = sullyIconUpgradeKey(id)!;
        return await DB.getAsset(marker) ? null : { id, marker };
    }));
    if (!pending.some(Boolean)) return {};
    const matches = await Promise.allSettled(anchorIds.map(key => matchesOriginal(key, snapshot[key])));
    if (matches.filter(result => result.status === 'fulfilled' && result.value).length < 2) return {};

    const added: Icons = {};
    await Promise.allSettled(pending.map(async target => {
        if (!target) return;
        const stored = await backfillIcon(target.id, target.marker, snapshot);
        if (stored) added[target.id] = stored;
    }));
    return added;
}

async function backfillIcon(id: IconId, marker: string, snapshot: Icons): Promise<string | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let blob: Blob;
    try {
        const response = await fetch(sullyAssetUrl(sully.customIcons[id]), { signal: controller.signal });
        if (!response.ok) throw new Error('Builtin icon unavailable');
        blob = await response.blob();
        if (!blob.type.startsWith('image/') || await fingerprint(blob) !== iconHashes[id]) throw new Error('Builtin icon verification failed');
    } finally { clearTimeout(timeout); }
    const stored = await putImageBlob(blob);
    const db = await openDB();
    // Recheck current persisted values in the same transaction as the write, so a
    // second tab, theme switch or manual icon edit wins over a delayed download.
    return new Promise((resolve, reject) => {
        const tx = db.transaction('assets', 'readwrite'), store = tx.objectStore('assets');
        const expected: Record<string, string | null> = { [marker]: null };
        for (const key of [id, ...anchorIds]) expected['icon_' + key] = snapshot[key] || null;
        let remaining = Object.keys(expected).length, unchanged = true, committed = false;
        for (const [key, value] of Object.entries(expected)) {
            const request = store.get(key);
            request.onsuccess = () => {
                if ((request.result?.data || null) !== value) unchanged = false;
                if (--remaining === 0 && unchanged) {
                    store.put({ id: 'icon_' + id, data: stored });
                    store.put({ id: marker, data: '1' });
                    committed = true;
                }
            };
        }
        tx.oncomplete = () => resolve(committed ? stored : null);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Builtin icon upgrade aborted'));
    });
}
