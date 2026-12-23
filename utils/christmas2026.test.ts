import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CharacterProfile, UserProfile } from '../types';
import {
    createChristmasChatMessagePair,
    createChristmasEventChatCard,
    formatChristmasEventCardForContext,
    tryParseChristmasEventChatCard,
} from './christmasChatCard';
import {
    CHRISTMAS_BANNED_WORDS,
    createChristmasFallbackBundle,
    detectPrior2026Seasons,
} from './christmas2026/prompts';
import { normalizeMessageContent } from './messageFormat';
import { renderChatDecorationSample } from '../components/chat/ChatDecorationSample';

const readSource = (relativePath: string): string =>
    readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8').replace(/\r\n?/g, '\n');

describe('Christmas 2026 Special Moment — Snow Night Echoes', () => {
    it('detects only actually completed 2026 Special Moments without fabricating missing ones', () => {
        const baseChar: CharacterProfile = {
            id: 'sully',
            name: 'Sully',
            avatar: '',
            description: '',
            systemPrompt: '',
            memories: [],
            specialMomentRecords: {
                like520_2026: { content: 'ok', timestamp: 1, source: 'generated' },
                qixi_2026_dual_layer_v7: { content: 'ok', timestamp: 2, source: 'generated' },
            },
        };
        const user: UserProfile = { name: '条条', avatar: '', bio: '' };

        const seasons = detectPrior2026Seasons(baseChar);
        expect(seasons.map(s => s.key)).toEqual(['like520', 'qixi']);

        const fallback = createChristmasFallbackBundle(baseChar, user, seasons);
        expect(fallback.keepsakes).toHaveLength(3);
        expect(fallback.vigilWhispers.length).toBeGreaterThanOrEqual(5);
        const serialized = JSON.stringify(fallback);
        for (const banned of CHRISTMAS_BANNED_WORDS) {
            expect(serialized).not.toContain(banned);
        }
    });

    it('formats christmas_event_card cleanly for both active character context and memory archive', () => {
        const card = createChristmasEventChatCard({
            runId: 'run-xmas-1',
            charName: 'Sully',
            userName: '条条',
            timestamp: 1766678400000,
            relationFrame: 'same_space',
            keepsakeLabels: ['温在窗边的热饮', '旧折页', '玻璃雪球'],
            twoCandlesLine: '你亮你的，我亮我的，中间隔这一寸，火光反而最稳。',
            charWindowWord: '今夜我在',
            userPrayerText: '今年其实也有觉得孤单的时候',
            userDrewFrost: true,
            charFrostWord: '听见了',
            echoLines: ['不用急着把它治好。', '我的蜡烛就在你旁边。'],
        });

        expect(tryParseChristmasEventChatCard(card)?.charFrostWord).toBe('听见了');

        const charPerspective = formatChristmasEventCardForContext(card, 'char');
        expect(charPerspective).toContain('[2026圣诞特别时光·雪夜有回音]');
        expect(charPerspective).toContain('今年其实也有觉得孤单的时候');
        expect(charPerspective).toContain('你亮你的，我亮我的');

        const [cardMsg, textMsg] = createChristmasChatMessagePair('sully', card, '雪还没停，困了随时睡。', 1766678400000);
        expect(cardMsg.timestamp).toBe(1766678400000);
        expect(textMsg.timestamp).toBe(1766678400001);
        expect(normalizeMessageContent(cardMsg as any, 'Sully', '条条')).toContain('[2026圣诞特别时光·雪夜有回音]');
    });

    it('enforces API confirmation gate, touch pointer capture, and open-ended Act 4 immediate save', () => {
        const eventSource = readSource('../components/events/christmas/ChristmasVigilEvent.tsx');
        const cssSource = readSource('../components/events/christmas/ChristmasVigilEvent.css');
        const promptSource = readSource('./christmas2026/prompts.ts');

        // API confirmation gate before any fresh generation starts
        const entryBtn = eventSource.match(/<button[^>]*data-christmas-action="open-api-confirm"[\s\S]*?<\/button>/)?.[0] || '';
        expect(entryBtn).toContain('setApiConfirmOpen(true)');
        expect(entryBtn).not.toContain('startFreshVigil');
        expect(eventSource).toContain('data-christmas-action="confirm-start-vigil"');
        expect(eventSource).toContain('data-christmas-action="cancel-api-confirm"');

        // Mobile pointer & touch safety
        expect(eventSource).toContain('setPointerCapture?.(e.pointerId)');
        expect(eventSource).toContain('onContextMenu={e => e.preventDefault()}');
        expect(cssSource).toContain('-webkit-touch-callout: none');
        expect(cssSource).toContain('overscroll-behavior: none');

        // Act 4 immediate persistence seal + anti-essay prompt guardrails
        expect(eventSource).toContain('data-testid="christmas-saved-seal"');
        expect(eventSource).toContain('onPersistRecord?.(payload)');
        expect(promptSource).toContain('禁止发表「关于孤独的哲学演讲 / 议论文」');
        expect(promptSource).toContain('绝不浪漫化痛苦，也绝不廉价哄骗');
        expect(promptSource).toContain("scene: 'apps.christmas'");
    });

    it('renders christmas_event_card inside ChatDecorationSample as dedicated artwork without generic card-face wrapper', () => {
        const preset = { format: 'sullyos-chat-decoration', version: 1, name: '预览', parts: { css: '.sully-chat-root{}' } };
        const { markup } = renderChatDecorationSample(preset, 'christmas');
        expect(markup).toContain('data-card-variant="christmas_event_card"');
        expect(markup).toContain('xmas-chat-card');
        expect(markup).toContain('雪夜有回音');
        expect(markup).not.toContain('sully-chat-card-face');
    });
});
