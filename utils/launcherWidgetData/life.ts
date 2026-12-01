/**
 * 生活类桌面组件（今日预算、存钱目标、交换日记、待办清单、热点榜、TA 在听、小屋待办与纸条、TA 的相册）的纯计算和静态预览示例数据。
 * 取数 Hook 在 components/launcher/widgetData/life.ts，这里不碰数据库、不碰 React，方便单测。
 */
import type {
    BankTransaction, CharacterProfile, CharCurrentListening, DiaryEntry, HotNewsItem, RoomNote, RoomTodo, SavingsGoal, Task,
} from '../../types';
import { isExpense } from '../bankLedger';
import { sumMoney } from '../format';
import { addLocalDays, getLocalDateKey, getVirtualDayKey, parseLocalDateKey } from '../localDate';
import { nowInTimeZone, resolveCharTimeZone } from '../timezone';

// ---- 今日预算 ----

/** 某天（设备日期 `YYYY-MM-DD`）的支出合计。没有 type 的旧流水按支出算（与本月收支同一口径）。 */
export function dayExpense(transactions: readonly BankTransaction[], dayKey: string): number {
    return sumMoney(transactions.filter(tx => tx.dateStr === dayKey && isExpense(tx)).map(tx => tx.amount));
}

export interface WidgetBankToday { currency: string; spent: number; /** 日预算；没设（0 或缺失）时是 0 */ budget: number }

// ---- 存钱目标 ----

export type WidgetGoal = Pick<SavingsGoal, 'id' | 'name' | 'icon' | 'currentAmount' | 'targetAmount' | 'isCompleted'>;

/** 组件上显示哪几个目标：没攒完的排前面，其余保持存钱罐里的顺序。 */
export function pickGoals(goals: readonly SavingsGoal[], count: number): WidgetGoal[] {
    return [...goals.filter(goal => !goal.isCompleted), ...goals.filter(goal => goal.isCompleted)]
        .slice(0, count)
        .map(({ id, name, icon, currentAmount, targetAmount, isCompleted }) => ({ id, name, icon, currentAmount, targetAmount, isCompleted }));
}

/** 进度 0~1；目标金额不合法时按 0。 */
export const goalRatio = (current: number, target: number): number =>
    target > 0 && Number.isFinite(current) ? Math.min(1, Math.max(0, current / target)) : 0;

// ---- 交换日记 ----

export interface WidgetDiary { date: string; opening: string; replied: boolean }

/** 最新一篇（按日记日期，同一天取后写的），只留日期、用户那页的第一段和 TA 回没回信。 */
export function latestDiary(diaries: readonly DiaryEntry[]): WidgetDiary | null {
    let latest: DiaryEntry | null = null;
    for (const diary of diaries) {
        if (!latest || diary.date > latest.date || (diary.date === latest.date && diary.timestamp > latest.timestamp)) latest = diary;
    }
    if (!latest) return null;
    const opening = (latest.userPage?.text || '').split(/\n+/).map(line => line.trim()).find(Boolean) || '';
    return { date: latest.date, opening, replied: !!latest.charPage };
}

// ---- 待办清单 ----

export interface WidgetTask { id: string; title: string; supervisorId: string; /** 截止日 `YYYY-MM-DD`，没有或写错时为空 */ date: string; overdue: boolean }

/**
 * 没完成的待办。日期口径同时光契约日历（deadline 取前 10 位、写错的不算日期）；
 * 有日期的按日期排在前面，没日期的按创建时间新的在前排在后面。截止日早于今天（设备日期）的标成过期。
 */
export function pendingTasks(tasks: readonly Task[], todayKey: string): WidgetTask[] {
    const rows = tasks.filter(task => !task.isCompleted).map(task => {
        const date = task.deadline?.slice(0, 10) || '';
        const valid = !!date && !!parseLocalDateKey(date);
        return { task, date: valid ? date : '' };
    });
    rows.sort((a, b) => {
        if (a.date && b.date) return a.date.localeCompare(b.date) || a.task.createdAt - b.task.createdAt;
        if (a.date || b.date) return a.date ? -1 : 1;
        return b.task.createdAt - a.task.createdAt;
    });
    return rows.map(({ task, date }) => ({ id: task.id, title: task.title, supervisorId: task.supervisorId, date, overdue: !!date && date < todayKey }));
}

/** 待办日期的短写法：今天、明天，其余 M/D。 */
export function taskDateText(date: string, todayKey: string): string {
    if (!date) return '';
    if (date === todayKey) return '今天';
    if (date === addLocalDays(todayKey, 1)) return '明天';
    const [, month, day] = date.split('-');
    return `${Number(month)}/${Number(day)}`;
}

// ---- 热点榜 ----

export interface WidgetHotNewsRow { title: string; source: string; hot: boolean }
export interface WidgetHotNews { fetchedAt: number; rows: WidgetHotNewsRow[] }

/** 快照里存不了热度和名次，前几条（各平台第一名交错排在最前）带「热」。 */
const HOT_NEWS_HOT_COUNT = 3;

/** 前 count 条（空标题跳过）。 */
export function pickHotNewsRows(items: readonly HotNewsItem[], count: number): WidgetHotNewsRow[] {
    return items
        .filter(item => item?.title?.trim())
        .slice(0, count)
        .map((item, index) => ({ title: item.title.trim(), source: item.source || '', hot: index < HOT_NEWS_HOT_COUNT }));
}

