/**
 * 桌面「社交」一组组件（TA 眼中的你、TA 在期待、相识天数、未读消息、最近通话、群聊最新、TA 的手机动态、继续见面、我的名片）
 * 的纯计算和静态预览用的示例数据。取数在 components/launcher/widgetData/social.ts。
 */
import type { CharacterProfile, DateState, GroupProfile, PhoneEvidence, UserImpression } from '../../types';
import type { Anticipation } from '../memoryPalace/types';
import { getCalendarDayDifference, getLocalDateKey } from '../localDate';

/** 印象里组件用得到的几项。没有印象，或印象里一项能显示的都没有时返回 null。 */
export interface ImpressionView { mbti: string; summary: string; traits: string[]; updatedAt?: number }
export function impressionView(impression: UserImpression | undefined | null): ImpressionView | null {
    if (!impression) return null;
    const mbti = impression.mbti_analysis?.type?.trim() || '';
    const summary = impression.personality_core?.summary?.trim() || '';
    const traits = (impression.personality_core?.observed_traits || [])
        .filter((trait): trait is string => typeof trait === 'string' && !!trait.trim())
        .slice(0, 3);
    if (!mbti && !summary && !traits.length) return null;
    return { mbti, summary, traits, updatedAt: impression.lastUpdated };
}

/** 正在期待的事，新的在前。 */
export const sortAnticipations = (list: readonly Anticipation[]): Anticipation[] =>
    [...list].sort((a, b) => b.createdAt - a.createdAt);

/** 相识第几天：第一条消息那天算第 1 天，按设备日期。时间戳无效返回 null。 */
export function chatDaysSince(firstAt: number, todayKey: string): number | null {
    if (!Number.isFinite(firstAt) || firstAt <= 0) return null;
    const diff = getCalendarDayDifference(getLocalDateKey(new Date(firstAt)), todayKey);
    return diff === null ? null : Math.max(1, diff + 1);
}

/** 「今天」「昨天」「N 天前」，按设备日期。 */
export function relativeDaysText(timestamp: number, todayKey: string): string {
    const diff = getCalendarDayDifference(getLocalDateKey(new Date(timestamp)), todayKey);
    if (diff === null) return '';
    if (diff <= 0) return '今天';
    if (diff === 1) return '昨天';
    return `${diff} 天前`;
}

export interface UnreadEntry { id: string; name: string; avatar: string; count: number }
/** 有未读的角色，条数多的在前；已经删掉的角色不列。 */
export function summarizeUnread(
    characters: readonly Pick<CharacterProfile, 'id' | 'name' | 'avatar'>[],
    unread: Readonly<Record<string, number>>,
): { total: number; entries: UnreadEntry[] } {
    const entries = characters
        .filter(c => (unread[c.id] || 0) > 0)
        .map(c => ({ id: c.id, name: c.name, avatar: c.avatar || '', count: unread[c.id] }))
        .sort((a, b) => b.count - a.count);
    return { total: entries.reduce((sum, entry) => sum + entry.count, 0), entries };
}

/** 通话时长：不到一小时 `M:SS`，否则 `H:MM:SS`。 */
export function formatCallDuration(seconds: number): string {
    const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** 实例对应的群：设置里指定的群还在就用它，否则第一个群；一个群都没有返回 null。 */
export function resolveWidgetGroup<T extends Pick<GroupProfile, 'id'>>(groups: readonly T[], configGroupId: string | undefined): T | null {
    return (configGroupId && groups.find(group => group.id === configGroupId)) || groups[0] || null;
}

/** 手机里最新的几条记录。 */
export const latestPhoneRecords = (records: readonly PhoneEvidence[] | undefined, count: number): PhoneEvidence[] =>
    [...(records || [])].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, count);

const PHONE_TYPE_LABELS: Record<string, string> = { chat: '聊天', order: '购物', social: '朋友圈', delivery: '外卖' };
export const phoneRecordTypeLabel = (type: string): string => PHONE_TYPE_LABELS[type] || '';

/**
 * 见面立绘：照见面里的取法（DateSession 的 resolveSpriteFromState），
 * 按挂起时的皮肤和情绪键找；找不到用当前皮肤的 normal / default / 第一张，最后退回头像。
 */
export function dateSpriteFor(
    char: Pick<CharacterProfile, 'avatar' | 'sprites' | 'dateSkinSets' | 'activeSkinSetId'>,
    state?: Pick<DateState, 'currentSpriteKey' | 'activeSkinSetId'> | null,
): string {
    const skinSprites = (skinId?: string) => {
        const skin = skinId && char.dateSkinSets?.find(s => s.id === skinId);
        return skin && Object.keys(skin.sprites || {}).length ? skin.sprites : undefined;
    };
    const sprites = skinSprites(state?.activeSkinSetId) || skinSprites(char.activeSkinSetId) || char.sprites || {};
    const key = state?.currentSpriteKey;
    if (key && sprites[key]) return sprites[key];
    const fallback = sprites.normal || sprites.default || Object.entries(sprites).find(([k, v]) => k !== 'chibi' && v)?.[1];
    return fallback || char.avatar || '';
}

// ---- 静态预览的示例数据 ----

export const PREVIEW_IMPRESSION: ImpressionView = {
    mbti: 'INFP',
    summary: '嘴上说随便，其实什么都记在心里，是个很会照顾人的家伙。',
    traits: ['细心', '有点嘴硬', '爱分享'],
    updatedAt: Date.now() - 2 * 86_400_000,
};
export const PREVIEW_ANTICIPATIONS = ['周末一起去看海', '你答应要带的那家甜品', '下次见面听你讲新的故事'];
/** 示例里第一条消息在 127 天前的中午，相识第 128 天。 */
export const PREVIEW_CHAT_DAYS = { count: 3456, firstAt: (() => { const at = new Date(); at.setDate(at.getDate() - 127); at.setHours(12, 0, 0, 0); return at.getTime(); })() };
export const PREVIEW_UNREAD_ENTRIES: UnreadEntry[] = [
    { id: 'preview-a', name: '小雨', avatar: '', count: 3 },
    { id: 'preview-b', name: '阿澈', avatar: '', count: 1 },
];
export interface WidgetCallInfo { endedAt: number; durationSec: number; mode: 'voice' | 'video'; keepsake: string }
export const PREVIEW_CALL: WidgetCallInfo = { endedAt: Date.now() - 3 * 3600_000, durationSec: 754, mode: 'voice', keepsake: '说好了明天早点睡。' };
export interface WidgetGroupMessage { sender: string; text: string; timestamp: number }
export const PREVIEW_GROUP = { name: '周末小分队', message: { sender: '小雨', text: '明天几点集合呀？我带零食！', timestamp: Date.now() - 20 * 60_000 } };
export const PREVIEW_PHONE_RECORDS: PhoneEvidence[] = [
    { id: 'p1', type: 'chat', title: '和室友的聊天', detail: '「今晚谁去买夜宵？」', timestamp: Date.now() - 30 * 60_000 },
    { id: 'p2', type: 'order', title: '购物车', detail: '一盒草莓大福', timestamp: Date.now() - 3 * 3600_000 },
    { id: 'p3', type: 'social', title: '朋友圈', detail: '发了一张晚霞', timestamp: Date.now() - 26 * 3600_000 },
];
export const PREVIEW_PHONE_CONTACTS = 12;
export const PREVIEW_LAST_DATE_DAYS_AGO = 3;
export const PREVIEW_USER_CARD = { name: '我', avatar: '', bio: '今天也在认真生活。' };
