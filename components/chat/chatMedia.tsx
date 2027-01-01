import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getBlobForRef, isBlobRef } from '../../utils/blobRef';
import { hasEmojiCacheStorage, isRemoteEmoji, loadEmojiOriginal } from '../../utils/emojiOriginals';
import { resolveBuiltinRoomAssetUrl } from '../../utils/roomTemplateAssets';
import { resolveBuiltinSullyAssetUrl } from '../../utils/builtinSullyAssets';

// A group header and its normal avatar can both be mounted for custom CSS.
// Share one read and one browser image resource until the last consumer leaves.
type Resource = { listeners: Set<() => void>; url?: string; missing?: boolean; objectUrl?: string; ready?: Promise<void>; svg?: Blob; texture?: Promise<string | undefined> };
const resources = new Map<string, Resource>();

async function resolveResource(key: string, entry: Resource) {
    const remote = isRemoteEmoji(key);
    try {
        const blob = remote ? (await loadEmojiOriginal(key)).blob : await getBlobForRef(key);
        if (resources.get(key) !== entry) return;
        if (blob) {
            if (!remote && blob.type.startsWith('image/svg+xml') && blob.size <= 4096) entry.svg = blob;
            entry.objectUrl = URL.createObjectURL(blob);
            entry.url = entry.objectUrl + (remote ? new URL(key).hash : '');
        }
    } catch { /* The image element can still display a remote original without CORS. */ }
    if (remote && !entry.url) entry.url = key;
    entry.missing = !entry.url;
    entry.listeners.forEach(notify => notify());
}

function subscribe(key: string, notify: () => void) {
    let entry = resources.get(key);
    if (!entry) {
        entry = { listeners: new Set() };
        resources.set(key, entry);
        entry.ready = resolveResource(key, entry);
    }
    entry.listeners.add(notify);
    return () => {
        entry.listeners.delete(notify);
        if (entry.listeners.size) return;
        resources.delete(key);
        if (entry.objectUrl) URL.revokeObjectURL(entry.objectUrl);
    };
}

// Repeated SVG noise in a sliced border can stall the first scroll. Only
// match exact installed artwork, including copies in custom CSS. The shared
// URL and the portable decoration always point to the author's original.
async function paperTexture(blob: Blob): Promise<string | undefined> {
    try {
        if (!globalThis.crypto?.subtle) return;
        const { default: textures } = await import('../../presets/chat/silver-halo-textures.generated.json');
        if (!textures.some(item => item.size === blob.size)) return;
        const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        return textures.find(item => item.sha256 === hash)?.url;
    } catch { /* An offline cache miss or an old WebView keeps the SVG. */ }
}

// CSS declarations, avatar frames and bubble fills can all reference the same
// asset. Give the stylesheet its own lease on the in-flight read and URL.
export async function acquireChatCssImage(key: string, paper = false) {
    const release = subscribe(key, () => {});
    const entry = resources.get(key)!;
    await entry.ready;
    const texture = paper && entry.svg ? await (entry.texture ??= paperTexture(entry.svg)) : undefined;
    return { url: texture ?? entry.url, svg: entry.svg, release };
}

const noop = () => {};
export function useChatMediaUrl(value?: string | null, sticker = false) {
    const key = isBlobRef(value) || (sticker && value && isRemoteEmoji(value) && hasEmojiCacheStorage()) ? value : undefined;
    const url = useSyncExternalStore(
        useCallback(notify => key ? subscribe(key, notify) : noop, [key]),
        () => key ? resources.get(key)?.url : undefined,
        () => undefined,
    );
    if (key) return url;
    // Do not feed a multi-megabyte legacy data URL into the room URL parser.
    return value?.startsWith('data:') ? value : resolveBuiltinSullyAssetUrl(value) ?? resolveBuiltinRoomAssetUrl(value);
}

