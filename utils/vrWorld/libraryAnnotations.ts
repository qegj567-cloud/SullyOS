import type { CharacterProfile, Message, VRCardMeta, VRNovelAnnotation } from '../../types';
import { VR_DEFAULT_INTERVAL_MIN } from './constants';

export const VR_ANNOTATIONS_UPDATED = 'vr-annotations-updated';
export const VR_BOOKMARKS_UPDATED = 'vr-bookmarks-updated';

/**
 * 旧版图书馆动态卡片没有记录 annotationIds，落库时批注与 vr_card 在同一次会话末尾紧挨写入。
 * 只在 60 秒窗口 + 同书同角色同段落范围 + 摘要完全一致时做兼容关联，避免误删重读轮次的批注。
 */
const LEGACY_CARD_TIME_WINDOW_MS = 60_000;

export interface VRBookmarkSyncItem {
    charId: string;
    novelBookmarks: Record<string, number>;
}

export function annotationExcerpt(content: string): string {
    const trimmed = content.trim();
    return trimmed.length > 60 ? `${trimmed.slice(0, 60)}…` : trimmed;
}

export function rebuildLibraryCardContent(prevContent: string, nextExcerpts: string[]): string {
    const head = (prevContent || '').replace(/\n批注：(?:\n|$)[\s\S]*$/, '');
    if (nextExcerpts.length === 0) return head;
    return [head, '批注：', ...nextExcerpts.map(ex => `· ${ex}`)].join('\n');
}

export function isLibraryVRCard(message: Message | undefined | null): message is Message & { metadata: VRCardMeta } {
    if (!message || message.type !== 'vr_card') return false;
    const meta = message.metadata as VRCardMeta | undefined;
    return Boolean(meta && meta.room === 'library' && meta.novelId && !meta.userBoardPost);
}

/**
 * 在书内修改或删除单条批注时，把同一轮动态卡片（私聊与彼方首页共用）的摘要与正文同步掉，
 * 避免聊天上下文里继续留着改之前的 OOC 原话。
 */
export function syncAnnotationToLibraryCard(
    message: Message,
    before: VRNovelAnnotation,
    nextContent: string | null,
): Message | null {
    if (!isLibraryVRCard(message)) return null;
    const meta = message.metadata;
    if (message.charId !== before.authorId || meta.novelId !== before.novelId) return null;

    const nextExcerpt = nextContent === null ? null : annotationExcerpt(nextContent);

    if (Array.isArray(meta.annotationIds)) {
        const idIdx = meta.annotationIds.indexOf(before.id);
        if (idIdx === -1) return null;
        const prevRefs = Array.isArray(meta.annotationRefs) ? [...meta.annotationRefs] : [];
        const refIdx = (() => {
            const byId = prevRefs.findIndex(r => r.id === before.id);
            if (byId >= 0) return byId;
            return idIdx < prevRefs.length ? idIdx : -1;
        })();
        const prevExcerpts = Array.isArray(meta.annotationExcerpts) ? [...meta.annotationExcerpts] : [];

        const nextIds = nextExcerpt === null
            ? meta.annotationIds.filter((id: string) => id !== before.id)
            : meta.annotationIds;
        const nextRefs = nextExcerpt === null
            ? (refIdx >= 0 ? prevRefs.filter((_, i) => i !== refIdx) : prevRefs)
            : (refIdx >= 0 ? prevRefs.map((r, i) => i === refIdx ? { ...r, id: before.id, text: nextExcerpt } : r) : prevRefs);
        const nextExcerpts = prevRefs.length > 0
            ? nextRefs.map(r => r.text)
            : nextExcerpt === null
                ? prevExcerpts.filter((_, i) => i !== idIdx)
                : prevExcerpts.map((ex, i) => i === idIdx ? nextExcerpt : ex);

        return {
            ...message,
            content: rebuildLibraryCardContent(message.content, nextExcerpts),
            metadata: {
                ...meta,
                annotationIds: nextIds,
                annotationRefs: nextRefs,
                annotationExcerpts: nextExcerpts,
            },
        };
    }

    // 兼容未写入 annotationIds 的旧卡片
    const range = meta.segRange;
    if (!Array.isArray(range) || before.segIdx < range[0] || before.segIdx >= range[1]) return null;
    if (Math.abs((message.timestamp || 0) - before.createdAt) > LEGACY_CARD_TIME_WINDOW_MS) return null;

    const oldExcerpt = annotationExcerpt(before.content);
    const prevRefs = Array.isArray(meta.annotationRefs) ? [...meta.annotationRefs] : [];
    const prevExcerpts = Array.isArray(meta.annotationExcerpts) ? [...meta.annotationExcerpts] : [];
    const refIdx = prevRefs.findIndex(r => r.segIdx === before.segIdx && r.text === oldExcerpt);
    const exIdx = prevExcerpts.indexOf(oldExcerpt);
    if (refIdx === -1 && exIdx === -1) return null;

    const nextRefs = refIdx === -1
        ? prevRefs
        : nextExcerpt === null
            ? prevRefs.filter((_, i) => i !== refIdx)
            : prevRefs.map((r, i) => i === refIdx ? { ...r, id: before.id, text: nextExcerpt } : r);
    const nextExcerpts = prevRefs.length > 0 && refIdx >= 0
        ? nextRefs.map(r => r.text)
        : exIdx === -1
            ? prevExcerpts
            : nextExcerpt === null
                ? prevExcerpts.filter((_, i) => i !== exIdx)
                : prevExcerpts.map((ex, i) => i === exIdx ? nextExcerpt : ex);

    return {
        ...message,
        content: rebuildLibraryCardContent(message.content, nextExcerpts),
        metadata: {
            ...meta,
            annotationRefs: nextRefs,
            annotationExcerpts: nextExcerpts,
        },
    };
}

