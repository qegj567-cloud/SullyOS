import type { CharacterProfile } from '../types';
import { DB } from './db';
import {
    clampManualContextLimit, computeContextRangeFromRefs, getMemoryPalaceHighWaterMarkForContext,
    MAX_MANUAL_CONTEXT_LIMIT, resolveContextRangeMode,
} from './chatContextRange';
import { readMemoryPalaceMirror } from './memoryPalace/highWaterMark';

/**
 * 候选图片按消息 ID 查这个集合。只保留私聊记录的 ID，不加载整段图文、同步家园或校准记忆。
 * null 表示范围不确定，该角色的图片一律不推荐清理。
 */
export async function protectedChatImageIds(char: CharacterProfile): Promise<Set<number> | null> {
    try {
        if (!char.id) return null;
        const adaptive = resolveContextRangeMode(char) === 'adaptive';
        const hwm = adaptive
            ? getMemoryPalaceHighWaterMarkForContext(char.id) || await readMemoryPalaceMirror(char.id)
            : 0;
        // 自适应没有条数限制，多取一条识别溢出。有效的用户断点如果在已读范围内，
        // 仍可准确计算；否则不能把更早的图片误判为已退出上下文。
        const limit = adaptive ? MAX_MANUAL_CONTEXT_LIMIT + 1 : clampManualContextLimit(char.contextLimit);
        const refs = await DB.getPrivateMessageRefs(char.id, limit, hwm);
        const { messages } = computeContextRangeFromRefs(refs, char, hwm);
        if (messages.length > MAX_MANUAL_CONTEXT_LIMIT) return null;
        return new Set(messages.map(message => message.id));
    } catch {
        return null;
    }
}
