import type { MemoryFragment, Message } from '../types';

/** 同一天、归档到同一条消息为止的记忆用同一个 id：上次中断前已经存好的那几天，再次归档时据此跳过。 */
export const archivedDayMemoryId = (date: string, messages: Pick<Message, 'id'>[]): string =>
    `mem-archive-${date}-${Math.max(...messages.map(message => message.id))}`;

/**
 * 旧版按天归档落一天的结果：记忆追加到最新的列表里，同时把「已归档到哪」往前推。
 * 边界不越过任何还没归档成功的消息，并保留最近 max(100, 15%) 条，聊天不会突然空掉。
 * 两样要在同一次保存里写：只写记忆，中断后重来会把这几天再总结一遍；只推边界，这几天就读不到了。
 */
export function landArchivedDay(
    prev: { memories?: MemoryFragment[]; hideBeforeMessageId?: number },
    memory: MemoryFragment,
    messages: Pick<Message, 'id'>[],
    unfinishedIds: Set<number>,
): { memories: MemoryFragment[]; hideBeforeMessageId?: number } {
    const ids = messages.map(message => message.id).sort((a, b) => a - b);
    const reserve = Math.max(100, Math.ceil(ids.length * 0.15));
    let boundary = ids.length > reserve ? ids[ids.length - reserve] : 0;
    for (const id of unfinishedIds) boundary = Math.min(boundary, id);
    const current = prev.hideBeforeMessageId || 0;
    return {
        memories: [...(prev.memories || []), memory],
        ...(boundary > current ? { hideBeforeMessageId: boundary } : {}),
    };
}
