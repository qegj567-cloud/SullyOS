/**
 * 年度报告里角色写的那部分：一次请求拿回全部字段。设计见 docs/year-review.md「模型写什么」。
 *
 * 人设和世界书经 ContextBuilder.buildCharacterRequest 装载（场景 apps.yearReview）。
 * 记忆材料由这里自己挑（当年月度总结 + 当年重要度高的记忆宫殿条目），所以请求副本上清空召回，
 * 不再跑向量召回：召回出来的多半不是当年的事，模型会拿去写年度回忆。
 */

import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import { ContextBuilder } from '../context';
import { dialogueMaxTokens, resolveDialogueApi } from '../characterApi';
import { llmApiType, normalizeLlmBaseUrl } from '../llmEndpoint';
import { extractContent, extractJson, safeFetchJson } from '../safeApi';
import type { ApiCallMeta } from '../apiCallLog';
import { MemoryNodeDB } from '../memoryPalace/db';
import { getLocalDateKey } from '../localDate';
import { buildYearReviewPage, yearReviewPageIds, type YearReviewPageId } from './copy';
import { isYearReviewMemory } from './memory';
import type { YearReviewNumbers } from './numbers';

export interface YearReviewAi {
    /** 封面上的一两句话 */
    opening: string;
    /** 各页点评，一页一句；数据是「还没有」的那页为空串 */
    comments: { total: string; topChar: string; time: string; meet: string; life: string; /** 以前存的报告里没有 */ habits?: string };
    /** 年度回忆，至多 3 条，month 是 1–12 */
    memories: { month: number; text: string }[];
    /** 年度关键词，至多 3 个 */
    keywords: { word: string; reason: string }[];
    /** 年度称号 */
    title: string;
    /** 寄语 */
    letter: string;
}

/** 认请求类型用的开头，假模型（worker/fake-llm/src/auxRequests.ts）靠它给一份可解析的假回复。 */
export const YEAR_REVIEW_PROMPT_MARKER = '### [年度报告点评任务]';

/** 给模型的材料总长上限（字），数字部分也算在内。 */
export const YEAR_REVIEW_MATERIAL_LIMIT = 6000;

const NUMBER_PAGES: YearReviewPageId[] = ['firstDay', 'total', 'topChar', 'withChar', 'firstTalk', 'bestMonth', 'hours', 'lights', 'phrases', 'habits', 'apart', 'notes', 'meet', 'memory', 'neural', 'recalled', 'story', 'wishes', 'once', 'life'];

/** 数字快照的文字版，和页面上显示的一字不差。 */
export function yearReviewNumbersText(numbers: YearReviewNumbers, userName: string): string {
    const pages = yearReviewPageIds(numbers, null).filter(id => NUMBER_PAGES.includes(id));
    return pages.map(id => buildYearReviewPage(id, numbers, null, { userName, charName: null }).plainText).join('\n\n');
}

export interface YearReviewKeyDay {
    /** 「5 月 16 日，话最多的一天」 */
    label: string;
    /** 这个角色在当天留下的记忆，可能为空 */
    memories: string[];
    /** 这一天和这个角色无关时的说明（最晚的一次是和别人聊的），有它就不列记忆 */
    note: string | null;
}

