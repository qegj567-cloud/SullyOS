/// <reference types="vitest" />
/**
 * utils/iosStandalone.keyboard.test.ts — 键盘态布局的回归守卫。
 *
 * 背景：iOS 全屏 PWA 下 body 高度会比可视区多出一段底部安全区（给 home 条留位），
 * `.ios-keyboard-open` 一挂，外壳就铺到那段溢出区、聊天输入栏同时收掉自己的让位间隙。
 * 两个动作合起来净位移为 0，前提是「标记挂上」和「app 高度收到键盘上方」同时发生。
 * 只要有一边先动，输入条就整条沉出屏幕、home 条骑到输入框上。
 *
 * 这里钉住的不变式：键盘态只认 visualViewport 真的变矮，不认焦点事件。
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const SCREEN_H = 852; // 竖屏可视高度
const SAFE_BOTTOM = 34; // home 条安全区
const SAFE_TOP = 44;
const KEYBOARD_H = 336;

type Listener = () => void;
let vvListeners: Record<string, Listener[]>;
let visualViewport: { height: number; offsetTop: number; addEventListener: (t: string, fn: Listener) => void; removeEventListener: () => void };

const setupIOSStandalone = () => {
    vvListeners = { resize: [], scroll: [] };
    visualViewport = {
        height: SCREEN_H,
        offsetTop: 0,
        addEventListener: (type: string, fn: Listener) => { (vvListeners[type] ||= []).push(fn); },
        removeEventListener: () => {},
    };
    Object.defineProperty(window, 'visualViewport', { value: visualViewport, configurable: true, writable: true });
    Object.defineProperty(window, 'innerHeight', { value: SCREEN_H, configurable: true, writable: true });
    Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15',
        configurable: true,
    });
    window.matchMedia = ((query: string) => ({
        matches: query.includes('standalone'),
        media: query,
        onchange: null,
        addListener: () => {}, removeListener: () => {},
        addEventListener: () => {}, removeEventListener: () => {},
        dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    window.scrollTo = vi.fn() as typeof window.scrollTo;

    // jsdom 不认 env()，安全区探针会读到 0，那段 34px 溢出区就不存在、用例也就测不到错位。
    // 认出探针（fixed + hidden 的临时 div）后返回真机数值，其余元素照常走 jsdom。
    const realGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(((el: Element, pseudo?: string | null) => {
        const style = (el as HTMLElement).style;
        if (style?.position === 'fixed' && style?.visibility === 'hidden') {
            return { paddingTop: `${SAFE_TOP}px`, paddingBottom: `${SAFE_BOTTOM}px` } as CSSStyleDeclaration;
        }
        return realGetComputedStyle(el as Element, pseudo as string | undefined);
    }) as typeof window.getComputedStyle);
};

/** 重新加载模块再装载，绕开「只装一次」的单例标志，顺带清掉基线高度等模块级状态。 */
const install = async () => {
    vi.resetModules();
    const mod = await import('./iosStandalone');
    mod.installIOSStandaloneWorkaround();
    return mod;
};

const emitViewportResize = (height: number) => {
    visualViewport.height = height;
    vvListeners.resize.forEach(fn => fn());
};

const focusTextarea = () => {
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    return textarea;
};

const appHeight = () => document.documentElement.style.getPropertyValue('--app-height');
const visibleAppHeight = () => document.documentElement.style.getPropertyValue('--app-visible-height');
const inKeyboardMode = () => document.body.classList.contains('ios-keyboard-open');

