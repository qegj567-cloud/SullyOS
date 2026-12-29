import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB, openDB } from '../db';
import { getWorldProgress, mergeRelationshipEdits, rerollWorldCharBeat, retryWorldChapter, runWorldEpisode } from './engine';
import { SIM_CHAPTER_CLOCKS } from './chapters';
import { getGenerationState, runGeneration, stopGeneration } from '../generationRuns';
import { getWorldRetry, setWorldRetry, throwWorldIssue, worldRunKey } from './worldRuns';
import type { WorldProfile, WorldEpisode } from '../../types';

vi.mock('../chatContextRange', () => ({ loadCharacterContextMessages: vi.fn(async () => []) }));
vi.mock('../chatRequestPayload', () => ({ buildChatRequestPayload: vi.fn(async () => ({ systemPrompt: '', cleanedApiMessages: [] })) }));
vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));
import { safeFetchJson } from '../safeApi';

const chars = [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }] as any[];
const mkWorld = (id: string, patch: Partial<WorldProfile> = {}): WorldProfile => ({
    id, name: '镇', worldview: '旧设定', mode: 'light', timeMode: 'sim', clockSegs: 4, storyClock: 0,
    memberIds: ['a', 'b'], npcs: [], houses: [], relationships: [{ fromId: 'a', toId: 'b', value: 10 }], createdAt: 0, updatedAt: 0, ...patch,
});
const reply = (content: string) => ({ choices: [{ message: { content } }] });
const beat = (narrative: string, extra: object = {}) => reply(JSON.stringify({ narrative, location: '家', mood: '平静', ...extra }));
const turnOf = (options: any): string => JSON.parse(options.body).messages.at(-1).content;
/** 逐次请求依次执行；函数里可以在“等待模型”期间改动数据，再返回回复或抛错。 */
const answer = (...steps: ((turn: string) => any)[]) => {
    const mock = vi.mocked(safeFetchJson).mockReset();
    for (const step of steps) mock.mockImplementationOnce(async (_url, options) => step(turnOf(options)));
};
const deps = (world: WorldProfile) => ({
    world, characters: chars, apiConfig: { baseUrl: 'https://test.invalid', model: 'test' } as any,
    userProfile: { name: '小明' } as any, groups: [], trigger: 'observe' as const,
});
const directive = (id: string, charId: string) => ({ id, charId, impulseText: '想辞职', text: `心声${id}` });
const seed = (id: string, charId: string, status: 'pending' | 'armed') =>
    ({ id, charId, charName: charId, text: `秘密${id}`, hideFrom: [], round: 0, storyTime: '之前', status });

beforeEach(async () => { for (const char of chars) await DB.saveCharacter(char); });
afterEach(() => { vi.restoreAllMocks(); });
const cardsOf = async (charId: string, worldId: string) => (await DB.getMessagesByCharId(charId, true)).filter(m => (m.metadata as any)?.worldId === worldId);

