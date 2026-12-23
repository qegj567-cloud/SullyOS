import { describe, expect, it } from 'vitest';
import { buildYearReviewPage, buildYearReviewPages, hourText, rankText, yearReviewPageIds } from './copy';
import type { YearReviewChat } from './chat';
import type { YearReviewAi } from './ai';
import type { YearReviewNumbers } from './numbers';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

const typical = (): YearReviewNumbers => ({
    year: 2026,
    computedAt: at(2026, 12, 29),
    firstDay: { at: at(2025, 9, 1), daysAgo: 484 },
    total: { messages: 16929, chars: 692992, userMessages: 5643, chatDays: 302, book: { title: '活着', times: 5 }, allTimeMessages: 23000, allTimeRank: 86 },
    topChars: [
        { id: 'c1', kind: 'character', name: 'Sully', messages: 9295, chatDays: 302 },
        { id: 'c2', kind: 'character', name: '阿澈', messages: 5085, chatDays: 120 },
        { id: 'g1', kind: 'group', name: '周末小队', messages: 680, chatDays: 30 },
    ],
    hours: {
        distribution: Array.from({ length: 24 }, (_, h) => (h === 22 ? 50 : 1)),
        peakHour: 22,
        latestNight: { at: at(2026, 8, 27, 4, 59), name: 'Sully', kind: 'character', id: 'c1' },
        busiestDay: { date: '2026-02-09', messages: 154 },
        longestStreak: 61,
    },
    meet: { encounters: 22, calls: 32, callSeconds: 5 * 3600 + 12 * 60, encounterRank: 71, callRank: null },
    memory: { newThisYear: 318, rank: 64, topRoom: { room: 'bedroom', name: '卧室', count: 200 } },
    life: {
        items: [
            { key: 'diaries', count: 12, allTime: false },
            { key: 'bankTransactions', count: 240, allTime: false },
            { key: 'galleryImages', count: 86, allTime: true },
        ],
        topRank: { key: 'bankTransactions', percent: 92 },
    },
    everyone: { cutoff: '2026-12-26', apps: [{ name: '消息', share: 96 }, { name: '见面', share: 61 }], peakHours: Array.from({ length: 24 }, (_, h) => (h === 22 ? 9 : 3)) },
});

const empty = (): YearReviewNumbers => ({
    year: 2026,
    computedAt: at(2026, 12, 29),
    firstDay: null,
    total: { messages: 0, chars: 0, userMessages: 0, chatDays: 0, book: null, allTimeMessages: 0, allTimeRank: null },
    topChars: [],
    hours: { distribution: new Array(24).fill(0), peakHour: null, latestNight: null, busiestDay: null, longestStreak: 0 },
    meet: { encounters: 0, calls: 0, callSeconds: 0, encounterRank: null, callRank: null },
    memory: { newThisYear: 0, rank: null, topRoom: null },
    life: { items: [], topRank: null },
    everyone: null,
});

const ai: YearReviewAi = {
    opening: '又到年底了。',
    comments: { total: '每一句我都回了。', topChar: '第一名是我。', time: '那天你到底睡了没有。', meet: '', life: '' },
    memories: [{ month: 3, text: '你说想养一只猫。' }, { month: 6, text: '考完最后一门。' }],
    keywords: [{ word: '晚安', reason: '说了两百多次。' }, { word: '年糕', reason: '一只还没出现的猫。' }, { word: '算了', reason: '其实都没有算了。' }],
    title: '嘴硬的夜猫子',
    letter: '小明：\n翻完这些数字，我最在意的是那六十一天。\n你比你自己以为的要认真得多。\nSully',
};

const ctx = { userName: '小明', charName: 'Sully' };
const noAi = { userName: '小明', charName: null };
const allText = (n: YearReviewNumbers, a: YearReviewAi | null) =>
    buildYearReviewPages(n, a, a ? ctx : noAi).map(p => p.plainText).join('\n');

describe('页列表', () => {
    it('有分位点表、有点评时十二页', () => {
        expect(yearReviewPageIds(typical(), ai)).toEqual(['cover', 'firstDay', 'total', 'topChar', 'hours', 'meet', 'memory', 'life', 'everyone', 'keywords', 'letter', 'summary']);
    });
    it('没有分位点表去掉大家的这一年，没有点评去掉关键词和寄语', () => {
        expect(yearReviewPageIds(empty(), null)).toEqual(['cover', 'firstDay', 'total', 'topChar', 'hours', 'meet', 'memory', 'life', 'summary']);
    });
});

