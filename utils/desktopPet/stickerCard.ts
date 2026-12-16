import type { CharacterProfile, EmojiCategory, Message } from '../../types';

export const stickerGroupId = (charId: string) => 'chibi_stickers_' + charId;

// Only look up a profile for an older, private workshop category. A custom
// folder with a similar suffix, or a reassigned group, must keep its name.
export function legacyStickerGroupOwner(group: EmojiCategory): string | undefined {
    const [owner] = group.allowedCharacterIds ?? [];
    if (owner && !group.personalOnly && group.allowedCharacterIds?.length === 1 &&
        group.id === stickerGroupId(owner) && /的(?:动态|桌宠专属)表情$/.test(group.name)) return owner;
}

export function stickerGroupFor(owner: Pick<CharacterProfile, 'id' | 'name'>, current?: EmojiCategory): EmojiCategory {
    const name = owner.name + ' / 桌宠表情';
    if (!current) return { id: stickerGroupId(owner.id), name, allowedCharacterIds: [owner.id], personalOnly: false };
    if (legacyStickerGroupOwner(current) !== owner.id) return current;
    return current.name === owner.name + '的动态表情' || current.name === owner.name + '的桌宠专属表情'
        ? { ...current, name } : current;
}

export interface PetSticker {
    pose: string;
    label: string;
    url: string;
    hash: string;
}
export interface StickerCard {
    type: 'pet_sticker_pack';
    packId: string;
    charName: string;
    items: PetSticker[];
    projectRef: string;
    sully: boolean;
    received?: boolean;
    cloudTurn?: string;
}

export function stickerCard(message?: Message): StickerCard | undefined {
    const card = message?.metadata?.scoreCard;
    if (message?.type !== 'score_card' || card?.type !== 'pet_sticker_pack' ||
        typeof card.packId !== 'string' || typeof card.charName !== 'string' ||
        !Array.isArray(card.items) || !card.items.length || !card.items.every((i: PetSticker) =>
            i && typeof i.pose === 'string' && typeof i.label === 'string' &&
            typeof i.hash === 'string' && typeof i.url === 'string')) return;
    return card;
}

// Keep the names and the delivery state in text backups. Media never changes
// an existing receipt, and cannot be attached to a different card with a reused id.
export function stickerCardMedia(card: StickerCard) {
    return { scoreCard: { type: card.type, packId: card.packId, projectRef: card.projectRef,
        items: card.items.map(({ hash, url }) => ({ hash, url })) } };
}

export function patchStickerCard(current: Message | undefined, incoming: Message): Message | undefined {
    const card = stickerCard(current), media = incoming.metadata?.scoreCard;
    if (!current || !card || current.id !== incoming.id || current.charId !== incoming.charId ||
        current.role !== incoming.role || current.timestamp !== incoming.timestamp || current.groupId !== incoming.groupId ||
        incoming.type !== 'score_card' || media?.type !== card.type || media.packId !== card.packId ||
        !Array.isArray(media.items) || card.items.length !== media.items.length ||
        !card.items.every((item, i) => item.hash === media.items[i]?.hash)) return;
    const image = (url: unknown) => typeof url === 'string' && url.startsWith('blobref:') ? url : '';
    const next = { ...card, projectRef: card.projectRef || image(media.projectRef),
        items: card.items.map((item, i) => ({ ...item, url: item.url || image(media.items[i].url) })) };
    return { ...current, metadata: { ...current.metadata, scoreCard: next } };
}
