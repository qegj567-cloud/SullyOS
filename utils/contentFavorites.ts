import type { GalleryImage, Message } from '../types';
import { DB } from './db';
import { migrateDataUrlToRef } from './blobRef';
import { readFavoritesIndex } from './favoritesIndex';
import { markSaveFailure } from './saveFailureNotice';

export const CONTENT_FAVORITES_INDEX_ASSET_ID = 'content_favorites_index_v1';
export const CONTENT_FAVORITES_CHANGED_EVENT = 'sully:content-favorites-changed';

export type ContentFavoriteReference =
    // groupId：群聊里的图片，跳回原聊天时去群聊而不是 charId 的私聊
    | { source: 'chat'; charId: string; messageId: number; groupId?: string }
    | { source: 'gallery'; charId: string; galleryImageId: string }
    | { source: 'favorite_asset'; assetId: string };

export interface ChatFavoriteSnapshot {
    role: Message['role'];
    type: Message['type'];
    content: string;
    timestamp: number;
    replyTo?: Message['replyTo'];
}

interface ContentFavoriteBase {
    id: string;
    charId: string;
    charName: string;
    sourceTimestamp: number;
    favoritedAt: number;
    /** 群聊收藏的单条发言人；charName 此时是群名。 */
    senderName?: string;
}

export interface ChatContentFavorite extends ContentFavoriteBase {
    kind: 'chat';
    messageId: number;
    /** 来自群聊时有值；charId 是锚点消息的发言人编号（用户发的是 'user'），charName 是群名。 */
    groupId?: string;
    /** 文字/卡片的轻量收藏副本；不包含 metadata，更不用于图片消息。 */
    snapshot?: ChatFavoriteSnapshot;
    /** 合并收藏的当时快照；图片使用 blobref，不把 Base64 塞进索引。 */
    conversation?: Array<ChatFavoriteSnapshot & { messageId: number; senderName: string }>;
}

export interface ImageContentFavorite extends ContentFavoriteBase {
    kind: 'image';
    /** 仅保存不可逆短指纹用于去重，不保存 URL、Base64、Blob 或图片副本。 */
    fingerprint: string;
    references: ContentFavoriteReference[];
}

export type ContentFavorite = ChatContentFavorite | ImageContentFavorite;

export type ResolvedContentFavorite =
    | { favorite: ChatContentFavorite; message: Message | null; sourceAvailable: boolean }
    | { favorite: ImageContentFavorite; imageUrl: string | null; reference: ContentFavoriteReference | null };

interface ContentFavoritesIndex {
    version: 1;
    items: ContentFavorite[];
}

let writeQueue: Promise<unknown> = Promise.resolve();

const withWriteLock = async <T>(work: () => Promise<T>): Promise<T> => {
    const next = writeQueue.then(work, work);
    writeQueue = next.catch(() => undefined);
    return next;
};

const normalizeTimestamp = (value: unknown, fallback: number): number => (
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
);

const compactHash = (input: string): string => {
    let a = 0x811c9dc5;
    let b = 0x9e3779b9;
    for (let index = 0; index < input.length; index++) {
        const code = input.charCodeAt(index);
        a = Math.imul(a ^ code, 0x01000193);
        b = Math.imul(b ^ code, 0x85ebca6b);
    }
    return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
};

const referenceKey = (reference: ContentFavoriteReference): string => (
    reference.source === 'chat'
        ? `chat:${reference.charId}:${reference.messageId}`
        : reference.source === 'gallery'
            ? `gallery:${reference.charId}:${reference.galleryImageId}`
            : `favorite_asset:${reference.assetId}`
);