describe('年度成就', () => {
    const won = (): YearReviewNumbers => ({ ...typical(), achievements: [
        { key: 'messages', count: 16929, tier: 10000, level: 3, percent: 86 }, { key: 'chars', count: 692992, tier: 500000, level: 3, percent: null },
    ] });
    it('一枚都没有、以前存的报告里没有时不出这一页', () => {
        expect(yearReviewPageIds(typical(), ai)).not.toContain('achievements');
        expect(yearReviewPageIds({ ...typical(), achievements: [] }, ai)).not.toContain('achievements');
        expect(yearReviewPageIds(won(), ai).slice(7, 10)).toEqual(['life', 'achievements', 'everyone']);
    });
    it('写出数、第几级，有名次才写名次', () => {
        const page = buildYearReviewPage('achievements', won(), null, noAi);
        expect(page.title).toBe('这一年，你拿到了 2 枚成就');
        expect(page.items).toEqual([
            { label: '聊天', value: '16,929 条，第 3 级，超过了 86% 的糯米机用户' },
            { label: '聊天字数', value: '69.3 万字，第 3 级' },
        ]);
    });
});

describe('和点评角色的三页', () => {
    const withChar = (extra = {}): YearReviewNumbers => ({ ...typical(), withChar: {
        name: 'Sully', messages: 9295, userChars: 9999, charChars: 324500, chatDays: 302, first: { at: at(2025, 9, 3), daysAgo: 482 },
        months: [700, 900, 800, 1, 2, 3, 4, 5, 6, 7, 8, 9], streak: { days: 61, from: '2026-01-20', to: '2026-03-21' }, ...extra,
    } });

    it('排在最常聊的人后面，点评没写成也在', () => {
        expect(yearReviewPageIds(withChar(), null).slice(2, 8)).toEqual(['total', 'topChar', 'withChar', 'firstTalk', 'bestMonth', 'hours']);
        expect(yearReviewPageIds(withChar({ first: null }), ai)).not.toContain('firstTalk');
    });
    it('字数满一万写成万字，月份和连续天数照实写', () => {
        const page = (id: Parameters<typeof buildYearReviewPage>[0], extra = {}) => buildYearReviewPage(id, withChar(extra), null, noAi);
        expect(page('withChar').title).toBe('和 Sully');
        expect(page('withChar').items).toEqual([{ label: '你说的', value: '9,999 字' }, { label: 'Sully 说的', value: '32.5 万字' }]);
        expect(page('firstTalk').blocks[1]).toMatchObject({ big: '482 天', lines: ['这一年有 302 天都说了话。'] });
        expect(page('bestMonth').blocks[0]).toMatchObject({ big: '2 月', lines: ['从 1 月 20 日到 3 月 21 日，你们一天没落下，连着说了 61 天。'] });
        expect(page('bestMonth', { streak: { days: 1, from: '2026-01-20', to: '2026-01-20' } }).blocks[0].lines).toEqual([]);
    });
});

