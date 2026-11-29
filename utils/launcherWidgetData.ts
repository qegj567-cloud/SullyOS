/**
 * 桌面信息组件（聊天快捷入口、最近消息、角色此刻、本月收支、纪念日）和模板组件共用的纯计算。
 * 取数在 components/launcher/widgetData.ts，这里只放不碰数据库、不碰 React 的部分，方便单测。
 */
import type { Anniversary, BankTransaction, CharacterBuff, CharacterProfile, ScheduleSlot } from '../types';
import { ledgerTotals } from './bankLedger';
import { formatMoney } from './format';
import { addLocalDays, getCalendarDayDifference, getLocalDateKey } from './localDate';

/**
 * 实例对应的角色：设置里指定的角色还在就用它；否则跟随当前聊天角色；再否则第一个角色。
 * 一个角色都没有时返回 null，由组件显示「还没有角色」。
 */
export function resolveWidgetCharacter<T extends Pick<CharacterProfile, 'id'>>(
    characters: readonly T[],
    configCharId: string | undefined,
    activeCharacterId: string | null | undefined,
): T | null {
    if (!characters.length) return null;
    return (configCharId && characters.find(c => c.id === configCharId))
        || (activeCharacterId && characters.find(c => c.id === activeCharacterId))
        || characters[0];
}

/** 角标上的数字。 */
export const widgetBadgeText = (count: number): string => count > 99 ? '99+' : String(count);

