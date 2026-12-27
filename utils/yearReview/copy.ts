/**
 * 年度报告每一页写死的文案：把数字快照变成要显示的字，模型写的话叠在上面。
 * 语气温柔克制：陈述句，不用感叹号，不堆形容词。数是 0 写「还没有」，不写「0 次」；
 * 没用过的功能不出排名句。页面按 id 渲染，结构见 YearReviewPageText。
 */

import { YEAR_REVIEW_ACHIEVEMENTS } from './achievements';
import type { YearReviewAi } from './ai';
import { bookComparisonText } from './books';
import type { YearReviewHabit } from './chat';
import type { YearReviewLifeKey, YearReviewNumbers } from './numbers';
import type { YearReviewOnceKey } from './once';

export type YearReviewPageId = 'cover' | 'firstDay' | 'total' | 'topChar' | 'withChar' | 'firstTalk' | 'bestMonth' | 'hours' | 'lights' | 'phrases' | 'habits' | 'apart' | 'notes' | 'meet' | 'memory' | 'neural' | 'recalled' | 'story' | 'wishes' | 'once' | 'life' | 'achievements' | 'everyone' | 'keywords' | 'letter' | 'summary';

/** 用户在各页写的评论，一页一条 */
export type YearReviewReplies = Partial<Record<YearReviewPageId, string>>;

export const YEAR_REVIEW_PAGE_NAMES: Record<YearReviewPageId, string> = {
    cover: '封面', firstDay: '初遇', total: '这一年说了多少', topChar: '最常聊的人',
    withChar: '和 TA 说了多少', firstTalk: '第一次和 TA 说话', bestMonth: '和 TA 说话最多的月份', hours: '时间习惯', lights: '亮着灯的日子', phrases: '口头禅', habits: '你们的小习惯', apart: '你没来的那几天', notes: '没看到的小纸条', meet: '见面与通话',
    memory: '记忆', neural: '神经链接', recalled: '想起你们的事', story: '最长的一个故事', wishes: '盼着的事', once: '只有过一次的事', life: '生活记录', achievements: '年度成就', everyone: '大家的这一年', keywords: '年度关键词', letter: '寄语', summary: '汇总卡',
};

/** 一段：小字引子、大字、大字下的说明、排名句。见面与通话这一页有两段。 */
export interface YearReviewBlock {
    lead: string | null;
    big: string | null;
    lines: string[];
    rank: string | null;
}

export interface YearReviewPageText {
    id: YearReviewPageId;
    /** 页名，如「时间习惯」 */
    name: string;
    /** 页面上方那句，如「这一年，你们说了」 */
    title: string;
    blocks: YearReviewBlock[];
    /** 列表上方的小标题，如「Sully 挑的三件」 */
    itemsTitle: string | null;
    /** 列表行：前三名、时间习惯、生活记录、大家去得最多的地方、年度回忆、关键词、汇总数字 */
    items: { label: string; value: string }[];
    /** 模型写的话，带说话人；不点评的报告为空 */
    speech: { speaker: string; text: string }[];
    /** 用户在这一页写的评论 */
    reply: string | null;
    /** 这一页有没有默认收起的具体内容；有的话界面给「打开看看」和分享开关 */
    secret: boolean;
    /** 这一页的数据，一行一条，发给角色的卡片用 */
    data: string[];
    /** 复制文字用的纯文字版 */
    plainText: string;
}

export interface YearReviewCopyContext {
    userName: string;
    /** 点评角色的名字；不点评时为 null */
    charName: string | null;
    /** 露出记忆原文、故事名这些具体内容；不给就写成「只有你们知道」 */
    open?: boolean;
    replies?: YearReviewReplies;
}

