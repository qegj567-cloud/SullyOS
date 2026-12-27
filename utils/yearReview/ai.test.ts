import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
const buildMock = vi.hoisted(() => vi.fn());
vi.mock('../safeApi', async importOriginal => ({ ...await importOriginal<typeof import('../safeApi')>(), safeFetchJson: fetchMock }));
vi.mock('../context', () => ({ ContextBuilder: { buildCharacterRequest: buildMock } }));

import {
    buildYearReviewMaterial, buildYearReviewPrompt, generateYearReviewAi, parseYearReviewAi, pickKeyDayMemories, YEAR_REVIEW_PROMPT_MARKER, yearReviewNumbersText,
} from './ai';
import type { YearReviewNumbers } from './numbers';

const full = {
    opening: '又到年底了。',
    comments: { total: '每一句我都回了。', topChar: '第一名是我。', time: '那天你睡了没有。', meet: '', life: '奶茶占了多少我不说。', habits: '那天我手快了。' },
    memories: [{ month: 3, text: '你说想养一只猫。' }],
    keywords: [{ word: '晚安', reason: '说了两百多次。' }],
    title: '嘴硬的夜猫子',
    letter: '小明：\n明年也叫我。',
};

describe('parseYearReviewAi', () => {
    it('标准 JSON', () => {
        expect(parseYearReviewAi(JSON.stringify(full))).toEqual(full);
    });

    it('带代码块和前后废话', () => {
        expect(parseYearReviewAi('好的：\n```json\n' + JSON.stringify(full) + '\n```')).toEqual(full);
    });

    it('次要字段缺了留空', () => {
        expect(parseYearReviewAi(JSON.stringify({ letter: '写给你。' }))).toEqual({
            opening: '', comments: { total: '', topChar: '', time: '', meet: '', life: '', habits: '' }, memories: [], keywords: [], title: '', letter: '写给你。',
        });
    });

    it('寄语缺了或是空的算失败', () => {
        expect(parseYearReviewAi(JSON.stringify({ ...full, letter: undefined }))).toBeNull();
        expect(parseYearReviewAi(JSON.stringify({ ...full, letter: '   ' }))).toBeNull();
        expect(parseYearReviewAi('不是 JSON')).toBeNull();
        expect(parseYearReviewAi('[1,2]')).toBeNull();
    });

    it('数组截到 3 个，去空白、限长度，月份不对的回忆丢掉', () => {
        const parsed = parseYearReviewAi(JSON.stringify({
            ...full,
            title: '  一个非常非常非常非常非常非常非常非常长的称号  ',
            memories: [{ month: '3月', text: ' a ' }, { month: 13, text: 'b' }, { month: 5, text: 'c' }, { month: 7, text: 'd' }, { month: 9, text: 'e' }],
            keywords: Array.from({ length: 5 }, (_, i) => ({ word: `词${i}`, reason: 'x'.repeat(100) })),
        }))!;
        expect(parsed.memories).toEqual([{ month: 3, text: 'a' }, { month: 5, text: 'c' }, { month: 7, text: 'd' }]);
        expect(parsed.keywords).toHaveLength(3);
        expect(parsed.keywords[0].reason).toHaveLength(60);
        expect(Array.from(parsed.title)).toHaveLength(20);
    });
});

const numbers: YearReviewNumbers = {
    year: 2026, computedAt: 0, firstDay: null,
    total: { messages: 12, chars: 34, userMessages: 5, chatDays: 3, book: null, allTimeMessages: 20, allTimeRank: null },
    topChars: [{ id: 'c1', kind: 'character', name: 'Sully', messages: 12, chatDays: 3 }],
    hours: { distribution: new Array(24).fill(0), peakHour: null, latestNight: null, busiestDay: null, longestStreak: 0 },
    meet: { encounters: 0, calls: 0, callSeconds: 0, encounterRank: null, callRank: null },
    memory: { newThisYear: 0, rank: null, topRoom: null },
    life: { items: [], topRank: null },
    everyone: null,
};

