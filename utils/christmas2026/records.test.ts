import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import ChristmasEventCard from '../../components/chat/ChristmasEventCard';
import type { ChristmasReplaySnapshot, ChristmasReturnPayload } from '../../components/events/christmas/ChristmasVigilEvent';
import { createChristmasEventChatCard, formatChristmasEventCardForContext, tryParseChristmasEventChatCard } from '../christmasChatCard';
import { DB } from '../db';
import { createChristmasFallbackBundle } from './prompts';
import type { ChristmasJourney } from './journey';
import {
    collectChristmasJourney, completedChristmasRecord, hasChristmasReplayRecord, readChristmasReplay, saveChristmasChatPair,
} from './records';

const char = { id: 'snow', name: '雪', avatar: '', description: '', systemPrompt: '', memories: [] };
const user = { name: '松', avatar: '', bio: '' };
const bundle = createChristmasFallbackBundle(char, user);
const snapshot: ChristmasReplaySnapshot = {
    version: 1, runId: 'night-1', userCandleX: 0.35, charCandleX: 0.57, userPrayerText: '',
    userStrokes: [], completedAt: 123, bundle, echo: { ...bundle.fallbackPrayerEcho, source: 'fallback' },
};
const cardInput = {
    runId: snapshot.runId, charName: char.name, userName: user.name, timestamp: snapshot.completedAt,
    keepsakeLabels: ['小灯', '纸星星', '铃铛'], twoCandlesLine: '就放这儿吧。', charWindowWord: '晚安',
    userPrayerText: '', userDrewFrost: false, charFrostWord: '还在', echoLines: ['雪还在下。'],
};
const payload: ChristmasReturnPayload = {
    message: '明早看看窗外。', card: createChristmasEventChatCard(cardInput), replaySnapshot: snapshot,
};
const lights: ChristmasJourney = { ending: 'lights', path: [0, 0, 0], found: ['lights'] };
const cocoa: ChristmasJourney = { ending: 'cocoa', path: [1, 1, 1], found: ['cocoa'] };

describe('圣诞守夜的收集与回放', () => {
    it('保留第一版旧档，拒绝缺少关键内容或带有无效笔迹的回放', () => {
        expect(readChristmasReplay(snapshot)).toBe(snapshot);
        expect(readChristmasReplay({ version: 1 })).toBeNull();
        expect(readChristmasReplay({ ...snapshot, bundle: { ...bundle, keepsakes: [] } })).toBeNull();
        expect(readChristmasReplay({ ...snapshot, userStrokes: [[{ x: NaN, y: 0 }]] })).toBeNull();
        expect(readChristmasReplay({ ...snapshot, echo: { ...snapshot.echo, replyLines: [{}] } })).toBeNull();
        expect(readChristmasReplay({ ...snapshot, keptId: 'k5' })).toBeNull();
    });

    it('只翻完卡牌时可以继续，旧回放保留到新守夜完成，已收集的结局不会被覆盖', () => {
        const progress = collectChristmasJourney(undefined, lights);
        const snowFilm = { routes: {}, draft: { id: "movie-1" } };
        const saved = completedChristmasRecord({ ...progress,customData: { ...progress.customData, snowFilm } },payload);
        expect(saved.customData?.snowFilm).toEqual(snowFilm);
        expect(hasChristmasReplayRecord(progress)).toBe(false);
        expect(progress.customData?.replaySnapshot).toBeUndefined();
        const old = completedChristmasRecord(progress, { ...payload, replaySnapshot: { ...snapshot, journey: lights } });
        const next = collectChristmasJourney(old, cocoa);
        expect(hasChristmasReplayRecord(next)).toBe(true);
        expect(next.customData?.replaySnapshot).toEqual(old.customData?.replaySnapshot);
        expect(next.customData?.journey.found).toEqual(['lights', 'cocoa']);
        expect(old.customData?.journey.found).toEqual(['lights']);
        const completed = completedChristmasRecord(next, {
            ...payload, replaySnapshot: { ...snapshot, runId: 'night-2', journey: cocoa, keptId: 'k2' },
        });
        expect(completed.customData?.journey.found).toEqual(['lights', 'cocoa']);
        expect(readChristmasReplay(completed.customData?.replaySnapshot)?.journey).toEqual(completed.customData?.journey);
        expect(completed.customData?.replaySnapshot.keptId).toBe('k2');
    });

    it('卡片与聊天上下文都分得清文字、指痕和留白，并标记虚构的故事结局', () => {
        for (const [words, drew, detail] of [['', false, '留白'], ['', true, '指痕'], ['晚安', false, '晚安'], ['晚安', true, '画了一笔']] as const) {
            const raw = createChristmasEventChatCard({
                ...cardInput, keptLabel: '纸星星', endingTitle: '两杯半糖', userDrewFrost: drew, userPrayerText: words,
            });
            const card = tryParseChristmasEventChatCard(JSON.parse(JSON.stringify(raw)))!;
            const html = renderToStaticMarkup(createElement(ChristmasEventCard, { card }));
            expect(html).toContain(detail);
            expect(html).toContain('烛光里 · 纸星星');
            expect(html).toContain('卡牌故事 · 《两杯半糖》');
            for (const text of [card.summary, formatChristmasEventCardForContext(card, 'char'), formatChristmasEventCardForContext(card, 'archive')]) {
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
