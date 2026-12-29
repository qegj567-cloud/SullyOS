import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import ChristmasEventCard from '../../components/chat/ChristmasEventCard';
import type { ChristmasReplaySnapshot } from '../../components/events/christmas/ChristmasVigilEvent';
import { formatChristmasEventCardForContext, tryParseChristmasEventChatCard } from '../christmasChatCard';
import { DB } from '../db';
import { createChristmasFallbackBundle } from './prompts';
import type { ChristmasJourney } from './journey';
import {
    hasChristmasReplayRecord, readChristmasReplay, saveChristmasChatPair,
} from './records';

const char = { id: 'snow', name: '雪', avatar: '', description: '', systemPrompt: '', memories: [] };
const user = { name: '松', avatar: '', bio: '' };
const bundle = createChristmasFallbackBundle(char, user);
const snapshot: ChristmasReplaySnapshot = {
    version: 1, runId: 'night-1', userCandleX: 0.35, charCandleX: 0.57, userPrayerText: '',
    userStrokes: [], completedAt: 123, bundle, echo: { ...bundle.fallbackPrayerEcho, source: 'fallback' },
};
const cardInput = {
    type: 'christmas_event_card', version: 1, title: '雪夜有回音', summary: '今晚的雪落在窗上。',
    runId: snapshot.runId, charName: char.name, userName: user.name, timestamp: snapshot.completedAt,
    keepsakeLabels: ['小灯', '纸星星', '铃铛'], twoCandlesLine: '就放这儿吧。', charWindowWord: '晚安',
    userPrayerText: '', userDrewFrost: false, charFrostWord: '还在', echoLines: ['雪还在下。'],
};
const payload = {
    message: '明早看看窗外。', card: tryParseChristmasEventChatCard(cardInput)!,
};
const lights: ChristmasJourney = { ending: 'lights', path: [0, 0, 0], found: ['lights'] };

describe('圣诞守夜的收集与回放', () => {
    it('保留第一版旧档，拒绝缺少关键内容或带有无效笔迹的回放', () => {
        expect(readChristmasReplay(snapshot)).toBe(snapshot);
        expect(readChristmasReplay({ version: 1 })).toBeNull();
        expect(readChristmasReplay({ ...snapshot, bundle: { ...bundle, keepsakes: [] } })).toBeNull();
        expect(readChristmasReplay({ ...snapshot, userStrokes: [[{ x: NaN, y: 0 }]] })).toBeNull();
        expect(readChristmasReplay({ ...snapshot, echo: { ...snapshot.echo, replyLines: [{}] } })).toBeNull();
        expect(readChristmasReplay({ ...snapshot, keptId: 'k5' })).toBeNull();
    });

    it('区分只有收集进度的旧档与完整回放，保留原有邮戳', () => {
        const partial = { content: '', timestamp: 123, customData: { completed: false, journey: lights } };
        expect(hasChristmasReplayRecord(partial)).toBe(false);
        const oldSnapshot = { ...snapshot, journey: lights };
        const completed = { ...partial, customData: { completed: true, replaySnapshot: oldSnapshot } };
        expect(hasChristmasReplayRecord(completed)).toBe(true);
        expect(readChristmasReplay(completed.customData.replaySnapshot)?.journey).toEqual(lights);
    });

    it('卡片与聊天上下文都分得清文字、指痕和留白，并标记虚构的故事结局', () => {
        for (const [words, drew, detail] of [['', false, '留白'], ['', true, '指痕'], ['晚安', false, '晚安'], ['晚安', true, '画了一笔']] as const) {
            const raw = {
                ...cardInput, keptLabel: '纸星星', endingTitle: '两杯半糖', userDrewFrost: drew, userPrayerText: words,
            };
            const card = tryParseChristmasEventChatCard(JSON.parse(JSON.stringify(raw)))!;
            const html = renderToStaticMarkup(createElement(ChristmasEventCard, { card }));
            expect(html).toContain(detail);
            expect(html).toContain('烛光里 · 纸星星');
            expect(html).toContain('卡牌故事 · 《两杯半糖》');
            expect(card.summary).toBe(cardInput.summary);
            for (const text of [formatChristmasEventCardForContext(card, 'char'), formatChristmasEventCardForContext(card, 'archive')]) {
                expect(text).toContain(detail);
                expect(text).toContain('把「纸星星」留在了烛光里');
                expect(text).toContain('《两杯半糖》');
                expect(text).toContain('虚构');
                if (!drew) expect(text).not.toContain('指痕');
            }
        }
        expect(tryParseChristmasEventChatCard({ ...payload.card, keepsakeLabels: {}, keptLabel: '月亮' })?.keptLabel).toBeUndefined();
        expect(formatChristmasEventCardForContext(payload.card)).not.toContain('卡牌故事');
    });

    it('写完卡片后中断，重试只补齐一条私聊，角色之间独立去重', async () => {
        const charId = crypto.randomUUID();
        const originalSave = DB.saveMessageOnce;
        const save = vi.spyOn(DB, 'saveMessageOnce').mockImplementationOnce(originalSave).mockRejectedValueOnce(new Error('interrupted'));
        try {
            await expect(saveChristmasChatPair(charId, payload)).rejects.toThrow('interrupted');
        } finally {
            save.mockRestore();
        }
        expect(await DB.getMessagesByCharId(charId, true)).toHaveLength(1);
        await Promise.all([saveChristmasChatPair(charId, payload), saveChristmasChatPair(charId, payload), saveChristmasChatPair(charId + '-2', payload)]);
        for (const id of [charId, charId + '-2']) {
            const messages = await DB.getMessagesByCharId(id, true);
            expect(messages.map(m => m.type)).toEqual(['score_card', 'text']);
            expect(messages[1].content).toBe(payload.message);
        }
    });
});
