// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { CharacterProfile, Message, UserProfile } from '../../types';
import { DB } from '../db';
import { ChatPrompts } from '../chatPrompts';
import { loadCharacterContextMessages } from '../chatContextRange';
import { formatMessageWithTime, isMessageSemanticallyRelevant } from '../messageFormat';
import { processNewMessages } from '../memoryPalace/pipeline';
import * as related from '../memoryPalace/relatedMemories';
import * as api from '../safeApi';
import { savePetCard } from './actions';
import { LANDMARKS } from './islands';
import { postcardMessage } from './postcardMessage';
import type { Card } from './raising';
import { travelIntro } from './travelIntro';
import { travelStories } from './travelStories';

const user = { name: '小梨' } as UserProfile;
const note = '下次一起在灯塔下看日落。';
const char = { id: 'postcard-owner', name: '小禾' } as CharacterProfile;
const original: Card = {
    s: LANDMARKS.findIndex(spot => spot.id === 'cliff_404'), c: [char.id, 'postcard-friend'],
    t: 1792692000000, v: 0, note, arrival: true, pendingNote: 'character', story: '只有旅行册里可见的见闻',
};
const spot = LANDMARKS[original.s];
const card = postcardMessage(original, [char.name, '我']);

afterEach(() => { vi.restoreAllMocks(); });

function expectSummary(text: string) {
    expect(text).toContain('旅行明信片');
    expect(text).toContain(spot.name);
    expect(text).toContain(travelIntro[spot.id]);
    expect(text).toContain('小禾、我的桌宠寄语「' + note + '」');
    expect(text).toContain(spot.souvenir);
    expect(text).not.toContain(original.story!);
    expect(text).not.toContain('recipe');
    expect(text).not.toContain(char.id);
}

function checkReaders(row: Message) {
    const { apiMessages } = ChatPrompts.buildMessageHistory([row], 10, char, user, []);
    expect(apiMessages).toHaveLength(1);
    expect(apiMessages[0].role).toBe('user');
    expectSummary(apiMessages[0].content);
    expect(isMessageSemanticallyRelevant(row)).toBe(true);
    expectSummary(formatMessageWithTime(row, char.name, user.name, () => '12:00'));
}

it('明信片在聊天中只画卡面，私聊、传统归档和日常记忆提取仍能读到完整摘要', async () => {
    expect(card.recipe).toEqual({ s: original.s, c: original.c, t: original.t, v: original.v, note });
    expect(original).toMatchObject({ arrival: true, pendingNote: 'character', story: '只有旅行册里可见的见闻' });
    await savePetCard(char.id, 'user', card);
    const rows = await loadCharacterContextMessages(char);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'score_card', content: card.text, metadata: { scoreCard: card } });
    checkReaders(rows[0]);

    // 这张卡加 9 句刚好达到整理阈值，最近 20 句仍在热区。只替换外部检索和模型返回值。
    const waterline = { preset: 'custom', hotZoneSize: 20, bufferThreshold: 10 } as const;
    for (let i = 1; i < waterline.hotZoneSize + waterline.bufferThreshold; i++) {
        await DB.saveMessage({ charId: char.id, role: 'assistant', type: 'text', content: '回信第' + i + '句' });
    }
    vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]);
    const request = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({
        choices: [{ message: { content: '[]' }, finish_reason: 'stop' }],
    });
    const model = { baseUrl: 'https://example.test/v1', model: 'test', apiKey: 'test' };
    const result = await processNewMessages([], char.id, char.name, { ...model, dimensions: 1024 }, model,
        user.name, false, undefined, { waterline });
    expect(result?.processedMessages).toBe(waterline.bufferThreshold);
    expect(request).toHaveBeenCalledOnce();
    const input = JSON.parse(String(request.mock.calls[0][1]?.body)).messages[1].content;
    expectSummary(input);
    expect(input).toContain('回信第9句');
    expect(input).not.toContain('回信第10句');
});

it('旧版消息仅有 JSON 正文时也能读到明信片，不将绘图配方交给模型', () => {
    checkReaders({ id: 1, charId: char.id, role: 'user', type: 'score_card', timestamp: card.recipe.t, content: JSON.stringify(card) });
});

it('旧版模板不冒充旅伴的私人寄语，也不改动旅行册原件', () => {
    const legacy = { ...original, note: travelStories[spot.id][original.v] };
    const shared = postcardMessage(legacy, [char.name, '我']);
    expect(shared.text).toContain('小禾、我的桌宠寄来的风景明信片');
    expect(shared.text).not.toContain(legacy.note);
    expect(shared.recipe).not.toHaveProperty('note');
    expect(legacy.note).toBe(travelStories[spot.id][original.v]);
});
