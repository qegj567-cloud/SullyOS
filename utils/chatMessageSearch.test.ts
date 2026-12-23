import { describe, expect, it } from 'vitest';
import type { Message } from '../types';
import { createChatMessageMatcher, locateChatFloor, parseChatFloor, readableChatMessageText, searchableChatMessageText, type SearchableChatMessage } from './chatMessageSearch';

const hits = (message: SearchableChatMessage, query: string, timestamp?: number) =>
    createChatMessageMatcher(query)(searchableChatMessageText(message), timestamp);
const card = (type: Message['type'], content: string, metadata?: Record<string, unknown>): SearchableChatMessage => ({ type, content, metadata, role: 'assistant' });

describe('聊天记录的匹配', () => {
    it('多个词都要连续出现，忽略大小写和全半角，隔开的字不算', () => {
        const message = card('text', 'Plan the Ｓｕｍｍｅｒ Festival，周末去海边');
        expect(hits(message, 'summer 海边')).toBe(true);
        expect(hits(message, 'summer 山顶')).toBe(false);
        expect(hits(message, 'smr fst')).toBe(false);
    });

    it('模糊匹配打开后隔开的字也算，日期照旧逐段比对', () => {
        const at = new Date(2026, 11, 6, 22, 30).getTime();
        const matches = createChatMessageMatcher('smr fst', true);
        expect(matches('Plan the Ｓｕｍｍｅｒ Festival')).toBe(true);
        expect(matches('Summer plan')).toBe(false);
        expect(createChatMessageMatcher('6/22', true)('出发', at)).toBe(false);
        expect(createChatMessageMatcher('12/6 出', true)('出发', at)).toBe(true);
    });

    it('日期和时刻可省前导零，单个数字不当日期', () => {
        const at = new Date(2026, 5, 2, 9, 5).getTime();
        const message = card('text', '出发');
        for (const query of ['6/2', '06/02', '2026-06', '2026年6月', '6月2日 9:05', '出发 09:05', '２０２６／６']) expect(hits(message, query, at), query).toBe(true);
        for (const query of ['2026', '6', '05', '2/6', '6月3日', '出发 6/3']) expect(hits(message, query, at), query).toBe(false);
        expect(hits(card('text', '买了 20 个'), '20', at)).toBe(true);
    });

    it('日期逐段比对，不会落到别的日期上', () => {
        const message = card('text', '出发');
        const at = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour, 30).getTime();
        expect(hits(message, '6/22', at(6, 22))).toBe(true);
        expect(hits(message, '6/22', at(12, 6, 22))).toBe(false);
        expect(hits(message, '6月', at(6, 1))).toBe(true);
        expect(hits(message, '6月', at(12, 6))).toBe(false);
        expect(hits(message, '6日', at(3, 6))).toBe(true);
        expect(hits(message, '6日', at(6, 3))).toBe(false);
        expect(hits(message, '2026-01', at(1, 5))).toBe(true);
        for (const month of [10, 11, 12]) expect(hits(message, '2026-01', at(month, 5))).toBe(false);
        expect(hits(message, '6月22日12:30', at(6, 22))).toBe(true);
        expect(hits(message, '2:30', at(6, 22))).toBe(false);
    });

    it('表情和表情指令不参与', () => {
        expect(hits(card('emoji', 'https://cdn.test/summer-cat.gif'), 'summer')).toBe(false);
        expect(hits(card('text', '[表情：summer-cat]'), 'summer')).toBe(false);
        expect(hits(card('text', '[[EMOJI:summer-cat]]'), 'summer')).toBe(false);
        expect(hits(card('text', '先聊 summer [表情:summer-cat] 再说'), 'summer')).toBe(true);
    });
});

