import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import {
    answerChristmasPrayer,
    createChristmasFallbackBundle,
    prepareChristmasVigilBundle,
} from './prompts';

const { generate, recall, build } = vi.hoisted(() => ({
    generate: vi.fn(),
    recall: vi.fn(),
    build: vi.fn((_config: unknown, messages: unknown) => messages),
}));

vi.mock('../safeApi', () => ({ safeFetchJson: generate, extractJson: JSON.parse }));
vi.mock('../memoryPalace/pipeline', () => ({ injectMemoryPalace: recall }));
vi.mock('../context', () => ({ ContextBuilder: { buildCharacterRequest: build } }));
vi.mock('../characterApi', () => ({ resolveDialogueApi: (api: APIConfig) => api }));
vi.mock('../chatContextRange', () => ({
    loadCharacterContextMessages: async () => [],
    selectCharacterContextMessages: () => [],
}));

const char: CharacterProfile = {
    id: 'winter', name: '小雪', avatar: '', description: '', systemPrompt: '', memories: [],
};
const user: UserProfile = { name: '松子', avatar: '', bio: '' };
const globalApi: APIConfig = { baseUrl: 'https://example.invalid', apiKey: 'stub', model: 'stub' };
const session = { char, user, globalApi };
const request = () => ({
    ...session, bundle: createChristmasFallbackBundle(char, user),
    userPrayerText: '', userDrewStroke: false,
});
const response = (data: unknown) => ({ choices: [{ message: { content: JSON.stringify(data) } }] });