const sanitizeReference = (value: unknown): ContentFavoriteReference | null => {
    if (!value || typeof value !== 'object') return null;
    const reference = value as Partial<ContentFavoriteReference> & Record<string, unknown>;
    if (reference.source === 'chat'
        && typeof reference.charId === 'string'
        && typeof reference.messageId === 'number'
        && Number.isSafeInteger(reference.messageId)) {
        return { source: 'chat', charId: reference.charId, messageId: reference.messageId,
            ...(typeof reference.groupId === 'string' && reference.groupId ? { groupId: reference.groupId } : {}) };
    }
    if (reference.source === 'gallery'
        && typeof reference.charId === 'string'
        && typeof reference.galleryImageId === 'string'
        && reference.galleryImageId) {
        return { source: 'gallery', charId: reference.charId, galleryImageId: reference.galleryImageId };
    }
    if (reference.source === 'favorite_asset'
        && typeof reference.assetId === 'string'
        && reference.assetId) {
        return { source: 'favorite_asset', assetId: reference.assetId };
    }
    return null;
};

const sanitizeSnapshot = (value: unknown): ChatFavoriteSnapshot | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const snapshot = value as Partial<ChatFavoriteSnapshot>;
    if (snapshot.role !== 'user' && snapshot.role !== 'assistant' && snapshot.role !== 'system') return undefined;
    if (typeof snapshot.type !== 'string' || typeof snapshot.content !== 'string') return undefined;
    return {
        role: snapshot.role,
        type: snapshot.type as Message['type'],
        content: snapshot.content,
        timestamp: normalizeTimestamp(snapshot.timestamp, Date.now()),
        replyTo: snapshot.replyTo && typeof snapshot.replyTo === 'object' ? snapshot.replyTo : undefined,
    };
};

const sanitizeFavorite = (value: unknown): ContentFavorite | null => {
    if (!value || typeof value !== 'object') return null;
    const item = value as Partial<ContentFavorite> & Record<string, unknown>;
    if (typeof item.id !== 'string' || !item.id) return null;
    if (typeof item.charId !== 'string' || typeof item.charName !== 'string') return null;
    const now = Date.now();
    const base = {
        id: item.id,
        charId: item.charId,
        charName: item.charName || '未知角色',
        sourceTimestamp: normalizeTimestamp(item.sourceTimestamp, now),
        favoritedAt: normalizeTimestamp(item.favoritedAt, now),
        ...(typeof item.senderName === 'string' && item.senderName ? { senderName: item.senderName } : {}),
    };
    if (item.kind === 'chat' && typeof item.messageId === 'number' && Number.isSafeInteger(item.messageId)) {
        const conversation = Array.isArray(item.conversation) ? item.conversation.flatMap(entry => {
            const snapshot = sanitizeSnapshot(entry);
            return snapshot && Number.isSafeInteger(entry.messageId) && typeof entry.senderName === 'string'
                ? [{ ...snapshot, messageId: entry.messageId, senderName: entry.senderName }] : [];
        }) : undefined;
        return { ...base, kind: 'chat', messageId: item.messageId, snapshot: sanitizeSnapshot(item.snapshot),
            ...(typeof item.groupId === 'string' && item.groupId ? { groupId: item.groupId } : {}),
            ...(conversation?.length ? { conversation } : {}) };
    }
    if (item.kind === 'image' && typeof item.fingerprint === 'string') {
        const seen = new Set<string>();
        const references = (Array.isArray(item.references) ? item.references : [])
            .map(sanitizeReference)
            .filter((reference): reference is ContentFavoriteReference => {
                if (!reference) return false;
                const key = referenceKey(reference);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
        if (!references.length) return null;
        return { ...base, kind: 'image', fingerprint: item.fingerprint, references };
    }
    return null;
};

const loadIndex = async (): Promise<ContentFavorite[]> => (
    (await readFavoritesIndex(CONTENT_FAVORITES_INDEX_ASSET_ID)).map(sanitizeFavorite).filter((item): item is ContentFavorite => !!item)
);

const saveIndex = async (items: ContentFavorite[]): Promise<void> => {
    await DB.saveAssetRaw(CONTENT_FAVORITES_INDEX_ASSET_ID, { version: 1, items } satisfies ContentFavoritesIndex);
};

const notifyChanged = () => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CONTENT_FAVORITES_CHANGED_EVENT));
};