export function matchDeletedCardAnnotationIds(
    cards: Message[],
    novelAnnotations: VRNovelAnnotation[],
): Set<string> {
    const toDelete = new Set<string>();
    const byId = new Map(novelAnnotations.map(a => [a.id, a]));

    for (const card of cards) {
        if (!isLibraryVRCard(card)) continue;
        const meta = card.metadata;

        if (Array.isArray(meta.annotationIds)) {
            for (const id of meta.annotationIds) {
                const ann = byId.get(id);
                if (ann && ann.authorId === card.charId && ann.novelId === meta.novelId) {
                    toDelete.add(id);
                }
            }
            continue;
        }

        const range = meta.segRange;
        if (!Array.isArray(range)) continue;
        const candidates = novelAnnotations.filter(a =>
            !toDelete.has(a.id)
            && a.novelId === meta.novelId
            && a.authorId === card.charId
            && a.segIdx >= range[0]
            && a.segIdx < range[1]
            && Math.abs((card.timestamp || 0) - a.createdAt) <= LEGACY_CARD_TIME_WINDOW_MS,
        );
        if (!candidates.length) continue;

        if (Array.isArray(meta.annotationRefs) && meta.annotationRefs.length > 0) {
            for (const ref of meta.annotationRefs) {
                const hit = candidates.find(a =>
                    !toDelete.has(a.id)
                    && a.segIdx === ref.segIdx
                    && annotationExcerpt(a.content) === ref.text,
                );
                if (hit) toDelete.add(hit.id);
            }
        } else if (Array.isArray(meta.annotationExcerpts) && meta.annotationExcerpts.length > 0) {
            for (const ex of meta.annotationExcerpts) {
                const hit = candidates.find(a => !toDelete.has(a.id) && annotationExcerpt(a.content) === ex);
                if (hit) toDelete.add(hit.id);
            }
        }
    }

    return toDelete;
}

/**
 * 只有当角色在这本书的书签还停在被删动态刚读完的末尾时才往回退，
 * 角色已经继续往后读过新一轮时不动书签；批量同删连续多轮时按倒序逐级退回起点。
 */
export function computeRewoundBookmark(
    currentBookmark: number | undefined,
    deletedCardsForCharNovel: Message[],
): number | null {
    if (typeof currentBookmark !== 'number' || !Number.isFinite(currentBookmark)) return null;
    const ranges = deletedCardsForCharNovel
        .filter(isLibraryVRCard)
        .map(c => ({
            ts: c.timestamp || 0,
            from: c.metadata.segRange?.[0],
            to: c.metadata.segRange?.[1],
        }))
        .filter((r): r is { ts: number; from: number; to: number } =>
            typeof r.from === 'number' && Number.isInteger(r.from)
            && typeof r.to === 'number' && Number.isInteger(r.to)
            && r.from >= 0 && r.to > r.from,
        )
        .sort((a, b) => (b.ts - a.ts) || (b.to - a.to));

    let bm = currentBookmark;
    for (const r of ranges) {
        if (bm === r.to) bm = r.from;
    }
    return bm !== currentBookmark ? bm : null;
}