describe('雪夜有回音', () => {
    beforeEach(() => { vi.clearAllMocks(); });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('distinguishes a blank pane, a drawing, and offline writing, even with API credentials', async () => {
        const input = request();
        const still = await answerChristmasPrayer({ ...input, userPrayerText: '  ' });
        const trace = await answerChristmasPrayer({ ...input, userDrewStroke: true });
        const text = await answerChristmasPrayer({
            ...input, userPrayerText: '明天想去滑冰', userDrewStroke: true, offline: true,
        });
        expect(still).toMatchObject(input.bundle.quietEcho!);
        expect(JSON.stringify(still)).not.toMatch(/指痕|一笔|写了/);
        expect(trace).toMatchObject(input.bundle.fallbackPrayerEcho);
        expect(text).toMatchObject(input.bundle.writtenEcho!);
        expect(JSON.stringify(text)).not.toMatch(/指痕|一笔/);
        expect(recall).not.toHaveBeenCalled();
        expect(generate).not.toHaveBeenCalled();
    });

    it.each([
        { userPrayerText: '', userDrewStroke: false },
        { userPrayerText: '', userDrewStroke: true },
        { userPrayerText: '圣诞快乐', userDrewStroke: false },
    ])('recalls just the selected keepsake without mutating the bundle %o', async (gesture) => {
        const input = request();
        const [mug, , globe] = input.bundle.keepsakes;
        const before = JSON.stringify(input.bundle);
        const result = await answerChristmasPrayer({ ...input, ...gesture, offline: true, keptId: globe.id });
        expect(result.replyLines).toContain(globe.keptLine);
        expect(result.replyLines).not.toContain(mug.keptLine);
        expect(JSON.stringify(input.bundle)).toBe(before);
        expect(generate).not.toHaveBeenCalled();
        expect(recall).not.toHaveBeenCalled();
    });

    it('never substitutes an old drawing reply for silence or words', async () => {
        const input = request();
        delete input.bundle.quietEcho;
        delete input.bundle.writtenEcho;
        delete input.bundle.keepsakes[0].keptLine;
        input.bundle.fallbackPrayerEcho.replyLines = ['旧存档里的指痕'];
        input.globalApi = { ...globalApi, apiKey: '' };
        const still = await answerChristmasPrayer(input);
        const text = await answerChristmasPrayer({ ...input, userPrayerText: '晚安', keptId: 'k1' });
        const trace = await answerChristmasPrayer({ ...input, userDrewStroke: true });
        expect(still.replyLines.join('')).not.toContain('指痕');
        expect(text.replyLines.join('')).not.toContain('指痕');
        expect(text.replyLines.join('')).toContain(input.bundle.keepsakes[0].label);
        expect(trace.replyLines).toEqual(['旧存档里的指痕']);
        expect(generate).not.toHaveBeenCalled();
        expect(recall).not.toHaveBeenCalled();
    });

    it('prepares once, keeps the scene out of shared storage, and skips requests for silent replies', async () => {
        const storage = { getItem: vi.fn(), setItem: vi.fn() };
        vi.stubGlobal('localStorage', storage);
        const { bundle } = request();
        bundle.quietEcho!.replyLines = ['嘘，听这一阵。'];
        bundle.keepsakes[1].keptLine = '纸角翘起来了。';
        generate.mockResolvedValueOnce(response(bundle));
        const { signal } = new AbortController();
        const generated = await prepareChristmasVigilBundle({ ...session, signal });
        expect(generated.source).toBe('llm');
        const quiet = await answerChristmasPrayer({ ...request(), bundle: generated, keptId: 'k2' });
        const drawing = await answerChristmasPrayer({ ...request(), bundle: generated, userDrewStroke: true });
        expect(quiet.replyLines).toEqual(['嘘，听这一阵。', '纸角翘起来了。']);
        expect(quiet.source).toBe('prebaked');
        expect(drawing.source).toBe('prebaked');
        expect(storage.getItem).not.toHaveBeenCalled();
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(generate).toHaveBeenCalledTimes(1);
        expect(generate.mock.calls[0][1].signal).toBe(signal);
        expect(generate.mock.calls[0][2]).toBe(0);
        expect(recall).toHaveBeenCalledTimes(1);
    });

    it('sends the written line and selected item once and uses a written reply when generation fails', async () => {
        const { signal } = new AbortController();
        const input = { ...request(), signal, userPrayerText: '想要第四颗糖', keptId: 'k1' as const };
        const [mug, , globe] = input.bundle.keepsakes;
        generate.mockResolvedValueOnce(response({ replyLines: ['给，第四颗。'] }));
        const live = await answerChristmasPrayer(input);
        expect(live.source).toBe('live');
        expect(live.replyLines).toEqual(['给，第四颗。']);
        expect(live.charFrostWord).toBe(input.bundle.writtenEcho!.charFrostWord);
        const init = generate.mock.calls[0][1];
        expect(init.signal).toBe(signal);
        const prompt = JSON.parse(init.body).messages[0].content;
        expect(prompt).toContain(input.userPrayerText);
        expect(prompt).toContain(mug.label);
        expect(prompt).toContain(mug.keptLine);
        expect(prompt).not.toContain(globe.label);
        expect(generate.mock.calls[0][2]).toBe(0);

        vi.spyOn(console, 'warn').mockImplementation(() => {});
        generate.mockRejectedValueOnce(new Error('offline'));
        const local = await answerChristmasPrayer(input);
        expect(local.replyLines).toEqual([...input.bundle.writtenEcho!.replyLines, mug.keptLine]);
        expect(generate).toHaveBeenCalledTimes(2);
        expect(recall).toHaveBeenCalledTimes(2);
    });

    it('stops before the next stage if cancelled during recall or prompt assembly', async () => {
        const first = new AbortController();
        recall.mockImplementationOnce(() => first.abort());
        await expect(prepareChristmasVigilBundle({ ...session, signal: first.signal })).rejects.toMatchObject({name:'AbortError'});
        expect(build).not.toHaveBeenCalled();
        const second = new AbortController();
        build.mockImplementationOnce(() => second.abort());
        await expect(answerChristmasPrayer({
            ...request(), userPrayerText: '晚安', signal: second.signal,
        })).rejects.toMatchObject({name:'AbortError'});
        expect(generate).not.toHaveBeenCalled();
    });
});
