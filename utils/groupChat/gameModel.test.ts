import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig, CharacterProfile, GroupProfile, UserProfile } from '../../types';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { safeFetchJson } from '../safeApi';
import { VISION_API_TEST_IMAGE_DATA_URL } from '../visionApi';
import { createGroupGameModel } from './gameModel';

vi.mock('../memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('../safeApi', async importOriginal => ({
    ...await importOriginal<typeof import('../safeApi')>(), safeFetchJson: vi.fn(),
}));

const fetchJson = vi.mocked(safeFetchJson);
const recall = vi.mocked(injectMemoryPalace);
const apiConfig: APIConfig = {
    baseUrl: 'https://main.test/v1', apiKey: 'main-key', model: 'main',
    visionApi: { enabled: true, baseUrl: 'https://vision.test/v1', apiKey: 'vision-key', model: 'vision', stream: true },
};
const artist = {
    id: 'a', name: '画家', avatar: '', description: '', systemPrompt: '只属于画家的人设', memories: [], memoryPalaceEnabled: true,
    memoryPalaceInjection: '过期召回', roomPlatesInjection: '过期门牌',
    mountedWorldbooks: [
        { id: 'w', title: '群聊设定', content: '群聊专属世界书', constant: true, scenes: ['group.groupChat'], position: 4 },
        { id: 'private', title: '私聊设定', content: '私聊专属世界书', constant: true, scenes: ['chat.private'] },
    ],
    userPersona: { name: '画家认识的用户' },
    dialogueApi: { baseUrl: 'https://artist.test', apiType: 'anthropic', apiKey: 'artist-key', model: 'artist', stream: true, maxTokens: 4000 },
} as CharacterProfile;
const guesser = { ...artist, id: 'b', name: '猜画者', systemPrompt: '只属于猜画者的人设', dialogueApi: undefined };
const setup = (api = apiConfig) => createGroupGameModel({
    characters: [artist, guesser], group: { id: 'g', name: '玩家群', members: ['a', 'b'], createdAt: 1,
        topicBoxes: [{ id: 'picnic', groupId: 'g', title: '一起野餐', summary: '大家约好带饭团。',
            sourceStartMessageId: 1, sourceEndMessageId: 1, messageCount: 1, participants: ['a', 'b'], createdAt: 1, updatedAt: 1 }] } satisfies GroupProfile,
    user: { name: '用户', bio: '私人用户档案' } as UserProfile, apiConfig: api,
});

beforeEach(() => {
    vi.resetAllMocks();
    fetchJson.mockResolvedValue({ choices: [{ message: { content: '<think>思考过程</think>雨伞' } }] });
});

