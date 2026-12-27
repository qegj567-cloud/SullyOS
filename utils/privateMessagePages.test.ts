import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../types';
import { DB, openDB } from './db';
import { commitSpaceRows } from './userSpaceData';
import { MESSAGE_PAGE_SIZE, visitPrivateMessages } from './privateMessagePages';
import { readGameChat, type GameChatPreview } from './launcherWidgetReads/gameChat';
import { readLatestAssistantText } from './launcherWidgetReads/social';

const row = (charId: string, id: number, fields: Partial<Message> = {}): Message => ({
    charId, id, role: 'assistant', type: 'text', timestamp: 100000 - id, content: '[动作] 回复 ' + id, ...fields,
});

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe('超长私聊的桌面读取', () => {
    it('连续页、空洞、交错角色、整页群聊及跨事务续读都按原文 ID 取数，水位处停止', async () => {
        const db = await openDB();
        const id = 'batch';
        const rows = Array.from({ length: 15 * MESSAGE_PAGE_SIZE }, (_, i) =>
            row(i % 4 === 0 && i < 350 ? 'other' : id, 100 + i, {
                groupId: i >= 350 && i < 500 ? 'group' : undefined,
                role: i % 10 ? 'user' : 'system',
            })).filter(m => m.id !== 602);
        await commitSpaceRows(db, { messages: rows });
        const readAll = vi.spyOn(IDBIndex.prototype, 'getAll');
        const pages = vi.spyOn(IDBObjectStore.prototype, 'getAll');
        for (const boundary of [0, 115, 2019 - MESSAGE_PAGE_SIZE, 2018, 2019, 3000]) {
            const found: number[] = [];
            await visitPrivateMessages(db, id, boundary, m => found.push(m.id));
            const expected = rows.filter(m => m.charId === id && !m.groupId && m.id > boundary);
            expect(found).toEqual(expected.map(m => m.id).reverse());
        }
        expect(readAll).not.toHaveBeenCalled();
        expect(pages.mock.calls.length).toBeGreaterThan(8);
        for (const [range, limit] of pages.mock.calls) {
            expect(limit).toBeLessThanOrEqual(MESSAGE_PAGE_SIZE);
            expect((range as IDBKeyRange).upper - (range as IDBKeyRange).lower + 1).toBe(limit);
        }
    });

    it('最近一句先出，离开即停，不再读取后续页或回填等级', async () => {
        const db = await openDB();
        const id = 'abort';
        await commitSpaceRows(db, { messages: Array.from({ length: 512 }, (_, i) => row(id, 5000 + i)) });
        const pages = vi.spyOn(IDBObjectStore.prototype, 'getAll');
        const controller = new AbortController();
        const preview = vi.fn(() => controller.abort());
        expect(await readGameChat(db, id, 'mobilegame', 0, controller.signal, preview)).toBeUndefined();
        expect(preview).toHaveBeenCalledWith(expect.objectContaining({ lastMessage: '[动作] 回复 5511' }));
        expect(pages).toHaveBeenCalledTimes(1);
        await readGameChat(db, id, 'mobilegame', 0, controller.signal, preview);
        expect(preview).toHaveBeenCalledTimes(1);
        expect(pages).toHaveBeenCalledTimes(1);
    });

    it('预览排除隐藏来源，等级含见面等非系统记录，首条时间遵循 id 顺序', async () => {
        const db = await openDB();
        const id = 'preview';
        const rows = [
            ...Array.from({ length: 300 }, (_, i) => row(id, 8000 + i)),
            row(id, 8300, { content: '甲'.repeat(62) }),
            row(id, 8301, { role: 'user', content: '我在这里' }),
            row(id, 8302, { type: 'image', content: '[图]' }),
            row(id, 8303, { metadata: { source: 'date' } }),
            row(id, 8304, { metadata: { source: 'story_theater_memory', theaterTimestampVersion: 1, theaterReceivedAt: 91696 } }),
            row(id, 8305, { groupId: 'group' }),
            row(id, 8306, { role: 'system' }),
        ];
        await commitSpaceRows(db, { messages: rows });
        const controller = new AbortController();
        let preview!: GameChatPreview;
        for (const home of ['mobilegame', 'tamagotchi'] as const) {
            const totals = await readGameChat(db, id, home, 8010, controller.signal, data => { preview = data; });
            expect(totals).toEqual({ msgCount: 294, firstTs: 91989 });
            if (home === 'mobilegame') expect(preview.lastMessage).toBe('[图片]');
        }
        expect(preview.pokeLines).toHaveLength(30);
        expect(preview.pokeLines[0]).toBe('甲'.repeat(42) + '…');
        expect(preview.pokeLines[29]).toBe('[动作] 回复 8271');
        expect(preview.recent).toEqual([
            { id: 8299, mine: false, text: '[动作] 回复 8299' },
            { id: 8300, mine: false, text: '甲'.repeat(56) + '…' },
            { id: 8301, mine: true, text: '我在这里' },
        ]);
        expect(await readGameChat(db, id, 'tamagotchi', 8304, controller.signal, data => { preview = data; }))
            .toEqual({ msgCount: 0, firstTs: 0 });
        expect(preview).toEqual({ lastMessage: '', pokeLines: [], recent: [] });
    });

    it('电子宠物只看最近 30 条助手文字，滤掉纯语气，保留普通括号标签，不露译文', async () => {
        const db = await openDB();
        const id = 'cues';
        await commitSpaceRows(db, { messages: [
            ...Array.from({ length: 29 }, (_, i) => row(id, 8500 + i)),
            row(id, 8529, {content: '(sighs)'}),
            row(id, 8530, {content: '[重要] 晚安%%BILINGUAL%%Good night'}),
            row(id, 8531, {type: 'image', content: 'blobref:test'}),
        ] });
        const onPreview = vi.fn();
        await readGameChat(db, id, 'tamagotchi', 0, new AbortController().signal, onPreview);
        const {pokeLines, recent} = onPreview.mock.calls[0][0] as GameChatPreview;
        expect(pokeLines).toHaveLength(29);
        expect(pokeLines[0]).toBe('[重要] 晚安');
        expect(pokeLines[28]).toBe('[动作] 回复 8501');
        expect(recent.map(r => r.text)).toEqual(['[动作] 回复 8528', '[消息]', '[重要] 晚安']);
    });

    it('陪伴桌面只找一条可见助手文字，展示原文不受归档限制', async () => {
        const id = 'companion';
        await commitSpaceRows(await openDB(), { messages: [
            row(id, 9000), row(id, 9001, { content: '  ' }), row(id, 9002, { role: 'user' }),
            row(id, 9003, { metadata: { source: 'home' } }), row(id, 9004, { type: 'image' }),
        ] });
        localStorage.setItem('mp_lastMsgId_' + id, '9004');
        const count = vi.spyOn(IDBIndex.prototype, 'count');
        const old = vi.spyOn(DB, 'getRecentMessagesWithCount');
        expect(await readLatestAssistantText(id)).toBe('[动作] 回复 9000');
        expect(await readLatestAssistantText('absent')).toBeUndefined();
        expect(count).not.toHaveBeenCalled();
        expect(old).not.toHaveBeenCalled();
    });
});