export const makeChatContentFavoriteId = (charId: string, messageId: number): string => (
    `chat_${compactHash(`${charId}\u0000${messageId}`)}`
);

export const imageFingerprint = (imageUrl: string): string => compactHash(imageUrl.trim());

export const makeImageContentFavoriteId = (imageUrl: string): string => `image_${imageFingerprint(imageUrl)}`;

export const favoriteImageAssetId = (fingerprint: string): string => `content_favorite_image_${fingerprint}`;

export const contentFavoriteIdForMessage = (message: Pick<Message, 'id' | 'charId' | 'type' | 'content'>): string => (
    message.type === 'image'
        ? makeImageContentFavoriteId(message.content)
        : makeChatContentFavoriteId(message.charId, message.id)
);

export const sortContentFavorites = (items: ContentFavorite[]): ContentFavorite[] => (
    [...items].sort((a, b) => b.sourceTimestamp - a.sourceTimestamp || b.favoritedAt - a.favoritedAt || b.id.localeCompare(a.id))
);

/** Lists compact favorites metadata; chat snapshots are small, while image bodies stay outside the index. 读取失败时抛出，不返回空列表。 */
export const listContentFavorites = async (): Promise<ContentFavorite[]> => sortContentFavorites(await loadIndex());

export const getContentFavoriteById = async (id: string): Promise<ContentFavorite | null> => (
    (await loadIndex()).find(item => item.id === id) || null
);

interface ConversationOwner {
    /** 私聊是角色编号；群聊是锚点消息的发言人编号。 */
    charId: string;
    /** 私聊是角色名；群聊是群名。 */
    charName: string;
    groupId?: string;
}

const saveConversation = async (
    selectedMessages: Message[], owner: ConversationOwner, senderNameOf: (message: Message) => string,
): Promise<ChatContentFavorite> => withWriteLock(async () => {
    const selected = [...new Map(selectedMessages.filter(message => Number.isSafeInteger(message.id))
        .map(message => [message.id, message])).values()].sort((a, b) => a.id - b.id);
    if (!selected.length) throw new Error('请先选择要收藏的聊天消息');
    const conversation = await Promise.all(selected.map(async message => ({
        messageId: message.id, senderName: senderNameOf(message),
        role: message.role, type: message.type,
        content: message.type === 'image' && message.content.startsWith('data:')
            ? await migrateDataUrlToRef(message.content) : message.content,
        timestamp: message.timestamp, replyTo: message.replyTo,
    })));
    const current = await loadIndex();
    const id = `conversation_${compactHash(JSON.stringify([owner.groupId ?? owner.charId, selected.map(message => message.id)]))}`;
    const favorite: ChatContentFavorite = {
        id, kind: 'chat', charId: owner.groupId ? selected[0].charId : owner.charId, charName: owner.charName, messageId: selected[0].id,
        ...(owner.groupId ? { groupId: owner.groupId } : {}),
        sourceTimestamp: selected[0].timestamp, favoritedAt: current.find(item => item.id === id)?.favoritedAt || Date.now(),
        conversation,
        snapshot: { role: 'system', type: 'text', timestamp: selected[0].timestamp,
            content: conversation.map(message => `${message.senderName}：${message.type === 'image' ? '[图片]' : message.content}`).join('\n') },
    };
    await saveIndex([favorite, ...current.filter(item => item.id !== id)]);
    notifyChanged();
    return favorite;
});

/** Only accepts messages from the current conversation; a repeated selection is idempotent. */
export const saveConversationContentFavorite = async (
    messages: Message[], charId: string, charName: string, userName: string,
): Promise<ChatContentFavorite> => saveConversation(
    messages.filter(message => message.charId === charId),
    { charId, charName },
    message => message.role === 'user' ? (userName || '我') : message.role === 'assistant' ? charName : '系统',
);

