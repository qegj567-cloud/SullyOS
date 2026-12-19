import {useMemo, useState} from 'react';
import type {Emoji} from '../types';

export const EMOJI_THUMBNAIL_CACHE_LIMIT = 120;

/** Retain recently viewed img nodes, not a second copy of the image library.
 * The current page comes first; hidden entries retain their decoded image and
 * object URL. Eviction/unmount lets TokenImg release its own Blob URL as usual.
 */
export function useEmojiThumbnailCache(visible: Emoji[], library: Emoji[]): Emoji[] {
    const [retained, setRetained] = useState<Emoji[]>([]);
    // 打开表情面板前不用为整库建索引。打字不改变当前页或图库时复用上次核对结果。
    const hasRetained = retained.length > 0;
    const available = useMemo(() => hasRetained
        ? new Map(library.map(emoji => [emoji.name, emoji])) : null, [hasRetained, library]);
    const next = useMemo(() => {
        if (!available) return visible.length ? visible : retained;
        const currentNames = new Set(visible.map(emoji => emoji.name));
        const result = [...visible];
        for (const previous of retained) {
            if (result.length >= EMOJI_THUMBNAIL_CACHE_LIMIT) break;
            if (currentNames.has(previous.name)) continue;
            const current = available.get(previous.name);
            // Drop removed/replaced images even while their category is hidden.
            // A replacement is loaded only when its page is actually visited.
            if (current?.url === previous.url) result.push(current);
        }
        return result.length === retained.length && result.every((emoji, i) => emoji === retained[i])
            ? retained : result;
    }, [visible, retained, available]);
    if (next === retained) return retained;
    // Adjust during render so a deleted or replaced image cannot appear for one
    // committed frame while an effect catches up. No reads/URL creation here.
    setRetained(next);
    return next;
}
