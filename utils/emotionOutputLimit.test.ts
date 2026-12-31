// 功能自己的 API 面板里填的输出上限要真的发出去。情绪评估还包括随配置上云、晚投等待窗口。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { evaluateEmotionBackground } from '../hooks/useChatAI';
import { cloudEmotionMaxTokens, storedEmotionMaxTokens } from './activeMsgClient';
import { resolveAuxiliaryApi } from './apiSlots';
import { summarizeConversation } from './relationshipChat';

const main = { baseUrl: 'https://main.test/v1', apiKey: 'k', model: 'main', maxTokens: 2000 };
const emotionApi = { baseUrl: 'https://emotion.test/v1', apiKey: 'k', model: 'emotion' };
const save = (config: object) => localStorage.setItem('os_api_config', JSON.stringify(config));

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('情绪评估的输出上限', () => {
    it('本机评估按情绪 API 填的发；跟随主 API 时不低于 8000', async () => {
        const fetchMock = vi.fn(async () => Response.json({ choices: [{ message: { content: '{"changed":false}' }, finish_reason: 'stop' }] }));
        vi.stubGlobal('fetch', fetchMock);
        const char = { id: 'c1', name: '小满', activeBuffs: [] } as any;
        const sent = async (slot?: object, base: object = main) => {
            fetchMock.mockClear();
            await evaluateEmotionBackground(char, { name: '小明' } as any, 'system', [], resolveAuxiliaryApi(slot as any, base as any, []));
            return JSON.parse((fetchMock.mock.calls as any[])[0][1].body).max_tokens;
        };
        expect(await sent({ ...emotionApi, maxTokens: 20000 })).toBe(20000);
        expect(await sent({ ...emotionApi, maxTokens: 3000 })).toBe(3000);
        expect(await sent(emotionApi)).toBe(8000);
        expect(await sent()).toBe(8000);
        // 情绪 API 是另一家接口、没填上限：主 API 填得再大也不借过来
        expect(await sent(emotionApi, { ...main, maxTokens: 64000 })).toBe(8000);
        expect(await sent(undefined, { ...main, maxTokens: 64000 })).toBe(64000);
    });

    it('按已保存的设置算出上云的值；与默认一样时不带', () => {
        expect(storedEmotionMaxTokens()).toBe(8000);
        save(main);
        expect(storedEmotionMaxTokens()).toBe(8000);
        save({ ...main, emotionApi: { ...emotionApi, maxTokens: 20000 } });
        expect(storedEmotionMaxTokens()).toBe(20000);
        expect(cloudEmotionMaxTokens(20000)).toEqual({ maxTokens: 20000 });
        expect(cloudEmotionMaxTokens(8000)).toEqual({});
    });
});

it('查手机里的角色对话：自己的面板填了上限就带上，跟随主 API 时照旧不带', async () => {
    const fetchMock = vi.fn(async () => Response.json({ choices: [{ message: { content: '聊了天气' }, finish_reason: 'stop' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const sent = async (api: any) => {
        fetchMock.mockClear();
        await summarizeConversation({ api, speakerId: 'a', speakerName: '小满', otherName: '小李', transcript: '小满：下雨了' });
        return JSON.parse((fetchMock.mock.calls as any[])[0][1].body).max_tokens;
    };
    expect(await sent({ ...emotionApi, maxTokens: 20000, maxTokensSource: 'own' })).toBe(20000);
    expect(await sent({ ...emotionApi, maxTokens: 20000 })).toBeUndefined();
});
