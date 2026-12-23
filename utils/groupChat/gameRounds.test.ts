import { afterEach, describe, expect, it, vi } from 'vitest';
import { addGameStroke, createGameRound, newGameDraft, revealGameRound, submitGameChoice, type GameModel } from './gameRounds';
import { readPencilStrokes, sketchToSvg } from './gameDrawing';

const members = [{ id: 'a', name: '阿青' }, { id: 'b', name: '小北' }, { id: 'c', name: '阿茶' }];
const signal = new AbortController().signal;
const defaults = { userName: '我', roundIndex: 0, members, signal };
const pencil = JSON.stringify({ strokes: [[[10, 12], [25, 22], [30, 17]]] });
function gameModel(ask: GameModel['ask']): GameModel {
    return { ask, canGuessDrawing: false, guessDrawing: vi.fn(async () => { throw new Error('unexpected vision call'); }) };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('避雷', () => {
    it('locks independent choices before input, settles all duplicates together, and retains character reasons', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const ask = vi.fn(async (id: string) => JSON.stringify({ choice: id === 'c' ? '报亭' : '面包店', reason: id + '的秘密理由' }));
        const model = gameModel(ask);
        const round = await createGameRound({ ...defaults, kind: 'avoid', model });
        expect(round.options).toContain('报亭');
        expect(round.guesses).toEqual([]);
        expect(JSON.stringify(round)).not.toContain('秘密理由');
        await expect(submitGameChoice(round, '咖啡店', model, signal)).rejects.toThrow('选项');
        const result = await submitGameChoice(round, '面包店', model, signal);
        expect(result.scores).toEqual({ a: 0, b: 0, c: 1, user: 0 });
        expect(result.recap).toContain('报亭（独一份 +1）');
        expect(result.recap).toContain('a的秘密理由');
        expect(ask).toHaveBeenCalledTimes(3);
    });

    it('一位成员失败后不再问新的人，已发出的收完；重试题目不变，只问还没答上来的', async () => {
        const group = Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: '成员' + i }));
        const error = new Error('第一个真实错误');
        const answer = (prompt: string) => JSON.stringify({ choice: JSON.parse(prompt.match(/可选项：(\[.*?\])/)![1])[0], reason: '理由' });
        let fail!: (e: Error) => void;
        const finish: (() => void)[] = [];
        const ask = vi.fn((id: string, prompt: string) => new Promise<string>((resolve, reject) => {
            if (id === '1') fail = reject; else finish.push(() => resolve(answer(prompt)));
        }));
        const draft = newGameDraft();
        const starting = createGameRound({ ...defaults, members: group, kind: 'avoid', model: gameModel(ask), draft });
        const failed = expect(starting).rejects.toBe(error);
        expect(ask).toHaveBeenCalledTimes(3);
        fail(error);
        finish.forEach(run => run());
        await failed;
        expect(ask).toHaveBeenCalledTimes(3);

        const retry = vi.fn(async (_id: string, prompt: string) => answer(prompt));
        const round = await createGameRound({ ...defaults, members: group, kind: 'avoid', model: gameModel(retry), draft });
        expect(retry.mock.calls.map(([id]) => id)).toEqual(group.map(m => m.id).filter(id => id !== '0' && id !== '2'));
        expect(retry.mock.calls[0][1]).toBe(ask.mock.calls[0][1]);
        expect(ask.mock.calls[0][1]).toContain(round.topic);
    });

    it('stops dispatching from a larger group on cancellation', async () => {
        const group = Array.from({ length: 9 }, (_, i) => ({ id: String(i), name: String(i) }));
        const controller = new AbortController();
        const ask = vi.fn((_id: string, _prompt: string, memberSignal: AbortSignal) => new Promise<string>((_resolve, reject) => {
            memberSignal.addEventListener('abort', () => reject(new Error('interrupted')));
        }));
        const starting = createGameRound({ ...defaults, members: group, kind: 'avoid', model: gameModel(ask), signal: controller.signal });
        controller.abort();
        await expect(starting).rejects.toMatchObject({ name: 'AbortError' });
        expect(ask).toHaveBeenCalledTimes(3);
    });
});

describe('谁最懂我', () => {
    it('rotates the host, locks their answer first, asks blind guesses, and accepts exactly one host-adjudicated winner', async () => {
        const ask = vi.fn(async (id: string, instruction: string) => {
            if (instruction.includes('匿名猜测')) return '{"winner":3,"reason":"你还记得我会留给街角那只猫。"}';
            return id === 'b' ? '{"answer":"起司面包给小猫"}' : '{"guess":"带点面包回去"}';
        });
        const model = gameModel(ask);
        const round = await createGameRound({ ...defaults, roundIndex: 1, kind: 'know', model });
        expect(round.hostId).toBe('b');
        expect(ask.mock.calls[0][0]).toBe('b');
        expect(ask.mock.calls.slice(1).every(([, instruction]) => !instruction.includes('起司面包给小猫'))).toBe(true);
        expect(JSON.stringify(round)).not.toContain('起司面包给小猫');
        expect(round.guesses).toEqual([]);
        const result = await submitGameChoice(round, '带面包分给猫', model, signal);
        expect(ask.mock.calls[3][0]).toBe('b');
        expect(result.scores).toEqual({ a: 0, c: 0, user: 1 });
        expect(result.answer).toBe('起司面包给小猫');
        expect(result.reasons.user).toContain('猫');
        expect(result.recap).toContain('最懂主角：我');
    });

    it('keeps a locked answer and guesses through a failed judgement, including a sole human guess', async () => {
        const ask = vi.fn().mockResolvedValueOnce('{"answer":"睡午觉"}').mockResolvedValueOnce('{"winner":8}')
            .mockResolvedValueOnce('{"winner":1,"reason":"说中了"}');
        const model = gameModel(ask);
        const round = await createGameRound({ ...defaults, members: [members[0]], kind: 'know', model });
        await expect(submitGameChoice(round, '睡觉', model, signal)).rejects.toThrow('选出');
        expect((await submitGameChoice(round, '睡觉', model, signal)).scores.user).toBe(1);
        expect(ask).toHaveBeenCalledTimes(3);
    });
});