const dayKeyOf = (at: number) => getLocalDateKey(new Date(at));
const monthDayOf = (key: string) => `${Number(key.slice(5, 7))} 月 ${Number(key.slice(8, 10))} 日`;
/** 单日总结的日期是手写进去的，分隔符不统一 */
function normalizeDateKey(date: string): string {
    const m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(date ?? '');
    return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

/**
 * 报告里点了名的几天（初遇、最晚的一次、话最多的一天）各自留下了什么记忆。
 * 数字只说明那天聊了多少；月度总结和按重要度挑的记忆不一定落在这几天。要让角色说得出当天的事，得按日期单独找。
 * 有单日总结就用单日总结，没有再用记忆宫殿里当天的条目（自动归档的单日总结就是这些条目合成的，两样都放会重复）。
 */
export function pickKeyDayMemories(input: {
    numbers: YearReviewNumbers;
    charId: string;
    userName: string;
    dailyMemories: { date: string; summary: string }[];
    nodes: { content: string; createdAt: number; importance: number }[];
}): YearReviewKeyDay[] {
    const { numbers, charId } = input;
    const on = (keys: string[]) => {
        const daily = input.dailyMemories.filter(m => m.summary?.trim() && keys.includes(normalizeDateKey(m.date))).map(m => clip(m.summary, 400));
        if (daily.length) return daily;
        return input.nodes
            .filter(n => n.content?.trim() && keys.includes(dayKeyOf(n.createdAt)))
            .sort((a, b) => b.importance - a.importance)
            .slice(0, 4)
            .map(n => clip(n.content, 200));
    };
    const days: YearReviewKeyDay[] = [];
    if (numbers.firstDay) {
        const key = dayKeyOf(numbers.firstDay.at);
        days.push({ label: `${key.slice(0, 4)} 年 ${monthDayOf(key)}，${input.userName || '对方'}第一次在糯米机发言`, memories: on([key]), note: null });
    }
    const night = numbers.hours.latestNight;
    if (night) {
        const date = new Date(night.at);
        const key = dayKeyOf(night.at);
        const mine = night.kind === 'character' && night.id === charId;
        // 凌晨的聊天常被记在前一天晚上名下，两天都找
        const keys = [getLocalDateKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1)), key];
        days.push({ label: `${monthDayOf(key)}凌晨，最晚的一次`, memories: mine ? on(keys) : [], note: mine ? null : `那次是和${night.name}聊的，不是和你。` });
    }
    if (numbers.hours.busiestDay) {
        const key = numbers.hours.busiestDay.date;
        days.push({ label: `${monthDayOf(key)}，话最多的一天`, memories: on([key]), note: null });
    }
    const streak = numbers.chat?.habits.find(habit => habit.key === 'streak');
    if (streak && streak.kind !== 'prompt') {
        const key = dayKeyOf(streak.at);
        days.push({ label: `${monthDayOf(key)}，你连着发了 ${streak.count} 条`, memories: on([key]), note: null });
    }
    return days;
}

/**
 * 拼材料：数字整段放进去，然后依次放月度总结、记忆宫殿条目，放到总长上限为止。
 * 最后一条放不下时截断到剩余长度（剩得太少就不放）。
 */
export function buildYearReviewMaterial(input: {
    numbersText: string;
    keyDays?: YearReviewKeyDay[];
    monthlySummaries: { month: string; text: string }[];
    palaceMemories: { month: number; text: string }[];
}, limit = YEAR_REVIEW_MATERIAL_LIMIT): string {
    let budget = limit - Array.from(input.numbersText).length;
    const take = (lines: string[]) => {
        const kept: string[] = [];
        for (const line of lines) {
            const chars = Array.from(line);
            if (chars.length <= budget) {
                kept.push(line);
                budget -= chars.length;
            } else {
                if (budget >= 50) kept.push(`${chars.slice(0, budget).join('')}…`);
                budget = 0;
                break;
            }
        }
        return kept;
    };
    const keyDays = take((input.keyDays ?? []).map(day => {
        if (day.note) return `${day.label}：${day.note}`;
        if (!day.memories.length) return `${day.label}：你这边没有留下这一天的记忆。`;
        return `${day.label}，你这边记下的：\n${day.memories.map(m => `- ${m}`).join('\n')}`;
    }));
    const summaries = take(input.monthlySummaries.map(s => `${s.month}：${s.text.trim()}`));
    const memories = take(input.palaceMemories.map(m => `[${m.month} 月] ${m.text.trim()}`));
    return [
        // 数字带具体日子，记忆只到月份；把这点写在数据旁边，模型才不会把两者凑成同一件事（只写在规矩里试过，仍会凑）
        '## 报告里的数字', '（这里的日子和钟点只说明那一刻聊了多少、聊到多晚，没有记录当时在聊什么。）', input.numbersText,
        ...(keyDays.length ? ['## 报告里点了名的几天', '（这几天有确切日期。列出来的记忆确定发生在当天；写着没有留下记忆的，你不知道那天发生了什么。）', keyDays.join('\n')] : []),
        '## 这一年的月度总结', '（只知道是哪个月的事，不知道具体哪一天。）', summaries.length ? summaries.join('\n') : '（没有）',
        '## 记忆宫殿里这一年的片段', '（同样只知道月份。）', memories.length ? memories.join('\n') : '（没有）',
    ].join('\n\n');
}