/** 群聊多选合并收藏：只收这个群的消息，每条带上发言人名。 */
export const saveGroupConversationContentFavorite = async (
    messages: Message[], group: { id: string; name: string }, senderNameOf: (message: Message) => string,
): Promise<ChatContentFavorite> => saveConversation(
    messages.filter(message => message.groupId === group.id),
    { charId: '', charName: group.name, groupId: group.id },
    senderNameOf,
);

/** 群聊调用时 charName 传群名，group 带上发言人名。 */
export const saveMessageContentFavorite = async (
    message: Message,
    charName: string,
    group?: { senderName: string },
): Promise<ContentFavorite> => withWriteLock(async () => {
    const groupFields = group && message.groupId ? { senderName: group.senderName } : {};
    const now = Date.now();
    const current = await loadIndex();
    const id = contentFavoriteIdForMessage(message);
    const existing = current.find(item => item.id === id);

    let favorite: ContentFavorite;
    let obsoleteImageAssetIds: string[] = [];
    if (message.type === 'image') {
        const reference: ContentFavoriteReference = { source: 'chat', charId: message.charId, messageId: message.id,
            ...(message.groupId ? { groupId: message.groupId } : {}) };
        const linkedGalleryImage = await DB.findGalleryImageBySourceMessageId(message.charId, message.id).catch(() => null)
            || await DB.findGalleryImageByUrl(message.charId, message.content).catch(() => null);
        const existingReferences = existing?.kind === 'image' ? existing.references : [];
        obsoleteImageAssetIds = existingReferences
            .filter((candidate): candidate is Extract<ContentFavoriteReference, { source: 'favorite_asset' }> => candidate.source === 'favorite_asset')
            .map(candidate => candidate.assetId);
        const previousReferences = existingReferences.filter(candidate => candidate.source !== 'favorite_asset');
        const references = [
            ...previousReferences,
            reference,
            ...(linkedGalleryImage
                ? [{ source: 'gallery' as const, charId: linkedGalleryImage.charId, galleryImageId: linkedGalleryImage.id }]
                : []),
        ].filter((candidate, index, all) => (
            all.findIndex(other => referenceKey(other) === referenceKey(candidate)) === index
        ));
        favorite = {
            id,
            kind: 'image',
            fingerprint: imageFingerprint(message.content),
            references,
            charId: message.charId,
            charName: charName || '未知角色',
            sourceTimestamp: normalizeTimestamp(message.timestamp, now),
            favoritedAt: existing?.favoritedAt || now,
            ...groupFields,
        };
    } else {
        favorite = {
            id,
            kind: 'chat',
            messageId: message.id,
            charId: message.charId,
            charName: charName || '未知角色',
            sourceTimestamp: normalizeTimestamp(message.timestamp, now),
            favoritedAt: existing?.favoritedAt || now,
            ...(message.groupId ? { groupId: message.groupId } : {}),
            ...groupFields,
            snapshot: {
                role: message.role,
                type: message.type,
                content: message.content,
                timestamp: message.timestamp,
                replyTo: message.replyTo,
            },
        };
    }

    await saveIndex([favorite, ...current.filter(item => item.id !== id)]);
    await Promise.all(obsoleteImageAssetIds.map(assetId => DB.deleteAsset(assetId).catch(() => undefined)));
    notifyChanged();
    return favorite;
});