describe('群聊小游戏请求', () => {
    it('单角色只收到自己的牌面、人设、群聊世界书和本轮召回，并按该角色的完整凭据调用', async () => {
        recall.mockImplementationOnce(async char => {
            expect(char.memoryPalaceInjection).toBe('');
            expect(char.roomPlatesInjection).toBe('');
            char.memoryPalaceInjection = '新鲜召回';
            return {} as Awaited<ReturnType<typeof injectMemoryPalace>>;
        });
        const signal = new AbortController().signal;
        const turn = '公共牌面：玩家乙已经出牌。仅你可见：雨伞。';
        expect(await setup().ask('a', turn, signal)).toBe('雨伞');
        const [url, init, , , meta] = fetchJson.mock.calls[0];
        expect(url).toBe('https://artist.test/v1/messages/chat/completions');
        expect(init.signal).toBe(signal);
        expect(init.headers).toMatchObject({ Authorization: 'Bearer artist-key' });
        expect(meta).toMatchObject({ appId: 'groupchat', charId: 'a', purpose: '群聊小游戏', slotStream: true });
        const body = JSON.parse(String(init.body));
        expect(body).toMatchObject({ model: 'artist', max_tokens: 4000, stream: true });
        const text = JSON.stringify(body.messages);
        for (const item of [artist.systemPrompt, turn, '新鲜召回', '画家认识的用户', '群聊专属世界书', '大家约好带饭团。']) expect(text).toContain(item);
        for (const item of [guesser.systemPrompt, '私聊专属世界书', '过期召回', '过期门牌']) expect(text).not.toContain(item);
        expect(recall.mock.calls[0][2]).not.toContain('雨伞');
        expect(artist.memoryPalaceInjection).toBe('过期召回');
    });

    it('独立识图请求只有实际画布与固定指令，连续猜图不会继承画师的题词或其他上下文', async () => {
        const games = setup();
        const signal = new AbortController().signal;
        await games.ask('a', '谜底：雨伞。画师源码：<svg>雨伞</svg>', signal);
        expect(games.canGuessDrawing).toBe(true);
        expect(await games.guessDrawing('b', VISION_API_TEST_IMAGE_DATA_URL, signal)).toBe('雨伞');
        const [url, init, , , meta] = fetchJson.mock.calls[1];
        expect(url).toBe('https://vision.test/v1/chat/completions');
        expect(init.headers).toMatchObject({ Authorization: 'Bearer vision-key' });
        expect(meta).toMatchObject({ charId: 'b', purpose: '群聊小游戏猜图', slotStream: true });
        const body = JSON.parse(String(init.body));
        expect(body.messages).toEqual([{ role: 'user', content: [
            { type: 'text', text: expect.stringContaining('只根据这幅画') },
            { type: 'image_url', image_url: { url: VISION_API_TEST_IMAGE_DATA_URL } },
        ] }]);
        for (const item of ['雨伞', '<svg>', '私人用户档案', '玩家群', '大家约好带饭团。', artist.systemPrompt, guesser.systemPrompt]) {
            expect(String(init.body)).not.toContain(item);
        }
        expect(recall).toHaveBeenCalledTimes(1);
    });

    it('缺失或关闭识图仍可用对话模型出画；猜图不会偷偷切到对话模型', async () => {
        for (const visionApi of [undefined, { ...apiConfig.visionApi!, enabled: false }, { ...apiConfig.visionApi!, apiKey: '' }]) {
            const games = setup({ ...apiConfig, visionApi });
            expect(games.canGuessDrawing).toBe(false);
            await expect(games.guessDrawing('b', VISION_API_TEST_IMAGE_DATA_URL, new AbortController().signal)).rejects.toThrow('独立识图');
        }
        expect(fetchJson).not.toHaveBeenCalled();
        await setup({ ...apiConfig, visionApi: undefined }).ask('b', '画图', new AbortController().signal);
        expect(fetchJson.mock.calls[0][0]).toBe('https://main.test/v1/chat/completions');
    });

    it('拒绝非成员、源码和已取消的操作；模型失败与空正文交给界面处理', async () => {
        const games = setup();
        const stop = new AbortController();
        await expect(games.ask('unknown', '行动', stop.signal)).rejects.toThrow('不在当前群聊');
        await expect(games.guessDrawing('b', 'data:image/svg+xml,<svg>答案</svg>', stop.signal)).rejects.toThrow('PNG');
        recall.mockImplementationOnce(async () => {
            stop.abort();
            return {} as Awaited<ReturnType<typeof injectMemoryPalace>>;
        });
        await expect(games.ask('a', '行动', stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
        await expect(games.guessDrawing('b', VISION_API_TEST_IMAGE_DATA_URL, stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
        expect(fetchJson).not.toHaveBeenCalled();
        const signal = new AbortController().signal;
        fetchJson.mockRejectedValueOnce(new Error('模型连接失败'));
        await expect(games.guessDrawing('b', VISION_API_TEST_IMAGE_DATA_URL, signal)).rejects.toThrow('模型连接失败');
        fetchJson.mockResolvedValueOnce({ choices: [{ message: { reasoning_content: '猜是雨伞' } }] });
        await expect(games.guessDrawing('b', VISION_API_TEST_IMAGE_DATA_URL, signal)).rejects.toThrow('没有返回');
    });
});