export function stripDanglingAnnotationTargets(
    annotations: VRNovelAnnotation[],
    removedIds: ReadonlySet<string>,
): VRNovelAnnotation[] {
    const cleaned: VRNovelAnnotation[] = [];
    for (const ann of annotations) {
        if (removedIds.has(ann.id)) continue;
        if (ann.targetAnnotationId && removedIds.has(ann.targetAnnotationId)) {
            const { targetAnnotationId: _removed, ...rest } = ann;
            cleaned.push(rest);
        }
    }
    return cleaned;
}

export interface LibraryCardDeletionEffects {
    changedCharacters: CharacterProfile[];
    bookmarkUpdates: VRBookmarkSyncItem[];
    touchedNovelIds: string[];
}

/**
 * 在删除消息的同一读写事务里联动清理书内批注，并按需回退角色书签。
 * 所有 IndexedDB 请求均在回调内同步串联，保证事务不提前提交。
 */
export function applyLibraryCardDeletionsInTx(
    annStore: IDBObjectStore | null,
    charStore: IDBObjectStore | null,
    deletedMessages: Message[],
    options: { rewindBookmarks: boolean },
): LibraryCardDeletionEffects {
    const effects: LibraryCardDeletionEffects = {
        changedCharacters: [],
        bookmarkUpdates: [],
        touchedNovelIds: [],
    };
    const libraryCards = deletedMessages.filter(isLibraryVRCard);
    if (!libraryCards.length) return effects;

    const byNovel = new Map<string, Message[]>();
    for (const card of libraryCards) {
        const novelId = card.metadata.novelId!;
        const list = byNovel.get(novelId) || [];
        list.push(card);
        byNovel.set(novelId, list);
    }

    if (annStore) {
        for (const [novelId, cards] of byNovel.entries()) {
            const req = annStore.index('novelId').getAll(novelId);
            req.onsuccess = () => {
                const all = (req.result || []) as VRNovelAnnotation[];
                const removedIds = matchDeletedCardAnnotationIds(cards, all);
                if (!removedIds.size) return;
                effects.touchedNovelIds.push(novelId);
                for (const id of removedIds) annStore.delete(id);
                for (const cleaned of stripDanglingAnnotationTargets(all, removedIds)) {
                    annStore.put(cleaned);
                }
            };
        }
    }

    if (options.rewindBookmarks && charStore) {
        const byChar = new Map<string, Map<string, Message[]>>();
        for (const card of libraryCards) {
            const novelId = card.metadata.novelId!;
            let novelMap = byChar.get(card.charId);
            if (!novelMap) {
                novelMap = new Map();
                byChar.set(card.charId, novelMap);
            }
            const arr = novelMap.get(novelId) || [];
            arr.push(card);
            novelMap.set(novelId, arr);
        }

        for (const [charId, novelMap] of byChar.entries()) {
            const req = charStore.get(charId);
            req.onsuccess = () => {
                const char = req.result as CharacterProfile | undefined;
                if (!char?.vrState?.novelBookmarks) return;
                const prevBm = char.vrState.novelBookmarks;
                let nextBm: Record<string, number> | null = null;
                for (const [novelId, cards] of novelMap.entries()) {
                    const rewound = computeRewoundBookmark(prevBm[novelId], cards);
                    if (rewound !== null) {
                        nextBm = nextBm || { ...prevBm };
                        nextBm[novelId] = rewound;
                    }
                }
                if (!nextBm) return;
                const nextChar: CharacterProfile = {
                    ...char,
                    vrState: {
                        ...(char.vrState || { enabled: false, intervalMinutes: VR_DEFAULT_INTERVAL_MIN }),
                        novelBookmarks: nextBm,
                    },
                };
                charStore.put(nextChar);
                effects.changedCharacters.push(nextChar);
                effects.bookmarkUpdates.push({ charId, novelBookmarks: nextBm });
            };
        }
    }

    return effects;
}

export function announceLibraryDeletionEffects(effects: LibraryCardDeletionEffects): void {
    if (typeof window === 'undefined') return;
    if (effects.touchedNovelIds.length > 0) {
        window.dispatchEvent(new CustomEvent(VR_ANNOTATIONS_UPDATED, {
            detail: { novelIds: effects.touchedNovelIds },
        }));
    }
    if (effects.bookmarkUpdates.length > 0) {
        window.dispatchEvent(new CustomEvent(VR_BOOKMARKS_UPDATED, {
            detail: { updates: effects.bookmarkUpdates },
        }));
    }
}
