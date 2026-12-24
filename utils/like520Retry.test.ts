// @vitest-environment jsdom
// 520 活动：失败不自动重发、不删旧记录，也不把占位文字当成正式的信。
import { settleTurns } from './testSettle';
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ characters: [] as any[] }));
vi.mock('../context/OSContext', () => ({ useOptionalOS: () => null, useOS: () => ({
    characters: mocks.characters, apiConfig: { baseUrl: 'https://api.test', apiKey: 'k', model: 'm' },
    userProfile: { name: '用户' }, addToast: vi.fn(),
    updateCharacter: (id: string, updates: any) => {
        mocks.characters = mocks.characters.map(c => c.id === id ? { ...c, ...(typeof updates === 'function' ? updates(c) : updates) } : c);
    },
}) }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_context: any, messages: any) => messages } }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: async () => [], selectCharacterContextMessages: (messages: any) => messages }));
import { Like520Session } from '../components/Like520Event';
import { runLike520CallA, runLike520CallB } from './like520/prompts';

const char: any = { id: 'c', name: '小明', avatar: '' };
const api: any = { baseUrl: 'https://api.test', apiKey: 'k', model: 'm' };
let request: ReturnType<typeof vi.fn>;
const settle = () => act(async () => { await settleTurns(20); });
const click = async (text: string) => {
    const button = [...document.querySelectorAll('button')].find(item => item.textContent?.replace(/\s/g, '').includes(text))!;
    expect(button).toBeDefined();
    await act(async () => button.click());
    await settle();
};
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    request = vi.fn(); vi.stubGlobal('fetch', request);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([
    ['401', () => new Response('{}', { status: 401 }), /401/],
    ['格式错误', () => new Response(JSON.stringify({ choices: [{ message: { content: '不是 JSON' } }] }), { status: 200 }), /格式有误/],
])('%s 时主剧本和信都只发一次请求', async (_name, response, reason) => {
    vi.useFakeTimers();
    request.mockImplementation(async () => response());
    for (const run of [
        () => runLike520CallA(char, { name: '用户' } as any, api, []),
        () => runLike520CallB(char, { name: '用户' } as any, api, { anchors: [], ending: {}, tucao_responses: { cute: [] }, relation_frame: {}, opening: [], reveal_transition: [], uncovered_line: [], touch_lines: [] } as any, 'cute', []),
    ]) {
        request.mockClear();
        const result = expect(run()).rejects.toThrow(reason);
        await vi.advanceTimersByTimeAsync(10_000);
        await result;
        expect(request).toHaveBeenCalledTimes(1);
    }
});

it('「重来」失败后旧记录还在，正在捏的小人不被报错页顶掉', async () => {
    const record = { content: '旧的信', customData: { callA: {}, callB: { letter: '旧的信' }, chosenTucao: 'cute', charChibi: { dataUrl: '' }, userChibi: { dataUrl: '' } } };
    mocks.characters = [{ ...char, specialMomentRecords: { like520_2026: record } }];
    request.mockImplementation(async () => new Response('{}', { status: 401 }));
    const host = document.body.appendChild(document.createElement('div')), root = createRoot(host);
    await act(async () => root.render(React.createElement(Like520Session, { charId: 'c', onClose: () => {} })));
    await click('重来');
    await click('确认重来');
    await click('开始装扮');
    expect(request).toHaveBeenCalledTimes(1);
    expect(mocks.characters[0].specialMomentRecords.like520_2026).toEqual(record);
    expect(host.querySelector('iframe')).not.toBeNull();

    // 捏完才显示失败原因；点重试再发一次
    const frame = host.querySelector('iframe')!;
    await act(async () => window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin: location.origin, data: { type: 'like520_result', payload: { dataUrl: 'data:,', frameDataUrl: 'data:,', transparentDataUrl: 'data:,', state: {} } } })));
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('API 请求失败');
    let signal: AbortSignal | undefined;
    request.mockImplementation((_url, init) => new Promise((_done, fail) => { signal = init.signal; signal!.addEventListener('abort', () => fail(signal!.reason)); }));
    await click('重试');
    expect(request).toHaveBeenCalledTimes(2);
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await click('停止');
    expect(signal?.aborted).toBe(true);
    expect(host.textContent).toContain('已停止');
    await click('重新生成');
    expect(request).toHaveBeenCalledTimes(3);
    // 剧本只在这一页里，离开就中断
    now.mockReturnValue(Date.now() + 1000);
    await act(async () => root.unmount()); host.remove();
    expect(signal?.aborted).toBe(true);
});

it('信生成失败不再用占位文字代替', () => {
    expect(readFileSync('components/Like520Event.tsx', 'utf8').includes('信生成出了点小问题')).toBe(false);
});
