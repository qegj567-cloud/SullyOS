import type { CharacterProfile } from '../../types';
import { loadCharacterContextMessages } from '../chatContextRange';
import { isVisibleChatMessage } from '../chatMessageVisibility';
import { protectPendingChatTurn } from '../storyTheaterTimeline';

export const CHRISTMAS_MEMORY_QUERY =
    '平安夜 冬天 深夜 日常小物件 喜欢的食物 习惯 玩笑 一起度过的时刻';

// 只取当前角色在用户设定范围内、私聊可见的文字，不展开卡片、媒体、私密便签和其他应用记录。
export async function recentText(char: CharacterProfile) {
    const messages = (await loadCharacterContextMessages(char))
        .filter(m => m.charId === char.id && isVisibleChatMessage(m, true)
            && (m.role === 'user' || m.role === 'assistant') && m.type === 'text'
            && typeof m.content === 'string' && m.content.trim()
            && !/^\s*(?:data:|blob:|blobref:|<think|\[\[)/i.test(m.content))
        .sort((a,b) => a.timestamp - b.timestamp || a.id - b.id);
    return protectPendingChatTurn(messages).slice(-8).map(m => ({
        role: m.role, content: m.content.replace(/\s+/g, ' ').trim().slice(0, 180),
    }));
}