/** 这份报告实际有哪些页：聊天里翻出来的几页各自有数据才出；没选点评角色或今年没和 TA 聊过时去掉和 TA 的三页；一条记忆都没有时「神经链接」留着说明、后面三页不出，有记忆但缺哪项就不出哪页；一档都没够着时去掉「年度成就」；没有分位点表时去掉「大家的这一年」，没有模型内容时去掉关键词和寄语。 */
export function yearReviewPageIds(numbers: YearReviewNumbers, ai: YearReviewAi | null): YearReviewPageId[] {
    const { bond, chat } = numbers;
    const remembered = !!bond?.memories;
    const has: Partial<Record<YearReviewPageId, boolean>> = {
        withChar: !!numbers.withChar, firstTalk: !!numbers.withChar?.first, bestMonth: !!numbers.withChar,
        neural: !!bond, recalled: remembered && !!bond.recalled, story: remembered && !!bond.story, wishes: remembered && bond.wishes.fulfilled + bond.wishes.waiting > 0,
        phrases: !!chat?.phrases, habits: !!chat?.habits.length, apart: !!chat?.apart, notes: !!chat?.unreadNotes, once: !!numbers.once?.length,
        lights: !!numbers.lights, achievements: !!numbers.achievements?.length, everyone: !!numbers.everyone, keywords: !!ai, letter: !!ai,
    };
    return (['cover', 'firstDay', 'total', 'topChar', 'withChar', 'firstTalk', 'bestMonth', 'hours', 'lights', 'phrases', 'habits', 'apart', 'notes', 'meet', 'memory', 'neural', 'recalled', 'story', 'wishes', 'once', 'life', 'achievements', 'everyone', 'keywords', 'letter', 'summary'] as const)
        .filter(id => has[id] !== false);
}

const fmt = (n: number) => n.toLocaleString('en-US');
/** 四万一千字写「4.1 万字」，不到一万照实写 */
const charsText = (n: number) => (n >= 10000 ? `${Number((n / 10000).toFixed(1))} 万字` : `${fmt(n)} 字`);
const chineseCount = (n: number) => (['', '一', '两', '三'][n] ?? String(n));