describe('iOS 全屏 PWA 键盘态', () => {
    beforeEach(() => {
        document.body.className = '';
        document.body.innerHTML = '';
        document.documentElement.removeAttribute('style');
        document.documentElement.removeAttribute('data-ios-status-bar-contained');
        setupIOSStandalone();
        // Don't let a previous platform's second scroll frame run inside a later focus test.
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
        vi.spyOn(document, 'addEventListener');
        vi.spyOn(window, 'addEventListener');
    });

    afterEach(() => {
        // 每条用例都重新安装一次模块，不能让上一个平台的回调处理本次的事件。
        for (const args of vi.mocked(document.addEventListener).mock.calls) document.removeEventListener(...args);
        for (const args of vi.mocked(window.addEventListener).mock.calls) window.removeEventListener(...args);
        vi.restoreAllMocks();
    });

    it('takes the keyboard backing from the actual chat colors before resizing, without changing the saved wallpaper', async () => {
        const root = document.documentElement;
        document.body.style.backgroundImage = 'url("home.png")';
        document.body.innerHTML = '<div class="sully-chat-root" style="background-color:rgb(40, 42, 62)"><div class="sully-chat-inputbar" style="background-color:rgba(20, 22, 30, 0.8)"><textarea></textarea></div></div>';
        await install();
        document.querySelector('textarea')!.focus();
        expect(root.classList.contains('sully-ios')).toBe(true);
        expect(root.style.getPropertyValue('--ios-inputbar-color')).toBe('rgba(20, 22, 30, 0.8)');
        expect(root.style.getPropertyValue('--ios-chat-stage-color')).toBe('rgb(40, 42, 62)');
        expect(inKeyboardMode()).toBe(false);
        emitViewportResize(SCREEN_H - KEYBOARD_H);
        expect(visibleAppHeight()).toBe(`${SCREEN_H - KEYBOARD_H}px`);
        emitViewportResize(SCREEN_H);
        expect(document.body.style.backgroundImage).toContain('home.png');
        document.body.style.removeProperty('background-image');
    });

    it('键盘态允许输入框内部滑动与选区，同时继续拦截外层拖动', async () => {
        await install();
        const textarea = focusTextarea();
        emitViewportResize(SCREEN_H - KEYBOARD_H);
        const inside = new Event('touchmove', { bubbles: true, cancelable: true });
        textarea.dispatchEvent(inside);
        expect(inside.defaultPrevented).toBe(false);
        const outside = new Event('touchmove', { bubbles: true, cancelable: true });
        document.body.dispatchEvent(outside);
        expect(outside.defaultPrevented).toBe(true);
    });

    it('无键盘时 app 高度 = 可视高度 + 底部安全区（那段溢出区留给 home 条）', async () => {
        await install();
        expect(appHeight()).toBe(`${SCREEN_H + SAFE_BOTTOM}px`);
        expect(visibleAppHeight()).toBe(`${SCREEN_H}px`);
        expect(inKeyboardMode()).toBe(false);
    });

    it('contain 的零安全区不回退 44px，延迟缩小的视口重新建立高度基线', async () => {
        document.documentElement.setAttribute('data-ios-status-bar-contained', '');
        vi.mocked(window.getComputedStyle).mockReturnValue({ paddingTop: '0px', paddingBottom: '0px' } as CSSStyleDeclaration);
        await install();
        expect(document.documentElement.style.getPropertyValue('--standalone-safe-area-top')).toBe('0px');
        emitViewportResize(SCREEN_H - 62);
        expect(appHeight()).toBe(`${SCREEN_H - 62}px`);
        expect(visibleAppHeight()).toBe(`${SCREEN_H - 62}px`);
        expect(inKeyboardMode()).toBe(false);
        emitViewportResize(SCREEN_H - 62 - KEYBOARD_H);
        expect(inKeyboardMode()).toBe(true);
        expect(appHeight()).toBe(`${SCREEN_H - 62 - KEYBOARD_H}px`);
        emitViewportResize(SCREEN_H - 62);
        expect(inKeyboardMode()).toBe(false);
        expect(appHeight()).toBe(`${SCREEN_H - 62}px`);
    });

    it('contain 只触发 visualViewport resize 时也丢弃启动前读到的 cover 安全区', async () => {
        document.documentElement.setAttribute('data-ios-status-bar-contained', '');
        await install();
        vi.mocked(window.getComputedStyle).mockReturnValue({ paddingTop: '0px', paddingBottom: '0px' } as CSSStyleDeclaration);
        emitViewportResize(SCREEN_H);
        expect(document.documentElement.style.getPropertyValue('--standalone-safe-area-top')).toBe('0px');
        emitViewportResize(SCREEN_H - 62);
        expect(document.documentElement.style.getPropertyValue('--standalone-safe-area-top')).toBe('0px');
        expect(document.documentElement.style.getPropertyValue('--standalone-safe-area-bottom')).toBe('0px');
        expect(appHeight()).toBe(`${SCREEN_H - 62}px`);
    });

    // 回归守卫：输入框拿到焦点不等于键盘弹出来了。设备上键盘弹不出来时（外接键盘、输入法异常），
    // 旧实现照样挂标记，外壳铺到那 34px 溢出区、输入栏又收掉让位间隙，输入条整条沉出屏幕。
    it('焦点进来但可视区没变矮 → 不进键盘态，高度不动', async () => {
        await install();
        focusTextarea();

        expect(inKeyboardMode()).toBe(false);
        expect(appHeight()).toBe(`${SCREEN_H + SAFE_BOTTOM}px`);
    });

    it('可视区真的变矮 → 标记和高度一起进键盘态', async () => {
        await install();
        focusTextarea();
        emitViewportResize(SCREEN_H - KEYBOARD_H);

        expect(inKeyboardMode()).toBe(true);
        expect(appHeight()).toBe(`${SCREEN_H - KEYBOARD_H}px`);
        expect(visibleAppHeight()).toBe(`${SCREEN_H - KEYBOARD_H}px`);
    });

    // 回归守卫：聚焦中的输入框被 React 卸载时（退出聊天页），WebKit 不派发 focusout。
    // 旧实现只有 focusout 能摘标记，于是标记永久卡在 body 上，全局界面底部一直错位。
    it('输入框被直接移除、没有 focusout → 键盘收起后标记不残留', async () => {
        await install();
        const textarea = focusTextarea();
        emitViewportResize(SCREEN_H - KEYBOARD_H);
        expect(inKeyboardMode()).toBe(true);

        textarea.remove();
        emitViewportResize(SCREEN_H);

        expect(inKeyboardMode()).toBe(false);
        expect(appHeight()).toBe(`${SCREEN_H + SAFE_BOTTOM}px`);
    });

    it('键盘动画期可视高度报脏值 → 退化成无键盘态，不把布局撑崩', async () => {
        await install();
        focusTextarea();
        emitViewportResize(80);

        expect(inKeyboardMode()).toBe(false);
        expect(appHeight()).toBe(`${SCREEN_H + SAFE_BOTTOM}px`);
        expect(visibleAppHeight()).toBe(`${SCREEN_H}px`);
        // 弹窗按这个变量限高，脏值写进去会把弹窗压成一行。
        expect(document.documentElement.style.getPropertyValue('--visual-viewport-height')).toBe(`${SCREEN_H}px`);
    });

    it('安卓零安全区可复用，键盘缩放期间只挂一个探针，系统栏和旋转仍重新测量', async () => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Android', configurable: true });
        const { readSafeAreaInsets } = await install();
        const computed = vi.mocked(window.getComputedStyle);
        computed.mockReturnValue({ paddingTop: '0px', paddingBottom: '0px' } as CSSStyleDeclaration);
        const mutations = new MutationObserver(() => {});
        mutations.observe(document.body, { childList: true });
        try {
            expect(readSafeAreaInsets()).toEqual({ top: 0, bottom: 0 });
            const probe = document.body.lastElementChild as HTMLElement;
            expect(probe.getAttribute('aria-hidden')).toBe('true');
            expect(probe.style.position).toBe('fixed');
            expect(probe.style.pointerEvents).toBe('none');
            expect(probe.style.visibility).toBe('hidden');
            expect(probe.style.width).toBe('0px');
            expect(probe.style.height).toBe('0px');
            expect(mutations.takeRecords()).toHaveLength(1);
            computed.mockClear();
            expect(readSafeAreaInsets()).toEqual({ top: 0, bottom: 0 });
            expect(computed).not.toHaveBeenCalled();
            for (const height of [760, 620, 516, 620, 760, SCREEN_H]) {
                window.innerHeight = height;
                emitViewportResize(height);
                window.dispatchEvent(new Event('resize'));
                expect(readSafeAreaInsets()).toEqual({ top: 0, bottom: 0 });
            }
            computed.mockReturnValue({ paddingTop: '24px', paddingBottom: '14px' } as CSSStyleDeclaration);
            window.dispatchEvent(new Event('resize'));
            expect(readSafeAreaInsets()).toEqual({ top: 24, bottom: 14 });
            computed.mockReturnValue({ paddingTop: '0px', paddingBottom: '16px' } as CSSStyleDeclaration);
            window.dispatchEvent(new Event('orientationchange'));
            expect(readSafeAreaInsets()).toEqual({ top: 0, bottom: 16 });
            expect(document.body.lastElementChild).toBe(probe);
            expect(mutations.takeRecords()).toHaveLength(0);
        } finally {
            mutations.disconnect();
        }
    });

    it('安卓安装包同步缩放时沿用动态高度，窗口和可视区不一致时立即回到像素避让', async () => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Android', configurable: true });
        vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } }));
        vi.stubGlobal('CSS', { supports: () => true });
        try {
            await install();
            expect(appHeight()).toBe('100dvh');
            const write = vi.spyOn(document.documentElement.style, 'setProperty');
            for (let height = SCREEN_H; height >= SCREEN_H - KEYBOARD_H; height -= 8) {
                window.innerHeight = height;
                emitViewportResize(height);
                window.dispatchEvent(new Event('resize'));
            }
            expect(write).not.toHaveBeenCalled();
            expect(visibleAppHeight()).toBe('100dvh');
            expect(document.documentElement.style.getPropertyValue('--visual-viewport-height')).toBe('100dvh');
            window.innerHeight = SCREEN_H;
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            expect(inKeyboardMode()).toBe(true);
            expect(appHeight()).toBe((SCREEN_H - KEYBOARD_H) + 'px');
            visualViewport.offsetTop = 15;
            emitViewportResize(SCREEN_H);
            expect(appHeight()).toBe((SCREEN_H + 15) + 'px');
            visualViewport.offsetTop = 0;
            emitViewportResize(SCREEN_H);
            expect(inKeyboardMode()).toBe(false);
            expect(appHeight()).toBe('100dvh');
        } finally {
            vi.doUnmock('@capacitor/core');
            vi.unstubAllGlobals();
        }
    });

    it('安卓聊天框随外壳避让，聚焦时不再滚动整页，只在键盘遮挡视口时拦截外层滑动', async () => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Android', configurable: true });
        document.body.innerHTML = '<div class="sully-chat-inputbar"><textarea class="sully-chat-textarea"></textarea></div>';
        const frame = vi.spyOn(window, 'requestAnimationFrame');
        const remove = vi.spyOn(document, 'removeEventListener');
        await install();
        expect(vi.mocked(document.addEventListener).mock.calls.some(([type]) => type === 'touchmove')).toBe(false);
        document.querySelector('textarea')!.focus();
        expect(frame).not.toHaveBeenCalled();
        emitViewportResize(SCREEN_H - KEYBOARD_H);
        expect(appHeight()).toBe((SCREEN_H - KEYBOARD_H) + 'px');
        const listener = vi.mocked(document.addEventListener).mock.calls.find(([type]) => type === 'touchmove');
        expect(listener).toBeDefined();
        emitViewportResize(SCREEN_H);
        expect(remove).toHaveBeenCalledWith('touchmove', listener![1]);
        focusTextarea();
        expect(frame).toHaveBeenCalledOnce();
    });

    it('Android Edge 忽略按钮失焦和瞬时错误高度，聊天和装扮页同步恢复', async () => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Android EdgA', configurable: true });
        vi.useFakeTimers();
        try {
            // 先在视口未稳定时冷启动，不能把悬浮的浏览器偏移算进高度。
            visualViewport.height = 80;
            visualViewport.offsetTop = 200;
            await install();
            const check = (height: number, keyboard: boolean) => {
                expect(appHeight()).toBe(height + 'px');
                expect(visibleAppHeight()).toBe(height + 'px');
                expect(document.documentElement.style.getPropertyValue('--visual-viewport-height')).toBe(height + 'px');
                expect(inKeyboardMode()).toBe(keyboard);
            };
            check(SCREEN_H, false);
            visualViewport.offsetTop = 0;
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            check(SCREEN_H - KEYBOARD_H, true);
            emitViewportResize(80);
            check(SCREEN_H - KEYBOARD_H, true);
            // 浏览器最后一帧没有派发 resize，延时复测仍可恢复。
            visualViewport.height = SCREEN_H;
            vi.advanceTimersByTime(200);
            check(SCREEN_H, false);
            emitViewportResize(100);
            vi.advanceTimersByTime(200);
            check(SCREEN_H, false);

            // 新的有效 resize 优先。回到前台时即使漏发 resize 也要校正。
            emitViewportResize(0);
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            visualViewport.height = SCREEN_H;
            vi.advanceTimersByTime(200);
            check(SCREEN_H - KEYBOARD_H, true);
            window.dispatchEvent(new Event('pageshow'));
            check(SCREEN_H, false);
            // 代记确认按钮卸载不代表键盘变化，不应额外推迟一次裁切。
            const button = document.createElement('button');
            document.body.append(button);
            visualViewport.height = 450;
            button.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
            vi.advanceTimersByTime(200);
            check(SCREEN_H, false);
            const input = document.createElement('textarea');
            document.body.append(input);
            input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
            vi.advanceTimersByTime(200);
            check(450, true);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each(['Android Chrome', 'iPhone Safari'])('浏览器平移不抵消键盘高度：%s', async userAgent => {
        Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });
        const originalMatchMedia = window.matchMedia;
        window.matchMedia = query => ({ ...originalMatchMedia(query), matches: false });
        await install();
        visualViewport.offsetTop = KEYBOARD_H;
        emitViewportResize(SCREEN_H - KEYBOARD_H);
        expect(inKeyboardMode()).toBe(true);
        expect(appHeight()).toBe(`${SCREEN_H - KEYBOARD_H}px`);
        visualViewport.offsetTop = 0;
        emitViewportResize(SCREEN_H);
        expect(inKeyboardMode()).toBe(false);
        expect(appHeight()).toBe(`${SCREEN_H}px`);
    });
});