/** 令牌指向的图片在本机已经找不到。与 useChatMediaUrl 共用同一次读取，只用来区分「还没读完」和「没有了」。 */
export function useChatMediaMissing(value?: string | null) {
    const key = isBlobRef(value) ? value : undefined;
    return useSyncExternalStore(
        useCallback(notify => key ? subscribe(key, notify) : noop, [key]),
        () => !!key && !!resources.get(key)?.missing,
        () => false,
    );
}

export function ChatTokenImg({ value, ...props }: { value?: string | null } & React.ImgHTMLAttributes<HTMLImageElement>) {
    return <img src={useChatMediaUrl(value)} {...props} />;
}

// One observer per scrollport. Native loading="lazy" alone still opens every
// IndexedDB record and creates a URL before the browser can defer decoding.
type Watch = { observer: IntersectionObserver; targets: Map<Element, (near: boolean) => void> };
const watches = new WeakMap<Element, Watch>();
export function observeMessageMedia(element: Element, change: (near: boolean) => void) {
    const root = element.closest('.sully-chat-messages');
    if (!root || typeof IntersectionObserver === 'undefined') {
        change(true);
        return;
    }
    let watch = watches.get(root);
    if (!watch) {
        const targets: Watch['targets'] = new Map();
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) targets.get(entry.target)?.(entry.isIntersecting);
        }, { root, rootMargin: '480px 0px' });
        watches.set(root, watch = { targets, observer });
    }
    watch.targets.set(element, change);
    watch.observer.observe(element);
    return () => {
        watch.targets.delete(element);
        watch.observer.unobserve(element);
        if (!watch.targets.size) {
            watch.observer.disconnect();
            watches.delete(root);
        }
    };
}

// The initial size is an estimate. Release it for all newly decoded images
// together, following the tail only if the reader is still there. Chromium
// keeps its native scroll anchor for changes above a historical viewport.
const pending = new WeakMap<HTMLElement, Set<HTMLImageElement>>();
function reveal(img: HTMLImageElement) {
    const root = img.closest<HTMLElement>('.sully-chat-messages');
    if (!root || typeof requestAnimationFrame === 'undefined') {
        delete img.dataset.chatPending;
        return;
    }
    const batch = pending.get(root);
    if (batch) { batch.add(img); return; }
    const images = new Set([img]);
    pending.set(root, images);
    requestAnimationFrame(() => {
        pending.delete(root);
        if (!root.isConnected) return;
        const pinned = root.scrollHeight - root.clientHeight - root.scrollTop <= 2;
        for (const image of images) delete image.dataset.chatPending;
        if (pinned) root.scrollTop = root.scrollHeight;
    });
}

const blank = (width: number, height: number) =>
    'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`);
const photoPlaceholder = blank(200, 168);

type MessageImageProps = React.ImgHTMLAttributes<HTMLImageElement> & {
    value: string;
    eager?: boolean;
    stickerPlaceholder?: string;
};
export function MessageImage({ value, eager, stickerPlaceholder, onLoad, loading, ...props }: MessageImageProps) {
    const image = useRef<HTMLImageElement>(null);
    const [near, setNear] = useState(false);
    useEffect(() => observeMessageMedia(image.current!, setNear), []);
    const src = useChatMediaUrl(eager || near ? value : undefined, !!stickerPlaceholder);
    // The same CSS constraints apply to a blank with the original intrinsic
    // size, even after a rotation or change to the configured sticker size.
    const measured = useRef<{ value: string; placeholder: string }>();
    const placeholder = measured.current?.value === value ? measured.current.placeholder : undefined;
    return <img {...props} ref={image}
        data-chat-pending={placeholder ? undefined : stickerPlaceholder ? 'sticker' : 'photo'}
        src={src || placeholder || stickerPlaceholder || photoPlaceholder}
        loading={src ? loading : 'eager'}
        onLoad={src ? event => {
            const img = event.currentTarget;
            if (!img.naturalWidth || !img.naturalHeight || (img.currentSrc && img.currentSrc !== img.src)) return;
            if (!placeholder) {
                measured.current = { value, placeholder: blank(img.naturalWidth, img.naturalHeight) };
                reveal(img);
            }
            onLoad?.(event);
        } : undefined} />;
}