export const saveGalleryImageContentFavorite = async (
    image: GalleryImage,
    charName: string,
): Promise<ImageContentFavorite> => withWriteLock(async () => {
    const now = Date.now();
    const current = await loadIndex();
    const id = makeImageContentFavoriteId(image.url);
    const existing = current.find(item => item.id === id);
    const existingReferences = existing?.kind === 'image' ? existing.references : [];
    const obsoleteImageAssetIds = existingReferences
        .filter((candidate): candidate is Extract<ContentFavoriteReference, { source: 'favorite_asset' }> => candidate.source === 'favorite_asset')
        .map(candidate => candidate.assetId);
    const linkedMessage = typeof image.sourceMessageId === 'number'
        ? await DB.getMessageById(image.sourceMessageId).catch(() => null)
        : await DB.findImageMessageByUrl(image.charId, image.url).catch(() => null);
    const referenceCandidates: ContentFavoriteReference[] = [
        ...existingReferences.filter(candidate => candidate.source !== 'favorite_asset'),
        { source: 'gallery' as const, charId: image.charId, galleryImageId: image.id },
        ...(linkedMessage?.charId === image.charId && linkedMessage.type === 'image' && linkedMessage.content === image.url
            ? [{ source: 'chat' as const, charId: image.charId, messageId: linkedMessage.id }]
            : []),
    ];
    const references = referenceCandidates.filter((candidate, index, all) => (
        all.findIndex(other => referenceKey(other) === referenceKey(candidate)) === index
    ));
    const favorite: ImageContentFavorite = {
        id,
        kind: 'image',
        fingerprint: imageFingerprint(image.url),
        references,
        charId: image.charId,
        charName: charName || '未知角色',
        sourceTimestamp: normalizeTimestamp(image.timestamp, now),
        favoritedAt: existing?.favoritedAt || now,
    };
    await saveIndex([favorite, ...current.filter(item => item.id !== id)]);
    await Promise.all(obsoleteImageAssetIds.map(assetId => DB.deleteAsset(assetId).catch(() => undefined)));
    notifyChanged();
    return favorite;
});

export const removeContentFavoriteById = async (id: string): Promise<boolean> => withWriteLock(async () => {
    const current = await loadIndex();
    const existing = current.find(item => item.id === id);
    if (!existing) return false;
    await saveIndex(current.filter(item => item.id !== id));
    if (existing.kind === 'image') {
        await Promise.all(existing.references
            .filter((reference): reference is Extract<ContentFavoriteReference, { source: 'favorite_asset' }> => reference.source === 'favorite_asset')
            .map(reference => DB.deleteAsset(reference.assetId).catch(() => undefined)));
    }
    notifyChanged();
    return true;
});

interface FavoriteImageAsset {
    version: 1;
    imageUrl: string;
    savedAt: number;
}

/** 引用指向的图片；原图已不在或是空的（仅恢复过文字备份）时为 null，读取失败时抛出。 */
const readImageReference = async (reference: ContentFavoriteReference): Promise<string | null> => {
    if (reference.source === 'favorite_asset') {
        const raw = await DB.getAssetRaw(reference.assetId) as Partial<FavoriteImageAsset> | null;
        return typeof raw?.imageUrl === 'string' && raw.imageUrl ? raw.imageUrl : null;
    }
    if (reference.source === 'gallery') {
        const image = await DB.getGalleryImageById(reference.galleryImageId);
        return image?.charId === reference.charId ? image.url || null : null;
    }
    const message = await DB.getMessageById(reference.messageId);
    return message?.charId === reference.charId && message.type === 'image' ? message.content || null : null;
};

type DeletionIntent<T> = { ids?: T[]; charId?: string };

/** 删除入口很多，没有自行处理失败的由全局提示条说明原因。 */
const deletionBlocked = (message: string, cause?: unknown) => markSaveFailure(new Error(message, { cause }), message);

const referenceMatchesDeletion = (
    reference: ContentFavoriteReference,
    source: 'chat' | 'gallery',
    intent: DeletionIntent<number | string>,
): boolean => {
    if (reference.source !== source) return false;
    if (intent.charId && reference.charId === intent.charId) return true;
    if (!intent.ids?.length) return false;
    return reference.source === 'chat'
        ? intent.ids.includes(reference.messageId)
        : intent.ids.includes(reference.galleryImageId);
};

