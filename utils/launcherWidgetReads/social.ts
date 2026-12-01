/**
 * 桌面「社交」组件用的轻量读法：都只沿索引走一两步，不把一个角色的消息整段读出来（docs/performance.md）。
 */
import type { Message } from '../../types';
import { openDB } from '../db';

/**
 * 某个角色的第一条私聊消息的时间戳；一条都没有返回 null。
 * charId 索引上正向走，同一 charId 下按消息 id 排列；群消息也挂在发言角色的 charId 上，跳过它们。
 */
export async function readFirstPrivateMessageAt(charId: string): Promise<number | null> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const request = db.transaction('messages', 'readonly').objectStore('messages').index('charId')
            .openCursor(IDBKeyRange.only(charId));
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) { resolve(null); return; }
            const message = cursor.value as Message;
            if (message.groupId) { cursor.continue(); return; }
            resolve(message.timestamp);
        };
        request.onerror = () => reject(request.error);
    });
}

/** 某个角色某种来源（metadata.source）的最后一条消息；没有返回 null。走 charId_source 复合索引倒序取一行。 */
export async function readLatestMessageBySource(charId: string, source: string): Promise<Message | null> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const request = db.transaction('messages', 'readonly').objectStore('messages').index('charId_source')
            .openCursor(IDBKeyRange.only([charId, source]), 'prev');
        request.onsuccess = () => resolve((request.result?.value as Message | undefined) ?? null);
        request.onerror = () => reject(request.error);
    });
}
