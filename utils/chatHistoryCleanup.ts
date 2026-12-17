import { deleteMessageVoice } from './messageVoiceStorage';
import type { Message } from '../types';
import { openDB } from './db';
import { getMemoryPalaceHighWaterMarkForContext } from './chatContextRange';
import { preserveContentFavoritesBeforeMessageDeletion } from './contentFavorites';
import {deleteLinkedSecretNotes, announceSecretNotesChanged} from './secretNote';

export const CHAT_CLEANUP_CONFIRMATION = '我确定永久删除我选中的内容';
export type ChatCleanupSelection = { fromId: number; toId: number } | { keepRecent: number };
/** 私聊传角色编号；群聊传 { groupId }。 */
export type ChatCleanupOwner = string | { groupId: string };
export interface ChatCleanupPlan {
    /** 私聊的角色编号；群聊为空串。 */
    charId: string;
    /** 群聊清理时有值，只删这个群的消息。 */
    groupId?: string;
    ids: number[];
    fingerprints: number[];
    firstTimestamp: number;
    lastTimestamp: number;
    afterWaterlineCount: number;
}

// 只保存 ID 和记录指纹，不把整个待删区间的正文/图片留在内存里。
const fingerprint = (message: Message): number => {
    const text = JSON.stringify(message);
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return hash >>> 0;
};
const validId = (id: number): boolean => Number.isSafeInteger(id) && id > 0;
// 私聊只认这个角色的非群消息；群聊只认这个群的消息（成员和用户的发言 charId 各不相同）。
const belongsToPlan = (message: Message, owner: { charId: string; groupId?: string }): boolean => (
    owner.groupId ? message.groupId === owner.groupId : message.charId === owner.charId && !message.groupId
);

/** 预览固定当前选区；确认期间新增消息不会被带入删除。 */
export async function prepareChatHistoryCleanup(owner: ChatCleanupOwner, selection: ChatCleanupSelection, signal?: AbortSignal): Promise<ChatCleanupPlan> {
    const charId = typeof owner === 'string' ? owner : '';
    const groupId = typeof owner === 'string' ? undefined : owner.groupId;
    if (!charId && !groupId) throw new Error('请选择角色');
    if ('keepRecent' in selection ? !Number.isSafeInteger(selection.keepRecent) || selection.keepRecent < 1 : !validId(selection.fromId) || !validId(selection.toId)) {
        throw new Error('请选择有效的起止消息，或输入至少 1 条保留记录');
    }
    const lower = 'fromId' in selection ? Math.min(selection.fromId, selection.toId) : 1;
    const upper = 'fromId' in selection ? Math.max(selection.fromId, selection.toId) : undefined;
    const keep = 'keepRecent' in selection ? selection.keepRecent : 0;
    // 记忆宫殿水位线按角色记，群聊没有这条线，不提示「尚未整理」。
    const hwm = groupId ? Infinity : getMemoryPalaceHighWaterMarkForContext(charId);
    const db = await openDB();
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    return new Promise((resolve, reject) => {
        const tx = db.transaction('messages', 'readonly');
        const store = tx.objectStore('messages');
        // 先取轻量主键，再分批读取；不在重复 charId 索引上逐条移动游标。
        const request = groupId
            ? store.index('groupId').getAllKeys(IDBKeyRange.only(groupId))
            : store.index('charId').getAllKeys(IDBKeyRange.only(charId));
        const plan: ChatCleanupPlan = { charId, ...(groupId ? { groupId } : {}), ids: [], fingerprints: [], firstTimestamp: 0, lastTimestamp: 0, afterWaterlineCount: 0 };
        let retained = 0;
        const abort = () => { try { tx.abort(); } catch {} };
        signal?.addEventListener('abort', abort, { once: true });
        const cleanup = () => signal?.removeEventListener('abort', abort);
        tx.oncomplete = () => { cleanup(); plan.ids.reverse(); plan.fingerprints.reverse(); resolve(plan); };
        tx.onerror = () => { cleanup(); reject(tx.error); };
        tx.onabort = () => { cleanup(); reject(new DOMException('已取消', 'AbortError')); };
        request.onsuccess = () => {
            const keys = request.result.filter(key => Number(key) >= lower && (upper === undefined || Number(key) <= upper)).reverse();
            let offset = 0;
            const readBatch = () => {
                const batch = keys.slice(offset, offset + 64); offset += batch.length;
                batch.forEach((key, index) => {
                    const read = store.get(key);
                    read.onsuccess = () => {
                        const message = read.result as Message;
                        if (belongsToPlan(message, plan)) {
                            if (retained < keep) retained++;
                            else {
                                if (plan.ids.length === 0) plan.lastTimestamp = message.timestamp;
                                plan.firstTimestamp = message.timestamp;
                                plan.ids.push(message.id);
                                plan.fingerprints.push(fingerprint(message));
                                if (message.id > hwm) plan.afterWaterlineCount++;
                            }
                        }
                        if (index === batch.length - 1) readBatch();
                    };
                });
            };
            readBatch();
        };
    });
}

