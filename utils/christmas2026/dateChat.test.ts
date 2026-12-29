import { describe, expect, it } from 'vitest';
import type { DateMemory } from './dateBook';
import {
    createDateCard, createChristmasChatMessagePair,
    formatChristmasEventCardForContext, tryParseChristmasEventChatCard,
} from '../christmasChatCard';

function memory(count: number): DateMemory {
    return {
        id: 'date-12', ending: count === 13 ? 'secret' : 'gift00', completedAt: 98765, sources: ['local'],
        finale: { title: '晚安', lines: ['*关灯', '等一下。', '  *动作', '明天见！'], message: '私聊后续' },
        history: Array.from({ length: count }, (_, i) => ({
            pick: i % 2 ? 1 : 0,
            card: {
                title: '剧情', art: 'letter', lines: ['对白'], scene: '完整场景',
                choices: [
                    { label: '左' + (i+1), reaction: ['*抬头', '听到了。'] },
                    { label: '右' + (i+1), reaction: ['*点头', '来啦。'] },
                ],
            },
        })),
    };
}

describe('特别时光的圣诞私聊卡', () => {
    it.each([12, 13])('保留实际路线和第 %i 次选择，不附整局内容', count => {
        const m = memory(count);
        const original = createDateCard(m, '小满', '小夏');
        const [msg] = createChristmasChatMessagePair('c', original, m.finale.message, m.completedAt);
        const parsed = tryParseChristmasEventChatCard(JSON.parse(msg.content));
        expect(parsed).toEqual(original);
        expect(parsed?.dateChoices).toEqual(['左1', '右4', '左7']);
        expect(parsed?.dateLastChoice).toBe(count === 12 ? '右12' : '左13');
        expect(parsed?.echoLines).toEqual(['等一下。', '明天见！']);
        expect(msg.content).not.toMatch(/动作|关灯|完整场景|私聊后续|左9|history|霜窗|守夜|蜡烛/);
        const perspective = formatChristmasEventCardForContext(original, 'char');
        expect(perspective).toContain('你刚刚和小夏');
        expect(perspective).toContain('你当时说过「等一下。」');
        expect(formatChristmasEventCardForContext(original)).toContain('小满刚刚和小夏');
        expect(perspective).toContain('《晚安》');
        expect(perspective).not.toMatch(/守夜|霜窗|蜡烛/);
    });
    it('纯动作结尾从最后一次实际选项里取人物对白', () => {
        const m = memory(13);
        m.finale.lines = ['*挥手'];
        expect(createDateCard(m, '小满', '小夏').echoLines).toEqual(['听到了。']);
    });
    it('不改变旧版霜窗回音与故事结局', () => {
        const old = {
            type: 'christmas_event_card', version: 1, title: '雪夜有回音', summary: '那晚一起擦亮了茶杯。',
            runId: 'old', charName: '小满', userName: '小夏', timestamp: 123,
            keepsakeLabels: ['茶杯'], keptLabel: '茶杯', endingTitle: '第十二扇窗',
            twoCandlesLine: '点亮了。', charWindowWord: '这里', charFrostWord: '看见了',
            userDrewFrost: true, userPrayerText: '', echoLines: ['嗯。'],
        };
        const parsed = tryParseChristmasEventChatCard(JSON.parse(JSON.stringify(old)));
        expect(parsed).toEqual(old);
        expect(parsed?.dateEdition).toBeUndefined();
        expect(formatChristmasEventCardForContext(parsed!)).toMatch(/雪夜有回音.*守夜.*茶杯.*看见了.*第十二扇窗/);
    });
});