/** 「刚刚更新」「x 分钟前更新」「x 小时前更新」「x 天前更新」。 */
export function updatedAgoText(fetchedAt: number, now: number = Date.now()): string {
    const minutes = Math.floor(Math.max(0, now - fetchedAt) / 60_000);
    if (minutes < 1) return '刚刚更新';
    if (minutes < 60) return `${minutes} 分钟前更新`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} 小时前更新`;
    return `${Math.floor(hours / 24)} 天前更新`;
}

// ---- 小屋 ----

/** 小屋的「今天」：按角色时区，凌晨 6 点前算前一天（同 RoomApp 的 getVirtualDay）。 */
export const roomDayKey = (char: Pick<CharacterProfile, 'customTimezoneEnabled' | 'customTimezone'> | null, now: Date = new Date()): string =>
    getVirtualDayKey(nowInTimeZone(resolveCharTimeZone(char), now));

export type WidgetRoomTodoItem = RoomTodo['items'][number];

export const ROOM_NOTE_TYPE_LABELS: Record<RoomNote['type'], string> = {
    thought: '想法', lyric: '歌词', gossip: '八卦', doodle: '涂鸦', search: '搜索记录',
};

export type WidgetRoomNote = Pick<RoomNote, 'content' | 'type' | 'timestamp'>;

export function latestRoomNote(notes: readonly RoomNote[]): WidgetRoomNote | null {
    let latest: RoomNote | null = null;
    for (const note of notes) if (!latest || note.timestamp > latest.timestamp) latest = note;
    return latest ? { content: latest.content, type: latest.type, timestamp: latest.timestamp } : null;
}

// ---- 相册 ----

/** 小时编号：按设备时区的整点递增（加上时区偏移，半点时区也在本地整点换）。 */
export const localHourNumber = (now: Date = new Date()): number =>
    Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 3_600_000);

/** 这一小时该显示第几张：按小时编号轮着来，同一小时里不变，跨小时换下一张，所有照片轮完一遍才重复。没有照片是 -1。 */
export function hourlyPickIndex(count: number, now: Date = new Date()): number {
    if (count <= 0) return -1;
    const hour = localHourNumber(now);
    return ((hour % count) + count) % count;
}

// ---- 静态预览的示例数据 ----
// 美化分享的预览走 renderToStaticMarkup，不跑 effect，组件用这些同步排出像样的内容。

export const PREVIEW_BANK_TODAY: WidgetBankToday = { currency: '¥', spent: 68.5, budget: 100 };
export const PREVIEW_GOALS: WidgetGoal[] = [
    { id: 'g1', name: '一起去看海', icon: '🌊', currentAmount: 3200, targetAmount: 5000, isCompleted: false },
    { id: 'g2', name: '新相机', icon: '📷', currentAmount: 1500, targetAmount: 6000, isCompleted: false },
    { id: 'g3', name: '演唱会门票', icon: '🎫', currentAmount: 880, targetAmount: 1280, isCompleted: false },
    { id: 'g4', name: '生日礼物', icon: '🎁', currentAmount: 520, targetAmount: 520, isCompleted: true },
];
export const previewDiary = (todayKey: string = getLocalDateKey()): WidgetDiary =>
    ({ date: todayKey, opening: '今天下了一整天的雨，窝在窗边把那本书看完了。', replied: true });
export const PREVIEW_TASK_SUPERVISOR_ID = 'preview';
export function previewTasks(todayKey: string = getLocalDateKey()): WidgetTask[] {
    const row = (id: string, title: string, date: string): WidgetTask =>
        ({ id, title, supervisorId: PREVIEW_TASK_SUPERVISOR_ID, date, overdue: !!date && date < todayKey });
    return [
        row('t1', '交读书笔记', addLocalDays(todayKey, -1)),
        row('t2', '给猫咪买罐头', todayKey),
        row('t3', '整理房间', addLocalDays(todayKey, 1)),
        row('t4', '预约体检', addLocalDays(todayKey, 5)),
        row('t5', '学一首新歌', ''),
    ];
}
export const previewHotNews = (now: number = Date.now()): WidgetHotNews => ({
    fetchedAt: now - 2 * 3_600_000,
    rows: pickHotNewsRows([
        { title: '初雪落在了城市上空', source: '微博' },
        { title: '年度书单陆续公布', source: '知乎' },
        { title: '流星雨今晚迎来极大', source: '百度' },
        { title: '新番定档消息汇总', source: 'B站' },
        { title: '冬日热饮推荐', source: '抖音' },
        { title: '周末短途旅行去哪儿', source: '微博' },
        { title: '手账排版小技巧', source: '知乎' },
        { title: '猫咪冬天为什么爱钻被窝', source: '百度' },
    ], 8),
});
export const PREVIEW_LISTENING: Pick<CharCurrentListening, 'songName' | 'artists' | 'vibe'> =
    { songName: '晴天', artists: '周杰伦', vibe: '下雨的午后适合这首。' };
export const PREVIEW_ROOM_TODO: WidgetRoomTodoItem[] = [
    { text: '给窗台的花浇水', done: true },
    { text: '把上周的照片洗出来', done: false },
    { text: '试着做一次松饼', done: false },
    { text: '早点睡', done: false },
];
export const previewRoomNote = (now: number = Date.now()): WidgetRoomNote =>
    ({ content: '今天路过面包店，想起你说喜欢可颂。', type: 'thought', timestamp: now - 40 * 60_000 });
export const PREVIEW_GALLERY_REVIEW = '那天的晚霞，红得像要烧起来。';