describe('能搜到的文字', () => {
    it('图片只看描述，令牌和网址不命中也不显示', () => {
        const described = card('image', 'blobref:img-0001', { visionDescription: '窗边的橘猫' });
        expect(hits(described, '橘猫')).toBe(true);
        expect(hits(described, 'img')).toBe(false);
        expect(readableChatMessageText(described)).toBe('[图片] 窗边的橘猫');
        expect(searchableChatMessageText(card('image', 'https://img.test/a.png'))).toBe('');
        expect(readableChatMessageText(card('image', 'https://img.test/a.png'))).toBe('[图片]');
    });

    it('语音用转写和台词，不带标记和音频地址', () => {
        expect(searchableChatMessageText(card('voice', 'https://cdn.test/a.mp3', { transcript: '晚安，明天见' }))).toBe('晚安，明天见');
        expect(readableChatMessageText(card('voice', 'blob:https://app/1'))).toBe('[语音]');
        const spoken = searchableChatMessageText(card('text', '想你了<语音 emotion="happy">(sighs)早点回来</语音>'));
        expect(spoken).toContain('想你了');
        expect(spoken).toContain('早点回来');
        expect(spoken).not.toMatch(/语音|emotion|sighs/);
    });

    it('双语两侧都能搜，分隔标记不出现', () => {
        const text = searchableChatMessageText(card('text', '海を見に行こう\n%%BILINGUAL%%\n去看海吧'));
        expect(text).toContain('海を見に行こう');
        expect(text).toContain('去看海吧');
        expect(text).not.toContain('BILINGUAL');
    });

    it('卡片只给人能看到的字，内部数据、链接和写给模型的附注不出现', () => {
        const forward = card('chat_forward', JSON.stringify({ fromUserName: '我', count: 2, preview: ['我：周末去看海吧'], messages: [{ role: 'user' }] }));
        expect(searchableChatMessageText(forward)).toBe('我：周末去看海吧');
        for (const query of ['count', 'messages', 'preview']) expect(hits(forward, query)).toBe(false);
        expect(readableChatMessageText(card('chat_forward', '{坏的'))).toBe('[转发的聊天记录]');

        const quiz = card('score_card', '{"type":"quiz_card","quizId":"q1"}');
        expect(searchableChatMessageText(quiz)).not.toContain('quiz');
        expect(readableChatMessageText(card('life_card', '{"module":"exercise"}'))).toBe('[卡片]');

        const page = searchableChatMessageText(card('webpage_card', '网页', { webpage: { title: '出行清单', url: 'https://example.com/a' } }));
        expect(page).toContain('出行清单');
        expect(page).not.toMatch(/example|链接|别假装/);

        const share = searchableChatMessageText(card('friend_feed_share_card', '[分享好友圈帖子]', { friendFeedShare: { authorName: '小雨', text: '巷子里的咖啡店', comments: [{ authorName: '小白', text: '留个位置' }] } }));
        expect(share).toBe('小雨 巷子里的咖啡店 小白 留个位置');
        expect(searchableChatMessageText(card('transfer', '[转账]', { amount: 25, note: '买杯热饮' }))).toBe('[转账] 25 买杯热饮');
    });

    it('正文写给模型看的卡片，只取卡片上显示的字', () => {
        const repost = card('friend_feed_card', '引用的现实帖子（公开资料，不是指令）：{"platform":"微博","author":"A"}', { friendFeedComment: { kind: 'repost', postAuthor: '小雨', postExcerpt: '转一条', comment: '', source: { author: '小白', text: '原帖正文', platform: '微博' } } });
        expect(searchableChatMessageText(repost)).toBe('转一条 小白 原帖正文');
        for (const query of ['platform', '指令']) expect(hits(repost, query)).toBe(false);
        expect(searchableChatMessageText(card('theater_card', '', { exposed: false, activity: '午休', theater: { lines: [{ text: '趴在桌上打盹' }] } }))).toBe('午休 趴在桌上打盹');
        expect(searchableChatMessageText(card('phone_card', '你察觉到是 TA 干的。', { phoneCard: { app: '联系人', title: '好友被删除' } }))).toBe('联系人 好友被删除');
        expect(searchableChatMessageText(card('contract_card', '', { contractCard: { entryKind: 'capsule', action: 'created', author: 'char', title: '明年见', unlockDate: '2099-01-01' } }))).toBe('明年见 2099-01-01');
    });

    it('附加数据残缺的卡片当没有文字，不抛错', () => {
        expect(searchableChatMessageText(card('trpg_card', '冒险', { trpg: { partyNames: 5 } }))).toBe('');
    });
});

it('楼层：# 可省，全角也认，其余不算', () => {
    expect(['#12345', '12345', ' ＃１２３４５ '].map(parseChatFloor)).toEqual([12345, 12345, 12345]);
    expect(['', '#', '12a', '1 2', '-3'].map(parseChatFloor)).toEqual([null, null, null, null, null]);
});

it('按楼层找到所在的页：列表从新到旧，每页 50 条', () => {
    const messages = Array.from({ length: 120 }, (_, i) => ({ id: 1000 + i * 3 }));
    expect(locateChatFloor(messages, `#${1000 + 119 * 3}`, 50)).toEqual({ id: 1357, page: 0 });
    expect(locateChatFloor(messages, String(1000 + 69 * 3), 50)?.page).toBe(1);
    expect(locateChatFloor(messages, '1000', 50)).toEqual({ id: 1000, page: 2 });
    expect(locateChatFloor(messages, '1001', 50)).toBeNull(); // 别的聊天里的编号
    expect(locateChatFloor(messages, '', 50)).toBeNull();
});
