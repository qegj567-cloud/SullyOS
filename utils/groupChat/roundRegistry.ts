// 一轮群聊回复的停止句柄和落库通知。都存在模块里、不跟着群聊页卸载：离开群聊页（甚至关掉 App）再回来，
// 后台那一轮照常跑完，点停止停的是它，它落库的消息也要画到新挂上的那个群聊页上（docs/group-chat.md「一轮回复的占位与停止」）。

/** 一轮刚开始这么久以内再点不算停止：真实双击的第二下会落在这里，当成停止的话一轮都不跑、什么反馈也没有。 */
export const STOP_TAP_GRACE_MS = 500;

const rounds = new Map<string, { abort: AbortController; startedAt: number }>();

export function beginGroupRound(groupId: string, now = Date.now()): AbortController {
    const abort = new AbortController();
    rounds.set(groupId, { abort, startedAt: now });
    return abort;
}

export function endGroupRound(groupId: string, abort: AbortController): void {
    if (rounds.get(groupId)?.abort === abort) rounds.delete(groupId);
}

/** 点停止：停掉这个群正在跑的那一轮。刚开始不到 STOP_TAP_GRACE_MS 的不停，返回 false。 */
export function stopGroupRound(groupId: string, now = Date.now()): boolean {
    const round = rounds.get(groupId);
    if (!round || now - round.startedAt < STOP_TAP_GRACE_MS) return false;
    round.abort.abort();
    return true;
}

type GroupMessagesListener = (groupId: string) => unknown;
const messageListeners = new Set<GroupMessagesListener>();

/** 群聊页挂载时订阅：任何一轮往某个群落了消息，当前挂着的页面按自己的窗口重新读库。 */
export function subscribeGroupMessages(listener: GroupMessagesListener): () => void {
    messageListeners.add(listener);
    return () => { messageListeners.delete(listener); };
}

/** 一轮回复每落一条就调一次。发起这一轮的页面可能早已卸载，所以不走它闭包里的刷新。 */
export async function notifyGroupMessagesSaved(groupId: string): Promise<void> {
    await Promise.all([...messageListeners].map(listener => listener(groupId)));
}
