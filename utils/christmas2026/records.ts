import type { ChristmasReplaySnapshot } from '../../components/events/christmas/ChristmasVigilEvent';
import type { SpecialMomentRecord } from '../../types';
import { createChristmasChatMessagePair, type ChristmasEventChatCard } from '../christmasChatCard';
import { DB } from '../db';

const isText = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const isLines = (value: unknown) => Array.isArray(value) && value.length > 0 && value.every(isText);
const isFraction = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1;

/** 导入的旧档可能只剩聊天卡片。只允许完整的第一版守夜进入免调用回放，原样保留新增的结局收藏。 */
export function readChristmasReplay(value: unknown): ChristmasReplaySnapshot | null {
    if (!value || typeof value !== 'object') return null;
    const s = value as ChristmasReplaySnapshot;
    const { bundle, echo } = s;
    if (s.version !== 1 || !isText(s.runId) || !Number.isFinite(s.completedAt)
        || !isFraction(s.userCandleX) || !isFraction(s.charCandleX)
        || typeof s.userPrayerText !== 'string' || !Array.isArray(s.userStrokes)
        || !s.userStrokes.every(stroke => Array.isArray(stroke) && stroke.every(p => p && isFraction(p.x) && isFraction(p.y)))
        || !isText(echo?.charFrostWord) || !isLines(echo.replyLines) || !isText(echo.returnChatMessage)) return null;

    if (bundle?.version !== 1 || !isLines(bundle.arrivalLines) || !isLines(bundle.frostCreepLines)
        || !isLines(bundle.twoCandlesLines) || !isLines(bundle.vigilWhispers)
        || !isText(bundle.charWindowMark?.glyph) || !isText(bundle.charWindowMark.word) || !isText(bundle.charWindowMark.inviteLine)
        || !isText(bundle.fallbackPrayerEcho?.charFrostWord) || !isLines(bundle.fallbackPrayerEcho.replyLines)
        || !isText(bundle.fallbackPrayerEcho.returnChatMessage)
        || !Array.isArray(bundle.keepsakes) || bundle.keepsakes.length !== 3) return null;
    for (const [index, item] of bundle.keepsakes.entries()) {
        if (item?.id !== `k${index + 1}` || !isText(item.label) || !isText(item.motif)
            || typeof item.memoryFact !== 'string' || !isLines(item.charLines)) return null;
    }
    if (s.keptId !== undefined && !bundle.keepsakes.some(item => item.id === s.keptId)) return null;
    return s;
}

export function hasChristmasReplayRecord(record?: SpecialMomentRecord): boolean {
    if (!record) return false;
    // 只有收集进度时直接进活动。已完成但损坏的旧档仍需告知用户，不能无提示地覆盖。
    return record.customData?.completed !== false || !!record.customData?.replaySnapshot;
}

export interface ChristmasChatReturn {
    card: ChristmasEventChatCard;
    message: string;
}
/** 私聊只在主动带回时写入。两条消息独立去重，第二条写入失败后，重试只补缺失的一条。 */
export async function saveChristmasChatPair(charId: string, { card, message }: ChristmasChatReturn) {
    const [postcard, reply] = createChristmasChatMessagePair(charId, card, message);
    await DB.saveMessageOnce(`christmas_2026:${card.runId}:card`, postcard);
    await DB.saveMessageOnce(`christmas_2026:${card.runId}:reply`, reply);
}
