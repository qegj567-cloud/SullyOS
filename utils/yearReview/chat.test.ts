import { beforeEach, describe, expect, it } from 'vitest';
import { DB, openDB } from '../db';
import { buildYearReviewPage } from './copy';
import { buildYearReviewChat, readYearReviewChat, toChatLine, type ChatLine, type YearReviewHabit } from './chat';

const at = (m: number, d: number, h = 12, min = 0, y = 2026) => new Date(y, m - 1, d, h, min).getTime();
const now = at(12, 29);
const say = (mine: boolean, time: number, text = '在忙', extra: Partial<ChatLine> = {}): ChatLine => ({ at: time, mine, chat: true, kind: 'text', text, ...extra });
const build = (lines: ChatLine[]) => buildYearReviewChat({ year: 2026, now, name: 'Sully', userName: '小明', lines, unreadNotes: 0 });
const habit = <K extends YearReviewHabit['key']>(lines: ChatLine[], key: K) => build(lines).habits.find(h => h.key === key) as Extract<YearReviewHabit, { key: K }> | undefined;
const times = (n: number, make: (i: number) => ChatLine) => Array.from({ length: n }, (_, i) => make(i));

describe('连着说得最多的一次', () => {
    const burst = (n: number, gap: number) => [say(true, at(3, 2, 9)), ...times(n, i => say(false, at(3, 2, 10) + i * gap)), say(true, at(3, 3))];
    it('十分钟内很多条是一口气发的，很少是你回得及时，隔得久是你没回', () => {
        expect(habit(burst(23, 1000), 'streak')).toEqual({ key: 'streak', kind: 'burst', count: 23, at: at(3, 2, 10) });
        const answered = burst(6, 1000);
        answered.splice(7, 0, say(true, answered[6].at + 60_000));
        expect(habit(answered, 'streak')).toMatchObject({ kind: 'prompt', count: 6 });
        // 第二天才回的，不能说回得及时
        expect(habit(burst(6, 1000), 'streak')).toMatchObject({ kind: 'waiting', count: 6 });
        expect(habit(burst(9, 3_600_000), 'streak')).toMatchObject({ kind: 'waiting', count: 9 });
    });
    it('几天前那次回复还没等到你，不影响后来一口气发的那次', () => {
        const lines = [say(true, at(2, 27, 23)), say(false, at(2, 27, 23, 1)), ...burst(23, 1000).slice(1)];
        expect(habit(lines, 'streak')).toEqual({ key: 'streak', kind: 'burst', count: 23, at: at(3, 2, 10) });
    });
    it('见面和通话里说过话也算你回了', () => {
        const lines = burst(12, 1000);
        lines.splice(7, 0, say(true, lines[6].at + 500, '', { chat: false }));
        expect(habit(lines, 'streak')?.count).toBe(6);
    });
});

