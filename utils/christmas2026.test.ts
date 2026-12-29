import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChristmasVigilSession, type ChristmasReplaySnapshot } from '../components/events/christmas/ChristmasVigilEvent';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CharacterProfile, UserProfile } from '../types';
import {
    createChristmasChatMessagePair,
    formatChristmasEventCardForContext,
    tryParseChristmasEventChatCard,
} from './christmasChatCard';
import {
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
        for (const banned of ['接住你', '治愈', '救赎', '闪闪发光', '双向奔赴', '灵魂共振', '生态位', '哲学', '代码', '程序', '大模型', 'Token']) {
            expect(serialized).not.toContain(banned);
        }
    });

    it('formats christmas_event_card cleanly for both active character context and memory archive', () => {
        const card = tryParseChristmasEventChatCard({
            type: 'christmas_event_card', version: 1,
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
        })!;
        expect(card.charFrostWord).toBe('听见了');

        const charPerspective = formatChristmasEventCardForContext(card, 'char');
        expect(charPerspective).toContain('[2026圣诞特别时光·雪夜有回音]');
        expect(charPerspective).toContain('今年其实也有觉得孤单的时候');
        expect(charPerspective).toContain('你亮你的，我亮我的');

        const [cardMsg, textMsg] = createChristmasChatMessagePair('sully', card, '雪还没停，困了随时睡。', 1766678400000);
        expect(cardMsg.timestamp).toBe(1766678400000);
        expect(textMsg.timestamp).toBe(1766678400001);
        expect(normalizeMessageContent(cardMsg as any, 'Sully', '条条')).toContain('[2026圣诞特别时光·雪夜有回音]');
    });

    it('opens archived vigils for replay and keeps the date’s glass drawing available', () => {
        const char: CharacterProfile = { id: 'c', name: '松', avatar: '', description: '', systemPrompt: '', memories: [] };
        const user: UserProfile = { name: '雪', avatar: '', bio: '' };
        const bundle = createChristmasFallbackBundle(char, user);
        const replaySnapshot: ChristmasReplaySnapshot = {
            version: 1, runId: 'old', completedAt: 1, userCandleX: .3, charCandleX: .6, bundle,
            userPrayerText: '', userStrokes: [], echo: { ...bundle.fallbackPrayerEcho, source: 'fallback' },
        };
        const replay = renderToStaticMarkup(createElement(ChristmasVigilSession, {
            char, user, sessionMode: 'replay', replaySnapshot, onClose() {},
        }));
        expect(replay).toContain('replay-jump-vigil');
        expect(replay).toContain('replay-from-start');
        expect(replay).not.toContain('confirm-start-vigil');
        const glass = renderToStaticMarkup(createElement(ChristmasVigilSession, {
            char, user, sessionMode: 'glass', onSaveGlass() {}, onClose() {},
        }));
        expect(glass).toContain('画好了，换你');
        expect(glass).not.toContain('replay-from-start');
    });

    it('retains touch capture, the saved seal and immediate glass persistence', () => {
        const eventSource = readSource('../components/events/christmas/ChristmasVigilEvent.tsx');
        const cssSource = readSource('../components/events/christmas/ChristmasVigilEvent.css');
        // Mobile pointer & touch safety
        expect(eventSource).toContain('setPointerCapture?.(e.pointerId)');
        expect(eventSource).toContain('onContextMenu={e => e.preventDefault()}');
        expect(cssSource).toContain('-webkit-touch-callout: none');
        expect(cssSource).toContain('overscroll-behavior: none');

        expect(eventSource).toContain('data-testid="christmas-saved-seal"');
        expect(eventSource).toContain('await onSaveGlass?.(drawing)');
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