describe('你画我猜', () => {
    it('honors the chosen artist and falls back to the rotating artist if a member is unavailable', async () => {
        const ask = vi.fn(async () => pencil);
        const model = gameModel(ask);
        const chosen = await createGameRound({ ...defaults, kind: 'draw', hostId: 'c', model });
        expect(chosen.hostId).toBe('c');
        expect(ask).toHaveBeenCalledWith('c', expect.any(String), signal);
        const fallback = await createGameRound({ ...defaults, kind: 'draw', roundIndex: 1, hostId: 'left-group', model });
        expect(fallback.hostId).toBe('b');
    });

    it('shows only geometry, unlocks one stroke after two misses, and preserves both versions and every guess on reveal', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const model = gameModel(vi.fn(async () => pencil));
        let round = await createGameRound({ ...defaults, kind: 'draw', model });
        expect(JSON.stringify(round)).not.toContain('雨伞');
        expect(round.sketchHtml).toContain('<polyline');
        await expect(addGameStroke(round, model, signal)).rejects.toThrow();
        round = await submitGameChoice(round, '毛衣', model, signal);
        expect(round.canAddStroke).toBe(false);
        await expect(addGameStroke(round, model, signal)).rejects.toThrow();
        round = await submitGameChoice(round, '外星人', model, signal);
        expect(round.canAddStroke).toBe(true);
        round = await addGameStroke(round, model, signal);
        expect(round.canAddStroke).toBe(false);
        await expect(addGameStroke(round, model, signal)).rejects.toThrow();
        round = await submitGameChoice(round, '烧饼', model, signal);
        expect(round.phase).toBe('revealed');
        expect(round.answer).toBe('雨伞');
        expect(round.sketches.map(svg => svg.split('<polyline').length - 1)).toEqual([1, 2]);
        expect(round.recap).toContain('第2猜 · 我：外星人');
        expect(round.recap).toContain('本局无人猜中');
        expect(model.guessDrawing).not.toHaveBeenCalled();
    });

    it('makes blind pixel-only calls, skips only the failed member and accepts synonyms for a shared win', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const ctx = { scale() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} };
        vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx, toDataURL: () => 'data:image/png;base64,PIXELS' }) });
        const vision = vi.fn(async (id: string) => {
            if (id === 'b') throw new Error('model unavailable');
            return '遮阳伞！';
        });
        const model = { ...gameModel(async () => pencil), canGuessDrawing: true, guessDrawing: vision };
        const round = await createGameRound({ ...defaults, kind: 'draw', model });
        const result = await submitGameChoice(round, '我猜是伞。', model, signal);
        expect(vision.mock.calls).toEqual([['b', 'data:image/png;base64,PIXELS', expect.any(AbortSignal)], ['c', 'data:image/png;base64,PIXELS', expect.any(AbortSignal)]]);
        expect(result.skippedGuessers).toEqual(['b']);
        expect(result.scores).toEqual({ user: 1, c: 1 });
    });

    it('changes words and artists on replay, supports early reveal and aborts stale work', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const model = gameModel(async () => pencil);
        const previous = await createGameRound({ ...defaults, kind: 'draw', model });
        expect((await revealGameRound(previous, model, signal)).answer).toBe('雨伞');
        const next = await createGameRound({ ...defaults, kind: 'draw', model, roundIndex: 1, previousTopics: ['雨伞'] });
        expect(next.hostId).toBe('b');
        const cancelled = new AbortController();
        cancelled.abort();
        await expect(submitGameChoice(next, '蜗牛', model, cancelled.signal)).rejects.toMatchObject({ name: 'AbortError' });
        expect((await revealGameRound(next, model, signal)).answer).toBe('蜗牛');
    });

    it('bounds every coordinate and never embeds arbitrary model markup', () => {
        const strokes = readPencilStrokes([[[Infinity, 8], ['<script>', 7], [-100, 200], [20, 5]], [], '<image href="https://evil"/>']);
        expect(strokes).toEqual([[[2, 98], [20, 5]]]);
        const svg = sketchToSvg(strokes);
        expect(svg).not.toMatch(/<script|<image|onload=/);
        expect(svg).toContain('2,98 20,5');
        const huge = Array.from({ length: 500 }, () => Array.from({ length: 300 }, (_, i) => [i, i]));
        const limited = readPencilStrokes(huge);
        expect(limited.length).toBe(14);
        expect(limited.every(s => s.length <= 24)).toBe(true);
        expect(sketchToSvg(limited).length).toBeLessThan(5000);
    });
});