const preserveImageFavoritesBeforeDeletion = async (
    source: 'chat' | 'gallery',
    intent: DeletionIntent<number | string>,
): Promise<void> => withWriteLock(async () => {
    const current = await loadIndex().catch(error => { throw deletionBlocked('无法读取收藏，已取消删除', error); });
    let changed = false;
    const nextItems: ContentFavorite[] = [];

    for (const item of current) {
        if (item.kind !== 'image') {
            nextItems.push(item);
            continue;
        }
        const affected = item.references.filter(reference => referenceMatchesDeletion(reference, source, intent));
        if (!affected.length) {
            nextItems.push(item);
            continue;
        }

        const candidates = item.references.filter(reference => !referenceMatchesDeletion(reference, source, intent));
        const surviving: ContentFavoriteReference[] = [];
        let readError: unknown;
        const read = (reference: ContentFavoriteReference) => readImageReference(reference)
            .catch(error => { readError = error; return null; });
        for (const reference of candidates) {
            const url = await read(reference);
            if (url && makeImageContentFavoriteId(url) === item.id) surviving.push(reference);
        }

        if (!surviving.length) {
            let imageUrl: string | null = null;
            for (const reference of affected) {
                imageUrl = await read(reference);
                if (imageUrl) break;
            }
            if (!imageUrl) {
                // 读不出来时图可能还在，删了就没了；确实没有图时没有可保留的内容，放行。
                // 收藏和它的全部引用原样留着：别处的引用现在也可能是空的，之后恢复媒体备份会补上。
                if (readError) throw deletionBlocked('无法读取已收藏的图片，已取消删除', readError);
                nextItems.push(item);
                continue;
            }
            const assetId = favoriteImageAssetId(item.fingerprint);
            await DB.saveAssetRaw(assetId, {
                version: 1,
                imageUrl,
                savedAt: Date.now(),
            } satisfies FavoriteImageAsset);
            surviving.push({ source: 'favorite_asset', assetId });
        }

        changed = true;
        nextItems.push({ ...item, references: surviving });
    }

    if (changed) {
        await saveIndex(nextItems);
        notifyChanged();
    }
});

/** Called by DB deletion paths before removing original chat rows. */
export const preserveContentFavoritesBeforeMessageDeletion = async (
    intent: { ids?: number[]; charId?: string },
): Promise<void> => preserveImageFavoritesBeforeDeletion('chat', intent);

/** Called by DB deletion paths before removing original gallery rows. */
export const preserveContentFavoritesBeforeGalleryDeletion = async (
    intent: { ids?: string[]; charId?: string },
): Promise<void> => preserveImageFavoritesBeforeDeletion('gallery', intent);

export const resolveContentFavorite = async (favorite: ContentFavorite): Promise<ResolvedContentFavorite> => {
    if (favorite.kind === 'chat') {
        const message = await DB.getMessageById(favorite.messageId).catch(() => null);
        // 群聊合并收藏按群认原消息；单条收藏的发言人编号和原消息一致。
        const sourceMessage = favorite.groupId
            ? (message?.groupId === favorite.groupId && (favorite.conversation || message.charId === favorite.charId) ? message : null)
            : (message?.charId === favorite.charId ? message : null);
        const snapshotMessage: Message | null = favorite.snapshot ? {
            id: favorite.messageId,
            charId: favorite.charId,
            role: favorite.snapshot.role,
            type: favorite.snapshot.type,
            content: favorite.snapshot.content,
            timestamp: favorite.snapshot.timestamp,
            replyTo: favorite.snapshot.replyTo,
        } : null;
        return {
            favorite,
            message: favorite.conversation ? snapshotMessage : sourceMessage || snapshotMessage,
            sourceAvailable: !!sourceMessage,
        };
    }

    // Prefer a live gallery/chat reference. A favorite-owned asset appears only after
    // the last live source was deleted, and is then the sole retained media owner.
    const references = [...favorite.references].sort((a, b) => (
        Number(b.source === 'gallery') - Number(a.source === 'gallery')
    ));
    for (const reference of references) {
        const imageUrl = await readImageReference(reference).catch(error => {
            console.warn('[favorites] 读取收藏原图失败', reference.source, error);
            return null;
        });
        if (imageUrl && makeImageContentFavoriteId(imageUrl) === favorite.id) {
            return { favorite, imageUrl, reference };
        }
    }
    return { favorite, imageUrl: null, reference: null };
};