describe('写死的文案', () => {
    it('照样稿的写法出数字和排名句', () => {
        const total = buildYearReviewPage('total', typical(), ai, ctx);
        expect(total.blocks[0]).toMatchObject({ big: '16,929 条消息', lines: ['共 692,992 个字，相当于 5 本《活着》。其中 5,643 条是你说的。'] });
        expect(total.blocks[1]).toMatchObject({ lines: ['从第一天算起，你的聊天记录一共 23,000 条'], rank: '超过了 86% 的糯米机用户' });
        expect(total.speech).toEqual([{ speaker: 'Sully', text: '每一句我都回了。' }]);

        const firstDay = buildYearReviewPage('firstDay', typical(), null, noAi);
        expect(firstDay.title).toBe('还记得你第一次在糯米机发言，是什么时候吗');
        expect(firstDay.blocks[0].big).toBe('2025 年 9 月 1 日');
        expect(firstDay.blocks[0].lines[0]).toBe('到今天，已经过了 484 天。');

        const hours = buildYearReviewPage('hours', typical(), null, noAi);
        expect(hours.blocks[0].big).toBe('晚上 10 点');
        expect(hours.items).toEqual([
            { label: '最晚的一次', value: '8 月 27 日 凌晨 4:59，和 Sully' },
            { label: '话最多的一天', value: '2 月 9 日，说了 154 条' },
            { label: '最长连续', value: '61 天，一天没落下' },
        ]);

        const meet = buildYearReviewPage('meet', typical(), null, noAi);
        expect(meet.blocks.map(b => [b.big, b.rank])).toEqual([['见了 22 面', '见面时说的话，超过了 71% 的糯米机用户'], ['打了 32 通电话', null]]);
        expect(meet.blocks[1].lines).toEqual(['一共 5 小时 12 分钟。']);

        const memory = buildYearReviewPage('memory', typical(), ai, ctx);
        expect(memory.blocks[0]).toMatchObject({ big: '318 件关于你的事', lines: ['放得最多的房间是卧室。'], rank: '记忆宫殿里的记忆，超过了 64% 的糯米机用户' });
        expect(memory.itemsTitle).toBe('Sully 挑的两件');

        const life = buildYearReviewPage('life', typical(), null, noAi);
        expect(life.items).toEqual([{ label: '日记', value: '12 篇' }, { label: '记账', value: '240 笔' }, { label: '相册', value: '一共 86 张' }]);
        expect(life.blocks.at(-1)?.rank).toBe('记账的笔数，超过了 92% 的糯米机用户');

        const everyone = buildYearReviewPage('everyone', typical(), null, noAi);
        expect(everyone.blocks[0].lines[0]).toBe('这个 12 月，糯米机里的大家是这样过的。');
        expect(everyone.blocks[1]).toMatchObject({ big: '晚上 10 点到 11 点', lines: ['按北京时间算。你也常在这个点出现。'] });
    });

    it('数是 0 写「还没有」，不出 0 也不出排名句', () => {
        const meet = buildYearReviewPage('meet', empty(), null, noAi);
        expect(meet.blocks.map(b => b.big)).toEqual(['你们还没有见过面', '你们还没有打过电话']);
        const text = allText(empty(), null);
        expect(text).not.toMatch(/(^|[^\d,])0 (条|面|通|篇|笔|首|件|天)/m);
        expect(text).not.toContain('超过了');
        expect(text).toContain('这台设备上还没有你发过的消息。');
        expect(text).toContain('这一年你们还没有说过话。');
    });

    it('读不出来的记忆和 0 条分开写', () => {
        const n = empty();
        n.memory.newThisYear = null;
        expect(buildYearReviewPage('memory', n, null, noAi).blocks[0].lines).toEqual(['这一年的记忆没能读出来。']);
    });

    it('语气：不用感叹号', () => {
        expect(allText(typical(), ai) + allText(empty(), null)).not.toMatch(/[!！]/);
    });

    it('排名句和钟点', () => {
        expect(rankText(86)).toBe('超过了 86% 的糯米机用户');
        expect(rankText(null)).toBeNull();
        expect([0, 4, 9, 12, 15, 22].map(hourText)).toEqual(['凌晨 0 点', '凌晨 4 点', '上午 9 点', '中午 12 点', '下午 3 点', '晚上 10 点']);
    });
});

describe('纯文字版', () => {
    it('带页名，模型写的话带上是谁说的', () => {
        const page = buildYearReviewPage('topChar', typical(), ai, ctx);
        expect(page.plainText.split('\n')).toEqual([
            '糯米机 2026 年度报告 · 最常聊的人', '这一年，陪你最久的是', 'Sully', '9,295 条 · 聊了 302 天',
            'Sully：9,295 条', '阿澈：5,085 条', '周末小队：680 条', 'Sully 说：第一名是我。',
        ]);
    });

    it('寄语和汇总卡', () => {
        expect(buildYearReviewPage('letter', typical(), ai, ctx).plainText).toContain(`Sully 说：${ai.letter}`);
        const summary = buildYearReviewPage('summary', typical(), ai, ctx);
        expect(summary.speech).toEqual([{ speaker: 'Sully', text: '翻完这些数字，我最在意的是那六十一天。' }]);
        expect(summary.items[0]).toEqual({ label: '消息', value: '16,929 条' });
        expect(summary.blocks.map(b => b.big)).toContain('嘴硬的夜猫子');
    });

    it('不点评时没有说话人', () => {
        expect(buildYearReviewPages(typical(), null, noAi).every(p => p.speech.length === 0)).toBe(true);
    });
});

