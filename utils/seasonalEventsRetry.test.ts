// @vitest-environment jsdom
// 往期活动的重新生成：一次点击只发一次请求，旧记录在新内容完成前保留。
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ characters: [] as any[], messages: [] as any[], toast: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({
    characters: mocks.characters, activeCharacterId: 'c', apiConfig: { baseUrl: 'https://api.test', apiKey: 'k', model: 'm' },
    userProfile: { name: '用户' }, virtualTime: { day: 'Mon', hours: 9, minutes: 0 }, groups: [], realtimeConfig: {},
    addToast: mocks.toast, registerBackHandler: () => () => {},
    updateCharacter: (id: string, updates: any) => {
        mocks.characters = mocks.characters.map(c => c.id === id ? { ...c, ...(typeof updates === 'function' ? updates(c) : updates) } : c);
    },
}) }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_context: any, messages: any) => messages } }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: async () => [] }));
vi.mock('./amsgStateSync', () => ({ markAmsgStateDirty: vi.fn() }));
vi.mock('./db', async importOriginal => {
    const actual = await importOriginal<typeof import('./db')>();
    return { ...actual, DB: { ...actual.DB, getMessagesByCharId: async () => mocks.messages, saveMessage: vi.fn(async (message: any) => mocks.messages.push(message)) } };
});
import { ValentineSession } from '../components/ValentineEvent';
import { WhiteDaySession } from '../components/WhiteDayEvent';
import { DB } from './db';
import { dismissGeneration } from './generationRuns';

const failed = () => new Response('{}', { status: 504 });
const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
const settle = () => act(async () => { await settleTurns(20); });
const click = async (text: string) => {
    const button = [...document.querySelectorAll('button')].find(item => item.textContent?.includes(text))!;
    expect(button).toBeDefined();
    await act(async () => button.click());
    await settle();
};
let root: Root, host: HTMLDivElement, request: ReturnType<typeof vi.fn>;
beforeEach(() => {
    vi.clearAllMocks(); mocks.messages = []; dismissGeneration('valentine:c');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    request = vi.fn(); vi.stubGlobal('fetch', request);
    host = document.body.appendChild(document.createElement('div')); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('情人节点一次「重试」只发一次请求，聊天里只写一份', async () => {
    mocks.characters = [{ id: 'c', name: '小明', avatar: '' }];
    request.mockResolvedValueOnce(failed());
    await act(async () => root.render(React.createElement(ValentineSession, { charId: 'c', onClose: () => {} })));
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('API 请求失败');

    request.mockImplementation(async () => {
        mocks.characters = [{ ...mocks.characters[0], specialMomentRecords: { other: { content: '等待期间写入' } } }];
        return reply('[normal] "情人节快乐"');
    });
    await click('重试');
    expect(request).toHaveBeenCalledTimes(2);
    expect(DB.saveMessage).toHaveBeenCalledTimes(2);
    expect(mocks.characters[0].specialMomentRecords).toMatchObject({ other: { content: '等待期间写入' }, valentine_2026: { source: 'generated' } });
    expect(host.textContent).toContain("Valentine's Day Special");
});

it('白色情人节重新出题失败，旧成绩和明信片还在，返回后仍可查看', async () => {
    const record = { content: '{"score":6}', image: 'blobref:old' };
    mocks.characters = [{ id: 'c', name: '小明', avatar: '', specialMomentRecords: { whiteday_2026: record } }];
    request.mockResolvedValue(failed());
    await act(async () => root.render(React.createElement(WhiteDaySession, { charId: 'c', onClose: () => {} })));
    await click('重新答题');
    await click('确认重答');
    expect(request).toHaveBeenCalledTimes(1);
    expect(mocks.characters[0].specialMomentRecords.whiteday_2026).toEqual(record);
    await click('返回');
    expect(document.body.textContent).toContain('重新装饰图片');
});

it('白色情人节评阅失败写明原因，作答保留，重试再发一次；停止后回到答题页', async () => {
    mocks.characters = [{ id: 'c', name: '小明', avatar: '' }];
    const quiz = { intro: '来', questions: [{ question: '第一题', options: ['甲', '乙', '丙', '丁'], correctIndex: 0 }] };
    request.mockResolvedValueOnce(reply(JSON.stringify(quiz)));
    await act(async () => root.render(React.createElement(WhiteDaySession, { charId: 'c', onClose: () => {} })));
    await settle();
    await click('甲');
    request.mockResolvedValueOnce(failed());
    await click('提交答案');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('API 请求失败');
    expect(host.textContent).toContain('提交答案');

    let signal: AbortSignal | undefined;
    request.mockImplementationOnce((_url, init) => new Promise((_done, fail) => { signal = init.signal; signal!.addEventListener('abort', () => fail(signal!.reason)); }));
    await click('重试');
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await click('停止');
    expect(signal?.aborted).toBe(true);
    expect(host.textContent).toContain('提交答案');
    expect(mocks.characters[0].specialMomentRecords).toBeUndefined();

    request.mockResolvedValueOnce(reply(JSON.stringify({ reviews: [{ isCorrect: true, emotion: 'happy', dialogue: '对' }], finalScore: 1, finalEmotion: 'happy', finalDialogue: '完' })));
    await click('提交答案');
    expect(request).toHaveBeenCalledTimes(4);
    expect(mocks.characters[0].specialMomentRecords.whiteday_2026.content).toContain('"score":1');
});
