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

import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';

const SCREEN_H = 852; // 竖屏可视高度
const SAFE_BOTTOM = 34; // home 条安全区
const SAFE_TOP = 44;
const KEYBOARD_H = 336;
const SCREEN_W = 393;
// 横屏弹出键盘后只剩一百出头：iOS 26 模拟器里 402px 高的窗口剩 130px，矮一些的机型更少。
const LANDSCAPE_KEYBOARD_VISIBLE_H = 120;

type Listener = () => void;
let vvListeners: Record<string, Listener[]>;
let safeInsets: { paddingTop: string; paddingBottom: string; paddingLeft?: string; paddingRight?: string };
let visualViewport: { height: number; offsetTop: number; addEventListener: (t: string, fn: Listener) => void; removeEventListener: () => void };

const setupIOSStandalone = () => {
    safeInsets = { paddingTop: `${SAFE_TOP}px`, paddingBottom: `${SAFE_BOTTOM}px` };
    vvListeners = { resize: [], scroll: [] };
    visualViewport = {
        height: SCREEN_H,
        offsetTop: 0,
        addEventListener: (type: string, fn: Listener) => { (vvListeners[type] ||= []).push(fn); },
        removeEventListener: () => {},
    };
    Object.defineProperty(window, 'visualViewport', { value: visualViewport, configurable: true, writable: true });
    Object.defineProperty(window, 'innerHeight', { value: SCREEN_H, configurable: true, writable: true });
    Object.defineProperty(window, 'innerWidth', { value: SCREEN_W, configurable: true, writable: true });
    // iOS 的 screen 不随旋转交换宽高
    Object.defineProperty(window, 'screen', { value: { width: SCREEN_W, height: SCREEN_H }, configurable: true });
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
            return safeInsets as CSSStyleDeclaration;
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

/** iOS 转屏：宽高、可视区和安全区在同一次 resize 里一起换好，orientationchange 晚约 0.3 秒。 */
const rotate = (landscape: boolean) => {
    window.innerWidth = landscape ? SCREEN_H : SCREEN_W;
    window.innerHeight = landscape ? SCREEN_W : SCREEN_H;
    visualViewport.height = window.innerHeight;
    safeInsets = landscape
        ? { paddingTop: '0px', paddingBottom: '20px', paddingLeft: '59px', paddingRight: '59px' }
        : { paddingTop: `${SAFE_TOP}px`, paddingBottom: `${SAFE_BOTTOM}px` };
    window.dispatchEvent(new Event('resize'));
    vvListeners.resize.forEach(fn => fn());
    window.dispatchEvent(new Event('orientationchange'));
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

// 装载后最晚 3 秒还会重探一次安全区；测试环境先拆掉的话，那一次会在没有 document 时抛错、让整轮以失败退出
afterAll(() => new Promise(resolve => setTimeout(resolve, 3100)));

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

    it('键盘态按实际能不能滚放行，不要求带可滚区的类名', async () => {
        await install();
        const sheet = document.createElement('div');
        sheet.style.overflowY = 'auto';
        Object.defineProperty(sheet, 'scrollHeight', { value: 300 });
        Object.defineProperty(sheet, 'clientHeight', { value: 100 });
        document.body.appendChild(sheet).appendChild(document.createElement('p'));
        const blocked = () => {
            const move = new Event('touchmove', { bubbles: true, cancelable: true });
            sheet.firstElementChild!.dispatchEvent(move);
            return move.defaultPrevented;
        };
        emitViewportResize(SCREEN_H - KEYBOARD_H);
        expect(inKeyboardMode()).toBe(true);
        expect(blocked()).toBe(false);
        sheet.style.overflowY = 'hidden';
        expect(blocked()).toBe(true);
        sheet.remove();
    });

    // Safari 标签页弹键盘时会把整页往上推，小幅度的推动 scrollTo 拉不回来
    it('整页没拉回顶部时，页面按实际偏移往下让，收起键盘后归零', async () => {
        const pageTop = () => document.documentElement.style.getPropertyValue('--visible-page-top');
        await install();
        focusTextarea().focus();
        Object.assign(visualViewport, { offsetTop: 22, pageTop: 22 });
        emitViewportResize(SCREEN_H - KEYBOARD_H);
        expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
        expect(pageTop()).toBe('22px');
        // 位置被写回时只有 window 上的 scroll，跟随即可，不再拉一次
        vi.mocked(window.scrollTo).mockClear();
        Object.assign(visualViewport, { pageTop: 40 });
        window.dispatchEvent(new Event('scroll'));
        expect(pageTop()).toBe('40px');
        expect(window.scrollTo).not.toHaveBeenCalled();
        Object.assign(visualViewport, { offsetTop: 0, pageTop: 0 });
        emitViewportResize(SCREEN_H);
        expect(pageTop()).toBe('0px');
    });

    it('双指放大时可视区变小，不当成页面变矮；恢复后照常计算', async () => {
        await install();
        const before = appHeight();
        Object.assign(visualViewport, { scale: 2 });
        emitViewportResize(SCREEN_H / 2);
        expect(appHeight()).toBe(before);
        expect(document.documentElement.style.getPropertyValue('--visual-viewport-height')).toBe(`${SCREEN_H}px`);
        Object.assign(visualViewport, { scale: 1 });
        focusTextarea().focus();
        emitViewportResize(SCREEN_H - KEYBOARD_H);
        expect(appHeight()).toBe(`${SCREEN_H - KEYBOARD_H}px`);
    });

    it('可见范围变矮后，把正在输入的框滚回可见范围', async () => {
        await install();
        const textarea = focusTextarea();
        textarea.focus();
        textarea.scrollIntoView = vi.fn();
        const frames: FrameRequestCallback[] = [];
        vi.mocked(window.requestAnimationFrame).mockImplementation(callback => frames.push(callback));
        emitViewportResize(SCREEN_H - KEYBOARD_H);
        expect(textarea.scrollIntoView).not.toHaveBeenCalled(); // 等新高度排好版
        frames.forEach(callback => callback(0));
        expect(textarea.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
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

    describe('旋转', () => {
        const safeTop = () => document.documentElement.style.getPropertyValue('--standalone-safe-area-top');

        it('竖屏转横屏不算弹出键盘，顶部也不多留状态栏的 44px', async () => {
            await install();
            expect(safeTop()).toBe(`${SAFE_TOP}px`);
            rotate(true);
            expect(inKeyboardMode()).toBe(false);
            expect(appHeight()).toBe(`${SCREEN_W + 20}px`);
            expect(visibleAppHeight()).toBe(`${SCREEN_W}px`);
            expect(safeTop()).toBe('0px');
        });

        it('左右安全区和方向标记随转屏更新，竖屏弹出键盘不算横屏', async () => {
            const root = document.documentElement;
            const sides = () => ['left', 'right'].map(side => root.style.getPropertyValue(`--standalone-safe-area-${side}`));
            await install();
            expect(sides()).toEqual(['0px', '0px']);
            expect(root.dataset.sullyOrientation).toBe('portrait');
            expect(root.dataset.sullyShort).toBeUndefined();
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            window.innerHeight = 340;
            window.dispatchEvent(new Event('resize'));
            expect(root.dataset.sullyOrientation).toBe('portrait');
            expect(root.dataset.sullyShort).toBeUndefined();
            rotate(true);
            expect(sides()).toEqual(['59px', '59px']);
            expect(root.dataset.sullyOrientation).toBe('landscape');
            expect(root.dataset.sullyShort).toBe('');
            expect(root.dataset.sullySideNotch).toBe('');
            rotate(false);
            expect(sides()).toEqual(['0px', '0px']);
            expect(root.dataset.sullyShort).toBeUndefined();
            expect(root.dataset.sullySideNotch).toBeUndefined();
        });

        it('普通浏览器标签页也按实际读到的左右安全区打标记，没有刘海就不打', async () => {
            const root = document.documentElement;
            const originalMatchMedia = window.matchMedia;
            window.matchMedia = query => ({ ...originalMatchMedia(query), matches: false });
            await install();
            rotate(true);
            expect(root.dataset.sullySideNotch).toBe('');
            safeInsets = { paddingTop: '0px', paddingBottom: '0px' };
            window.dispatchEvent(new Event('resize'));
            expect(root.dataset.sullyOrientation).toBe('landscape');
            expect(root.dataset.sullySideNotch).toBeUndefined();
        });

        it('横放的平板弹出键盘不算矮屏', async () => {
            Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', configurable: true });
            Object.defineProperty(window, 'screen', { value: { width: 820, height: 1180 }, configurable: true });
            window.innerWidth = 1180;
            window.innerHeight = visualViewport.height = 820;
            await install();
            emitViewportResize(420);
            expect(inKeyboardMode()).toBe(true);
            expect(document.documentElement.dataset.sullyOrientation).toBe('landscape');
            expect(document.documentElement.dataset.sullyShort).toBeUndefined();
        });

        it('横屏弹出键盘照常避让，收起后复原', async () => {
            await install();
            rotate(true);
            focusTextarea();
            emitViewportResize(LANDSCAPE_KEYBOARD_VISIBLE_H);
            expect(inKeyboardMode()).toBe(true);
            expect(appHeight()).toBe(`${LANDSCAPE_KEYBOARD_VISIBLE_H}px`);
            expect(visibleAppHeight()).toBe(`${LANDSCAPE_KEYBOARD_VISIBLE_H}px`);
            expect(document.documentElement.style.getPropertyValue('--visual-viewport-height')).toBe(`${LANDSCAPE_KEYBOARD_VISIBLE_H}px`);
            emitViewportResize(80); // 键盘动画期的脏值
            expect(inKeyboardMode()).toBe(false);
            expect(visibleAppHeight()).toBe(`${SCREEN_W}px`);
            emitViewportResize(SCREEN_W);
            expect(inKeyboardMode()).toBe(false);
            expect(visibleAppHeight()).toBe(`${SCREEN_W}px`);
        });

        // 375px 高的机型弹出系统键盘剩 93px，第三方输入法更高，剩下的会低于 90。正在输入就按真的算。
        it('横屏正在输入时，键盘上方只剩几十像素也照常避让，收起后复原', async () => {
            await install();
            rotate(true);
            const textarea = focusTextarea();
            textarea.focus();
            for (const height of [88, 70]) {
                emitViewportResize(height);
                expect(inKeyboardMode()).toBe(true);
                expect(appHeight()).toBe(`${height}px`);
                expect(document.documentElement.style.getPropertyValue('--visual-viewport-height')).toBe(`${height}px`);
            }
            emitViewportResize(20); // 再小就不可能是真的
            expect(inKeyboardMode()).toBe(false);
            textarea.blur();
            emitViewportResize(SCREEN_W);
            expect(inKeyboardMode()).toBe(false);
            expect(visibleAppHeight()).toBe(`${SCREEN_W}px`);
        });

        it('竖屏正在输入时，几十像素仍当成动画途中的错误读数', async () => {
            await install();
            focusTextarea().focus();
            emitViewportResize(80);
            expect(inKeyboardMode()).toBe(false);
            expect(visibleAppHeight()).toBe(`${SCREEN_H}px`);
        });

        it('焦点还在输入框里、键盘没弹出来时转屏，不算弹出键盘', async () => {
            await install();
            focusTextarea().focus();
            rotate(true);
            expect(inKeyboardMode()).toBe(false);
            expect(visibleAppHeight()).toBe(`${SCREEN_W}px`);
            rotate(false);
            expect(inKeyboardMode()).toBe(false);
            expect(visibleAppHeight()).toBe(`${SCREEN_H}px`);
        });

        it('横屏打开再转竖屏，高度和顶部安全区按竖屏重新量，竖屏键盘照常避让', async () => {
            window.innerWidth = SCREEN_H;
            window.innerHeight = visualViewport.height = SCREEN_W;
            safeInsets = { paddingTop: '0px', paddingBottom: '20px' };
            await install();
            expect(safeTop()).toBe('0px');
            rotate(false);
            expect(inKeyboardMode()).toBe(false);
            expect(appHeight()).toBe(`${SCREEN_H + SAFE_BOTTOM}px`);
            expect(safeTop()).toBe(`${SAFE_TOP}px`);
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            expect(inKeyboardMode()).toBe(true);
            expect(appHeight()).toBe(`${SCREEN_H - KEYBOARD_H}px`);
        });

        it('开着键盘来回转屏，每个方向都按自己的高度判断键盘', async () => {
            await install();
            focusTextarea();
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            rotate(true);
            expect(inKeyboardMode()).toBe(false);
            emitViewportResize(LANDSCAPE_KEYBOARD_VISIBLE_H);
            expect(inKeyboardMode()).toBe(true);
            // 转回竖屏后第一次量到的就是键盘上方的高度，仍要认得出键盘开着
            window.innerWidth = SCREEN_W;
            window.innerHeight = SCREEN_H;
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            expect(inKeyboardMode()).toBe(true);
            emitViewportResize(SCREEN_H);
            expect(inKeyboardMode()).toBe(false);
            expect(visibleAppHeight()).toBe(`${SCREEN_H}px`);
        });

        it('开着键盘第一次转横屏，窗口高度完整时仍认得出键盘', async () => {
            await install();
            focusTextarea();
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            window.innerWidth = SCREEN_H;
            window.innerHeight = SCREEN_W;
            emitViewportResize(LANDSCAPE_KEYBOARD_VISIBLE_H);
            expect(inKeyboardMode()).toBe(true);
            expect(appHeight()).toBe(`${LANDSCAPE_KEYBOARD_VISIBLE_H}px`);
        });

        it('开着键盘第一次转横屏，窗口高度跟着缩短时也认得出键盘，收起后高度正确', async () => {
            await install();
            focusTextarea().focus();
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            visualViewport.height = LANDSCAPE_KEYBOARD_VISIBLE_H;
            Object.defineProperty(window, 'innerWidth', { value: SCREEN_H, configurable: true, writable: true });
            Object.defineProperty(window, 'innerHeight', { value: LANDSCAPE_KEYBOARD_VISIBLE_H, configurable: true, writable: true });
            safeInsets = { paddingTop: '0px', paddingBottom: '21px' };
            window.dispatchEvent(new Event('resize'));
            expect(inKeyboardMode()).toBe(true);
            expect(appHeight()).toBe(`${LANDSCAPE_KEYBOARD_VISIBLE_H}px`);
            Object.defineProperty(window, 'innerHeight', { value: SCREEN_W, configurable: true, writable: true });
            emitViewportResize(SCREEN_W);
            expect(inKeyboardMode()).toBe(false);
            expect(appHeight()).toBe(`${SCREEN_W + 21}px`);
        });

        it('按整屏高度估的基线，不再输入后换成实测高度', async () => {
            await install();
            const textarea = focusTextarea();
            textarea.focus();
            const height = SCREEN_W - 40; // 窗口比整屏矮一截
            Object.defineProperty(window, 'innerWidth', { value: SCREEN_H, configurable: true, writable: true });
            Object.defineProperty(window, 'innerHeight', { value: LANDSCAPE_KEYBOARD_VISIBLE_H, configurable: true, writable: true });
            safeInsets = { paddingTop: '0px', paddingBottom: '21px' };
            emitViewportResize(LANDSCAPE_KEYBOARD_VISIBLE_H);
            expect(inKeyboardMode()).toBe(true);
            textarea.blur();
            window.innerHeight = height;
            emitViewportResize(height);
            expect(inKeyboardMode()).toBe(false);
            expect(visibleAppHeight()).toBe(`${height}px`);
        });

        it('转屏时宽度先变、高度后变，横屏不会一直停在键盘态', async () => {
            await install();
            Object.defineProperty(window, 'innerWidth', { value: SCREEN_H, configurable: true, writable: true });
            window.dispatchEvent(new Event('resize'));
            rotate(true);
            expect(inKeyboardMode()).toBe(false);
            expect(document.documentElement.dataset.sullyOrientation).toBe('landscape');
            // 转回竖屏时同样的中间态也不留下错误高度
            Object.defineProperty(window, 'innerWidth', { value: SCREEN_W, configurable: true, writable: true });
            window.dispatchEvent(new Event('resize'));
            rotate(false);
            expect(inKeyboardMode()).toBe(false);
            expect(appHeight()).toBe(`${SCREEN_H + SAFE_BOTTOM}px`);
        });

        it('iPad 横屏仍有状态栏：顶部读到 0 时照样兜 44px 并继续重读', async () => {
            Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', configurable: true });
            Object.defineProperty(window, 'screen', { value: { width: 820, height: 1180 }, configurable: true });
            window.innerWidth = 1180;
            window.innerHeight = visualViewport.height = 820;
            safeInsets = { paddingTop: '0px', paddingBottom: '20px' };
            await install();
            expect(safeTop()).toBe('44px');
            safeInsets = { paddingTop: '24px', paddingBottom: '20px' };
            emitViewportResize(820);
            expect(safeTop()).toBe('24px');
        });

        it('安卓横屏仍把 150px 以下当成键盘动画期的错误读数', async () => {
            Object.defineProperty(navigator, 'userAgent', { value: 'Android', configurable: true });
            await install();
            rotate(true);
            emitViewportResize(LANDSCAPE_KEYBOARD_VISIBLE_H);
            window.dispatchEvent(new Event('resize'));
            expect(inKeyboardMode()).toBe(false);
            expect(appHeight()).toBe(`${SCREEN_W}px`);
        });

        it('冷启动时安全区还没就绪：竖屏顶部退回 44px，横屏不退回', async () => {
            safeInsets = { paddingTop: '0px', paddingBottom: '0px' };
            await install();
            expect(safeTop()).toBe('44px');
            window.innerWidth = SCREEN_H;
            window.innerHeight = SCREEN_W;
            emitViewportResize(SCREEN_W);
            expect(safeTop()).toBe('0px');
        });

        it('横屏的判断不受键盘影响', async () => {
            const { isLandscapeViewport } = await install();
            window.innerHeight = 340; // 小屏机竖屏弹出键盘，剩下的窗口宽大于高
            expect(isLandscapeViewport()).toBe(false);
            window.innerWidth = SCREEN_H;
            expect(isLandscapeViewport()).toBe(true);
            // 电脑上没有软键盘，窗口缩放直接按宽高算
            Object.defineProperty(navigator, 'userAgent', { value: 'Macintosh', configurable: true });
            Object.defineProperty(window, 'screen', { value: { width: 1920, height: 1080 }, configurable: true });
            window.innerWidth = 900;
            window.innerHeight = 600;
            expect(isLandscapeViewport()).toBe(true);
        });
    });

    it('安卓零安全区可复用，键盘缩放期间只挂一个探针，系统栏和旋转仍重新测量', async () => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Android', configurable: true });
        const { readSafeAreaInsets } = await install();
        const computed = vi.mocked(window.getComputedStyle);
        computed.mockReturnValue({ paddingTop: '0px', paddingBottom: '0px' } as CSSStyleDeclaration);
        const mutations = new MutationObserver(() => {});
        mutations.observe(document.body, { childList: true });
        try {
            expect(readSafeAreaInsets()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
            const probe = document.body.lastElementChild as HTMLElement;
            expect(probe.getAttribute('aria-hidden')).toBe('true');
            expect(probe.style.position).toBe('fixed');
            expect(probe.style.pointerEvents).toBe('none');
            expect(probe.style.visibility).toBe('hidden');
            expect(probe.style.width).toBe('0px');
            expect(probe.style.height).toBe('0px');
            expect(mutations.takeRecords()).toHaveLength(1);
            computed.mockClear();
            expect(readSafeAreaInsets()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
            expect(computed).not.toHaveBeenCalled();
            for (const height of [760, 620, 516, 620, 760, SCREEN_H]) {
                window.innerHeight = height;
                emitViewportResize(height);
                window.dispatchEvent(new Event('resize'));
                expect(readSafeAreaInsets()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
            }
            computed.mockReturnValue({ paddingTop: '24px', paddingBottom: '14px' } as CSSStyleDeclaration);
            window.dispatchEvent(new Event('resize'));
            expect(readSafeAreaInsets()).toEqual({ top: 24, right: 0, bottom: 14, left: 0 });
            computed.mockReturnValue({ paddingTop: '0px', paddingBottom: '16px', paddingLeft: '48px', paddingRight: '48px' } as CSSStyleDeclaration);
            window.dispatchEvent(new Event('orientationchange'));
            expect(readSafeAreaInsets()).toEqual({ top: 0, right: 48, bottom: 16, left: 48 });
            expect(document.body.lastElementChild).toBe(probe);
            expect(mutations.takeRecords()).toHaveLength(0);
        } finally {
            mutations.disconnect();
        }
    });

    it('安卓安装包同步缩放时沿用动态高度，窗口和可视区不一致时立即回到像素避让', async () => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Android', configurable: true });
        vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => false }, registerPlugin: () => ({}) }));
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

    it('安卓安装包的高度一直写着 100dvh，弹出键盘后照样把正在输入的框滚回来', async () => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Android', configurable: true });
        vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => false }, registerPlugin: () => ({}) }));
        vi.stubGlobal('CSS', { supports: () => true });
        try {
            await install();
            const textarea = focusTextarea();
            textarea.focus();
            textarea.scrollIntoView = vi.fn();
            vi.mocked(window.requestAnimationFrame).mockImplementation(callback => { callback(0); return 1; });
            window.innerHeight = SCREEN_H - KEYBOARD_H;
            emitViewportResize(SCREEN_H - KEYBOARD_H);
            expect(inKeyboardMode()).toBe(true);
            expect(appHeight()).toBe('100dvh');
            expect(textarea.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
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

    describe('安卓窗口跟着键盘一起变矮', () => {
        /** 安装包、以及支持 interactive-widget=resizes-content 的浏览器：窗口和可视区同时变，两者相减是 0。 */
        const resizeWindow = (height: number, width = window.innerWidth) => {
            window.innerWidth = width;
            window.innerHeight = visualViewport.height = height;
            window.dispatchEvent(new Event('resize'));
            vvListeners.resize.forEach(fn => fn());
        };
        const locksScroll = () => {
            const move = new Event('touchmove', { bubbles: true, cancelable: true });
            document.body.dispatchEvent(move);
            return move.defaultPrevented;
        };
        beforeEach(() => {
            Object.defineProperty(navigator, 'userAgent', { value: 'Android', configurable: true });
            safeInsets = { paddingTop: '0px', paddingBottom: '0px' };
        });

        it('正在输入时窗口变矮就是弹了键盘，横竖屏都认得出，收起后复原', async () => {
            const { isSoftKeyboardOpen, onSoftKeyboardChange } = await install();
            const changes: boolean[] = [];
            const unsubscribe = onSoftKeyboardChange(() => changes.push(isSoftKeyboardOpen()));
            const textarea = focusTextarea();
            textarea.focus();
            resizeWindow(SCREEN_H - KEYBOARD_H);
            expect(inKeyboardMode()).toBe(true);
            expect(appHeight()).toBe(`${SCREEN_H - KEYBOARD_H}px`);
            // 窗口自己变矮时整页推不动，没有理由拦滑动
            expect(locksScroll()).toBe(false);
            resizeWindow(SCREEN_H);
            expect(inKeyboardMode()).toBe(false);
            textarea.blur();
            resizeWindow(SCREEN_W, SCREEN_H);
            expect(document.documentElement.dataset.sullyShort).toBe('');
            expect(inKeyboardMode()).toBe(false);
            textarea.focus();
            resizeWindow(140);
            expect(inKeyboardMode()).toBe(true);
            expect(appHeight()).toBe('140px');
            resizeWindow(SCREEN_W);
            expect(changes).toEqual([true, false, true, false]);
            unsubscribe();
        });

        it('没在输入时窗口变矮是分屏或地址栏，不算键盘，之后按新的高度判断', async () => {
            await install();
            resizeWindow(400);
            expect(inKeyboardMode()).toBe(false);
            expect(appHeight()).toBe('400px');
            focusTextarea().focus();
            resizeWindow(400);
            expect(inKeyboardMode()).toBe(false);
            resizeWindow(200);
            expect(inKeyboardMode()).toBe(true);
        });

        it('焦点还在输入框里时转屏，没有弹键盘就不算', async () => {
            await install();
            focusTextarea().focus();
            resizeWindow(SCREEN_W, SCREEN_H);
            expect(inKeyboardMode()).toBe(false);
            resizeWindow(SCREEN_H, SCREEN_W);
            expect(inKeyboardMode()).toBe(false);
        });

        it('只有可视区变矮的浏览器，横屏剩一百多像素也避让，并锁住外层滑动', async () => {
            await install();
            resizeWindow(SCREEN_W, SCREEN_H);
            focusTextarea().focus();
            emitViewportResize(LANDSCAPE_KEYBOARD_VISIBLE_H);
            expect(inKeyboardMode()).toBe(true);
            expect(appHeight()).toBe(`${LANDSCAPE_KEYBOARD_VISIBLE_H}px`);
            expect(locksScroll()).toBe(true);
        });

        describe('安装包听键盘插件', () => {
            // 安装包的窗口和高度一致时写 100dvh，换算回像素再比
            const pixels = () => appHeight() === '100dvh' ? `${window.innerHeight}px` : appHeight();
            const listeners: Record<string, (info: { keyboardHeight: number }) => void> = {};
            const keyboard = (name: string, keyboardHeight = 0) => listeners[name]({ keyboardHeight });
            beforeEach(() => {
                vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => true }, registerPlugin: () => ({}) }));
                vi.doMock('@capacitor/keyboard', () => ({ Keyboard: { addListener: async (name: string, fn: never) => { listeners[name] = fn; } } }));
            });
            afterEach(() => { vi.doUnmock('@capacitor/core'); vi.doUnmock('@capacitor/keyboard'); });

            it('插件报弹出就避让，窗口还没变矮时先按报来的高度扣，变矮后跟窗口', async () => {
                await install();
                keyboard('keyboardWillShow', KEYBOARD_H);
                expect(inKeyboardMode()).toBe(true);
                expect(pixels()).toBe(`${SCREEN_H - KEYBOARD_H}px`);
                resizeWindow(SCREEN_H - KEYBOARD_H - 10);
                keyboard('keyboardDidShow', KEYBOARD_H);
                expect(pixels()).toBe(`${SCREEN_H - KEYBOARD_H - 10}px`);
                keyboard('keyboardWillHide');
                expect(inKeyboardMode()).toBe(false);
                resizeWindow(SCREEN_H);
                keyboard('keyboardDidHide');
                expect(inKeyboardMode()).toBe(false);
                expect(pixels()).toBe(`${SCREEN_H}px`);
            });

            it('开着键盘第一次转横屏也认得出，不会把键盘高度扣两遍', async () => {
                await install();
                focusTextarea().focus();
                keyboard('keyboardDidShow', KEYBOARD_H);
                resizeWindow(SCREEN_H - KEYBOARD_H);
                resizeWindow(70, SCREEN_H);
                expect(inKeyboardMode()).toBe(true);
                expect(pixels()).toBe('70px');
                keyboard('keyboardWillHide');
                resizeWindow(SCREEN_W);
                expect(inKeyboardMode()).toBe(false);
                expect(pixels()).toBe(`${SCREEN_W}px`);
            });

            it('刚收起又弹出、窗口尺寸还没跟上时，不把键盘高度扣两遍', async () => {
                await install();
                keyboard('keyboardDidShow', KEYBOARD_H);
                resizeWindow(SCREEN_H - KEYBOARD_H);
                keyboard('keyboardWillHide');
                keyboard('keyboardWillShow', KEYBOARD_H);
                expect(inKeyboardMode()).toBe(true);
                expect(pixels()).toBe(`${SCREEN_H - KEYBOARD_H}px`);
            });

            it('在后台被收走键盘、没有事件，回来后恢复整屏', async () => {
                await install();
                keyboard('keyboardDidShow', KEYBOARD_H);
                resizeWindow(SCREEN_H - KEYBOARD_H);
                const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
                document.dispatchEvent(new Event('visibilitychange'));
                hidden.mockReturnValue(false);
                resizeWindow(SCREEN_H);
                expect(inKeyboardMode()).toBe(false);
                expect(pixels()).toBe(`${SCREEN_H}px`);
            });

            it('接着实体键盘、只出现一条工具条时不算弹出键盘', async () => {
                await install();
                focusTextarea().focus();
                keyboard('keyboardDidShow', 72);
                resizeWindow(SCREEN_H - 48);
                expect(inKeyboardMode()).toBe(false);
                expect(pixels()).toBe(`${SCREEN_H - 48}px`);
            });

            it('正在输入时窗口变矮、插件说没有键盘，按分屏处理', async () => {
                await install();
                focusTextarea().focus();
                keyboard('keyboardDidHide');
                resizeWindow(400);
                expect(inKeyboardMode()).toBe(false);
                expect(pixels()).toBe('400px');
            });
        });
    });
});
