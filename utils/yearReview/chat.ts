/**
 * 年度报告里要翻聊天记录才知道的那几样：最开始的几句、口头禅、小习惯、没来的那几天、戳一戳和没人收的转账。
 * 只看和点评角色一个人的私聊，在选定角色后读一遍，结果随数字快照存进历史。口径见 docs/year-review.md「从聊天里翻出来的」。
 */
import type { Message } from '../../types';
import { DB } from '../db';
import { getCalendarDayDifference, getLocalDateKey } from '../localDate';
import { categoryOf, originalText } from '../usageStats';
import { pickPhrases, type YearReviewPhrases } from './phrases';

export type YearReviewHabit =
    /** TA 最多连着发了几条你才回。burst 是中间没停过十分钟、一口气发的，prompt 是条数很少、你一小时内就回了，其余是 waiting */
    | { key: 'streak'; kind: 'burst' | 'waiting' | 'prompt'; count: number; at: number }
    /** 说过晚安的夜晚、其中又接着聊的、最久多聊了几分钟 */
    | { key: 'goodnight'; nights: number; stayed: number; minutes: number }
    | { key: 'laugh'; char: '哈' | '呜'; total: number; longest: number }
    | { key: 'longest'; chars: number; at: number }
    | { key: 'single'; days: number; at: number; text: string }
    | { key: 'like'; first: 'user' | 'char'; at: number; mine: number; theirs: number }
    | { key: 'newYear'; at: number; text: string }
    | { key: 'sticker'; name: string; count: number };

export interface YearReviewChat {
    /** 生成时的角色名 */
    name: string;
    /** 现存最早的几句私聊，不限今年 */
    firstLines: { mine: boolean; text: string }[];
    phrases: YearReviewPhrases | null;
    pokes: { mine: number; theirs: number };
    /** 到现在还没有人收的转账：toYou 是 TA 转来、你没收的 */
    unclaimed: { toYou: number; toThem: number };
    /** 最多四条，最突出的在前 */
    habits: YearReviewHabit[];
    /** 今年隔得最久的一次；没有隔满三天时为 null */
    apart: { days: number; from: number; to: number; visits: number; back: string } | null;
    /** 3D 小屋里还没看过的小纸条 */
    unreadNotes: number;
}