describe('演绎写回', () => {
    it('服务商一直忙：停在这名角色，已演完的保存，其余记为待补，NPC 不再请求', async () => {
        const w = mkWorld('busy', { npcs: [{ id: 'n', name: '店主', persona: '' } as any] });
        await DB.saveWorld(w);
        const busy = Object.assign(new Error('API Error 503: overloaded'), { httpStatus: 503 });
        vi.spyOn(console, 'error').mockImplementation(() => {});
        answer(() => { throw busy; });
        expect(await runWorldEpisode(deps(w))).toMatchObject({ ok: false, reason: 'all-beats-failed', error: busy });
        expect(safeFetchJson).toHaveBeenCalledTimes(1);

        answer(() => beat('甲的一天'), () => { throw busy; });
        const result = await runWorldEpisode(deps(w));
        expect(safeFetchJson).toHaveBeenCalledTimes(2);
        expect(result).toMatchObject({ ok: true, episode: { failedCharIds: ['b'] }, issue: { kind: 'beats', error: busy } });
    });

    it('等待期间的心声、伏笔、私信和世界设置都保留，本轮产出照常并入', async () => {
        const w = mkWorld('concurrent', {
            seeds: [seed('s1', 'a', 'pending'), seed('s2', 'b', 'pending')],
            threads: [{ id: 'group_main', kind: 'group', memberIds: ['a', 'b'], messages: [
                { id: 'm1', fromId: 'a', fromName: '甲', text: '旧一', round: 0, storyTime: '', timestamp: 0 },
                { id: 'm2', fromId: 'a', fromName: '甲', text: '旧二', round: 0, storyTime: '', timestamp: 0 },
            ] }],
        });
        await DB.saveWorld(w);
        answer(
            async () => {
                await DB.updateWorld(w.id, cur => ({
                    worldview: '新设定',
                    directives: [directive('d1', 'a')],
                    seeds: cur.seeds!.filter(s => s.id !== 's2').map(s => ({ ...s, status: 'armed' as const })),
                    threads: cur.threads!.map(t => ({ ...t, messages: t.messages.filter(m => m.id !== 'm1') })),
                }));
                return beat('甲的一天', { phone: { group: ['新消息'] }, secrets: [{ text: '新秘密' }], relationships: [{ with: '乙', delta: 2 }] });
            },
            async () => beat('乙的一天'),
        );
        expect((await runWorldEpisode(deps(w))).ok).toBe(true);
        const saved = (await DB.getWorld(w.id))!;
        expect(saved.worldview).toBe('新设定');
        expect(saved.directives?.map(d => d.id)).toEqual(['d1']);
        expect(saved.seeds!.map(s => [s.text, s.status])).toEqual([['秘密s1', 'armed'], ['新秘密', 'pending']]);
        expect(saved.threads![0].messages.map(m => m.text)).toEqual(['旧二', '新消息']);
        expect(saved.relationships[0].value).toBe(12);
        expect(saved.storyClock).toBe(1);
    });

    it('演绎期间删除的世界不会写回来，也不留下无主纪事', async () => {
        const w = mkWorld('deleted');
        await DB.saveWorld(w);
        answer(async () => { await DB.deleteWorld(w.id); return beat('甲'); }, async () => beat('乙'));
        expect((await runWorldEpisode(deps(w))).ok).toBe(false);
        expect(await DB.getWorld(w.id)).toBeNull();
        expect(await DB.getWorldEpisodes(w.id)).toEqual([]);
        expect(safeFetchJson).toHaveBeenCalledTimes(1);
    });

    it('每演完一人就落库：中途停在第二人时，第一人的剧情、时钟和聊天卡片都已保存，未演的列为待补', async () => {
        const w = mkWorld('interrupted', { timeMode: 'real', directives: [directive('d1', 'a'), directive('d2', 'b')] });
        await DB.saveWorld(w);
        let midway: { world: WorldProfile; episode: WorldEpisode; cards: number } | undefined;
        answer(async () => beat('甲的一天'), async () => {
            midway = {
                world: (await DB.getWorld(w.id))!, episode: (await DB.getWorldEpisodes(w.id))[0],
                cards: (await DB.getMessagesByCharId('a', true)).filter(m => (m.metadata as any)?.worldId === w.id).length,
            };
            return beat('乙的一天');
        });
        await runWorldEpisode(deps(w));
        expect(midway!.episode.beats.map(b => b.narrative)).toEqual(['甲的一天']);
        expect(midway!.episode.failedCharIds).toEqual(['b']);
        expect(midway!.episode.summary).toContain('甲');
        expect(midway!.world.storyClock).toBe(1);
        expect(midway!.world.realClock).toBeTruthy();
        expect(midway!.world.directives?.map(d => d.id)).toEqual(['d2']);
        expect(midway!.cards).toBe(1);

        const episodes = await DB.getWorldEpisodes(w.id);
        expect(episodes).toHaveLength(1);
        expect(episodes[0].id).toBe(midway!.episode.id);
        expect(episodes[0].beats.map(b => b.narrative)).toEqual(['甲的一天', '乙的一天']);
        expect(episodes[0].failedCharIds).toBeUndefined();
        expect((await DB.getWorld(w.id))!.storyClock).toBe(1);
        expect((await DB.getMessagesByCharId('a', true)).filter(m => (m.metadata as any)?.worldId === w.id)).toHaveLength(1);
    });

    it('失败的角色不消费心声，点燃的伏笔没有演到就继续保留；重演带上两者，成功后才消费', async () => {
        const w = mkWorld('directive', { directives: [directive('d1', 'a')], seeds: [{ ...seed('s1', 'a', 'armed'), hideFrom: ['甲'] }] });
        await DB.saveWorld(w);
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
        answer(async () => reply(''), async () => beat('乙'));
        const result = await runWorldEpisode(deps(w));
        expect(result.episode!.failedCharIds).toEqual(['a']);
        let saved = (await DB.getWorld(w.id))!;
        expect(saved.directives?.map(d => d.id)).toEqual(['d1']);
        expect(saved.seeds![0].status).toBe('armed');

        const reroll = () => rerollWorldCharBeat({ ...deps(w), episodeId: result.episode!.id, charId: 'a' });
        answer(async () => { throw new Error('断网'); });
        expect((await reroll()).ok).toBe(false);
        expect((await DB.getWorld(w.id))!.directives).toHaveLength(1);

        let turn = '';
        answer(async t => { turn = t; return beat('甲补上'); });
        expect((await reroll()).ok).toBe(true);
        expect(turn).toContain('心声d1');
        expect(turn).toContain('秘密s1');
        saved = (await DB.getWorld(w.id))!;
        expect(saved.directives).toEqual([]);
        expect(saved.seeds![0].status).toBe('resolved');

        // 已经演过的一拍再重演时，新传的心声留给下一轮
        await DB.updateWorld(w.id, { directives: [directive('d2', 'a')] });
        answer(async t => { turn = t; return beat('甲再来'); });
        expect((await reroll()).ok).toBe(true);
        expect(turn).not.toContain('心声d2');
        expect((await DB.getWorld(w.id))!.directives).toHaveLength(1);
        quiet.mockRestore();
    });

    it('重演时模型返回空正文，原来的一拍保持不变', async () => {
        const w = mkWorld('empty-reroll');
        await DB.saveWorld(w);
        answer(async () => beat('甲原文'), async () => beat('乙'));
        const { episode } = await runWorldEpisode(deps(w));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        answer(async () => reply(''));
        expect((await rerollWorldCharBeat({ ...deps(w), episodeId: episode!.id, charId: 'a' })).ok).toBe(false);
        expect((await DB.getWorldEpisodes(w.id))[0].beats[0].narrative).toBe('甲原文');
    });

    it('结卷失败后下一次观测接着补这一卷，等待总结时的改动保留', async () => {
        const w = mkWorld('chapter', { memberIds: ['a'], relationships: [], storyClock: SIM_CHAPTER_CLOCKS - 1 });
        await DB.saveWorld(w);
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        answer(async () => beat('第八十段'), async () => reply(''));
        expect(await runWorldEpisode(deps(w))).toMatchObject({ ok: true, issue: { kind: 'chapter' } });
        let saved = (await DB.getWorld(w.id))!;
        expect(saved.storyClock).toBe(SIM_CHAPTER_CLOCKS);
        expect(saved.chapters ?? []).toEqual([]);

        let digest = '';
        answer(async () => beat('第八十一段'), async prompt => {
            digest = prompt;
            await DB.updateWorld(w.id, { directives: [directive('d1', 'a')] });
            return reply(JSON.stringify({ synopsis: '第一卷梗概', perspectives: [{ name: '甲', text: '我的回顾' }] }));
        });
        expect((await runWorldEpisode(deps(w))).ok).toBe(true);
        saved = (await DB.getWorld(w.id))!;
        expect(saved.chapters?.map(c => [c.index, c.fromClock, c.toClock])).toEqual([[1, 0, SIM_CHAPTER_CLOCKS]]);
        expect(saved.simSummarizedClock).toBe(SIM_CHAPTER_CLOCKS);
        expect(saved.storyClock).toBe(SIM_CHAPTER_CLOCKS + 1);
        expect(saved.directives).toHaveLength(1);
        expect(digest).toContain('第八十段');
        expect(digest).not.toContain('第八十一段');
    });
});

