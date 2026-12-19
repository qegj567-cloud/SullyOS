import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { getBlobForRef, isBlobRef, useBlobRefUrl } from '../../utils/blobRef';

// Retain only small, already displayed images across a trip into an app.
// Live views own their URLs. Only idle URLs count against the return budget.
const IDLE_LIMIT = 48;
const IDLE_BYTES = 4 * 1024 * 1024;
type Entry = {
    listeners: Set<() => void>;
    url?: string | null;
    bytes: number;
};

export function createLauncherImages() {
    const entries = new Map<string, Entry>();
    const idle = new Set<string>();
    let bytes = 0;

    function release(key: string) {
        const entry = entries.get(key)!;
        if (idle.delete(key)) bytes -= entry.bytes;
        if (entry.url) URL.revokeObjectURL(entry.url);
        entries.delete(key);
    }

    function subscribe(key: string, listener: () => void) {
        let entry = entries.get(key);
        if (!entry) {
            const pending: Entry = { listeners: new Set(), bytes: 0 };
            entries.set(key, entry = pending);
            void getBlobForRef(key).then(blob => {
                // A late read from a previous layout must never repopulate it.
                if (entries.get(key) !== pending) return;
                pending.url = blob ? URL.createObjectURL(blob) : null;
                pending.bytes = blob?.size ?? 0;
            }).catch(() => { pending.url = null; }).then(() => {
                pending.listeners.forEach(notify => notify());
            });
        }
        if (idle.delete(key)) bytes -= entry.bytes;
        entry.listeners.add(listener);
        return () => {
            if (entries.get(key) !== entry) return;
            entry.listeners.delete(listener);
            if (entry.listeners.size) return;
            if (!entry.url || entry.bytes > IDLE_BYTES) {
                release(key);
                return;
            }
            idle.add(key);
            bytes += entry.bytes;
            for (const oldest of idle) {
                if (idle.size <= IDLE_LIMIT && bytes <= IDLE_BYTES) break;
                release(oldest);
            }
        };
    }

    return {
        get: (key: string) => entries.get(key)?.url,
        subscribe,
        clear: () => entries.forEach((_, key) => release(key)),
    };
}

export const LauncherImages = createContext<ReturnType<typeof createLauncherImages> | null>(null);

// PhoneShell outlives the grid, but not a session. Drop references on lock,
// icon replacement or a change to widget photos (including restored backups).
export function useLauncherImages(icons: object, widgets: object | undefined, locked: boolean) {
    const cache = useMemo(createLauncherImages, [icons, widgets, locked]);
    useEffect(() => cache.clear, [cache]);
    return cache;
}

const noop = () => {};
export function useLauncherImage(value?: string) {
    const cache = useContext(LauncherImages);
    const key = cache && isBlobRef(value) ? value : undefined;
    const direct = useBlobRefUrl(key ? undefined : value);
    const subscribe = useCallback((listener: () => void) =>
        cache && key ? cache.subscribe(key, listener) : noop, [cache, key]);
    const snapshot = useCallback(() => key ? cache?.get(key) : undefined, [cache, key]);
    const url = useSyncExternalStore(subscribe, snapshot, snapshot);
    return key ? { src: url ?? undefined, pending: url === undefined } : { src: direct, pending: false };
}