function dateText(at: number, withYear: boolean): string {
    const d = new Date(at);
    return `${withYear ? `${d.getFullYear()} 年 ` : ''}${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

/** 'YYYY-MM-DD' → 「2 月 9 日」 */
const dateKeyText = (key: string) => `${Number(key.slice(5, 7))} 月 ${Number(key.slice(8, 10))} 日`;

/** 0–23 点 → 「凌晨 4 点」「中午 12 点」「晚上 10 点」 */
export function hourText(hour: number): string {
    if (hour < 6) return `凌晨 ${hour} 点`;
    if (hour < 12) return `上午 ${hour} 点`;
    if (hour === 12) return '中午 12 点';
    if (hour < 18) return `下午 ${hour - 12} 点`;
    return `晚上 ${hour - 12} 点`;
}

function durationText(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours) return minutes ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
    return minutes ? `${minutes} 分钟` : '不到 1 分钟';
}

/** 「超过了 86% 的糯米机用户」，前面可以带上是哪一项 */
export const rankText = (percent: number | null, subject = '') =>
    percent === null ? null : `${subject}超过了 ${percent}% 的糯米机用户`;

const block = (part: Partial<YearReviewBlock>): YearReviewBlock => ({ lead: null, big: null, lines: [], rank: null, ...part });

const LIFE_ROWS: Record<YearReviewLifeKey, { label: string; value: (n: string) => string; rankSubject: string }> = {
    diaries: { label: '日记', value: n => `${n} 篇`, rankSubject: '日记的篇数，' },
    bankTransactions: { label: '记账', value: n => `${n} 笔`, rankSubject: '记账的笔数，' },
    songs: { label: '写歌', value: n => `${n} 首`, rankSubject: '写的歌，' },
    friendFeedPosts: { label: '好友圈', value: n => `${n} 条动态`, rankSubject: '' },
    galleryImages: { label: '相册', value: n => `一共 ${n} 张`, rankSubject: '相册里的照片，' },
    emojis: { label: '表情包', value: n => `一共 ${n} 个`, rankSubject: '收藏的表情包，' },
};

/** 寄语里挑一句放汇总卡：去掉称呼和落款，取第一句长短合适的。 */
function letterQuote(letter: string): string {
    const sentences = (letter.match(/[^\n。！？!?]*[。！？!?]|[^\n。！？!?]+/g) ?? []).map(s => s.trim()).filter(Boolean);
    const body = sentences.filter(s => !/[：:]$/.test(s) && Array.from(s).length >= 6);
    const quote = body.find(s => Array.from(s).length <= 30) ?? body[0] ?? sentences[0] ?? '';
    return Array.from(quote).length > 40 ? `${Array.from(quote).slice(0, 40).join('')}…` : quote;
}

const clockText = (at: number) => `${new Date(at).getHours()}:${String(new Date(at).getMinutes()).padStart(2, '0')}`;

/** 「你们的小习惯」里的一条；聊天原文只在 open 时写出来。 */
function habitText(habit: YearReviewHabit, name: string, year: number, open: boolean): { label: string; value: string } {
    const day = (at: number) => dateText(at, new Date(at).getFullYear() !== year);
    switch (habit.key) {
        case 'streak':
            return { label: '连着说得最多的一次', value: habit.kind === 'burst' ? `${day(habit.at)}，${name} 一口气发来 ${fmt(habit.count)} 条。那天发生了什么？`
                : habit.kind === 'waiting' ? `${day(habit.at)}，你没回的时候，${name} 一个人说了 ${fmt(habit.count)} 条。`
                    : `${name} 最多连着说了 ${habit.count} 条，就等到了你。你回得很及时。` };
        case 'goodnight':
            return { label: '说完晚安以后', value: habit.stayed
                ? `说过晚安的夜晚有 ${fmt(habit.nights)} 个，其中 ${fmt(habit.stayed)} 个又接着聊，最久的一次多聊了 ${durationText(habit.minutes * 60)}。`
                : `说过晚安的夜晚有 ${fmt(habit.nights)} 个，每一次都说到做到。` };
        case 'laugh':
            return { label: habit.char.repeat(3), value: `这一年你打了 ${fmt(habit.total)} 个「${habit.char}」${habit.longest > 2 ? `，最长的一串有 ${fmt(habit.longest)} 个` : ''}。` };
        case 'longest':
            return { label: '最长的一条消息', value: habit.chars >= 100
                ? `${day(habit.at)}，一条就有 ${fmt(habit.chars)} 个字。那天你有很多话想说。` : `也只有 ${habit.chars} 个字，你一向言简意赅。` };
        case 'single':
            return { label: '只说了一句话的日子', value: `有 ${fmt(habit.days)} 天，你只和 ${name} 说了一句话。${open ? `${day(habit.at)}那句是「${habit.text}」。` : ''}` };
        case 'like': {
            const times = [habit.mine ? `你说了 ${fmt(habit.mine)} 次` : '', habit.theirs ? `${name} 说了 ${fmt(habit.theirs)} 次` : ''].filter(Boolean).join('，');
            return { label: '说喜欢', value: `先说「喜欢你」的是${habit.first === 'user' ? '你' : ` ${name}`}，在 ${day(habit.at)}。这一年，${times}。` };
        }
        case 'newYear':
            return { label: '新年第一句', value: `1 月 1 日 ${clockText(habit.at)}，${open ? `你对 ${name} 说「${habit.text}」。` : `你和 ${name} 说了新年的第一句话。`}` };
        case 'sticker':
            return { label: '发得最多的表情包', value: open ? `「${habit.name}」，${fmt(habit.count)} 次。` : `同一个表情，你发了 ${fmt(habit.count)} 次。` };
    }
}

/** 戳一戳和没人收的转账，放在「和 TA」那页的数字下面。 */
function smallActions({ name, pokes, unclaimed }: NonNullable<YearReviewNumbers['chat']>): string[] {
    const lines: string[] = [];
    if (pokes.theirs && pokes.mine) lines.push(`${name} 戳了你 ${fmt(pokes.theirs)} 次，你戳了 TA ${fmt(pokes.mine)} 次。`);
    else if (pokes.theirs) lines.push(`${name} 戳了你 ${fmt(pokes.theirs)} 次，你还没有戳回去。`);
    else if (pokes.mine) lines.push(`你戳了 ${name} ${fmt(pokes.mine)} 次，TA 还没有戳回来。`);
    if (unclaimed.toYou) lines.push(`${name} 有 ${fmt(unclaimed.toYou)} 笔转账，你一直没有收。`);
    if (unclaimed.toThem) lines.push(`你有 ${fmt(unclaimed.toThem)} 笔转账，${name} 一直没有收。`);
    return lines;
}

const ONCE_TEXT: Record<YearReviewOnceKey, string> = {
    game: '跑过一次团', novel: '写过一本小说', song: '写过一首歌', guidebook: '玩过一局攻略本', theater: '演过一场剧情', course: '上过一门课',
    capsule: '埋过一颗时光胶囊', appLock: '锁过一次你的 App', valentine: '过了情人节', whiteday: '过了白色情人节', like520: '过了 520',
};

const ONLY_YOURS = '只有你们知道';

type PageBody = Omit<YearReviewPageText, 'id' | 'name' | 'data' | 'reply' | 'plainText'>;

function pageBody(id: YearReviewPageId, n: YearReviewNumbers, ai: YearReviewAi | null, ctx: YearReviewCopyContext): PageBody {
    const speak = (text: string | undefined) => (ai && ctx.charName && text ? [{ speaker: ctx.charName, text }] : []);
    const page = (title: string, rest: Partial<PageBody> = {}): PageBody =>
        ({ title, blocks: [], itemsTitle: null, items: [], speech: [], secret: false, ...rest });

    switch (id) {
        case 'cover':
            return page('年度报告', {
                blocks: [block({ big: String(n.year), lines: [`${ctx.userName || '你'}和糯米机的这一年`] })],
                speech: speak(ai?.opening),
            });

        case 'firstDay': {
            const first = n.firstDay;
            return page('还记得你第一次在糯米机发言，是什么时候吗', {
                blocks: [first
                    ? block({
                        big: dateText(first.at, true),
                        lines: [first.daysAgo > 0 ? `到今天，已经过了 ${fmt(first.daysAgo)} 天。` : '就是今天。', '按这台设备上现存最早的一条记录算。'],
                    })
                    : block({ lines: ['这台设备上还没有你发过的消息。'] })],
            });
        }

        case 'total': {
            const t = n.total;
            const detail = [
                t.chars > 0 ? `共 ${fmt(t.chars)} 个字${t.book ? `，${bookComparisonText(t.book)}` : ''}。` : '',
                t.userMessages > 0 ? `其中 ${fmt(t.userMessages)} 条是你说的。` : '',
            ].join('');
            const blocks = [t.messages > 0
                ? block({ big: `${fmt(t.messages)} 条消息`, lines: detail ? [detail] : [] })
                : block({ lines: ['这一年你们还没有说过话。'] })];
            if (t.allTimeMessages) {
                blocks.push(block({ lines: [`从第一天算起，你的聊天记录一共 ${fmt(t.allTimeMessages)} 条`], rank: rankText(t.allTimeRank) }));
            }
            return page('这一年，你们说了', { blocks, speech: speak(ai?.comments.total) });
        }

        case 'topChar': {
            const [first] = n.topChars;
            return page('这一年，陪你最久的是', {
                blocks: [first
                    ? block({ big: first.name, lines: [`${fmt(first.messages)} 条${first.chatDays ? ` · 聊了 ${fmt(first.chatDays)} 天` : ''}`] })
                    : block({ lines: ['这一年还没有和谁聊过天。'] })],
                items: n.topChars.map(c => ({ label: c.name, value: `${fmt(c.messages)} 条` })),
                speech: speak(ai?.comments.topChar),
            });
        }

        case 'withChar': {
            const c = n.withChar;
            if (!c) return page('');
            const actions = n.chat ? smallActions(n.chat) : [];
            return page(`和 ${c.name}`, {
                blocks: [block({ big: `${fmt(c.messages)} 条` }), ...(actions.length ? [block({ lines: actions })] : [])],
                items: [{ label: '你说的', value: charsText(c.userChars) }, { label: `${c.name} 说的`, value: charsText(c.charChars) }],
            });
        }

        case 'firstTalk': {
            const c = n.withChar;
            if (!c?.first) return page('');
            const lines = n.chat?.firstLines ?? [];
            return page(`第一次和 ${c.name} 说话，是`, {
                blocks: [
                    block({ big: dateText(c.first.at, true) }),
                    c.first.daysAgo > 0
                        ? block({ lead: '到今天，你们认识了', big: `${fmt(c.first.daysAgo)} 天`, lines: c.chatDays > 0 ? [`这一年有 ${fmt(c.chatDays)} 天都说了话。`] : [] })
                        : block({ lines: ['就是今天。'] }),
                ],
                secret: lines.length > 0,
                itemsTitle: ctx.open && lines.length ? '最开始的几句' : null,
                items: ctx.open ? lines.map(line => ({ label: line.mine ? '你' : c.name, value: line.text })) : [],
            });
        }

        case 'bestMonth': {
            const c = n.withChar;
            if (!c) return page('');
            const { streak } = c;
            return page(`和 ${c.name} 说话最多的是`, {
                blocks: [block({
                    big: `${c.months.indexOf(Math.max(...c.months)) + 1} 月`,
                    lines: streak && streak.days > 1
                        ? [`从 ${dateKeyText(streak.from)}到 ${dateKeyText(streak.to)}，你们一天没落下，连着说了 ${fmt(streak.days)} 天。`] : [],
                })],
            });
        }

        case 'hours': {
            const h = n.hours;
            if (h.peakHour === null) {
                return page('你最常出现的时候是', { blocks: [block({ lines: ['这一年你还没有发过言。'] })], speech: speak(ai?.comments.time) });
            }
            const items: PageBody['items'] = [];
            if (h.latestNight) {
                const d = new Date(h.latestNight.at);
                items.push({ label: '最晚的一次', value: `${dateText(h.latestNight.at, false)} 凌晨 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}，和 ${h.latestNight.name}` });
            }
            if (h.busiestDay) items.push({ label: '话最多的一天', value: `${dateKeyText(h.busiestDay.date)}，说了 ${fmt(h.busiestDay.messages)} 条` });
            if (h.longestStreak > 0) items.push({ label: '最长连续', value: h.longestStreak > 1 ? `${fmt(h.longestStreak)} 天，一天没落下` : '1 天' });
            return page('你最常出现的时候是', { blocks: [block({ big: hourText(h.peakHour) })], items, speech: speak(ai?.comments.time) });
        }

        case 'lights':
            return page('说过话的日子，点一盏灯', {
                blocks: [block({ big: `${fmt(n.total.chatDays)} 天`, lines: [`${n.year} 年有 ${n.lights?.length ?? 365} 天，这些天都是亮着的。`] })],
            });

        case 'phrases': {
            const c = n.chat;
            if (!c?.phrases) return page('');
            const { mine, theirs, borrowed } = c.phrases;
            const row = (label: string, list: typeof mine) => (list.length
                ? [{ label, value: ctx.open ? list.map(phrase => `「${phrase.text}」${fmt(phrase.count)} 次`).join('，') : ONLY_YOURS }] : []);
            return page('你们的口头禅', {
                blocks: borrowed ? [block({ lines: [
                    `${ctx.open ? `「${borrowed.text}」` : '有一句话，'}是${borrowed.first === 'char' ? ` ${c.name} ` : '你'}先说的。${dateText(borrowed.at, new Date(borrowed.at).getFullYear() !== n.year)}起，${borrowed.first === 'char' ? '你' : `${c.name} `}也开始说了。`,
                ] })] : [],
                items: [...row('你常说', mine), ...row(`${c.name} 常说`, theirs)],
                secret: true,
            });
        }

        case 'habits': {
            const c = n.chat;
            if (!c?.habits.length) return page('');
            return page(`你和 ${c.name} 的小习惯`, {
                items: c.habits.map(habit => habitText(habit, c.name, n.year, !!ctx.open)),
                secret: c.habits.some(habit => 'text' in habit || habit.key === 'sticker'),
                speech: speak(ai?.comments.habits),
            });
        }

        case 'apart': {
            const c = n.chat;
            if (!c?.apart) return page('');
            const { days, from, to, visits, back } = c.apart;
            const day = (at: number) => dateText(at, new Date(at).getFullYear() !== n.year);
            return page('你没来的那几天', {
                blocks: [
                    block({ big: `${fmt(days)} 天`, lines: [`从 ${day(from)}到 ${day(to)}，你没有来找 ${c.name}，是你们这一年里隔得最久的一次。${visits ? `那几天里，${c.name} 来找过你 ${fmt(visits)} 次。` : ''}`] }),
                    ...(back ? [block({ lead: '回来以后，你说的第一句', big: ctx.open ? back : ONLY_YOURS })] : []),
                ],
                secret: !!back,
            });
        }

        case 'notes': {
            const c = n.chat;
            if (!c?.unreadNotes) return page('');
            return page(`${c.name} 有些话没说出口，写在了`, {
                blocks: [block({ big: `${fmt(c.unreadNotes)} 张小纸条`, lines: ['都放在 3D 小屋里，你还没有看到。', `去 ${c.name} 的小屋里坐坐，就能打开。`] })],
            });
        }

        case 'once': {
            const list = n.once ?? [];
            return page('这一年，只有过一次的事', {
                items: list.map(({ key, at, title, who }) => ({
                    label: dateText(at, false),
                    value: `${key === 'appLock' ? who || 'TA' : who ? `和 ${who}` : ''} ${ONCE_TEXT[key]}${ctx.open && title ? `，叫「${title}」` : ''}`.trim(),
                })),
                secret: list.some(({ title }) => title),
            });
        }

        case 'meet': {
            const m = n.meet;
            return page('除了打字，你们还', {
                blocks: [
                    m.encounters > 0
                        ? block({ big: `见了 ${fmt(m.encounters)} 面`, rank: rankText(m.encounterRank, '见面时说的话，') })
                        : block({ big: '你们还没有见过面' }),
                    m.calls > 0
                        ? block({ big: `打了 ${fmt(m.calls)} 通电话`, lines: m.callSeconds > 0 ? [`一共 ${durationText(m.callSeconds)}。`] : [], rank: rankText(m.callRank, '打电话的次数，') })
                        : block({ big: '你们还没有打过电话' }),
                ],
                speech: speak(ai?.comments.meet),
            });
        }

        case 'memory': {
            const m = n.memory;
            const memories = ai?.memories ?? [];
            return page('这一年，TA 们记下了', {
                blocks: [m.newThisYear === null
                    ? block({ lines: ['这一年的记忆没能读出来。'] })
                    : m.newThisYear > 0
                        ? block({ big: `${fmt(m.newThisYear)} 件关于你的事`, lines: m.topRoom ? [`放得最多的房间是${m.topRoom.name}。`] : [], rank: rankText(m.rank, '记忆宫殿里的记忆，') })
                        : block({ lines: ['这一年记忆宫殿里还没有新的记忆。'] })],
                itemsTitle: memories.length && ctx.charName ? `${ctx.charName} 挑的${chineseCount(memories.length)}件` : null,
                items: memories.map(memory => ({ label: `${memory.month} 月`, value: memory.text })),
            });
        }

        case 'neural': {
            const b = n.bond;
            if (!b?.memories) return page('神经链接', { blocks: [block({ lines: [`这一年，你和 ${b?.name ?? 'TA'} 还没有开启神经链接。`] })] });
            const blocks = [b.links > 0
                ? block({ big: `${fmt(b.links)} 条神经链接`, lines: [b.memories > 1 ? `${fmt(b.memories)} 件事，一件牵着另一件。` : '1 件事，牵着以前的许多件。'] })
                : block({ big: `${fmt(b.memories)} 件事`, lines: ['还没有哪两件连在一起。'] })];
            if (b.milestone) blocks.push(block({ lead: `第 ${fmt(b.milestone.count)} 件记在`, big: dateText(b.milestone.at, false) }));
            return page(b.links > 0 ? `这一年，${b.name} 记下的事连起来有` : `这一年，${b.name} 记下了`, {
                blocks,
                secret: b.words.length > 0,
                items: ctx.open && b.words.length ? [{ label: '出现得最多的词', value: b.words.slice(0, 6).join('、') }] : [],
            });
        }

        case 'recalled': {
            const r = n.bond?.recalled;
            if (!r) return page('');
            return page(`到现在，${n.bond!.name} 想起你们的事`, {
                blocks: [
                    block({ big: `${fmt(r.total)} 次` }),
                    block({
                        lead: `想起得最多的一件，${fmt(r.top.count)} 次`,
                        big: ctx.open ? r.top.text : '一件只有你们知道的事',
                        lines: r.top.at === null ? [] : [`记于 ${dateText(r.top.at, new Date(r.top.at).getFullYear() !== n.year)}`],
                    }),
                ],
                secret: true,
            });
        }

        case 'story': {
            const s = n.bond?.story;
            if (!s) return page('');
            return page('你们最长的一个故事', {
                blocks: [
                    block({ big: ctx.open ? s.name : '只有你们知道', lines: [`从 ${dateText(s.from, false)}说到 ${dateText(s.to, false)}，前后 ${fmt(s.pieces)} 段。`] }),
                    block({ lead: `这一年，${n.bond!.name} 把你们的事收成了`, big: `${fmt(n.bond!.stories)} 个故事` }),
                ],
                secret: true,
            });
        }

        case 'wishes': {
            const b = n.bond;
            if (!b) return page('');
            const { fulfilled, items, waiting } = b.wishes;
            const left = waiting > 0 ? [block({ lines: [`还有 ${fmt(waiting)} 件，留着明年等。`] })] : [];
            if (!fulfilled) return page(`${b.name} 盼着的事`, { blocks: left });
            return page(`${b.name} 盼着的事，成真了`, {
                blocks: [block({ big: `${fmt(fulfilled)} 件` }), ...left],
                items: items.map(item => ({ label: `${new Date(item.at).getMonth() + 1} 月`, value: ctx.open ? item.text : '一件只有你们知道的事' })),
                secret: true,
            });
        }

        case 'life': {
            const { items, topRank } = n.life;
            const blocks = items.length ? [] : [block({ lines: ['聊天之外的这些功能，这一年还没有用过。'] })];
            if (topRank) blocks.push(block({ rank: rankText(topRank.percent, LIFE_ROWS[topRank.key].rankSubject) }));
            return page('聊天之外，这一年还留下了', {
                blocks,
                items: items.map(item => ({ label: LIFE_ROWS[item.key].label, value: LIFE_ROWS[item.key].value(fmt(item.count)) })),
                speech: speak(ai?.comments.life),
            });
        }

        case 'achievements': {
            const list = n.achievements ?? [];
            return page(`这一年，你拿到了 ${list.length} 枚成就`, {
                items: list.map(({ key, count, level, percent }) => {
                    const { name, unit } = YEAR_REVIEW_ACHIEVEMENTS[key];
                    return { label: name, value: [key === 'chars' ? charsText(count) : `${fmt(count)} ${unit}`, `第 ${level} 级`, rankText(percent)].filter(Boolean).join('，') };
                }),
            });
        }

        case 'everyone': {
            const e = n.everyone;
            if (!e) return page('不只是你');
            const blocks = [block({ lines: [`这个 ${Number(e.cutoff.slice(5, 7))} 月，糯米机里的大家是这样过的。`] })];
            const busiest = Math.max(...e.peakHours, 0);
            if (busiest > 0) {
                const peak = e.peakHours.indexOf(busiest);
                const next = peak + 1 > 12 ? peak + 1 - 12 : peak + 1;
                blocks.push(block({
                    lead: '一天里最热闹的时候',
                    big: `${hourText(peak)}到 ${next} 点`,
                    lines: [`按北京时间算。${n.hours.peakHour === peak ? '你也常在这个点出现。' : ''}`],
                }));
            }
            return page('不只是你', {
                blocks,
                itemsTitle: e.apps.length ? '大家打开最多的地方' : null,
                items: e.apps.slice(0, 3).map(app => ({ label: app.name, value: `${app.share}% 的人去过` })),
            });
        }

        case 'keywords': {
            const keywords = ai?.keywords ?? [];
            return page(`${ctx.charName ?? ''} 给你这一年的${chineseCount(keywords.length) || ''}个词`.trim(), {
                blocks: ai?.title ? [block({ lead: '年度称号', big: ai.title })] : [],
                items: keywords.map(k => ({ label: k.word, value: k.reason })),
            });
        }

        case 'letter':
            return page(`最后，${ctx.charName ?? ''} 有几句话想说`, { speech: speak(ai?.letter) });

        case 'summary': {
            const items = [
                { label: '消息', value: n.total.messages, unit: '条' },
                { label: '聊天的日子', value: n.total.chatDays, unit: '天' },
                { label: '见面', value: n.meet.encounters, unit: '次' },
                { label: '被记住的事', value: n.memory.newThisYear ?? 0, unit: '件' },
            ].filter(item => item.value > 0).map(item => ({ label: item.label, value: `${fmt(item.value)} ${item.unit}` }));
            const blocks = [block({ big: String(n.year), lines: [ctx.charName ? `${ctx.userName || '你'} 和 ${ctx.charName}` : ctx.userName || '你'] })];
            if (ai?.title) blocks.push(block({ lead: '年度称号', big: ai.title }));
            if (ai?.keywords.length) blocks.push(block({ lines: [ai.keywords.map(k => k.word).join(' · ')] }));
            if (n.total.allTimeRank !== null) blocks.push(block({ rank: rankText(n.total.allTimeRank) }));
            return page('年度报告', { blocks, items, speech: speak(ai?.letter ? letterQuote(ai.letter) : undefined) });
        }
    }
}

/** 标题、数字和列表，一行一条；不含点评和评论。 */
function dataLines(body: PageBody): string[] {
    const lines = [body.title];
    for (const b of body.blocks) lines.push(...[b.lead, b.big, ...b.lines, b.rank].filter((s): s is string => !!s));
    if (body.itemsTitle) lines.push(body.itemsTitle);
    lines.push(...body.items.map(item => `${item.label}：${item.value}`));
    return lines.filter(Boolean);
}

export function buildYearReviewPage(id: YearReviewPageId, numbers: YearReviewNumbers, ai: YearReviewAi | null, ctx: YearReviewCopyContext): YearReviewPageText {
    const body = pageBody(id, numbers, ai, ctx);
    const reply = ctx.replies?.[id]?.trim() || null;
    const name = YEAR_REVIEW_PAGE_NAMES[id];
    const data = dataLines(body);
    const plainText = [
        `糯米机 ${numbers.year} 年度报告 · ${name}`, ...data,
        // 写成「某某 说」，不和「Sully：9,295 条」这种数据行混在一起
        ...body.speech.map(s => `${s.speaker} 说：${s.text}`),
        ...(reply ? [`${ctx.userName || '我'} 的评论：${reply}`] : []),
    ].join('\n');
    return { id, name, ...body, data, reply, plainText };
}

/** 按 yearReviewPageIds 的顺序出这份报告的全部页。 */
export function buildYearReviewPages(numbers: YearReviewNumbers, ai: YearReviewAi | null, ctx: YearReviewCopyContext): YearReviewPageText[] {
    return yearReviewPageIds(numbers, ai).map(id => buildYearReviewPage(id, numbers, ai, ctx));
}
