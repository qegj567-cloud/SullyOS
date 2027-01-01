import { noteTimelineWrite } from '../memoryPalace/checkQueue';
import { hashBlob } from '@rei-standard/blob-store';
import { AppID, type CharacterProfile, type Emoji, type EmojiCategory, type Message } from '../../types';
import { isAppDisabled } from '../disabledApps';
import { clearStaleMemoryMirror, openDB } from '../db';
import { getBlobForRef, isBlobRef, putImageBlobDeduped } from '../blobRef';
import { withSharedAssetLock } from '../sharedAssetLock';
import { createLocalId } from '../localId';
import { petEvent } from './actions';
import { isSelfPet } from './self';
import { stickerCard, stickerGroupFor, stickerGroupId, type StickerCard, type PetSticker } from './stickerCard';

const pendingKey = 'pet-sticker:pending';
type Sample = { pose: string; label: string; blob: Blob };
type CardMessage = Omit<Message, 'metadata'> & { metadata: { scoreCard: StickerCard; deliveryId?: string } };
type Owner = Pick<CharacterProfile, 'id' | 'name'>;

function pendingRows(table: IDBObjectStore, charId: string) {
    // This non-unique index is scoped to the current space and the recipient.
    // Never scan or rely on the model's visible window of recent messages.
    return table.index('charId_deliveryId').getAll([charId, pendingKey]);
}

function unsent(rows: Message[]): CardMessage[] {
    return rows.filter(row => {
        const card = stickerCard(row);
        return !row.groupId && row.role === 'user' && card && !card.received;
    }) as CardMessage[];
}

async function waiting(charId: string): Promise<CardMessage[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const request = pendingRows(db.transaction('messages').objectStore('messages'), charId);
        request.onsuccess = () => resolve(unsent(request.result));
        request.onerror = () => reject(request.error);
    });
}

function notify(charId: string, received: number) {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('active-msg-progress', { detail: { charId } }));
    if (received) window.dispatchEvent(new CustomEvent('pet-stickers-received', { detail: { charId, count: received } }));
}

// Read and re-check both the pending cards and the destination inside one write
// transaction. Two tabs can deliver overlapping sets, or receive the same reply.
async function changeCollection<T>(charId: string, change: (
    tx: IDBTransaction, cards: CardMessage[], category: EmojiCategory, rows: Emoji[],
) => T) {
    const db = await openDB();
    return new Promise<T>((resolve, reject) => {
        const tx = db.transaction(['messages', 'assets', 'emoji_categories', 'emojis', 'characters'], 'readwrite');
        const cards = pendingRows(tx.objectStore('messages'), charId);
        const group = tx.objectStore('emoji_categories').get(stickerGroupId(charId));
        const owner = tx.objectStore('characters').get(charId);
        const rows = tx.objectStore('emojis').getAll();
        let result: T, error: unknown;
        rows.onsuccess = () => {
            try {
                if (!owner.result) throw new Error('未找到收件角色');
                const target = stickerGroupFor(owner.result, group.result);
                if (target.personalOnly || target.allowedCharacterIds?.length !== 1 || target.allowedCharacterIds[0] !== charId)
                    throw new Error('请先将专属表情分组设为仅该角色可用');
                result = change(tx, unsent(cards.result), target, rows.result);
            } catch (e) { error = e; tx.abort(); }
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(error ?? tx.error ?? new Error('表情保存失败，请重试'));
    });
}

export async function deliverStickerPack(char: Owner, samples: readonly Sample[],
    options: { project: Blob; signal?: AbortSignal }) {
    const { signal, project } = options;
    if (isSelfPet(char.id)) throw new Error('自己的桌宠请直接加入我的表情');
    if (!char.id || !samples.length || !project.size) throw new Error('请先选择要寄出的表情');
    signal?.throwIfAborted();
    return withSharedAssetLock('shared', async () => {
        const projectRef = (await putImageBlobDeduped(project)).token;
        const items: PetSticker[] = [];
        for (const { pose, label, blob } of samples) {
            signal?.throwIfAborted();
            if (!blob.size || blob.type !== 'image/png') throw new Error('表情图片不完整，请重新制作');
            const hash = await hashBlob(blob);
            const url = (await putImageBlobDeduped(blob)).token;
            items.push({ pose, label, hash, url });
        }
        let messageId = 0;
        const queued = await changeCollection(char.id, (tx, cards, group, rows) => {
            signal?.throwIfAborted();
            const seen = new Set(rows.filter(row => row.categoryId === group.id && row.url).map(row => row.contentHash));
            for (const card of cards) for (const item of card.metadata.scoreCard.items) {
                if (item.url) seen.add(item.hash);
            }
            const fresh = items.filter(item => {
                if (seen.has(item.hash)) return false;
                seen.add(item.hash);
                return true;
            });
            if (!fresh.length) return 0;
            const scoreCard: StickerCard = { type: 'pet_sticker_pack', packId: createLocalId(), charName: char.name,
                items: fresh, projectRef, received: false };
            const request = tx.objectStore('messages').add({ charId: char.id, role: 'user', type: 'score_card',
                timestamp: Date.now(), metadata: { scoreCard, deliveryId: pendingKey },
                content: '[专属表情] ' + fresh.length + ' 张动态表情' });
            request.onsuccess = () => {
                messageId = request.result as number;
                clearStaleMemoryMirror(tx, char.id, messageId);
            };
            return fresh.length;
        });
        if (queued) {
            noteTimelineWrite(char.id);
            try {
                const key = 'mp_lastMsgId_' + char.id;
                if (Number(localStorage.getItem(key)) >= messageId) localStorage.removeItem(key);
            } catch { /* The message has already committed. */ }
            notify(char.id, 0);
        }
        return { queued, duplicate: samples.length - queued };
    });
}

export async function prepareStickerDelivery(charId: string) {
    if (isAppDisabled(AppID.DesktopPet)) return; // 礼物保持待收，重新启用后再送
    const cards = (await waiting(charId)).map(row => row.metadata.scoreCard)
        .filter(card => card.items.every(item => isBlobRef(item.url)));
    if (!cards.length) return;
    const { reactions } = await import('./stickerCatalog');
    const items = cards.flatMap(card => card.items);
    // Only fixed catalogue names enter a system instruction, never user JSON,
    // filenames, blob handles or the editable avatar project.
    const labels = [...new Set(items.map(i => reactions.find(r => r.pose === i.pose)?.name).filter(Boolean))];
    const sample = labels.length ? '，有' + labels.slice(0, 8).join('、') + (labels.length > 8 ? '等' : '') : '';
    return { packIds: cards.map(card => card.packId),
        prompt: '【私聊礼物】对方用你的桌宠造型，亲手为你做了 ' + items.length + ' 张专属动态表情' + sample +
            '。这次回复时请先用自己的语气回应这份礼物，再自然地接着聊。回复送达后表情才会加入你的专属分组，这一轮不要调用新表情，也不要复述系统流程。' };
}

// A cloud 202 only associates the exact prompt snapshot with that turn.
// The pending index remains populated until the reply actually lands.
export async function stageStickerDelivery(charId: string, packIds: string[], uuid: string) {
    if (!uuid || !packIds.length) return;
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('messages', 'readwrite'), table = tx.objectStore('messages');
        const pending = pendingRows(table, charId);
        pending.onsuccess = () => {
            for (const message of unsent(pending.result)) {
                const card = message.metadata.scoreCard;
                if (!packIds.includes(card.packId)) continue;
                card.cloudTurn = uuid;
                table.put(message);
            }
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
    });
}