describe('点了名的几天', () => {
    const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
    const dated: YearReviewNumbers = {
        ...numbers,
        firstDay: { at: at(2026, 1, 6), daysAgo: 300 },
        hours: { ...numbers.hours, latestNight: { at: at(2026, 2, 17, 2, 14), name: 'Sully', kind: 'character', id: 'c1' }, busiestDay: { date: '2026-05-16', messages: 169 } },
    };
    const pick = (over: Partial<Parameters<typeof pickKeyDayMemories>[0]> = {}) => pickKeyDayMemories({
        numbers: dated, charId: 'c1', userName: '小明', dailyMemories: [], nodes: [], ...over,
    });

    it('按日期找当天的记忆；凌晨那次连前一天一起找；没有就留空', () => {
        const days = pick({ nodes: [
            { content: '除夕夜聊到很晚', createdAt: at(2026, 2, 16, 23), importance: 8 },
            { content: '生日那天写了歌', createdAt: at(2026, 5, 16), importance: 9 },
            { content: '别的日子的事', createdAt: at(2026, 5, 17), importance: 10 },
        ] });
        expect(days.map(d => d.label)).toEqual(['2026 年 1 月 6 日，小明第一次在糯米机发言', '2 月 17 日凌晨，最晚的一次', '5 月 16 日，话最多的一天']);
        expect(days.map(d => d.memories)).toEqual([[], ['除夕夜聊到很晚'], ['生日那天写了歌']]);
    });

    it('有单日总结就只用单日总结，日期写法不统一也认', () => {
        const days = pick({
            dailyMemories: [{ date: '2026/5/16', summary: '这一天的总结' }],
            nodes: [{ content: '同一天的条目', createdAt: at(2026, 5, 16), importance: 9 }],
        });
        expect(days[2].memories).toEqual(['这一天的总结']);
    });

    it('最晚的一次是和别人聊的：写明不是和这个角色，不列记忆', () => {
        const days = pick({ charId: 'c2', nodes: [{ content: '碰巧同一天的事', createdAt: at(2026, 2, 17), importance: 9 }] });
        expect(days[1]).toMatchObject({ memories: [], note: '那次是和Sully聊的，不是和你。' });
    });

    it('连着发了很多条的那天也去找记忆，条数少、你回得及时的不找', () => {
        const streak = (kind: 'burst' | 'prompt') => ({ ...dated, chat: { habits: [{ key: 'streak', kind, count: 23, at: at(2026, 3, 2) }] } as any });
        expect(pick({ numbers: streak('burst'), dailyMemories: [{ date: '2026-03-02', summary: '吵了一架又和好。' }] }).at(-1))
            .toEqual({ label: '3 月 2 日，你连着发了 23 条', memories: ['吵了一架又和好。'], note: null });
        expect(pick({ numbers: streak('prompt') })).toHaveLength(3);
    });

    it('材料里单列一段，没有记忆的那天明说没有', () => {
        const material = buildYearReviewMaterial({ numbersText: '数', keyDays: pick({ nodes: [{ content: '生日那天写了歌', createdAt: at(2026, 5, 16), importance: 9 }] }), monthlySummaries: [], palaceMemories: [] });
        expect(material).toContain('## 报告里点了名的几天');
        expect(material).toContain('2 月 17 日凌晨，最晚的一次：你这边没有留下这一天的记忆。');
        expect(material).toContain('5 月 16 日，话最多的一天，你这边记下的：\n- 生日那天写了歌');
        expect(buildYearReviewMaterial({ numbersText: '数', monthlySummaries: [], palaceMemories: [] })).not.toContain('点了名的几天');
    });
});

