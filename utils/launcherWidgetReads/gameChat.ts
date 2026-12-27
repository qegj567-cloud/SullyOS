import { visitPrivateMessages } from '../privateMessagePages';
import { isChatPreviewMessage } from '../chatMessageVisibility';
import { chatPreviewText } from '../chatPreviewText';

export type GameHome = 'mobilegame' | 'tamagotchi';
export interface GameChatPreview {
    lastMessage: string;
    pokeLines: string[];
    recent: { id: number; mine: boolean; text: string }[];
}

const clip = (text: string, limit: number) => text.length > limit ? text.slice(0, limit) + '…' : text;

/** 预览可以先显示。等级按水位以上所有非系统私聊计数，不能用含群聊和系统行的索引总数。 */
export async function readGameChat(
    db: IDBDatabase, charId: string, home: GameHome, waterline: number, signal: AbortSignal,
    onPreview: (preview: GameChatPreview) => void,
) {
    const preview: GameChatPreview = { lastMessage: '', pokeLines: [], recent: [] };
    let sent = false;
    let assistantTexts = 0;
    let msgCount = 0;
    let firstTs = 0;
    await visitPrivateMessages(db, charId, waterline, m => {
        if (m.role === 'system') return;
        msgCount++;
        firstTs = m.timestamp || 0;
        if (sent || !isChatPreviewMessage(m)) return;
        if (home === 'mobilegame') {
            preview.lastMessage = chatPreviewText(m);
        } else {
            if ((m.type && m.type !== 'text') || typeof m.content !== 'string' || !m.content.trim()) return;
            const poke = m.role === 'assistant' && assistantTexts < 30;
            const recent = preview.recent.length < 3 && (m.role === 'user' || m.role === 'assistant');
            if (!poke && !recent) return;
            const text = chatPreviewText(m);
            // 仅语气标记也占最近 30 条的名额，但不作台词。
            if (poke) {
                assistantTexts++;
                if (text !== '[消息]') preview.pokeLines.push(clip(text, 42));
            }
            if (recent) {
                preview.recent.unshift({ id: m.id, mine: m.role === 'user', text: clip(text, 56) });
            }
        }
        if (home === 'mobilegame' || (assistantTexts === 30 && preview.recent.length === 3)) {
            sent = true;
            onPreview(preview);
        }
    }, signal);
    if (signal.aborted) return;
    if (!sent) onPreview(preview);
    return { msgCount, firstTs };
}