describe('小习惯', () => {
    it('晚安：同一夜说两次只算一次，隔不到三小时又说话算没睡', () => {
        const lines = [
            say(true, at(5, 1, 23), '晚安'), say(true, at(5, 1, 23, 40), '再说一句'), say(true, at(5, 2, 1, 45), '真的晚安了'),
            say(true, at(5, 2, 23), '晚安'), say(true, at(5, 3, 8), '早'), say(true, at(5, 3, 23), '晚安～'),
        ];
        expect(habit(lines, 'goodnight')).toEqual({ key: 'goodnight', nights: 3, stayed: 1, minutes: 165 });
    });
    it('喜欢：否定、说别人、喜欢你做的事都不算', () => {
        const no = ['我不喜欢你', '不太喜欢你', '我不是很喜欢你', '他喜欢你', '我妈很喜欢你', '喜欢你做的饭', '你说喜欢你吗'].map((text, i) => say(true, at(4, 1, i), text));
        expect(habit(no, 'like')).toBeUndefined();
        expect(habit([...no, say(false, at(5, 20), '我喜欢你。'), say(true, at(5, 21), '我也喜欢你')], 'like')).toEqual({ key: 'like', first: 'char', at: at(5, 20), mine: 1, theirs: 1 });
    });
    it('只说了一句话的日子不算今天', () => {
        const lines = [say(true, at(5, 3), '好累'), say(true, at(6, 1)), say(true, at(6, 1, 13)), say(true, at(6, 5), '', { kind: 'interaction' }), say(true, now, '来看年度报告')];
        expect(habit(lines, 'single')).toEqual({ key: 'single', days: 1, at: at(5, 3), text: '好累' });
    });
    it('新年第一句只认 1 月 1 日', () => {
        expect(habit([say(true, at(1, 1, 0, 3), '新年快乐')], 'newYear')).toEqual({ key: 'newYear', at: at(1, 1, 0, 3), text: '新年快乐' });
        expect(habit([say(true, at(1, 2), '新年快乐')], 'newYear')).toBeUndefined();
    });
    it('最多四条', () => {
        const lines = [
            say(true, at(1, 1, 0, 3), '新年快乐'), ...times(4, i => say(true, at(2, 1 + i, 23), '晚安')), ...times(5, i => say(false, at(3, 1) + i)),
            say(true, at(3, 5), '哈'.repeat(400)), say(true, at(3, 6), '喜欢你'), ...times(20, i => say(true, at(4, 1) + i, '', { kind: 'emoji', sticker: '猫猫点头' })),
        ];
        expect(build(lines).habits).toHaveLength(4);
        expect(build(lines).habits[0].key).toBe('streak');
    });
});

describe('没来的那几天', () => {
    it('取隔得最久的一次；刚走时的回复不算来找你，一次来访的几个气泡算一次', () => {
        const lines = [
            say(true, at(5, 2, 20)), say(false, at(5, 2, 20, 1)), say(false, at(5, 4, 9)), say(false, at(5, 4, 9, 2)), say(false, at(5, 8, 9)),
            say(true, at(5, 13, 8), '我回来了'), say(true, at(5, 17)),
        ];
        expect(build(lines).apart).toEqual({ days: 11, from: at(5, 2, 20), to: at(5, 13, 8), visits: 2, back: '我回来了' });
    });
    it('从去年跨过来的不算', () => expect(build([say(true, at(9, 1, 12, 0, 2025)), say(true, at(1, 1))]).apart).toBeNull());
    it('隔不满三天不出', () => expect(build([say(true, at(5, 2)), say(true, at(5, 4))]).apart).toBeNull());
});

describe('口头禅', () => {
    const chatter = (text: string, n: number, mine = true, month = 3) => times(n, i => say(mine, at(month, 1) + i * 60_000, text));
    it('整条重复的，叠字和标点不影响；挂在句首句尾的短句也数得出', () => {
        const lines = [
            ...chatter('笑死！', 6), ...chatter('笑死', 4, true, 4),
            ...['这个需求我真的会谢', '楼下装修我真的会谢', '又下雨了我真的会谢', '今天加班我真的会谢'].flatMap((t, i) => chatter(t, 3, true, 5 + i)),
        ];
        const mine = build(lines).phrases!.mine;
        expect(mine).toContainEqual({ text: '笑死', count: 10 });
        expect(mine.some(p => p.text.endsWith('真的会谢') && p.count === 12)).toBe(true);
    });
    it('人人都说的话不算，名字不算', () => {
        const lines = ['我觉得', '是不是'].flatMap(head => ['猫很可爱', '天气不错', '菜太咸了', '路上堵车'].flatMap((tail, i) => chatter(head + tail, 3, true, 2 + i)));
        expect(build([...lines, ...chatter('Sully', 9)]).phrases?.mine.map(p => p.text) ?? []).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(我觉得|是不是|sully)$/)]));
    });
    it('后半截各不相同的长句子，只留共同的那一句；八九个字的短句不截断', () => {
        const lines = [...['行，都依你，记得还我', '行，都依你，谁让是你', '行，都依你，下次不许了'].flatMap((t, i) => chatter(t, 9, false, 2 + i)), ...chatter('猫呀，听起来像你会喜欢的', 12, false, 6)];
        const texts = build(lines).phrases!.theirs.map(p => p.text);
        expect(texts.filter(t => t.includes('都依你'))).toEqual(['都依你']);
        expect(texts).toContain('听起来像你会喜欢的');
    });
    it('外语不拆词，「最好的」里的「好的」不算，点单口令不算', () => {
        const lines = [...chatter('do you like the cat', 4), ...chatter('are you at the park', 6, true, 4), ...chatter('你是最好的', 9, true, 5), ...chatter('好的', 5, true, 6), ...chatter('结束麦请求', 20, true, 7)];
        const mine = build(lines).phrases!.mine;
        expect(mine.map(p => p.text)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(you|the|结束麦请求)$/)]));
        expect(mine.find(p => p.text === '好的')?.count ?? 5).toBe(5);
    });
    it('TA 先说、你后来也开始说的那句', () => {
        const lines = [...chatter('绷不住了', 6, false, 2), ...times(40, i => say(true, at(2, 10) + i * 60_000, `第${i}句别的话`)), ...chatter('绷不住了', 7, true, 6)];
        expect(build(lines).phrases!.borrowed).toEqual({ text: '绷不住了', first: 'char', at: at(6, 1) });
    });
});