/** 两次确认后原子删除；任何选中正文发生变化都回滚，重新预览再确认。 */
export async function deleteChatHistoryCleanup(plan: ChatCleanupPlan, confirmation: { reviewed: boolean; text: string }): Promise<number> {
    if (!confirmation.reviewed || confirmation.text !== CHAT_CLEANUP_CONFIRMATION) throw new Error('请完成两次确认并输入完整确认文字');
    if (!(plan.charId || plan.groupId) || !plan.ids.length || plan.ids.length !== plan.fingerprints.length || plan.ids.some((id, index) => !validId(id) || (index > 0 && id <= plan.ids[index - 1]))) throw new Error('删除范围无效，请重新选择');
    const expected = new Map(plan.ids.map((id, index) => [id, plan.fingerprints[index]]));
    await preserveContentFavoritesBeforeMessageDeletion({ ids: plan.ids });
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['messages', 'assets'], 'readwrite');
        const store = tx.objectStore('messages');
        const assets = tx.objectStore('assets');
        let deleted = 0;
        const noteParents: Message[] = [];
        let failure: Error | undefined;
        const fail = () => { failure = new Error('选中的记录已变化，请重新选择范围并完成两次确认'); tx.abort(); };
        // 悄悄话按角色挂在私聊消息上，群聊没有，不用通知。
        tx.oncomplete = () => {if (!plan.groupId) announceSecretNotesChanged(plan.charId); resolve(deleted);};
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(failure || tx.error || new Error('清理未完成，选中记录已保留'));
        const applyDeletion = () => {
            for (const parent of noteParents) deleteLinkedSecretNotes(store, parent);
            // 只有主键完全相邻才合并删除；中间的其他角色、群聊或新记录不会被跨过去。
            let index = 0;
            const deleteBatch = () => {
                let lastRequest: IDBRequest | undefined;
                for (let count = 0; count < 64 && index < plan.ids.length; count++) {
                    const first = plan.ids[index];
                    let last = first;
                    while (++index < plan.ids.length && plan.ids[index] === last + 1) last = plan.ids[index];
                    lastRequest = store.delete(IDBKeyRange.bound(first, last));
                }
                if (lastRequest && index < plan.ids.length) lastRequest.onsuccess = deleteBatch;
            };
            deleteBatch();
            // 只访问实际存在的语音缓存，避免为十万条文字记录创建十万个空删除请求。
            const voices = assets.openKeyCursor(IDBKeyRange.bound('voice_msg_', 'voice_msg_\uffff'));
            voices.onsuccess = () => {
                const cursor = voices.result;
                if (!cursor) return;
                const match = /^voice_msg_(\d+)$/.exec(String(cursor.primaryKey));
                if (match && expected.has(Number(match[1]))) deleteMessageVoice(assets, Number(match[1]));
                cursor.continue();
            };
            deleted = plan.ids.length;
        };
        let offset = 0;
        const validateBatch = () => {
            const batch = plan.ids.slice(offset, offset + 64); offset += batch.length;
            if (!batch.length) { applyDeletion(); return; }
            batch.forEach((id, index) => {
                const read = store.get(id);
                read.onsuccess = () => {
                    if (failure) return;
                    const message = read.result as Message | undefined;
                    if (!message || !belongsToPlan(message, plan) || expected.get(id) !== fingerprint(message)) { fail(); return; }
                    // Apply after validation, in the same transaction, so a failed preview rolls back notes too.
                    if (message.metadata?.secretNoteIds?.length) noteParents.push(message);
                    // 清理角色的剧情副本时，只解除中央正文对这个副本的引用。
                    // 中央剧情和其他角色副本保留，避免后续重写因悬空镜像 ID 失败。
                    const centralId = Number(message.metadata?.theaterCentralId);
                    if (!plan.groupId && message.metadata?.source === 'story_theater_memory' && validId(centralId)) {
                        const centralRequest = store.get(centralId);
                        centralRequest.onsuccess = () => {
                            const central = centralRequest.result as Message | undefined;
                            if (!central || central.charId === plan.charId || central.metadata?.source !== 'story_theater' || central.metadata?.theaterId !== message.metadata?.theaterId) return;
                            const mirrors = central.metadata?.theaterMirrorIds as Record<string, number> | undefined;
                            if (Number(mirrors?.[plan.charId]) !== message.id) return;
                            const nextMirrors = { ...mirrors }; delete nextMirrors[plan.charId];
                            store.put({ ...central, metadata: { ...central.metadata, theaterMirrorIds: nextMirrors } });
                        };
                    }
                    if (index === batch.length - 1) validateBatch();
                };
            });
        };
        validateBatch();
    });
}
