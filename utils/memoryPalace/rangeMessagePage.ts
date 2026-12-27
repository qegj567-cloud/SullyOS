import type { Message } from '../../types';
import { openDB } from '../db';
import { searchSnippet } from '../searchHighlight';
import { createChatMessageMatcher, readableChatMessageText, searchableChatMessageText, type ChatMessageNames } from '../chatMessageSearch';

export interface RangeMessagePage {
    messages: Message[];
    hasMore: boolean;
}

// 长消息命中在后半段时取开头看不到，有关键词就取命中处附近的一段
const preview = (content: string, query: string, fuzzy?: boolean): string => query
    ? searchSnippet(content, query, 12, 150, fuzzy).map(segment => segment.text).join('')
    : content.slice(0, 160);

export const formatRangeTimestamp = (timestamp: number): string => timestamp
    ? new Date(timestamp).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '';

/** 游标只保留一页短预览；空搜索不建立全文索引，翻旧页直接跳到边界。 */
export async function loadRangeMessagePage(charId: string, options: {
    beforeId?: number;
    afterId?: number;
    query?: string;
    /** 模糊匹配，见 utils/textSearch.ts 的 fuzzyHits。选删除、总结范围的地方不要开。 */
    fuzzy?: boolean;
    limit?: number;
    includeEmpty?: boolean;
    signal?: AbortSignal;
    /** 有值时按群翻页，第一个参数不再使用；返回的消息保留各自发言人的 charId。 */
    groupId?: string;
    /** 卡片文字里要写到的双方名字。 */
    namesOf?: (message: Message) => ChatMessageNames;
    /** 只要这些消息；先于取文字判断。 */
    accept?: (message: Message) => boolean;
    /** 只要有可搜文字的消息：没有描述的图片、表情不出现，按日期查也一样。 */
    searchableOnly?: boolean;
} = {}): Promise<RangeMessagePage> {
    const groupId = options.groupId;
    const indexKey = groupId ?? charId;
    const db = await openDB();
    const limit = Math.max(1, Math.min(100, options.limit || 50));
    const query = (options.query || '').trim();
    const matches = createChatMessageMatcher(query, options.fuzzy);
    const forward = options.afterId !== undefined;
    const boundary = forward ? options.afterId : options.beforeId;
    if (options.signal?.aborted) throw new DOMException('已取消', 'AbortError');
    return new Promise((resolve, reject) => {
        const transaction = db.transaction('messages', 'readonly');
        const request = transaction.objectStore('messages').index(groupId ? 'groupId' : 'charId').openCursor(IDBKeyRange.only(indexKey), forward ? 'next' : 'prev');
        const messages: Message[] = [];
        let hasMore = false;
        const abort = () => { try { transaction.abort(); } catch {} };
        options.signal?.addEventListener('abort', abort, { once: true });
        const cleanup = () => options.signal?.removeEventListener('abort', abort);
        transaction.oncomplete = () => { cleanup(); resolve({ messages: messages.sort((a, b) => a.id - b.id), hasMore }); };
        transaction.onerror = () => { cleanup(); reject(transaction.error); };
        transaction.onabort = () => {
            cleanup();
            reject(options.signal?.aborted ? new DOMException('已取消', 'AbortError') : transaction.error ?? new Error('读取聊天记录的事务被中止'));
        };
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            const id = Number(cursor.primaryKey);
            if (boundary !== undefined && (forward ? id <= boundary : id >= boundary)) {
                if (forward ? id < boundary : id > boundary) cursor.continuePrimaryKey(indexKey, boundary);
                else cursor.continue();
                return;
            }
            const message = cursor.value as Message;
            if ((groupId ? message.groupId === groupId : !message.groupId) && (!options.accept || options.accept(message))) {
                const names = options.namesOf?.(message);
                const searchable = query || options.searchableOnly ? searchableChatMessageText(message, names) : '';
                if ((!options.searchableOnly || searchable) && (!query || matches(searchable, message.timestamp))) {
                    const text = readableChatMessageText(message, names);
                    const content = text.trim() || !options.includeEmpty ? text : '[空消息]';
                    if (content.trim()) {
                        if (messages.length === limit) { hasMore = true; return; }
                        // 不把附件、metadata、完整正文留在 React 状态里。
                        messages.push({ id: message.id, charId: groupId ? message.charId : charId, role: message.role, type: message.type, timestamp: message.timestamp, content: preview(content, query, options.fuzzy), metadata: { source: message.metadata?.source } });
                    }
                }
            }
            cursor.continue();
        };
    });
}

/** 选区只加载范围内正文，手动总结不再先读取该角色全部历史。 */
export async function loadRangeMessageContents(charId: string, fromId: number, toId: number): Promise<Message[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const request = db.transaction('messages', 'readonly').objectStore('messages').openCursor(IDBKeyRange.bound(Math.min(fromId, toId), Math.max(fromId, toId)));
        const messages: Message[] = [];
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) { resolve(messages); return; }
            const message = cursor.value as Message;
            if (message.charId === charId && !message.groupId) messages.push(message);
            cursor.continue();
        };
        request.onerror = () => reject(request.error);
    });
}
