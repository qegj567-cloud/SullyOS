// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import DateSettings from '../components/date/DateSettings';
import DateSession from '../components/date/DateSession';

const updateCharacter = vi.hoisted(() => vi.fn());
vi.mock('../context/OSContext', () => ({ useOS: () => ({ updateCharacter, addToast: vi.fn(), userProfile: { name: '用户' }, apiConfig: {}, registerBackHandler: () => () => {} }) }));
vi.mock('../components/date/MeetingAppearanceControl', () => ({ default: () => React.createElement('div', null, '当前美化') }));
vi.mock('../components/date/ObserveSettings', () => ({ default: () => null }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

it('opens settings from an active date without measuring the entrance animation as zero height', async () => {
    vi.stubGlobal('visualViewport', Object.assign(new EventTarget(), {scale: 1, offsetTop: 0, height: 800}));
    // Model the browser geometry at the first frame of slideUp (translateY(100%)).
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return {top: this.closest('.animate-slide-up') ? 800 : 0, bottom: 800, height: 800} as DOMRect;
    });
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    const char = {id: 'test', name: '角色', avatar: ''};
    try {
        await act(async () => root.render(React.createElement(DateSession, {char, userProfile: {name: '用户'}, messages: [], peekStatus: '',
            onSendMessage: async () => '', onReroll: async () => '', onExit: vi.fn(), onEditMessage: vi.fn(), onDeleteMessage: vi.fn(), onDeleteMessages: async () => {}, onSettings: vi.fn()} as any)));
        await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="打开见面菜单"]')!.click());
        await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.includes('布置场景'))!.click());
        const scroll = host.querySelector('[data-testid="date-settings-scroll"]')!;
        expect((scroll.parentElement as HTMLElement).style.maxHeight).toBe('800px');
        expect(scroll.textContent).toContain('当前美化');
        expect(host.querySelector('button[aria-label="返回"]')?.closest('header')?.style.paddingTop).toBe('var(--chrome-top)');
        expect(host.querySelector('button[aria-label="保存当前布置"]')).toBeNull();
        await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="只显示头像"]')!.click());
        expect(updateCharacter).toHaveBeenCalledWith('test', { dateAvatarOnly: true });
        const scene = host.querySelector('[aria-label="陪伴场景描述"]')!;
        expect(scene.closest('details')!.open).toBe(true);
        for (const label of ['陪伴互动基调', '本次写作风格', '叙事人称']) {
            expect(host.querySelector(`[aria-label="${label}"]`)!.closest('details')).toBe(scene.closest('details'));
        }
        await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="返回"]')!.click());
        expect(host.querySelector('[data-testid="date-settings-scroll"]')).toBeNull();
    } finally { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); }
});

it('陪伴只显示头像跨背景、立绘和恢复存档生效，缩放位移与切回套装即时更新', async () => {
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    const char = { id: 'portrait', name: '角色', avatar: '/avatar.png', dateBackground: '/bg.png',
        sprites: { normal: '/normal.png' }, spriteConfig: { scale: 1.2, x: 20, y: -10 },
        dateSkinSets: [{ id: 'empty', name: '留空', sprites: {} }] };
    const render = async (patch: object) => act(async () => root.render(React.createElement(DateSession, {
        char: { ...char, ...patch }, userProfile: {}, messages: [], initialState: { currentSpriteKey: 'normal' },
        onSendMessage: vi.fn(), onReroll: vi.fn(), onExit: vi.fn(), onSettings: vi.fn(),
    } as any)));
    try {
        await render({ dateAvatarOnly: true });
        const avatar = host.querySelector<HTMLImageElement>('img[src="/avatar.png"]');
        expect(avatar?.style.transform).toBe('translate(20%, -10%) scale(1.2)');
        expect(host.querySelector('img[src="/normal.png"]')).toBeNull();
        await render({ dateAvatarOnly: false });
        expect(host.querySelector('img[src="/normal.png"]')).toBeTruthy();
        await render({ activeSkinSetId: 'empty' });
        expect(host.querySelector('img[src="/normal.png"], img[src="/avatar.png"]')).toBeNull();
        await render({ activeSkinSetId: 'empty', dateBackground: '' });
        expect(host.querySelector('img[src="/avatar.png"]')).toBeTruthy();
        await render({});
        expect(host.querySelector('img[src="/normal.png"]')).toBeTruthy();
    } finally { act(() => root.unmount()); host.remove(); }
});

it('scrolls the preview with the editor, collapses it, and keeps focused input above a reduced viewport', async () => {
    const viewport = Object.assign(new EventTarget(), { scale: 1, offsetTop: 0, height: 380 });
    vi.stubGlobal('visualViewport', viewport);
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => root.render(React.createElement(DateSettings, { char: { id: 'test', name: '角色' } as any, onBack: vi.fn() })));
        const scroll = host.querySelector('[data-testid="date-settings-scroll"]') as HTMLElement;
        const toggle = [...host.querySelectorAll('button')].find(el => el.textContent === '收起场景预览')!;
        expect(scroll.contains(toggle)).toBe(true);
        expect([...scroll.querySelectorAll('div')].some(el => el.textContent === '预览')).toBe(true);
        await act(async () => toggle.click());
        expect([...scroll.querySelectorAll('div')].some(el => el.textContent === '预览')).toBe(false);
        expect(toggle.textContent).toBe('展开场景预览');
        const textarea = host.querySelector('textarea[aria-label="自定义补充"]') as HTMLTextAreaElement;
        vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue({ top: 64, bottom: 380, height: 316 } as DOMRect);
        vi.spyOn(textarea, 'getBoundingClientRect').mockReturnValue({ top: 500, bottom: 580, height: 80 } as DOMRect);
        await act(async () => {
            textarea.focus(); viewport.dispatchEvent(new Event('resize'));
            await new Promise(resolve => requestAnimationFrame(resolve));
        });
        expect((host.firstElementChild as HTMLElement).style.maxHeight).toBe('380px');
        expect(scroll.scrollTop).toBe(208);
    } finally { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); }
});

it('展开和收起场景信息只切换观测内容，点击正文仍可输入', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        const char = { id: 'observe', name: '角色', dateAppearance: { preset: 'paper' }, dateObserve: { enabled: true } };
        await act(async () => root.render(React.createElement(DateSession, { char, userProfile: {name: '用户'}, messages: [],
            peekStatus: '⟦OBSERVE⟧\n地点｜窗边\n状态｜安静\n⟦/OBSERVE⟧\n窗外下着雨。',
            onSendMessage: async () => '', onReroll: async () => '', onExit: vi.fn(), onSettings: vi.fn(),
        } as any)));
        const summary = host.querySelector('summary')!;
        expect(summary.textContent).toBe('场景信息');
        for (const open of [true, false]) {
            await act(async () => summary.click());
            expect(summary.closest('details')!.open).toBe(open);
            expect(host.querySelector('textarea')).toBeNull();
        }
        await act(async () => host.querySelector<HTMLElement>('.meeting-prose')!.click());
        expect(document.activeElement).toBe(host.querySelector('textarea'));
        expect(host.querySelector('textarea')).toBeTruthy();
    } finally { act(() => root.unmount()); host.remove(); }
});
