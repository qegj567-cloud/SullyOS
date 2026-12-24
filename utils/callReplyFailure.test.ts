// @vitest-environment jsdom
// 通话等回复：开场失败能重试、能停；说过的话失败后重试不重复写入。
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ os: {} as Record<string, any>, request: vi.fn(), tts: { enabled: false, run: vi.fn() } }));
vi.mock('../context/OSContext', () => ({ useOS: () => mocks.os }));
vi.mock('./memoryPalace/pipeline', async original => ({ ...await original<typeof import('./memoryPalace/pipeline')>(), injectMemoryPalace: vi.fn() }));
vi.mock('./ttsRouter', async original => ({ ...await original<typeof import('./ttsRouter')>(), canSynthesizeSpeech: () => mocks.tts.enabled, synthesizeSpeechDetailed: mocks.tts.run }));
vi.mock('./ttsProvider', async original => ({ ...await original<typeof import('./ttsProvider')>(), resolveTtsProvider: () => 'fishaudio' }));
vi.mock('./safeApi', async original => ({ ...await original<typeof import('./safeApi')>(), safeFetchJson: mocks.request }));
import CallApp from '../apps/CallApp';
import { DB } from './db';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const reply = (content: string) => ({ choices: [{ message: { content }, finish_reason: 'stop' }] });
const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === text);
const click = (text: string) => act(async () => { button(text)!.click(); });
// act 退出时才刷新界面，所以分小段等
const waitFor = (check: () => void) => vi.waitFor(async () => { await act(async () => { await settleTurns(20); }); check(); }, { timeout: 4000 });
const alertText = () => host.querySelector('[role=alert]')?.textContent;

const say = async (text: string) => {
    const input = host.querySelector<HTMLInputElement>('[data-call-composer] input')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('发送');
};

beforeEach(async () => {
    vi.clearAllMocks();
    mocks.tts.enabled = false;
    Element.prototype.scrollTo = vi.fn() as any;
    Object.assign(mocks.os, {
        closeApp: vi.fn(), openApp: vi.fn(), characters: [{ id: 'call-c', name: '小明', avatar: '' }], activeCharacterId: 'call-c', addToast: vi.fn(),
        apiConfig: { baseUrl: 'https://test.invalid', apiKey: 'k', model: 'm' }, apiPresets: [], updateApiConfig: vi.fn(), userProfile: { name: '用户' }, customThemes: [],
        suspendCall: vi.fn(), clearSuspendedCall: vi.fn(), updateCharacter: vi.fn(), saveLive2DAction: vi.fn(), characterGroups: [], groups: [], memoryPalaceConfig: {},
        suspendedCall: { charId: 'call-c', charName: '小明', startedAt: Date.now(), sessionId: 'session-' + Math.random(), bubbles: [] }, registerBackHandler: () => () => {},
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

it('开场失败写明原因并能重试；等待时可停，停止不算失败', async () => {
    mocks.request.mockRejectedValueOnce(new Error('接口返回异常。请稍后重试。'));
    await act(async () => root.render(React.createElement(CallApp)));
    await waitFor(() => expect(alertText() ?? '').toContain('接口返回异常'));
    expect(mocks.os.addToast).not.toHaveBeenCalledWith(expect.anything(), 'error');

    mocks.request.mockImplementationOnce((_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')))));
    await click('重试');
    await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(2));
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await click('停止');
    now.mockRestore();
    expect(mocks.request.mock.calls[1][1].signal.aborted).toBe(true);
    expect(alertText()).toBeUndefined();
    expect(button('发送')).toBeTruthy();
});

it('回复失败后重试：用原来那句，不重复写入', async () => {
    mocks.request.mockResolvedValueOnce(reply('喂？')).mockRejectedValueOnce(new Error('接口返回异常。请稍后重试。')).mockResolvedValueOnce(reply('听到了。'));
    await act(async () => root.render(React.createElement(CallApp)));
    await waitFor(() => expect(host.textContent).toContain('喂？'));
    await waitFor(() => expect(button('发送')).toBeTruthy());
    await say('能听到吗');
    await waitFor(() => expect(alertText() ?? '').toContain('接口返回异常'));
    await click('重试');
    await waitFor(() => expect(host.textContent).toContain('听到了。'));
    const said = (await DB.getMessagesByCharId('call-c', true)).filter(message => message.role === 'user');
    expect(said.map(message => message.content)).toEqual(['能听到吗']);
});

it('文字已到、正在合成语音时不能「停止」：点了也停不下合成，只会让人误以为没回复', async () => {
    mocks.request.mockResolvedValueOnce(reply('喂？'));
    await act(async () => root.render(React.createElement(CallApp)));
    await waitFor(() => { expect(host.textContent).toContain('喂？'); expect(button('发送')).toBeTruthy(); });
    mocks.tts.enabled = true;
    mocks.tts.run.mockImplementation(() => new Promise(() => {}));
    let answer!: (value: unknown) => void;
    mocks.request.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    await say('在吗');
    await waitFor(() => { expect(mocks.request).toHaveBeenCalledTimes(2); expect(button('停止')).toBeTruthy(); });
    await act(async () => { [...document.querySelectorAll('button')].find(item => item.textContent?.startsWith('输入栏'))!.click(); });
    await act(async () => answer(reply('在的。')));
    await waitFor(() => { expect(host.textContent).toContain('在的。'); expect(mocks.tts.run).toHaveBeenCalled(); });
    expect(button('停止')).toBeUndefined();
});

it('重新生成：用户那句只带一次，要换掉的旧回复不带', async () => {
    mocks.request.mockResolvedValueOnce(reply('喂？')).mockResolvedValueOnce(reply('旧的回答。')).mockResolvedValueOnce(reply('新的回答。'));
    await act(async () => root.render(React.createElement(CallApp)));
    await waitFor(() => { expect(host.textContent).toContain('喂？'); expect(button('发送')).toBeTruthy(); });
    await say('今晚看星星吗');
    await waitFor(() => expect(host.textContent).toContain('旧的回答。'));
    await waitFor(() => expect(button('换个说法')).toBeTruthy());
    await click('换个说法');
    await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('[role=dialog] button, [role=alertdialog] button')].find(item => item.textContent === '重新生成')!.click(); });
    await waitFor(() => expect(host.textContent).toContain('新的回答。'));
    const { messages } = JSON.parse(mocks.request.mock.calls[2][1].body);
    const sent = JSON.stringify(messages.slice(1));
    expect(sent.split('今晚看星星吗')).toHaveLength(2);
    expect(sent).not.toContain('旧的回答');
});

it.each([['dark', false], ['light', true]] as const)('%s 主题下失败说明用对应的配色', async (theme, light) => {
    localStorage.setItem('sully-call-theme-v1', theme);
    try {
        mocks.request.mockRejectedValueOnce(new Error('接口返回异常。请稍后重试。'));
        await act(async () => root.render(React.createElement(CallApp)));
        await waitFor(() => expect(alertText() ?? '').toContain('接口返回异常'));
        expect(!!host.querySelector('[role=alert]')!.closest('.text-red-700')).toBe(light);
    } finally { localStorage.removeItem('sully-call-theme-v1'); }
});
