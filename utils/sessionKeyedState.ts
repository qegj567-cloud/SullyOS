/**
 * 按会话（角色 id / 群 id）各存一份的界面状态，用于流式预览这类「一轮生成独占」的临时状态。
 * 同一个聊天页可以切到别的会话，后台那一轮还在跑；预览只能画在它所属的会话里。
 */
export type SessionKeyedState<T> = Readonly<Record<string, T>>;

/** next 为 null 时删掉该会话那一份；内容没变时原样返回同一个对象，React 不会重画。 */
export function setSessionEntry<T>(record: SessionKeyedState<T>, key: string, next: T | null): SessionKeyedState<T> {
    if (next === null) {
        if (!(key in record)) return record;
        const { [key]: _removed, ...rest } = record;
        return rest;
    }
    if (record[key] === next) return record;
    return { ...record, [key]: next };
}

/** 私聊一轮回复的流式预览：气泡、思考、已交给正式消息的 id。 */
export interface ChatStreamingPreview {
    bubbles: string[];
    thinking: string;
    handoverIds: number[];
}

export const EMPTY_CHAT_STREAMING: ChatStreamingPreview = Object.freeze({ bubbles: [], thinking: '', handoverIds: [] }) as ChatStreamingPreview;

type Updater<T> = T | ((prev: T) => T);

/** 改某个角色预览里的一个字段；三样都空了就整份删掉，读的一侧回落到 EMPTY_CHAT_STREAMING。 */
export function patchChatStreaming<K extends keyof ChatStreamingPreview>(
    record: SessionKeyedState<ChatStreamingPreview>,
    charId: string,
    field: K,
    update: Updater<ChatStreamingPreview[K]>,
): SessionKeyedState<ChatStreamingPreview> {
    const prev = record[charId] ?? EMPTY_CHAT_STREAMING;
    const value = typeof update === 'function'
        ? (update as (p: ChatStreamingPreview[K]) => ChatStreamingPreview[K])(prev[field])
        : update;
    if (value === prev[field]) return record;
    const next = { ...prev, [field]: value };
    const empty = !next.bubbles.length && !next.thinking && !next.handoverIds.length;
    return setSessionEntry(record, charId, empty ? null : next);
}