export function buildYearReviewPrompt(input: { year: number; userName: string; charName: string; material: string }): string {
    const user = input.userName || '对方';
    return `${YEAR_REVIEW_PROMPT_MARKER}
${user}打开了糯米机的 ${input.year} 年度报告，请你以 ${input.charName} 的身份为这份报告写点评。下面是报告里的数字和你们这一年的记忆。

${input.material}

## 要写的内容
只输出一个 JSON 对象，结构如下：
{
  "opening": "封面上对${user}说的一两句话",
  "comments": {
    "total": "看到这一年说了多少话时的一句点评",
    "topChar": "看到最常聊的人时的一句点评",
    "time": "看到聊天时间习惯时的一句点评",
    "meet": "看到见面与通话时的一句点评",
    "life": "看到生活记录时的一句点评",
    "habits": "看到你们的小习惯时的一句点评；你连着发了很多条的那天如果留有记忆，就说说那天怎么了"
  },
  "memories": [{ "month": 3, "text": "一句话写一件事" }],
  "keywords": [{ "word": "关键词", "reason": "一句解释" }],
  "title": "给${user}的年度称号，八个字以内",
  "letter": "写给${user}的一段话，200 字左右"
}

## 规矩
- 用你平时和${user}说话的口吻。
- 每句点评只能用上面给的数字，不许编数字，不许写没发生过的事。
- 提到记忆时照原文说，不添原文没有的细节。记忆只标了月份，不知道具体是哪一天、几点：不要给它补日期或钟点，也不要把它和数字里的某个日子（最晚的一次、话最多的一天这类）说成同一件事，除非记忆原文写明了那个日期。
- 「点了名的几天」里列出的记忆确定发生在那一天，可以直接说那天的事；那里写着没有留下记忆、或者不是和你聊的日子，只说数字，不猜当天发生了什么。
- 某项数据写的是「还没有」，或者上面没有这一项，那一句留空字符串。
- 写着「只有你们知道」的内容不在材料里，不要猜是什么。
- memories 至多三条，只能从上面给的月度总结和记忆片段里挑，尽量分散在不同月份；month 填 1 到 12 的数字。
- keywords 正好三个。
- 只输出 JSON，不要任何别的文字。`;
}

const clip = (value: unknown, max: number) => {
    const text = typeof value === 'string' ? value.trim() : '';
    return Array.from(text).slice(0, max).join('');
};

/** 解析模型回复。寄语缺了返回 null（按格式不对处理）；其余字段缺了留空，数组截到 3 个。 */
export function parseYearReviewAi(raw: string): YearReviewAi | null {
    const parsed = extractJson(raw, { silent: true });
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const letter = clip(parsed.letter, 1500);
    if (!letter) return null;
    const comments = parsed.comments && typeof parsed.comments === 'object' ? parsed.comments : {};
    const list = (value: unknown) => (Array.isArray(value) ? value : []).filter(item => item && typeof item === 'object');
    return {
        opening: clip(parsed.opening, 120),
        comments: {
            total: clip(comments.total, 120),
            topChar: clip(comments.topChar, 120),
            time: clip(comments.time, 120),
            meet: clip(comments.meet, 120),
            life: clip(comments.life, 120),
            habits: clip(comments.habits, 120),
        },
        memories: list(parsed.memories)
            .map(m => ({ month: parseInt(String(m.month), 10), text: clip(m.text, 80) }))
            .filter(m => m.month >= 1 && m.month <= 12 && m.text)
            .slice(0, 3),
        keywords: list(parsed.keywords)
            .map(k => ({ word: clip(k.word, 12), reason: clip(k.reason, 60) }))
            .filter(k => k.word)
            .slice(0, 3),
        title: clip(parsed.title, 20),
        letter,
    };
}