export async function receiveStickerPacks(charId: string, packIds: string[], cloudTurn?: string) {
    if (!packIds.length) return 0;
    const matches = (card: StickerCard) => packIds.includes(card.packId) && (!cloudTurn || card.cloudTurn === cloudTurn);
    return withSharedAssetLock('shared', async () => {
        const ready = new Set<string>();
        for (const message of await waiting(charId)) {
            const card = message.metadata.scoreCard;
            if (!matches(card)) continue;
            for (const item of card.items) {
                if (!isBlobRef(item.url) || !(await getBlobForRef(item.url))?.size)
                    throw new Error('表情素材缺失，请先恢复媒体备份');
            }
            ready.add(card.packId);
        }
        if (!ready.size) return 0;
        const count = await changeCollection(charId, (tx, cards, category, rows) => {
            const table = tx.objectStore('emojis');
            const names = new Set(rows.map(r => r.name));
            const hashes = new Set(rows.filter(r => r.categoryId === category.id && r.url).map(r => r.contentHash));
            let received = 0;
            for (const message of cards) {
                const card = message.metadata.scoreCard;
                if (!ready.has(card.packId) || !matches(card)) continue;
                for (const { label, url, hash, pose } of card.items) {
                    if (hashes.has(hash)) continue;
                    const base = card.charName + '·' + label;
                    let name = base, suffix = 2;
                    while (names.has(name)) name = base + ' ' + suffix++;
                    names.add(name);
                    hashes.add(hash);
                    table.add({ name, url, contentHash: hash, categoryId: category.id,
                        chibiSource: { version: 1, projectRef: card.projectRef, pose } } satisfies Emoji);
                }
                received += card.items.length;
                card.received = true;
                delete card.cloudTurn;
                delete message.metadata.deliveryId;
                tx.objectStore('messages').put(message);
            }
            if (received) tx.objectStore('emoji_categories').put(category);
            return received;
        });
        if (count) {
            petEvent('装入表情');
            notify(charId, count);
        }
        return count;
    });
}

export async function receiveCloudStickerPacks(charId: string, uuid: string) {
    const ids = (await waiting(charId)).map(row => row.metadata.scoreCard)
        .filter(card => card.cloudTurn === uuid).map(card => card.packId);
    return receiveStickerPacks(charId, ids, uuid);
}
