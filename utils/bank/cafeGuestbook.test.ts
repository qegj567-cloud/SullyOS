import { describe, expect, it } from 'vitest';
import {
    buildGuestbookPrompt,
    parseGuestbookResponse,
    pickGuestbookVisitor,
    summarizeRecentChatForGuestbook,
} from './cafeGuestbook';

describe('门廊留言簿（客人情报志）生成与解析', () => {
    const chars = [
        { id: 'c1', name: '莎莉', avatar: 'blobref:sully' },
        { id: 'c2', name: '小禾' },
    ];

    it('挑选串门角色时优先尊重指定人选，随机模式避开上一位访客', () => {
        expect(pickGuestbookVisitor(chars, 'c1', undefined, 0.9)?.id).toBe('c2');
        expect(pickGuestbookVisitor(chars, 'c1', 'c1', 0.9)?.id).toBe('c1');
        expect(pickGuestbookVisitor([chars[0]], 'c1', undefined, 0.2)?.id).toBe('c1');
        expect(pickGuestbookVisitor([], undefined)).toBeUndefined();
    });

    it('提示词包含招牌单、挂名团子、今日团子整活与旧留言，且不含真实账目字段', () => {
        const prompt = buildGuestbookPrompt({
            userName: '店长',
            shopName: '黑猫糖霜馆',
            weatherLabel: '晴朗',
            rankTitle: 'Lv.3 午后厨房',
            visitor: chars[0],
            ownedStaffNames: ['橡素'],
            allStaffNames: ['橡素', '吐司边'],
            menuNames: ['草莓鲜奶', '琥珀冰猫'],
            todayShift: {
                title: '萌萌啾女仆与可颂教父',
                genre: '女仆×黑道',
                setup: '橡素扎着蕾丝杯垫遇上可颂帮。',
                body: '橡素发动蛋包饭咒语收服了可颂家族。',
                chosenIndex: 0,
            },
            chatSnippet: summarizeRecentChatForGuestbook([
                { role: 'user', type: 'text', content: '今天店里团子闹翻天了' },
                {
                    role: 'user',
                    type: 'html_card',
                    content: '<article>secret</article>',
                    metadata: { htmlTextPreview: '团子值班手记预览' },
                },
            ]),
            previousGuestbook: [{ authorName: '愤怒可颂', content: '下次一定收上草莓税！', isChar: false }],
        });

        expect(prompt).toContain('黑猫糖霜馆');
        expect(prompt).toContain('橡素');
        expect(prompt).toContain('草莓鲜奶');
        expect(prompt).toContain('萌萌啾女仆与可颂教父');
        expect(prompt).toContain('愤怒可颂');
        expect(prompt).not.toContain('<article>');
    });

    it('支持标准 JSON、代码块包裹及纯文本冒号行两层解析，仅归属一条角色留言', () => {
        const fenced = [
            '下面是最新一页留言：',
            '```json',
            JSON.stringify([
                { authorName: '莎莉', content: '橡素居然穿女仆装唬住了牛角包？不愧是我家的猫。', isChar: true },
                { authorName: '戴墨镜的可颂小弟', content: '大哥今天回来一直在练萌萌咒语，堂口要完。', isChar: false },
                { authorName: '冒充者', content: '我也标了true但不能串号', isChar: true },
            ]),
            '```',
        ].join('\n');

        const parsed = parseGuestbookResponse(fenced, chars[0], 1700000000000);
        expect(parsed).toHaveLength(3);
        expect(parsed[0]).toMatchObject({
            authorName: '莎莉',
            isChar: true,
            charId: 'c1',
            avatar: 'blobref:sully',
        });
        expect(parsed[1]).toMatchObject({ authorName: '戴墨镜的可颂小弟', isChar: false });
        expect(parsed[2].isChar).toBe(false);
        expect(parsed[2].charId).toBeUndefined();

        const fallbackText = [
            '- **小禾**：听说有颗团子替同事写辞职信？字还写反了。',
            '- 路过麻雀：窗台的饼干屑今天格外香，给五星！',
        ].join('\n');
        const fallbackParsed = parseGuestbookResponse(fallbackText, chars[1], 1700000001000);
        expect(fallbackParsed).toHaveLength(2);
        expect(fallbackParsed[0]).toMatchObject({ authorName: '小禾', isChar: true, charId: 'c2' });
        expect(fallbackParsed[1]).toMatchObject({ authorName: '路过麻雀', isChar: false });

        expect(() => parseGuestbookResponse('   ', chars[0])).toThrow(/甜点币未扣除/);
    });
});