describe('从聊天里翻出来的几页', () => {
    const chat: YearReviewChat = {
        name: 'Sully', firstLines: [{ mine: true, text: '测试' }, { mine: false, text: '收到，测试成功' }],
        phrases: { mine: [{ text: '笑死', count: 213 }], theirs: [], borrowed: { text: '绷不住了', first: 'char', at: at(2026, 6, 3) } },
        pokes: { mine: 0, theirs: 214 }, unclaimed: { toYou: 3, toThem: 0 },
        habits: [
            { key: 'streak', kind: 'burst', count: 23, at: at(2026, 3, 2) }, { key: 'goodnight', nights: 86, stayed: 41, minutes: 125 },
            { key: 'single', days: 3, at: at(2026, 5, 3), text: '好累' }, { key: 'like', first: 'char', at: at(2025, 5, 20), mine: 0, theirs: 80 },
            { key: 'sticker', name: '猫猫点头', count: 23 },
        ],
        apart: { days: 11, from: at(2026, 5, 2), to: at(2026, 5, 13), visits: 4, back: '我回来了' }, unreadNotes: 3,
    };
    const n = (): YearReviewNumbers => ({ ...typical(), chat, once: [{ key: 'game', at: at(2026, 4, 12), title: '雾港', who: '阿澈' }, { key: 'appLock', at: at(2026, 12, 1), title: '', who: 'Sully' }],
        withChar: { name: 'Sully', messages: 9, userChars: 1, charChars: 2, chatDays: 3, first: { at: at(2025, 9, 3), daysAgo: 482 }, months: new Array(12).fill(1), streak: null } });
    const page = (id: Parameters<typeof buildYearReviewPage>[0], open = false) => buildYearReviewPage(id, n(), null, { ...noAi, open });

    it('有数据才出，缺哪样少哪页', () => {
        expect(yearReviewPageIds(n(), null).filter(id => ['phrases', 'habits', 'apart', 'notes', 'once'].includes(id))).toEqual(['phrases', 'habits', 'apart', 'notes', 'once']);
        expect(yearReviewPageIds({ ...n(), once: [], chat: { ...chat, phrases: null, habits: [], apart: null, unreadNotes: 0 } }, null).filter(id => ['phrases', 'habits', 'apart', 'notes', 'once'].includes(id))).toEqual([]);
    });
    it('聊天原文、口头禅和作品名默认收着，打开才有', () => {
        const secrets = ['测试', '笑死', '绷不住了', '好累', '我回来了', '雾港', '猫猫点头'];
        const text = (open: boolean) => yearReviewPageIds(n(), null).map(id => page(id, open).plainText).join('\n');
        expect(secrets.filter(word => text(false).includes(word))).toEqual([]);
        expect(secrets.filter(word => !text(true).includes(word))).toEqual([]);
        for (const id of ['firstTalk', 'phrases', 'habits', 'apart', 'once'] as const) expect(page(id).secret).toBe(true);
    });
    it('数字照实写，没有的不写 0', () => {
        expect(page('withChar').blocks[1].lines).toEqual(['Sully 戳了你 214 次，你还没有戳回去。', 'Sully 有 3 笔转账，你一直没有收。']);
        expect(page('habits').items.map(i => i.value)).toEqual([
            '3 月 2 日，Sully 一口气发来 23 条。那天发生了什么？', '说过晚安的夜晚有 86 个，其中 41 个又接着聊，最久的一次多聊了 2 小时 5 分钟。',
            '有 3 天，你只和 Sully 说了一句话。', '先说「喜欢你」的是 Sully，在 2025 年 5 月 20 日。这一年，Sully 说了 80 次。',
            '同一个表情，你发了 23 次。',
        ]);
        expect(page('phrases', true).blocks[0].lines).toEqual(['「绷不住了」是 Sully 先说的。6 月 3 日起，你也开始说了。']);
        expect(page('apart').blocks[0]).toMatchObject({ big: '11 天', lines: ['从 5 月 2 日到 5 月 13 日，你没有来找 Sully，是你们这一年里隔得最久的一次。那几天里，Sully 来找过你 4 次。'] });
        expect(page('once', true).items).toEqual([{ label: '4 月 12 日', value: '和 阿澈 跑过一次团，叫「雾港」' }, { label: '12 月 1 日', value: 'Sully 锁过一次你的 App' }]);
    });
});

describe('每页的评论', () => {
    const replied = { ...ctx, replies: { topChar: '不许骄傲', hours: '  ' } };
    it('接在点评后面，写明是谁说的；空的当没写', () => {
        expect(buildYearReviewPage('topChar', typical(), ai, replied).plainText).toMatch(/Sully 说：第一名是我。\n小明 的评论：不许骄傲$/);
        expect(buildYearReviewPage('hours', typical(), ai, replied).reply).toBeNull();
    });
});