it('保存世界设置时只覆盖改过的关系，演绎写入的其他变化保留', () => {
    const rel = (fromId: string, toId: string, value: number, label?: string) => ({ fromId, toId, value, label });
    const before = [rel('a', 'b', 10, '朋友'), rel('b', 'a', 5), rel('a', 'c', 0)];
    const edited = [rel('a', 'b', 10, '恋人'), rel('b', 'a', 5), rel('c', 'a', 3)];
    const latest = [rel('a', 'b', 14, '朋友'), rel('b', 'a', 7), rel('a', 'c', 1), rel('b', 'c', 2)];
    expect(mergeRelationshipEdits(before, edited, latest)).toEqual([
        rel('a', 'b', 14, '恋人'), rel('b', 'a', 7), rel('b', 'c', 2), rel('c', 'a', 3),
    ]);
});

describe('用户在等的一轮', () => {
    const observe = (w: WorldProfile) => runGeneration(worldRunKey(w.id), '世界引擎运转中', async gen => {
        setWorldRetry(w.id, { kind: 'observe' });
        throwWorldIssue(w.id, await runWorldEpisode({ ...deps(w), gen }));
    });
    /** 像真实请求一样，停止时以 AbortError 结束。 */
    const hang = () => vi.mocked(safeFetchJson).mockImplementationOnce((_url, options: any) => new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
    }));

    it('停在当前角色：已演完的保留，后面的不再请求，列为待补；停止不算失败', async () => {
        const w = mkWorld('stop');
        await DB.saveWorld(w);
        answer(async () => beat('甲的一天'));
        hang();
        const run = observe(w);
        await vi.waitFor(() => expect(safeFetchJson).toHaveBeenCalledTimes(2));
        expect(getWorldProgress(w.id)).toEqual({ done: 1, total: 2, charName: '乙' });
        expect(getGenerationState(worldRunKey(w.id))).toMatchObject({ label: '正在演绎 乙 · 2 / 2' });
        const now = Date.now();
        vi.spyOn(Date, 'now').mockReturnValue(now + 1000);
        expect(stopGeneration(worldRunKey(w.id))).toBe(true);
        await run;
        await vi.waitFor(() => expect(getWorldProgress(w.id)).toBeUndefined());
        expect(getGenerationState(worldRunKey(w.id)).status).toBe('idle');
        const [episode] = await DB.getWorldEpisodes(w.id);
        expect(episode.beats.map(b => b.narrative)).toEqual(['甲的一天']);
        expect(episode.failedCharIds).toEqual(['b']);
        expect((await DB.getWorld(w.id))!.storyClock).toBe(1);
    });

    it('整轮失败留下原因，可以重新观测；有人没演出来时写明原因，另行补演', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const w = mkWorld('reason');
        await DB.saveWorld(w);
        answer(async () => reply(''), async () => reply(''));
        await observe(w);
        expect(getGenerationState(worldRunKey(w.id))).toMatchObject({ status: 'failed', failure: { title: '模型没有返回正文' } });
        expect(getWorldRetry(w.id)).toEqual({ kind: 'observe' });
        answer(async () => reply(''), async () => beat('乙'));
        await observe(w);
        expect(getGenerationState(worldRunKey(w.id)).status).toBe('failed');
        expect(getWorldRetry(w.id)).toEqual({ kind: 'beats' });
    });

    it('没写成的总结可以单独补写，不推进剧情', async () => {
        const w = mkWorld('chapter-only', { memberIds: ['a'], storyClock: SIM_CHAPTER_CLOCKS });
        await DB.saveWorld(w);
        (await openDB()).transaction('world_episodes', 'readwrite').objectStore('world_episodes').put({ id: 'last', worldId: w.id, round: SIM_CHAPTER_CLOCKS, storyTime: '', trigger: 'observe', beats: [], summary: '', createdAt: 1 } satisfies WorldEpisode);
        answer(async () => reply(JSON.stringify({ synopsis: '第一卷梗概' })));
        expect(await retryWorldChapter(deps(w))).toEqual({ ok: true });
        const saved = (await DB.getWorld(w.id))!;
        expect(saved.chapters).toHaveLength(1);
        expect(saved.storyClock).toBe(SIM_CHAPTER_CLOCKS);
    });

    it('演绎期间删除的角色不再写入聊天卡片', async () => {
        const w = mkWorld('gone-char', { timeMode: 'real' });
        await DB.saveWorld(w);
        answer(async () => { await DB.deleteCharacter('a'); return beat('甲'); }, async () => beat('乙'));
        await runWorldEpisode(deps(w));
        expect(await cardsOf('a', w.id)).toHaveLength(0);
        expect(await cardsOf('b', w.id)).toHaveLength(1);
    });
});