const pad2 = (n: number) => String(n).padStart(2, '0');
export const formatHHmm = (date: Date): string => `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
export const formatWeekday = (date: Date): string => WEEKDAYS[date.getDay()];

/** 消息时间：今天显示 HH:mm，今年更早的显示 M/D，往年的带上年份。按设备时间。 */
export function formatWidgetMessageTime(timestamp: number, now: Date = new Date()): string {
    if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
    const at = new Date(timestamp);
    if (getLocalDateKey(at) === getLocalDateKey(now)) return formatHHmm(at);
    const md = `${at.getMonth() + 1}/${at.getDate()}`;
    return at.getFullYear() === now.getFullYear() ? md : `${at.getFullYear()}/${md}`;
}

export interface WidgetMonthLedger { currency: string; expense: number; income: number; balance: number }

/** 某个月（`YYYY-MM`）的支出、收入、结余。没有 type 的旧流水按支出算（ledgerTotals 的口径）。 */
export function monthLedgerTotals(transactions: readonly BankTransaction[], monthKey: string) {
    return ledgerTotals(transactions.filter(tx => typeof tx.dateStr === 'string' && tx.dateStr.startsWith(monthKey)));
}

export type AnniversaryState = 'future' | 'today' | 'past';
export interface AnniversaryPick { anniversary: Anniversary; days: number; state: AnniversaryState }

/**
 * 纪念日组件显示哪一条：今天及以后的里面最近的一条；没有就挑最近过去的一条。
 * days 是带符号的天数差（今天 → 纪念日），日期写错的条目跳过。同一天有多条时取列表里靠前的。
 */
export function pickAnniversary(list: readonly Anniversary[], todayKey: string): AnniversaryPick | null {
    let future: { anniversary: Anniversary; days: number } | null = null;
    let past: { anniversary: Anniversary; days: number } | null = null;
    for (const anniversary of list) {
        const days = getCalendarDayDifference(todayKey, anniversary.date);
        if (days === null) continue;
        if (days >= 0) {
            if (!future || days < future.days) future = { anniversary, days };
        } else if (!past || days > past.days) {
            past = { anniversary, days };
        }
    }
    const hit = future || past;
    if (!hit) return null;
    return { ...hit, state: hit.days > 0 ? 'future' : hit.days === 0 ? 'today' : 'past' };
}

/** 「还有 N 天」/「就是今天」/「已经 N 天」。 */
export const anniversaryDaysText = ({ days, state }: Pick<AnniversaryPick, 'days' | 'state'>): string =>
    state === 'today' ? '就是今天' : state === 'future' ? `还有 ${days} 天` : `已经 ${-days} 天`;

/** 当前日程项和下一项。index 是 getCurrentScheduleSlotIndex 的结果，-1 表示今天的第一项还没开始。 */
export function scheduleCurrentAndNext(slots: readonly ScheduleSlot[], index: number): { current: ScheduleSlot | null; next: ScheduleSlot | null } {
    return { current: index >= 0 ? slots[index] ?? null : null, next: slots[index + 1] ?? null };
}

// ---- 静态预览的示例数据 ----
// 美化分享的预览走 renderToStaticMarkup，不跑 effect，组件要用这些同步排出像样的内容。

export const PREVIEW_MESSAGE_TEXT = '今天也有想和你分享的小事。';
export const previewMessage = () => ({ text: PREVIEW_MESSAGE_TEXT, timestamp: Date.now() - 5 * 60_000 });
export const PREVIEW_UNREAD = 2;
const PREVIEW_SLOTS: ScheduleSlot[] = [
    { startTime: '14:00', activity: '在咖啡馆看书', emoji: '📖', location: '街角咖啡馆' },
    { startTime: '19:30', activity: '整理今天的照片', emoji: '📷' },
];
export const PREVIEW_SCHEDULE = { current: PREVIEW_SLOTS[0], next: PREVIEW_SLOTS[1] };
export const PREVIEW_MOOD: Pick<CharacterBuff, 'label' | 'emoji'> = { label: '心情不错', emoji: '☀️' };
export const PREVIEW_LEDGER: WidgetMonthLedger = { currency: '¥', expense: 1286.5, income: 3200, balance: 1913.5 };
export function previewAnniversary(todayKey: string = getLocalDateKey()): AnniversaryPick {
    return { anniversary: { id: 'preview', title: '第一次见面', date: addLocalDays(todayKey, 12), charId: '' }, days: 12, state: 'future' };
}

// ---- 模板组件的占位符 ----

/** 模板组件能用的占位符，一个不多一个不少；值都是字符串，取不到是空串。 */
export const WIDGET_TEMPLATE_KEYS = [
    'time.hhmm', 'date.month', 'date.day', 'date.weekday',
    'user.name',
    'char.name', 'char.avatar',
    'chat.lastMessage', 'chat.lastTime', 'chat.unread',
    'schedule.time', 'schedule.activity', 'schedule.emoji', 'schedule.location', 'schedule.nextTime', 'schedule.nextActivity',
    'mood.label', 'mood.emoji',
    'bank.currency', 'bank.expense', 'bank.income', 'bank.balance',
    'anniversary.title', 'anniversary.days', 'anniversary.date', 'anniversary.state',
] as const;
export type WidgetTemplateKey = typeof WIDGET_TEMPLATE_KEYS[number];

export interface WidgetTemplateInput {
    now: Date;
    userName?: string;
    charName?: string;
    /** 已解析好的头像地址；只接受 data: / blob:，其余（http 直链、空值）一律给空串，模板渲染环境不联网。 */
    avatarUrl?: string;
    /** 有角色时才有意义；没有角色传 undefined，未读给空串。 */
    unread?: number;
    lastMessage?: { text: string; timestamp: number } | null;
    schedule?: { current: ScheduleSlot | null; next: ScheduleSlot | null } | null;
    mood?: Pick<CharacterBuff, 'label' | 'emoji'> | null;
    ledger?: WidgetMonthLedger | null;
    anniversary?: AnniversaryPick | null;
}

/**
 * 头像地址只放行 data: 和 blob:，且不能含括号、引号、反斜杠、空白和尖括号：
 * 它会被放进模板内联样式的 url(...)，HTML 转义管不住右括号，一个 ) 就能把后面的文字变成新的 CSS 声明。
 */
const safeAvatar = (url: string | undefined) => url && /^(?:data:|blob:)[^()'"\\\s<>]*$/i.test(url) ? url : '';

export function buildWidgetTemplateValues(input: WidgetTemplateInput): Record<WidgetTemplateKey, string> {
    const { now, schedule, ledger, anniversary } = input;
    return {
        'time.hhmm': formatHHmm(now),
        'date.month': String(now.getMonth() + 1),
        'date.day': String(now.getDate()),
        'date.weekday': formatWeekday(now),
        'user.name': input.userName || '',
        'char.name': input.charName || '',
        'char.avatar': safeAvatar(input.avatarUrl),
        'chat.lastMessage': input.lastMessage?.text || '',
        'chat.lastTime': input.lastMessage ? formatWidgetMessageTime(input.lastMessage.timestamp, now) : '',
        'chat.unread': input.unread === undefined ? '' : String(input.unread),
        'schedule.time': schedule?.current?.startTime || '',
        'schedule.activity': schedule?.current?.activity || '',
        'schedule.emoji': schedule?.current?.emoji || '',
        'schedule.location': schedule?.current?.location || '',
        'schedule.nextTime': schedule?.next?.startTime || '',
        'schedule.nextActivity': schedule?.next?.activity || '',
        'mood.label': input.mood?.label || '',
        'mood.emoji': input.mood?.emoji || '',
        'bank.currency': ledger?.currency || '',
        'bank.expense': ledger ? formatMoney(ledger.expense) : '',
        'bank.income': ledger ? formatMoney(ledger.income) : '',
        'bank.balance': ledger ? formatMoney(ledger.balance) : '',
        'anniversary.title': anniversary?.anniversary.title || '',
        'anniversary.days': anniversary ? String(Math.abs(anniversary.days)) : '',
        'anniversary.date': anniversary?.anniversary.date || '',
        'anniversary.state': anniversary?.state || '',
    };
}
