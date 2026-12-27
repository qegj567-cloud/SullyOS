// @vitest-environment jsdom
// 陪伴桌面的反馈包和动作编排：生成期间设置不锁、能停，离开再回来仍能看到状态和结果。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ os: {} as Record<string, any>, pack: vi.fn(), tts: vi.fn(), direct: vi.fn(), rerender: () => {} }));
vi.mock('../context/OSContext', () => ({ useOS: () => mocks.os }));
vi.mock('./avatarTouch', async original => ({ ...await original<typeof import('./avatarTouch')>(), requestAvatarTouchReactionPack: mocks.pack }));
vi.mock('./companionPerformanceDirector', async original => ({ ...await original<typeof import('./companionPerformanceDirector')>(), requestCompanionPerformanceCues: mocks.direct }));
vi.mock('./ttsRouter', async original => ({ ...await original<typeof import('./ttsRouter')>(), synthesizeSpeechDetailed: mocks.tts, characterHasVoice: () => true }));
vi.mock('./companionVoiceAssets', async original => ({ ...await original<typeof import('./companionVoiceAssets')>(), saveCompanionVoiceBlob: vi.fn(async () => {}), deleteCompanionVoiceBlob: vi.fn(async () => {}) }));
import CompanionHome from '../components/os/CompanionHome';
import { dismissGeneration } from './generationRuns';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const line = (id: string) => ({ id, text: '台词' + id, performance: { emotion: 'neutral', gesture: 'idle', camera: 'medium', gaze: 'viewer', intensity: 0.5 } });
const settings = () => mocks.os.characters[0].companionTouchSettings;
const byId = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
const click = (element: Element | null | undefined) => act(async () => { (element as HTMLElement).click(); });
const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === text || item.getAttribute('aria-label') === text);
const render = () => act(async () => root.render(React.createElement(CompanionHome)));
const leaveAndReturn = async (during: () => Promise<unknown>) => {
    await act(async () => root.unmount());
    await act(async () => { await during(); });
    root = createRoot(host);
    await render();
    await click(byId('companion-touch-settings-button'));
};
const later = async (run: () => PromiseLike<unknown>) => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    try { await run(); } finally { now.mockRestore(); }
};

beforeEach(async () => {
    vi.clearAllMocks();
    ['companion:touch-pack:c1', 'companion:direct:c1'].forEach(dismissGeneration);
    Object.assign(mocks.os, {
        characters: [{ id: 'c1', name: '小明', avatar: '', companionTouchSettings: { enabledZones: ['head'], reactions: {}, voiceEnabled: true, startup: { enabled: true, line: '早上好。' } } }],
        activeCharacterId: 'c1', userProfile: { name: '用户' }, apiConfig: {}, theme: {}, unreadMessages: {}, virtualTime: { hours: 12, minutes: 0 },
        updateTheme: vi.fn(), addToast: vi.fn(), openApp: vi.fn(), registerBackHandler: () => () => {},
        updateCharacter: async (id: string, change: any) => {
            mocks.os.characters = mocks.os.characters.map((c: any) => c.id === id ? { ...c, ...(typeof change === 'function' ? change(c) : change) } : c);
        },
    });
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await render();
    await click(byId('companion-touch-settings-button'));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('反馈包生成期间设置能关、不能重复发起；离开再回来仍显示在合成，台词和已合成的语音都已保存', async () => {
    mocks.pack.mockResolvedValue({ head: [line('head-1'), line('head-2'), line('head-3')] });
    const waiting: Array<() => void> = [];
    mocks.tts.mockImplementation(() => new Promise(resolve => waiting.push(() => resolve({ url: '', blob: new Blob(['a']) }))));
    await click(byId('companion-generate-touch-pack'));
    expect(byId('companion-generate-touch-pack')!.disabled).toBe(true);
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    await click(button('关闭触摸设置'));
    expect(byId('companion-touch-settings')).toBeNull();

    await leaveAndReturn(async () => { waiting[0](); await vi.waitFor(() => expect(waiting).toHaveLength(3)); });
    expect(document.body.textContent).toContain('正在合成本地语音 1/3');
    expect(settings().touchPresets[0].reactions.head.filter((item: any) => item.voiceAssetId)).toHaveLength(1);

    await later(() => click(button('停止')));
    await act(async () => { waiting[1](); waiting[2](); });
    expect(byId('companion-generate-touch-pack')!.disabled).toBe(false);
    expect(settings().touchPresets).toHaveLength(1);
    expect(mocks.pack).toHaveBeenCalledOnce();
    expect(document.querySelector('[role=alert]')).toBeNull();
});

it('反馈包请求失败写在原处；停止后不保存', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.pack.mockRejectedValueOnce(new Error('模型回复不完整：头 2/4。本次未保存，请重试'));
    await click(byId('companion-generate-touch-pack'));
    expect(document.querySelector('[role=alert]')!.textContent).toContain('模型回复不完整');
    let finish!: (value: unknown) => void;
    mocks.pack.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await click(button('重试'));
    await later(() => click(button('停止')));
    expect(mocks.pack.mock.calls[1][0].signal.aborted).toBe(true);
    await act(async () => finish({ head: [line('head-1')] }));
    expect(settings().touchPresets).toBeUndefined();
    log.mockRestore();
});

it('动作编排期间离开，回来打开设置时结果在草稿里', async () => {
    let finish!: (value: unknown) => void;
    mocks.direct.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    await click(document.querySelector('[data-testid="companion-touch-settings"] [aria-expanded]'));
    await click(byId('companion-generate-startup-performance'));
    expect(mocks.direct).toHaveBeenCalledOnce();
    await leaveAndReturn(async () => finish([{ at: 0, direction: line('x').performance }]));
    expect(byId('companion-generate-startup-performance')!.textContent).toContain('当前 1 拍');
});
