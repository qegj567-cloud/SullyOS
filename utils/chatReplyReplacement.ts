// 私聊「重新生成」期间等着被替换的旧回复。
// 旧回复一直留在库里，新回复完整落库后才删；在那之前界面不画它、模型上下文和云端快照也不带它
// （读上下文统一经 chatContextRange）。停止、失败时只要不再「等着被替换」，旧回复就原样回来。
// 这里是叶子模块：chatContextRange 要用它，不能反过来引用 amsgInstantChat。
import { DB } from './db';

/** 即时对话待收记录的落盘位置和变动广播（读写在 amsgInstantChat）。云端那一轮要替换哪几条就记在这条记录上，跨得过刷新。 */
export const AMSG_INSTANT_CHAT_PENDING_LS_KEY = 'amsg2_instant_chat_pending';
export const AMSG_INSTANT_CHAT_PENDING_EVENT = 'amsg-instant-chat-pending';

const held = new Map<string, number[]>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

/** 本页正在跑的那一轮：开始时登记。换下来以后不用撤，留着只是让还没重读的界面别把已删的画回来。 */
export const holdReplacedReplies = (charId: string, ids: number[]): void => { held.set(charId, ids); notify(); };
export const releaseReplacedReplies = (charId: string): void => { if (held.delete(charId)) notify(); };

export const parseReplacesMessageIds = (value: unknown): number[] =>
    Array.isArray(value) ? value.filter((id): id is number => typeof id === 'number') : [];

export function getReplacedReplyIds(charId?: string): number[] {
    if (!charId) return [];
    const local = held.get(charId);
    if (local) return local;
    try {
        const pending = JSON.parse(localStorage.getItem(AMSG_INSTANT_CHAT_PENDING_LS_KEY) || '{}');
        return parseReplacesMessageIds(pending?.[charId]?.replacesMessageIds);
    } catch { return []; /* 待收记录读不出来时按没有在重新生成处理，旧回复照常显示 */ }
}

export function subscribeReplacedReplies(listener: () => void): () => void {
    listeners.add(listener);
    window.addEventListener(AMSG_INSTANT_CHAT_PENDING_EVENT, listener);
    window.addEventListener('storage', listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener(AMSG_INSTANT_CHAT_PENDING_EVENT, listener);
        window.removeEventListener('storage', listener);
    };
}

/**
 * 新回复已经落库，把旧的换下来（一个事务删完，连同语音）。删不掉时两份都留着，不影响新回复。
 * 等待期间可能恢复过备份、清空过聊天，编号要重新核对，不是这个角色的不碰。
 */
export async function deleteReplacedReplies(charId: string, ids: number[]): Promise<boolean> {
    try {
        const rows = await Promise.all(ids.map(id => DB.getMessageById(id)));
        await DB.deleteMessages(rows.filter(row => row?.charId === charId && !row.groupId && row.role !== 'user').map(row => row!.id));
        return true;
    } catch (error) {
        console.error('[Chat] 重新生成后旧回复没有换下来，新旧两份都保留', { charId, ids, error });
        releaseReplacedReplies(charId);
        return false;
    }
}