export type YearReviewAiResult =
    | { status: 'ok'; ai: YearReviewAi }
    | { status: 'noApi' }
    | { status: 'requestFailed'; error: string }
    | { status: 'badFormat' }
    | { status: 'cancelled' };

const RETRY_HINT = '\n\n（上次输出格式不对或缺了 letter，请严格按要求只输出 JSON）';

/** 这个角色当年的月度总结（refinedMemories 的键是 YYYY-MM）、当年重要度最高的记忆宫殿条目，以及报告里点了名的几天各自的记忆。 */
async function readYearMemories(char: CharacterProfile, numbers: YearReviewNumbers, userName: string) {
    const year = numbers.year;
    const monthlySummaries = Object.entries(char.refinedMemories ?? {})
        .filter(([month, text]) => month.startsWith(`${year}-`) && typeof text === 'string' && text.trim())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, text]) => ({ month, text }));
    const nodes = (await MemoryNodeDB.getByCharId(char.id).catch(() => [])).filter(node => !isYearReviewMemory(node));
    const palaceMemories = nodes
        .filter(n => !n.archived && n.content?.trim() && new Date(n.createdAt).getFullYear() === year)
        .sort((a, b) => b.importance - a.importance || a.createdAt - b.createdAt)
        .slice(0, 40)
        .map(n => ({ month: new Date(n.createdAt).getMonth() + 1, text: n.content }));
    // 点了名的几天连归档进事件盒的条目一起找：它们留着原事件的日期和原文
    const keyDays = pickKeyDayMemories({ numbers, charId: char.id, userName, dailyMemories: (char.memories ?? []).filter(memory => !isYearReviewMemory(memory)), nodes });
    return { keyDays, monthlySummaries, palaceMemories };
}

/**
 * 让 char 为这份报告写点评。格式不对（解析不出或缺寄语）时带提示重试，最多两次；
 * 请求本身失败不重试（模型请求可能已经计费）。signal 中止时返回 cancelled。
 */
export async function generateYearReviewAi(input: {
    char: CharacterProfile;
    user: UserProfile;
    apiConfig: APIConfig;
    numbers: YearReviewNumbers;
    signal?: AbortSignal;
}): Promise<YearReviewAiResult> {
    const { char, user, numbers, signal } = input;
    const api = resolveDialogueApi(input.apiConfig, char);
    if (!api.baseUrl?.trim() || !api.model?.trim()) return { status: 'noApi' };
    try {
        const material = buildYearReviewMaterial({
            numbersText: yearReviewNumbersText(numbers, user.name),
            ...await readYearMemories(char, numbers, user.name),
        });
        const prompt = buildYearReviewPrompt({ year: numbers.year, userName: user.name, charName: char.name, material });
        // 记忆材料已经在提示词里，副本清空召回（见文件头）
        const requestChar = { ...char, memoryPalaceInjection: '', roomPlatesInjection: '' };
        const base = normalizeLlmBaseUrl(api.baseUrl, llmApiType(api));
        const meta: ApiCallMeta & { slotStream: boolean } = {
            appId: 'special-moments', appName: '特别时光', charId: char.id, charName: char.name, purpose: '年度报告', slotStream: !!api.stream,
        };
        for (let attempt = 0; attempt <= 2; attempt++) {
            if (signal?.aborted) return { status: 'cancelled' };
            const messages = await ContextBuilder.buildCharacterRequest({ char: requestChar, user, scene: 'apps.yearReview' }, [
                { role: 'system', content: '' },
                { role: 'user', content: attempt ? prompt + RETRY_HINT : prompt },
            ]);
            const data = await safeFetchJson(base + '/chat/completions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (api.apiKey || 'sk-none') },
                body: JSON.stringify({ model: api.model, messages, temperature: api.temperature ?? 0.85, max_tokens: dialogueMaxTokens(api), stream: !!api.stream }),
                signal,
            }, 0, 0, meta);
            const ai = parseYearReviewAi(extractContent(data));
            if (ai) return { status: 'ok', ai };
        }
        return { status: 'badFormat' };
    } catch (error) {
        if (signal?.aborted) return { status: 'cancelled' };
        return { status: 'requestFailed', error: error instanceof Error ? error.message : String(error) };
    }
}
