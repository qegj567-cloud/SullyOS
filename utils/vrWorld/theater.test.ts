import { afterEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../db';
import { safeFetchJson } from '../safeApi';
import { arrangeNotes, collectActorNotes, generateScript, polishScript, runDirector, type TheaterCtx } from './theater';
import type { VRActorNote, VRCastAssign, VRScript } from '../../types';

vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('../chatRequestPayload', () => ({ buildChatRequestPayload: async () => ({ systemPrompt: '', cleanedApiMessages: [] }) }));

const api = { baseUrl: 'https://model.invalid/v1', apiKey: '', model: 'test' };
const script: VRScript = { id: 's', title: '雨夜', logline: '', roles: [{ name: '店主', persona: '' }, { name: '客人', persona: '' }], body: '店主：打烊了。', authorId: 'user', authorName: '小明', source: 'user', createdAt: 1 };
const cast: VRCastAssign[] = [{ roleName: '店主', actorId: 'a', actorName: '甲', isNpc: false }, { roleName: '客人', actorId: 'b', actorName: '乙', isNpc: false }];
const ctx = { characters: [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }], userProfile: { name: '小明' }, groups: [], emojis: [], categories: [] } as unknown as TheaterCtx;
const answer = (...contents: (string | Error)[]) => {
    const mock = vi.mocked(safeFetchJson).mockReset();
    for (const content of contents) mock.mockImplementationOnce(async () => {
        if (content instanceof Error) throw content;
        return { choices: [{ message: { content } }] };
    });
};
const opinion = '<态度>欣然</态度><意见>有意思</意见>';
afterEach(() => { vi.restoreAllMocks(); });

describe('剧院生成失败', () => {
    it('有演员失败时其他人的意见照样交出，再试只请求缺的那位', async () => {
        vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([]);
        const received: VRActorNote[] = [];
        const collect = (mode: 'per-role' | 'two-call') => collectActorNotes(script, cast, mode, ctx, api, { received: [...received], onNote: note => { received.push(note); } });
        answer(opinion, Error('断网'));
        await expect(collect('per-role')).rejects.toThrow('断网');
        expect(received.map(n => n.actorId)).toEqual(['a']);
        expect(arrangeNotes(cast, received).map(n => !!n.failed)).toEqual([false, true]);

        answer(opinion);
        await collect('per-role');
        expect(safeFetchJson).toHaveBeenCalledTimes(1);
        expect(received.map(n => n.actorId)).toEqual(['a', 'b']);
        await collect('per-role');
        expect(safeFetchJson).toHaveBeenCalledTimes(1);

        // 没有按格式回复与没有回复一样，不能当成演员说过的话
        received.length = 0;
        answer(`<演员 名="甲">${opinion}</演员>`);
        await expect(collect('two-call')).rejects.toThrow('没有按格式');
        expect(received.map(n => n.actorId)).toEqual(['a']);
    });

    it('停止后不再交出意见', async () => {
        vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([]);
        const controller = new AbortController();
        const onNote = vi.fn();
        vi.mocked(safeFetchJson).mockReset().mockImplementation(async (_url, options: any) => {
            expect(options.signal).toBe(controller.signal);
            controller.abort();
            return { choices: [{ message: { content: opinion } }] };
        });
        await expect(collectActorNotes(script, cast, 'per-role', ctx, api, { signal: controller.signal, onNote })).rejects.toMatchObject({ name: 'AbortError' });
        expect(onNote).not.toHaveBeenCalled();
    });

    it('导演看不到失败的占位；没有交出终本时报错', async () => {
        const notes = [{ actorId: 'b', actorName: '乙', roleName: '客人', note: '占位句', cooperative: true, failed: true }];
        answer('<终本>\n台词|甲|打烊了\n</终本>');
        expect((await runDirector(script, cast, notes, ctx, api)).stage).toHaveLength(1);
        expect(String(vi.mocked(safeFetchJson).mock.calls[0][1].body)).not.toContain('占位句');
        answer('这出戏我觉得不错');
        await expect(runDirector(script, cast, [], ctx, api)).rejects.toThrow();
        answer('<终本>\n上场|甲\n</终本>');
        await expect(runDirector(script, cast, [], ctx, api)).rejects.toThrow();
    });

    it('代写和润色没有给出剧本时报错', async () => {
        answer('抱歉，无法完成');
        await expect(generateScript('主题', api)).rejects.toThrow();
        answer('抱歉，无法完成');
        await expect(polishScript(script.body, '', '', api)).rejects.toThrow();
        answer('<正文>新正文</正文>');
        expect((await polishScript(script.body, '', '', api)).body).toBe('新正文');
    });
});
