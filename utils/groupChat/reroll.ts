// 群聊重新生成的收尾：旧回复一直留在库里，新的一轮全部落库后才删（docs/group-chat.md「重新生成」）。
import type { Message } from '../../types';
import { DB } from '../db';
import { replacedInGroupRound } from './roundRegistry';

/** 一轮已经落库的消息。complete 在整轮按序发完、没有停止也没有报错时才置真。 */
export interface GroupRoundLanding {
    groupIds: number[];
    /** 成员这一轮发进私聊的悄悄话。 */
    privateIds: number[];
    complete: boolean;
}

export const newGroupRoundLanding = (): GroupRoundLanding => ({ groupIds: [], privateIds: [], complete: false });

/**
 * 整轮发完且群里确实有新话：删旧回复，返回 true。中途停止或失败：删掉这一轮已经落下的半截，旧回复原样留着。
 * 整轮发完但没人在群里说话：旧回复同样留着。
 */
export async function settleGroupReroll(oldIds: number[], landing: GroupRoundLanding): Promise<boolean> {
    if (!landing.complete) {
        await DB.deleteMessages([...landing.groupIds, ...landing.privateIds]);
        return false;
    }
    if (!landing.groupIds.length) return false;
    await DB.deleteMessages(oldIds);
    return true;
}

/** 读群聊最近的消息。正在重新生成的那一轮旧回复还在库里，不显示、不进提示词、也不占条数。 */
export async function readGroupWindow(groupId: string, count: number): Promise<{ messages: Message[]; totalCount: number }> {
    const replaced = replacedInGroupRound(groupId);
    if (!replaced.size) return DB.getRecentGroupMessagesWithCount(groupId, count);
    const { messages, totalCount } = await DB.getRecentGroupMessagesWithCount(groupId, count + replaced.size);
    const shown = messages.filter(m => !replaced.has(m.id));
    return { messages: shown.slice(-count), totalCount: totalCount - (messages.length - shown.length) };
}