/** 一条消息里用得到的部分，整段聊天只留这些在内存里 */
export interface ChatLine {
    at: number;
    mine: boolean;
    /** 私聊里的话；见面、通话、小屋里的发言只用来判断你在不在 */
    chat: boolean;
    kind: Message['type'];
    text: string;
    sticker?: string;
    /** 还没人收的转账 */
    pending?: boolean;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const READ_BATCH = 500;
const FIRST_LINES = 4;
const HABIT_LIMIT = 4;
const TEXT_LIMIT = 60;
const MIN_APART_DAYS = 3;
const REPORT_TEXT = /^糯米机 \d{4} 年度报告 · /;
/** 不是谁说的话：彼方和小游戏替用户广播的卡片、拼图成绩这类 */
const CARD_TYPES = new Set<Message['type']>(['vr_card', 'html_card', 'score_card', 'secret_note']);

function clip(text: string, limit = TEXT_LIMIT): string {
    const chars = Array.from(text.replace(/\s+/g, ' ').trim());
    return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : chars.join('');
}

/** 不算谁说过的话时返回 null。 */
export function toChatLine(m: Message): ChatLine | null {
    if (m.groupId || (m.role !== 'user' && m.role !== 'assistant') || !Number.isFinite(m.timestamp)) return null;
    if (m.metadata?.proactiveHint || CARD_TYPES.has(m.type)) return null;
    const text = originalText(m);
    // 从报告里复制出来粘进聊天的是一大段现成的字，再生成一份时不能当成你说的话
    if (REPORT_TEXT.test(text)) return null;
    const category = categoryOf(m);
    const chat = category === 'private';
    const mine = m.role === 'user';
    if (!chat && (!mine || category === 'other')) return null;
    // 定时发出的固定内容是用户自己写的，不是 TA 说的
    if (!mine && m.metadata?.activeMsg2?.messageType === 'fixed') return null;
    return {
        at: m.timestamp, mine, chat, kind: m.type, text: chat ? text : '',
        ...(m.type === 'emoji' && typeof m.metadata?.stickerName === 'string' ? { sticker: m.metadata.stickerName } : {}),
        ...(m.type === 'transfer' && !m.metadata?.receipt && m.metadata?.status === 'pending' ? { pending: true } : {}),
    };
}

const length = (text: string) => Array.from(text).length;
const countOf = (texts: string[], pattern: RegExp) => texts.reduce((sum, text) => sum + (text.match(pattern)?.length ?? 0), 0);

/** 整个分句就是一句喜欢：「我也喜欢你」「好爱你呀」算；「不太喜欢你」「我妈很喜欢你」「喜欢你做的饭」「喜欢你吗」不算。 */
const LIKE = /^(?:我|是|真的?|好|超级?|最|很|太|也|还|一直|永远|就|更|特别|非常|其实|因为|但|可是|都|越来越|说|再|只|会|今天|明天|每天|今年|明年|嗯|啊)*(?:喜欢|爱)死?你(?:了|啊|呀|哦|喔|啦|哟|噢|的)*$|^(?:i )?(?:really |still |also )?(?:love|like) you(?: too| so much)?$/i;
const saysLike = (text: string) => text.split(/[^\p{L}\p{N} ]+/u).some(clause => LIKE.test(clause.trim()));

function streakHabit(lines: ChatLine[], inYear: (at: number) => boolean): YearReviewHabit | null {
    const none = () => ({ count: 0, from: 0, to: 0, answered: Infinity });
    /** all 从你上次说话数到你再开口；burst 中间停过十分钟就重新数，几天前的一句才不会把那一口气盖住 */
    const best = { all: none(), burst: none() };
    let run = { all: none(), burst: none() };
    for (const line of lines) {
        if (line.mine) { run.all.answered = line.at; run = { all: none(), burst: none() }; continue; }
        if (run.burst.count && line.at - run.burst.to > 10 * MINUTE) run.burst = none();
        for (const kind of ['all', 'burst'] as const) {
            const current = run[kind];
            if (!current.count) current.from = line.at;
            current.count++;
            current.to = line.at;
            if (inYear(current.from) && current.count > best[kind].count) best[kind] = current;
        }
    }
    const { all, burst } = best;
    if (burst.count >= 10) return { key: 'streak', kind: 'burst', count: burst.count, at: burst.from };
    if (all.count < 3) return null;
    const prompt = all.to - all.from <= 10 * MINUTE && all.answered - all.to <= HOUR;
    return { key: 'streak', kind: prompt ? 'prompt' : 'waiting', count: all.count, at: all.from };
}

function goodnightHabit(mine: ChatLine[], inYear: (at: number) => boolean): YearReviewHabit | null {
    let nights = 0, stayed = 0, minutes = 0;
    for (let i = 0; i < mine.length; i++) {
        if (!inYear(mine[i].at) || !/晚安|good ?night/i.test(mine[i].text)) continue;
        nights++;
        // 之后隔不到三小时又说话，就还没睡；这一夜里再说的晚安不另算
        const start = mine[i].at;
        while (i + 1 < mine.length && mine[i + 1].at - mine[i].at < 3 * HOUR) i++;
        const extra = Math.round((mine[i].at - start) / MINUTE);
        if (extra >= 10) stayed++;
        minutes = Math.max(minutes, extra);
    }
    return nights >= 3 ? { key: 'goodnight', nights, stayed, minutes } : null;
}

/** 从够得上的几条里挑最突出的，weight 越大越靠前；连着说的那条一定在。 */
function pickHabits(lines: ChatLine[], year: number, now: number): YearReviewHabit[] {
    const inYear = (at: number) => new Date(at).getFullYear() === year;
    const mine = lines.filter(line => line.mine);
    const said = mine.filter(line => line.text && inYear(line.at));
    const texts = said.map(line => line.text);
    const found: { habit: YearReviewHabit; weight: number }[] = [];

    const streak = streakHabit(lines, inYear);
    if (streak) found.push({ habit: streak, weight: 2 });

    const goodnight = goodnightHabit(mine, inYear);
    if (goodnight?.key === 'goodnight') found.push({ habit: goodnight, weight: goodnight.stayed >= 3 ? 1 : .5 });

    const [ha, wu] = [countOf(texts, /哈/g), countOf(texts, /呜/g)];
    const [char, total] = wu > ha ? ['呜' as const, wu] : ['哈' as const, ha];
    if (total >= 20) {
        const longest = Math.max(...texts.flatMap(text => text.match(char === '哈' ? /哈+/g : /呜+/g) ?? []).map(length), 1);
        found.push({ habit: { key: 'laugh', char, total, longest }, weight: total >= 300 ? .8 : .5 });
    }

    const long = said.reduce<ChatLine | null>((best, line) => (length(line.text) > length(best?.text ?? '') ? line : best), null);
    if (long) {
        const chars = length(long.text);
        if (chars >= 300) found.push({ habit: { key: 'longest', chars, at: long.at }, weight: .75 });
        else if (chars <= 40 && said.length >= 100) found.push({ habit: { key: 'longest', chars, at: long.at }, weight: .6 });
    }

    const days = new Map<string, ChatLine[]>();
    for (const line of mine) if (inYear(line.at)) { const key = getLocalDateKey(new Date(line.at)); days.set(key, [...(days.get(key) ?? []), line]); }
    days.delete(getLocalDateKey(new Date(now)));
    // 那天唯一的一条得是话，只戳了一下或发了个表情的不算
    const singles = [...days.values()].filter(list => list.length === 1 && list[0].text).map(([line]) => line);
    const single = singles.filter(line => length(line.text) >= 2 && length(line.text) <= 30)
        .reduce<ChatLine | null>((best, line) => (length(line.text) > length(best?.text ?? '') ? line : best), null);
    if (single) found.push({ habit: { key: 'single', days: singles.length, at: single.at, text: single.text }, weight: .7 });

    const likes = lines.filter(line => line.text && saysLike(line.text));
    const likesNow = likes.filter(line => inYear(line.at));
    if (likesNow.length) {
        const mineCount = likesNow.filter(line => line.mine).length;
        found.push({ habit: { key: 'like', first: likes[0].mine ? 'user' : 'char', at: likes[0].at, mine: mineCount, theirs: likesNow.length - mineCount }, weight: .85 });
    }

    const newYear = said[0];
    if (newYear && getLocalDateKey(new Date(newYear.at)) === `${year}-01-01`) {
        found.push({ habit: { key: 'newYear', at: newYear.at, text: clip(newYear.text) }, weight: new Date(newYear.at).getHours() === 0 ? .8 : .6 });
    }

    const stickers = new Map<string, number>();
    for (const { sticker, at } of mine) if (sticker && inYear(at)) stickers.set(sticker, (stickers.get(sticker) ?? 0) + 1);
    const [top] = [...stickers].sort((a, b) => b[1] - a[1]);
    if (top && top[1] >= 5) found.push({ habit: { key: 'sticker', name: top[0], count: top[1] }, weight: top[1] >= 20 ? .8 : .55 });

    return found.sort((a, b) => b.weight - a.weight).slice(0, HABIT_LIMIT).map(({ habit }) => habit);
}

function pickApart(lines: ChatLine[], year: number): YearReviewChat['apart'] {
    let best: { days: number; from: number; to: number } | null = null;
    let last: number | null = null;
    for (const { mine, at } of lines) {
        if (!mine) continue;
        // 从去年跨过来的不算「这一年」
        if (last !== null && new Date(last).getFullYear() === year && new Date(at).getFullYear() === year) {
            const days = getCalendarDayDifference(getLocalDateKey(new Date(last)), getLocalDateKey(new Date(at))) ?? 0;
            if (days > (best?.days ?? 0)) best = { days, from: last, to: at };
        }
        last = at;
    }
    if (!best || best.days < MIN_APART_DAYS) return null;
    const { from, to } = best;
    // 你没说话，TA 却在一小时以后发来的，就是 TA 自己找来的；一次来访会拆成好几个气泡
    let visits = 0, visited = -Infinity;
    for (const { mine, at } of lines) {
        if (mine || at <= from + HOUR || at >= to) continue;
        if (at - visited > 10 * MINUTE) visits++;
        visited = at;
    }
    const day = getLocalDateKey(new Date(to));
    const back = lines.find(line => line.mine && line.at >= to && line.text && getLocalDateKey(new Date(line.at)) === day);
    return { ...best, visits, back: back ? clip(back.text) : '' };
}

/** 纯函数：和这个角色的全部聊天 → 要显示的几样。 */
export function buildYearReviewChat(src: {
    year: number; now: number; name: string; userName: string; lines: ChatLine[]; unreadNotes: number;
}): YearReviewChat {
    const { year, now, name } = src;
    const lines = [...src.lines].sort((a, b) => a.at - b.at);
    const thisYear = lines.filter(line => new Date(line.at).getFullYear() === year);
    const count = (kind: Message['type'], mine: boolean, pending?: boolean) =>
        thisYear.filter(line => line.kind === kind && line.mine === mine && (!pending || line.pending)).length;
    return {
        name,
        firstLines: lines.filter(line => line.text).slice(0, FIRST_LINES).map(({ mine, text }) => ({ mine, text: clip(text) })),
        phrases: pickPhrases(lines, year, [name, src.userName]),
        pokes: { mine: count('interaction', true), theirs: count('interaction', false) },
        unclaimed: { toYou: count('transfer', false, true), toThem: count('transfer', true, true) },
        habits: pickHabits(lines, year, now),
        apart: pickApart(lines, year),
        unreadNotes: src.unreadNotes,
    };
}

export async function readYearReviewChat(char: { id: string; name: string }, year: number, userName: string, now = Date.now(), signal?: AbortSignal): Promise<YearReviewChat> {
    const ids = await DB.getMessageIdsByCharId(char.id);
    const lines: ChatLine[] = [];
    // 分批读，用不到的部分（卡片、心象、图片）读完就放掉
    for (let i = 0; i < ids.length; i += READ_BATCH) {
        signal?.throwIfAborted();
        for (const message of await DB.getMessagesByIds(ids.slice(i, i + READ_BATCH))) {
            const line = toChatLine(message);
            if (line) lines.push(line);
        }
    }
    const { readHomeSecrets } = await import('../homeSecrets');
    const unreadNotes = await readHomeSecrets(char.id).then(notes => notes.filter(note => !note.seen).length, error => {
        console.warn('[YearReview] 小屋纸条没能读出来，这份报告不带那一页', error);
        return 0;
    });
    return buildYearReviewChat({ year, now, name: char.name, userName, lines, unreadNotes });
}