it('隐藏提示、群聊、卡片、自己写好定时发的都不算谁说的话', () => {
    const m = (extra: object) => toChatLine({ id: 1, charId: 'c', role: 'user', type: 'text', content: '嗨', timestamp: 1, ...extra } as any);
    expect(m({})).toMatchObject({ mine: true, chat: true, text: '嗨' });
    expect(m({ metadata: { source: 'date' } })).toMatchObject({ chat: false, text: '' });
    expect([m({ metadata: { proactiveHint: true } }), m({ groupId: 'g' }), m({ type: 'vr_card' }), m({ role: 'system' }),
        m({ role: 'assistant', metadata: { activeMsg2: { messageType: 'fixed' } } })]).toEqual([null, null, null, null, null]);
    // 报告里复制出来的文字开头就是这样写的，改了抬头这里要跟着改
    expect(m({ content: buildYearReviewPage('cover', { year: 2026 } as any, null, { userName: '小明', charName: null }).plainText })).toBeNull();
    expect(m({ type: 'transfer', metadata: { status: 'pending' } })?.pending).toBe(true);
    expect(m({ type: 'transfer', metadata: { receipt: 'accepted', status: 'pending' } })?.pending).toBeUndefined();
});

describe('从库里读', () => {
    beforeEach(async () => {
        const db = await openDB();
        await new Promise<void>(resolve => { const tx = db.transaction(['messages', 'assets'], 'readwrite'); tx.objectStore('messages').clear(); tx.objectStore('assets').clear(); tx.oncomplete = () => resolve(); });
    });
    it('分批读完，只读这个角色的；最开始的几句不限今年', async () => {
        await DB.saveMessage({ charId: 'c1', role: 'user', type: 'text', content: '你好', timestamp: at(9, 1, 12, 0, 2025) } as any);
        await DB.saveMessage({ charId: 'c2', role: 'user', type: 'text', content: '别人的', timestamp: at(1, 1) } as any);
        for (let i = 0; i < 520; i++) await DB.saveMessage({ charId: 'c1', role: i % 2 ? 'user' : 'assistant', type: 'interaction', content: '[戳一戳]', timestamp: at(2, 1) + i } as any);
        const chat = await readYearReviewChat({ id: 'c1', name: 'Sully' }, 2026, '小明', now);
        expect(chat.firstLines).toEqual([{ mine: true, text: '你好' }]);
        expect(chat.pokes).toEqual({ mine: 260, theirs: 260 });
        expect(chat.unreadNotes).toBe(0);
    });
});
