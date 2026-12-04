/**
 * 「发给角色」：把某一页的纯文字作为用户发的一条消息写进和这个角色的私聊。
 * 只写消息，不触发回复；TA 什么时候回，看用户之后在聊天里接着打字或手动触发回复。
 * 不带来源标记，所以私聊界面看得到，也按普通用户消息进模型上下文（见 docs/chat-message-visibility.md）。
 */

import { DB } from '../db';

/** 返回新消息的编号。 */
export function sendYearReviewTextToChar(charId: string, text: string, now = Date.now()): Promise<number> {
    return DB.saveMessage({ charId, role: 'user', type: 'text', content: text, timestamp: now });
}
