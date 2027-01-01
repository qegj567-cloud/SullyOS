import type { Message } from '../types';
import { ensureStoryTimelineRepair } from './storyTheaterTimeline';

// 限制单次拿到的正文数量；每 8 页交还事务，避免大档案长时间阻塞写入。
export const MESSAGE_PAGE_SIZE = 128;
const PAGES_PER_TRANSACTION = 8;

/**
 * 只用于界面摘要/计数。按 id 从新到旧，保留系统消息，排除群聊，遇到归档边界即停。
 * 分页之间允许写入，不作归档、备份或修改历史的事务快照。
 */
export async function visitPrivateMessages(
    db: IDBDatabase, charId: string, waterline: number, visit: (message: Message) => void, signal?: AbortSignal,
): Promise<void> {
    if (signal?.aborted) return;
    await ensureStoryTimelineRepair(db);
    await visitMessageTail(db, 'charId', charId, waterline, m => { if (!m.groupId) visit(m); }, signal);
}

/** One conversation, newest first. Never load rows at or below the committed boundary. */
export async function visitMessageTail(
    db: IDBDatabase, indexName: 'charId' | 'groupId', owner: string, waterline: number,
    visit: (message: Message) => void, signal?: AbortSignal,
): Promise<void> {
    let before: number | undefined;
    while (!signal?.aborted) {
        const next: number | undefined = await new Promise((resolve, reject) => {
            const tx = db.transaction('messages', 'readonly');
            const store = tx.objectStore('messages');
            const index = store.index(indexName);
            const range = IDBKeyRange.only(owner);
            let resume: number | undefined;
            let pages = 0;
            tx.oncomplete = () => resolve(resume);
            tx.onabort = tx.onerror = () => reject(tx.error || new Error('读取消息摘要失败'));

            // 同一索引键下主键有序。先看页首和页尾的键，连续时整页都属于该会话。
            // 若有删行或其他角色穿插，只沿本会话的索引读取，不解码其他会话的附件。
            const sparse = (last: number) => {
                const request = index.openCursor(range, 'prev');
                let count = 0;
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (signal?.aborted || !cursor || Number(cursor.primaryKey) <= waterline) return;
                    if (Number(cursor.primaryKey) > last) {
                        cursor.continuePrimaryKey(owner, last);
                        return;
                    }
                    const m = cursor.value as Message;
                    visit(m);
                    // 沿用当前游标，避免每 128 条就重新从最新一条（可能是大图）定位。
                    if (++count === (PAGES_PER_TRANSACTION - pages) * MESSAGE_PAGE_SIZE) resume = m.id;
                    else cursor.continue();
                };
            };
            const keys = index.openKeyCursor(range, 'prev');
            let last: number | undefined;
            keys.onsuccess = () => {
                if (signal?.aborted) return;
                const cursor = keys.result;
                if (last === undefined) {
                    if (!cursor || Number(cursor.primaryKey) <= waterline) return;
                    if (before !== undefined && Number(cursor.primaryKey) >= before) {
                        if (Number(cursor.primaryKey) > before) cursor.continuePrimaryKey(owner, before);
                        else cursor.continue();
                        return;
                    }
                    last = Number(cursor.primaryKey);
                    if (last - waterline < MESSAGE_PAGE_SIZE) sparse(last);
                    else cursor.advance(MESSAGE_PAGE_SIZE - 1);
                    return;
                }
                const first = last - MESSAGE_PAGE_SIZE + 1;
                if (!cursor || cursor.primaryKey !== first) {
                    sparse(last);
                    return;
                }
                const request = store.getAll(IDBKeyRange.bound(first, last), MESSAGE_PAGE_SIZE);
                request.onsuccess = () => {
                    for (let i = request.result.length - 1; i >= 0; i--) {
                        if (signal?.aborted) return;
                        const m = request.result[i] as Message;
                        visit(m);
                    }
                    if (++pages === PAGES_PER_TRANSACTION) resume = first;
                    else {
                        last = undefined;
                        cursor.continue();
                    }
                };
            };
        });
        if (next === undefined) break;
        before = next;
    }
}