describe('材料与提示词', () => {
    it('数字文字版和页面一样，含「还没有」', () => {
        const text = yearReviewNumbersText(numbers, '小明');
        expect(text).toContain('12 条消息');
        expect(text).toContain('你们还没有打过电话');
    });

    it('材料总长不超过上限，先放月度总结再放记忆片段', () => {
        const material = buildYearReviewMaterial({
            numbersText: '数'.repeat(100),
            monthlySummaries: [{ month: '2026-01', text: '总结'.repeat(100) }],
            palaceMemories: Array.from({ length: 50 }, (_, i) => ({ month: 5, text: `记忆${i}`.padEnd(40, '。') })),
        }, 1000);
        // 每段标题下有一句说明这段数据精度的话，不算进上限
        expect(material).toContain('没有记录当时在聊什么');
        expect(material).toContain('不知道具体哪一天');
        const body = material.replace(/## [^\n]+\n\n（[^\n]+）\n\n/g, '');
        expect(Array.from(body).length).toBeLessThanOrEqual(1000 + 20);
        expect(material).toContain('2026-01：总结');
        expect(material).toContain('[5 月] 记忆0');
        expect(material).not.toContain('记忆49');
    });

    it('提示词带标记、口吻、不许编数字、留空、只输出 JSON', () => {
        const prompt = buildYearReviewPrompt({ year: 2026, userName: '小明', charName: 'Sully', material: 'M' });
        expect(prompt.startsWith(YEAR_REVIEW_PROMPT_MARKER)).toBe(true);
        for (const rule of ['平时和小明说话的口吻', '不许编数字', '不要给它补日期或钟点', '说成同一件事', '只说数字，不猜当天发生了什么', '留空字符串', '分散在不同月份', '只输出 JSON']) expect(prompt).toContain(rule);
    });
});

describe('generateYearReviewAi', () => {
    const char = { id: 'c1', name: 'Sully', refinedMemories: { '2026-03': '三月的事', '2025-12': '去年的事' } } as any;
    const user = { name: '小明' } as any;
    const apiConfig = { baseUrl: 'https://llm.example', apiKey: 'k', model: 'm' } as any;
    const reply = (content: string) => ({ choices: [{ message: { role: 'assistant', content } }] });

    beforeEach(() => {
        fetchMock.mockReset();
        buildMock.mockReset();
        buildMock.mockImplementation(async (_input, messages) => messages);
    });

    it('没配 API', async () => {
        expect(await generateYearReviewAi({ char, user, apiConfig: { baseUrl: '', apiKey: '', model: '' } as any, numbers })).toEqual({ status: 'noApi' });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('格式不对时带提示重试，第二次成功；场景、用途和材料都对', async () => {
        fetchMock.mockResolvedValueOnce(reply('{"opening":"缺寄语"}')).mockResolvedValueOnce(reply(JSON.stringify(full)));
        const result = await generateYearReviewAi({ char, user, apiConfig, numbers });
        expect(result).toEqual({ status: 'ok', ai: full });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        const [input, messages] = buildMock.mock.calls[1];
        expect(input.scene).toBe('apps.yearReview');
        expect(input.char).toMatchObject({ memoryPalaceInjection: '', roomPlatesInjection: '' });
        expect(messages.at(-1).content).toContain('上次输出格式不对');
        expect(messages.at(-1).content).toContain('2026-03：三月的事');
        expect(messages.at(-1).content).not.toContain('去年的事');
        expect(fetchMock.mock.calls[0][4]).toMatchObject({ appId: 'special-moments', purpose: '年度报告', charId: 'c1' });
    });

    it('三次都不对算格式不对', async () => {
        fetchMock.mockResolvedValue(reply('随便说说'));
        expect(await generateYearReviewAi({ char, user, apiConfig, numbers })).toEqual({ status: 'badFormat' });
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('请求失败不重试', async () => {
        fetchMock.mockRejectedValue(new Error('API Error 500'));
        expect(await generateYearReviewAi({ char, user, apiConfig, numbers })).toEqual({ status: 'requestFailed', error: 'API Error 500' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('取消', async () => {
        const controller = new AbortController();
        fetchMock.mockImplementation(async () => { controller.abort(); throw new DOMException('aborted', 'AbortError'); });
        expect(await generateYearReviewAi({ char, user, apiConfig, numbers, signal: controller.signal })).toEqual({ status: 'cancelled' });
    });
});
