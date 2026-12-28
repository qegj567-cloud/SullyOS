import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { resolveSafeTopInset } from './floatingBallBounds';
import { IS_IOS_PACKAGE } from './iosPackage';

let hasInstalledIOSStandaloneWorkaround = false;
// 没弹键盘时的可视高度，按窗口宽度各记一个。手机转成横屏后高度从八百多掉到四百，
// 拿竖屏那份去比会被当成弹了键盘；转回来时换回原来那份，键盘开着转回来也判得对。
const heightBaselines = new Map<number, number>();
// 开着键盘第一次量到的宽度：基线是按整屏高度估的，不再输入后要用实测值换掉
const assumedHeightWidths = new Set<number>();
// 安卓安装包里键盘插件报来的高度（px），0 是已收起。null 表示没有报过（网页、iOS、不带插件的旧包），按可视高度判断。
let nativeKeyboardHeight: number | null = null;
// 仅在移动端装载。由同一次视口测量同步键盘态标记和外层滚动拦截；covers 表示键盘盖住了窗口的一截，浏览器会推动整页。
let syncKeyboardMode: ((open: boolean, covers: boolean) => void) | undefined;
let nativeAndroidDvh = false;
// 安全区只在旋转 / 窗口尺寸变化时才变，缓存探测结果，避免 visualViewport 滚动、聚焦时反复同步重排。
// 上下各自独立缓存：某边读到非 0 才锁定；iOS 启动早期某边可能瞬时为 0，此时该边不锁、下次继续探测，
// 避免「一边真值、一边瞬时 0」被整体锁死（否则 home 条避让会失效，直到旋转/尺寸变化才恢复）。
let cachedTopInset: number | null = null;
let cachedBottomInset: number | null = null;
// 左右两边和上下一起量。竖屏的 0 是真值，所以跟着上下任一边一起锁，不单独判断。
let cachedSideInsets: { left: number; right: number } | null = null;
let androidInsetProbe: HTMLDivElement | undefined;

function createInsetProbe(android: boolean) {
    const probe = document.createElement('div');
    probe.style.position = 'fixed';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    probe.style.opacity = '0';
    probe.style.paddingTop = 'env(safe-area-inset-top)';
    probe.style.paddingBottom = 'env(safe-area-inset-bottom)';
    probe.style.paddingLeft = 'env(safe-area-inset-left)';
    probe.style.paddingRight = 'env(safe-area-inset-right)';
    if (android) {
        // 悬浮球在键盘动画的每次 resize 都要读安全区。复用同一个探针，
        // 让 env() 跟随系统栏变化，不在读布局前反复插拔 body 子节点。
        probe.setAttribute('aria-hidden', 'true');
        Object.assign(probe.style, { top: '0', left: '0', width: '0', height: '0', overflow: 'hidden', contain: 'strict' });
        androidInsetProbe = probe;
    }
    document.body.appendChild(probe);
    return probe;
}

export type SafeInsets = { top: number; right: number; bottom: number; left: number };

// 用一个隐藏探针同时读取四边安全区：单次插入 + 单次 getComputedStyle（一次 reflow）。
// env() 在本项目 iOS 全屏 PWA 下偶发返回 0，故需 JS 探测兜底。
export const readSafeAreaInsets = (): SafeInsets => {
    const cached = (): SafeInsets => ({ top: cachedTopInset ?? 0, bottom: cachedBottomInset ?? 0, left: 0, right: 0, ...cachedSideInsets });
    if (typeof document === 'undefined' || !document.body) return cached();
    const containedStatusBar = document.documentElement.hasAttribute('data-ios-status-bar-contained');
    // contain starts with cover's old nonzero env values until WebKit relayouts.
    // Only its settled 0/0 pair is cacheable; ordinary cover keeps the existing rule.
    if (cachedTopInset !== null && cachedBottomInset !== null &&
        (!containedStatusBar || (cachedTopInset === 0 && cachedBottomInset === 0))) {
        return cached();
    }

    const android = isAndroidDevice();
    const probe = android && androidInsetProbe?.isConnected ? androidInsetProbe : createInsetProbe(android);
    const computed = window.getComputedStyle(probe);
    const top = Math.round(parseFloat(computed.paddingTop) || 0);
    const bottom = Math.round(parseFloat(computed.paddingBottom) || 0);
    const sides = { left: Math.round(parseFloat(computed.paddingLeft) || 0), right: Math.round(parseFloat(computed.paddingRight) || 0) };

    if (!android) document.body.removeChild(probe);

    // 安卓的 0 是有效边距。窗口尺寸或方向变化时仍由 handleSafeAreaChange
    // 使缓存失效。iOS cover 的 0 仍可能是启动瞬态，保留逐边重试。
    if (android || containedStatusBar) {
        cachedTopInset = top;
        cachedBottomInset = bottom;
        cachedSideInsets = sides;
    } else {
        // iPhone 横屏的顶部安全区本来就是 0，底边读到数就说明 env 已经就绪，不必每次重新探测。
        if (cachedTopInset === null && (top > 0 || (bottom > 0 && isIPhoneLandscape()))) cachedTopInset = top;
        if (cachedBottomInset === null && bottom > 0) cachedBottomInset = bottom;
        if (cachedTopInset !== null || cachedBottomInset !== null) cachedSideInsets ??= sides;
    }

    return { top: cachedTopInset ?? top, bottom: cachedBottomInset ?? bottom, ...(cachedSideInsets ?? sides) };
};

export const isIOSDevice = (): boolean => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
};

export const isStandaloneDisplayMode = (): boolean => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(display-mode: standalone)').matches || !!(window.navigator as Navigator & { standalone?: boolean }).standalone;
};

// iOS 安装包也走这条：它和全屏 PWA 一样常驻系统状态栏、没有地址栏，键盘弹出时网页窗口整体缩短
// （Keyboard.resize = native）。WKWebView 不报 display-mode: standalone，所以单独认构建。见 docs/ios-package.md。
export const isIOSStandaloneWebApp = (): boolean => IS_IOS_PACKAGE || (isIOSDevice() && isStandaloneDisplayMode());

// 安卓机（Chrome / Edge 等）。安卓普通浏览器弹软键盘时经常不按 interactive-widget=resizes-content
// 回流，而是缩小可视区、把整页往上顶（顶栏被切、退出重进才恢复）。需要和 iOS 全屏 PWA 一样，
// 让 app 高度跟随可视区并锁死外层滚动。
export const isAndroidDevice = (): boolean => {
    if (typeof navigator === 'undefined') return false;
    return /Android/i.test(navigator.userAgent || '');
};

/**
 * 窗口是不是横着的。竖屏弹出键盘后剩下的窗口也可能宽大于高，所以手机和平板上还要比屏幕的短边宽才算。
 * 不用 screen.orientation：iOS 转屏后它比窗口尺寸晚更新约 0.3 秒。
 */
export const isLandscapeViewport = (): boolean => {
    if (typeof window === 'undefined' || window.innerWidth <= window.innerHeight) return false;
    if (!isIOSDevice() && !isAndroidDevice()) return true;
    return window.innerWidth > Math.min(window.screen.width, window.screen.height);
};

// 只有 iPhone 横屏没有状态栏、键盘上方只剩一百多像素；iPad 横屏照样有状态栏，剩下的高度也大得多。
const isIPhone = () => /iPhone|iPod/.test(navigator.userAgent || '');
const isIPhoneLandscape = () => isIPhone() && isLandscapeViewport();

/** iPhone 全屏时，当前窗口宽度对应的整屏高度：宽度超过屏幕短边就是横着，最高只有短边。 */
const iPhoneScreenHeight = () => {
    const { width, height } = window.screen;
    return window.innerWidth > Math.min(width, height) ? Math.min(width, height) : Math.max(width, height);
};

/** 悬浮在界面上的球和浮条要让开的安全区。顶部优先用 setViewportVars 写好的值，它写过 0 就是 0，还没写过才按 44px 兜底。 */
export const readOverlaySafeInsets = (): SafeInsets => {
    const safe = readSafeAreaInsets();
    const written = parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--standalone-safe-area-top'));
    return { ...safe, top: resolveSafeTopInset({
        standaloneSafeTop: Number.isFinite(written) ? written : null,
        probedSafeTop: safe.top,
        isIOSStandalone: isIOSStandaloneWebApp(),
    }) };
};

export type StatusBarMode = 'standard' | 'compact' | 'hidden';

// 三档状态栏模式。没有新字段的旧存档继续读取 hideStatusBar；两者都没写过时沿用平台默认。
// compact 会保留 SullyOS 时间/电量，但把它们放入顶部安全区，不再在安全区下方额外占一行。
export const resolveStatusBarMode = (
    statusBarMode?: StatusBarMode,
    legacyHideStatusBar?: boolean,
    platformDefaultHidden: boolean = isIOSStandaloneWebApp(),
): StatusBarMode => {
    if (statusBarMode === 'standard' || statusBarMode === 'compact' || statusBarMode === 'hidden') {
        return statusBarMode;
    }
    return (legacyHideStatusBar ?? platformDefaultHidden) ? 'hidden' : 'standard';
};

// 顶部时钟/电量条是否隐藏：外观「隐藏顶部时间栏」开关显式设过就听用户的；没设过(undefined)按平台默认——
// iOS 全屏 PWA 系统状态栏(真实时间/电量)删不掉，默认隐藏 SullyOS 这条避免双显。
// 必须用 ?? 而非 ||：显式 false（用户主动要显示）不能被平台默认 true 盖掉。
// 只决定时钟/电量条；错误指示器、系统调试终端等与本开关无关，始终独立显示。
export const isStatusBarHidden = (
    hideStatusBar?: boolean,
    platformDefaultHidden: boolean = isIOSStandaloneWebApp(),
): boolean => hideStatusBar ?? platformDefaultHidden;

const isTextEntryElement = (target: EventTarget | null): target is HTMLElement => {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
};

/** 拿着焦点的元素。CSS 编辑器的浮层在 Shadow DOM 里，要一层层找进去。 */
const focusedElement = () => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active;
};

/** 焦点是不是在能打字的地方。内嵌页看不到里面，算是在打字。 */
const isTyping = () => {
    const active = focusedElement();
    return active?.tagName === 'IFRAME' || isTextEntryElement(active);
};

// 可视高度低于这个数当成脏值：切换前后台、键盘动画期间，可视区可能只报几十像素。
// 正在输入时按整屏高度的比例算：横屏的手机弹出键盘真的只剩几十到一百多像素（键盘多高由输入法决定），
// 竖屏则不可能只剩这么一点。没在输入时用固定下限。
const LOW_VIEWPORT_HEIGHT = 150;
const minUsableViewportHeight = (fullHeight: number) =>
    isTyping() ? fullHeight * 0.15 : isIPhoneLandscape() ? 90 : LOW_VIEWPORT_HEIGHT;

// Android 上窗口仍有正常高度，可视区却低于上面的下限。真正缩小的分屏窗口仍按窗口尺寸布局。
const transientAndroidViewport = () => nativeKeyboardHeight === null && isAndroidDevice() && window.innerHeight > LOW_VIEWPORT_HEIGHT
    && (window.visualViewport?.height ?? window.innerHeight) <= minUsableViewportHeight(window.innerHeight);

// 可视高度比基线矮这么多才算弹了键盘。浏览器的地址栏和底栏一起出现约一百像素，键盘最矮也有一百五以上。
const KEYBOARD_MIN_HEIGHT = 120;

const KEYBOARD_CHANGE_EVENT = 'sully-soft-keyboard-change';
/** 软键盘是否弹着。全站只有 setViewportVars 一处判断：样式用 `body.ios-keyboard-open` 或 `short-kb:`，脚本用这里，不各自比较高度。 */
export const isSoftKeyboardOpen = (): boolean => document.body.classList.contains('ios-keyboard-open');
export const onSoftKeyboardChange = (listener: () => void): (() => void) => {
    window.addEventListener(KEYBOARD_CHANGE_EVENT, listener);
    return () => window.removeEventListener(KEYBOARD_CHANGE_EVENT, listener);
};

// 横着的手机高 320～440px，横着的平板在 700px 以上。
const SHORT_SCREEN_MAX_HEIGHT = 500;

const setRootLength = (key: string, value: string) => {
    const style = document.documentElement.style;
    if (style.getPropertyValue(key) !== value) style.setProperty(key, value);
};

// 安卓聊天输入栏随外壳高度一起移动，消息区由 useChatViewportAnchor 保持位置。
// 此时强行滚动祖先会和键盘避让争抢位置，也会在动画中途触发同步布局。
const movesWithShell = (field: Element) => isAndroidDevice() && field.matches('.sully-chat-inputbar .sully-chat-textarea');

let revealFrame = 0;
let revealedHeight = 0;
/** 可见范围变矮后，正在输入的框可能被挤到滚动区外面：等新高度排好版，再滚回可见范围。 */
const revealFocusedField = () => {
    cancelAnimationFrame(revealFrame);
    const field = focusedElement();
    if (!isTextEntryElement(field) || movesWithShell(field)) return;
    revealFrame = requestAnimationFrame(() => {
        if (isSoftKeyboardOpen() && focusedElement() === field) field.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    });
};

/** 双指放大时可视区按放大后的画面算，会比屏幕小，不是页面变矮；放大期间保持原来的布局，恢复后浏览器会再报一次尺寸。 */
const isPinchZoomed = () => Math.abs((window.visualViewport?.scale ?? 1) - 1) > 0.01;

/**
 * 整页被顶上去多少，页面就往下让多少（index.html 用它定位 body 和原生弹窗）。
 * 上顶不到八十几像素时 Safari 不理会 scrollTo，或者几十毫秒后又写回原来的位置（iOS 26.4 模拟器），
 * 只靠拉回顶部，页面顶上会缺一条、键盘上方会空一条。
 */
const followVisibleTop = () => {
    if (isPinchZoomed()) return;
    const viewport = window.visualViewport;
    // 写回之后 window.scrollY 也跟着变，但 fixed 元素仍差着整整 pageTop，不能再减
    setRootLength('--visible-page-top', `${isSoftKeyboardOpen() && viewport ? Math.max(0, Math.round(viewport.pageTop || 0)) : 0}px`);
};

/** keepBaseline：由键盘事件触发、窗口尺寸还没跟上时用，不把键盘上方那一截当成整屏高度记下来。 */
const setViewportVars = (keepBaseline = false) => {
    if (typeof document === 'undefined' || isPinchZoomed()) return;
    const shouldStabilizeHeight = isIOSStandaloneWebApp();
    // 转屏时宽高若不在同一次事件里更新，会读到「横屏的宽配竖屏的高」。这个高度记成基线，
    // 横屏就一直被判成弹着键盘，所以 iPhone 上的高度不超过这个宽度下的整屏高度。
    const maxHeight = shouldStabilizeHeight && isIPhone() ? iPhoneScreenHeight() || Infinity : Infinity;
    const innerHeight = Math.min(maxHeight, Math.round(window.innerHeight));
    const invalidViewport = transientAndroidViewport();
    const viewportHeight = invalidViewport ? innerHeight : Math.min(maxHeight, Math.round(window.visualViewport?.height || innerHeight));
    const viewportOffsetTop = invalidViewport ? 0 : Math.round(window.visualViewport?.offsetTop || 0);
    const containedStatusBar = document.documentElement.hasAttribute('data-ios-status-bar-contained');
    let baseline = heightBaselines.get(window.innerWidth) ?? 0;
    const minUsableHeight = minUsableViewportHeight(baseline || innerHeight);
    // iOS can settle viewport-fit with only a visualViewport resize, not window.resize.
    // Discard cover's cached 62/34px insets before measuring the contained viewport.
    if (containedStatusBar && baseline && viewportHeight > minUsableHeight &&
        viewportHeight !== baseline && Math.abs(baseline - viewportHeight) < KEYBOARD_MIN_HEIGHT) {
        cachedTopInset = null;
        cachedBottomInset = null;
        cachedSideInsets = null;
    }
    // 单次探针读取上下安全区。顶部 env 偶发返回 0，探测不到时退回 44px（约状态栏/刘海高度），避免顶栏内容怼进刘海。
    // iPhone 横屏没有状态栏，刘海在左右两侧，顶部的 0 是真值，不退回。
    const landscape = isLandscapeViewport();
    const safeInsets = shouldStabilizeHeight || landscape ? readSafeAreaInsets() : { top: 0, right: 0, bottom: 0, left: 0 };
    const bottomSafeInset = shouldStabilizeHeight ? safeInsets.bottom : 0;
    // 竖屏没有左右刘海。直接写 0，转屏那一刻万一读到旧值也不会留在竖屏里。
    const sideInset = (side: 'left' | 'right') => landscape ? safeInsets[side] : 0;
    const topSafeInset = shouldStabilizeHeight ? (safeInsets.top > 0 ? safeInsets.top : containedStatusBar || isIPhoneLandscape() ? 0 : 44) : 0;

    // 键盘态判据用「可视高度比基线矮了一截」而非「可视区比窗口矮」：iOS 26 的全屏网页、安卓安装包、
    // 支持 interactive-widget=resizes-content 的浏览器弹键盘时，窗口和可视区一起变矮，两者相减是 0。
    // 基线是这个宽度下没弹键盘时的高度，两种环境量法不同。
    if (shouldStabilizeHeight) {
        const typingOnIPhone = Number.isFinite(maxHeight) && isTyping();
        if (!typingOnIPhone && assumedHeightWidths.delete(window.innerWidth)) baseline = 0;
        // 全屏 PWA 没有地址栏，窗口宽度不变时，可视高度只在软键盘弹出时变矮。基线取这个宽度下「见过的最大可视高度」。
        // Changing viewport-fit settles asynchronously on the phone (874 → 812).
        // A small non-keyboard shrink must replace the old cover baseline too.
        if (!baseline || viewportHeight > baseline ||
            (containedStatusBar && viewportHeight > minUsableHeight && baseline - viewportHeight < KEYBOARD_MIN_HEIGHT)) {
            // 开着键盘第一次转到这个方向时，可视区可能已经是键盘上方那一截。窗口高度多半还完整；
            // iOS 26 会把它也一起缩短，所以 iPhone 上正在输入时先以整屏高度为准，不再输入后重量
            if (!baseline && typingOnIPhone) assumedHeightWidths.add(window.innerWidth);
            baseline = baseline ? viewportHeight : Math.max(viewportHeight, typingOnIPhone ? maxHeight : innerHeight);
            heightBaselines.set(window.innerWidth, baseline);
        }
    } else {
        // 浏览器和安卓的窗口会因为地址栏、分屏、旋转变高变矮，没在输入时量到多高就是多高；键盘可能开着时沿用，只许变高。
        // 开着键盘第一次转到某个方向时没有基线，不猜，等收起键盘再量。
        const windowHeight = Math.max(innerHeight, viewportHeight);
        const mayBeOpen = nativeKeyboardHeight === null ? isTyping() : nativeKeyboardHeight > 0;
        if (!keepBaseline && !mayBeOpen || (baseline && windowHeight > baseline)) heightBaselines.set(window.innerWidth, baseline = windowHeight);
        baseline ||= windowHeight;
    }
    const shrunk = viewportHeight > minUsableHeight && viewportHeight < baseline - KEYBOARD_MIN_HEIGHT;
    // 接了实体键盘时只出现一条工具条，插件也会报高度，不算弹出键盘
    const keyboardOpen = nativeKeyboardHeight === null ? shrunk : nativeKeyboardHeight > KEYBOARD_MIN_HEIGHT;

    let fullAppHeight: number;
    if (keyboardOpen) {
        // app 高度收到键盘上方（home 条已被键盘盖，不再叠加 safe）。插件报了键盘、窗口却一点没变矮时，按报来的高度扣。
        fullAppHeight = nativeKeyboardHeight && viewportHeight >= baseline && heightBaselines.has(window.innerWidth) ? baseline - nativeKeyboardHeight : viewportHeight;
        // iOS 26 和部分安卓浏览器弹键盘会把整页顶上去，拉回顶部对齐可视区；
        // 配合 ios-keyboard-open 下的 touchmove 拦截（见 installIOSStandaloneWorkaround），把外层滚动锁死。
        // 没拉回去的部分由 followVisibleTop 补上。
        if (viewportOffsetTop > 0) window.scrollTo(0, 0);
    } else {
        // 全屏网页版的基线之外再加底部安全区，给 home 条留位。
        fullAppHeight = shouldStabilizeHeight ? baseline + bottomSafeInset : Math.max(innerHeight, viewportHeight + viewportOffsetTop);
    }

    // 键盘态标记和 --app-height 必须同源：标记一挂，外壳就铺到 app 高度多出的那段底部安全区、
    // 输入栏同时收掉自己的让位间隙，两者净位移为 0 —— 前提是高度也同时收到键盘上方。
    // 所以判据只认「可视区真的变矮了」，不认「输入框拿到了焦点」：设备上键盘弹不出来时
    // （接了外接键盘、输入法异常），焦点照样进得来，但可视区纹丝不动，此时挂标记就会把
    // 输入条整条推出屏幕、home 条骑到输入框上。顺带这样也不再依赖 focusout 来摘标记——
    // 聚焦中的输入框被直接卸载（退出聊天页）时 WebKit 不派发 focusout，标记会永久卡住。
    syncKeyboardMode?.(keyboardOpen, innerHeight - viewportHeight > KEYBOARD_MIN_HEIGHT);

    // 安卓原生窗口随键盘等量缩放时，用 CSS 直接跟随窗口，避免每帧修改三条全树继承的变量。
    // 浏览器平移、只缩可视区或高度异常时仍按实际像素避让。
    const followWindow = nativeAndroidDvh && !invalidViewport && viewportOffsetTop === 0 && viewportHeight === innerHeight
        && fullAppHeight === innerHeight;
    const appHeight = followWindow ? '100dvh' : `${fullAppHeight}px`;
    // 比较像素高度：安卓安装包里 --app-height 一直写着 100dvh，看不出变化
    if (keyboardOpen && fullAppHeight !== revealedHeight) revealFocusedField();
    revealedHeight = keyboardOpen ? fullAppHeight : 0;
    setRootLength('--app-height', appHeight);
    // 根页面只占可见高度；body 的额外 home 安全区仍可供外壳绘制，但不得撑出根滚动条。
    // 使用经过脏值保护的高度，不能把动画期 visualViewport 的 80px 直接拿来裁根页面。
    const visibleAppHeight = shouldStabilizeHeight && !keyboardOpen ? fullAppHeight - bottomSafeInset : fullAppHeight;
    setRootLength('--app-visible-height', followWindow ? '100dvh' : `${visibleAppHeight}px`);
    // 弹窗靠它限高。键盘动画期的脏值（几十 px）若原样写进去、之后又漏发 resize，
    // 弹窗会一直被压成一行，所以与 app 高度共用同一道护栏，脏值时退回稳定高度。
    const usableViewportHeight = keyboardOpen ? fullAppHeight : viewportHeight > minUsableHeight
        ? viewportHeight
        : (shouldStabilizeHeight && baseline > minUsableHeight ? baseline : innerHeight);
    setRootLength('--visual-viewport-height', followWindow ? '100dvh' : `${usableViewportHeight}px`);
    followVisibleTop();
    setRootLength('--standalone-safe-area-bottom', `${bottomSafeInset}px`);
    setRootLength('--standalone-safe-area-top', `${topSafeInset}px`);
    setRootLength('--standalone-safe-area-left', `${shouldStabilizeHeight ? sideInset('left') : 0}px`);
    setRootLength('--standalone-safe-area-right', `${shouldStabilizeHeight ? sideInset('right') : 0}px`);

    // 全站共用的方向标记（docs/ui-conventions.md 第五节）。竖屏弹出键盘不算横屏，也不算矮屏；
    // 手机和平板按屏幕短边分，横放的平板弹出键盘后虽然也矮，布局不该跟着跳。
    const root = document.documentElement;
    const orientation = landscape ? 'landscape' : 'portrait';
    const landscapeHeight = isIOSDevice() || isAndroidDevice() ? Math.min(window.screen.width, window.screen.height) : innerHeight;
    if (root.dataset.sullyOrientation !== orientation) root.dataset.sullyOrientation = orientation;
    root.toggleAttribute('data-sully-short', landscape && landscapeHeight <= SHORT_SCREEN_MAX_HEIGHT);
    root.toggleAttribute('data-sully-side-notch', sideInset('left') > 0 || sideInset('right') > 0);
};

export const installIOSStandaloneWorkaround = () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (hasInstalledIOSStandaloneWorkaround) return;

    hasInstalledIOSStandaloneWorkaround = true;
    const useStandaloneFixes = isIOSStandaloneWebApp();
    // iOS 全屏 PWA 与安卓浏览器都需要这套键盘避让：可视区一变矮就挂 keyboard 类 + 锁外层滚动。
    // 安卓 Chrome/Edge 弹键盘时会把整页顶起，同样靠这套压回去。
    const ios = isIOSDevice();
    const android = isAndroidDevice();
    const nativeAndroid = android && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
    nativeAndroidDvh = nativeAndroid && !!window.CSS?.supports?.('height', '100dvh');
    const useKeyboardFixes = ios || android;
    document.documentElement.classList.toggle('sully-ios', ios);
    if (useStandaloneFixes) {
        document.documentElement.classList.add('ios-standalone');
        document.body.classList.add('ios-standalone');
    }

    let viewportRetry: number | undefined;
    const handleViewportChange = () => {
        // 读数很小时过一会再读一次：浏览器可能漏发最后一次 resize，不能把动画途中的数留下来。
        if ((window.visualViewport?.height ?? window.innerHeight) <= LOW_VIEWPORT_HEIGHT) {
            viewportRetry ??= window.setTimeout(() => {
                viewportRetry = undefined;
                setViewportVars();
            }, 180);
        } else if (viewportRetry !== undefined) {
            window.clearTimeout(viewportRetry);
            viewportRetry = undefined;
        }
        // 脏值先留住上一个有效布局，避免键盘打开时在整屏和缩小状态间来回跳；重读仍无效时根页面和装扮弹窗一起回退。
        if (android && transientAndroidViewport()) return;
        setViewportVars();
    };

    // 只有旋转 / 窗口尺寸变化才真的改变安全区：让缓存失效后重新探测（滚动、聚焦走缓存，不再重排）。
    const handleSafeAreaChange = () => {
        cachedTopInset = null;
        cachedBottomInset = null;
        cachedSideInsets = null;
        handleViewportChange();
    };

    // 聚焦只当「立刻重算一次」的时机，不直接判键盘态：此刻键盘还没弹起来，
    // 要等 visualViewport 真的变矮，setViewportVars 才会挂上标记、同时把高度收到键盘上方。
    const handleFocusIn = (event: FocusEvent) => {
        if (!isTextEntryElement(event.target)) return;
        // WebKit can sample the page behind the native accessory bar before the viewport resizes.
        const bar = ios && event.target.closest('.sully-chat-inputbar');
        const stage = bar && bar.closest('.sully-chat-root');
        if (bar && stage) {
            const root = document.documentElement.style;
            root.setProperty('--ios-inputbar-color', window.getComputedStyle(bar).backgroundColor || 'transparent');
            root.setProperty('--ios-chat-stage-color', window.getComputedStyle(stage).backgroundColor || 'transparent');
        }
        setViewportVars();

        if (movesWithShell(event.target)) return;
        const target = event.target;
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                if (document.activeElement !== target) return;
                try {
                    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                } catch {
                    // Ignore scroll failures on older iOS builds.
                }
            });
        });
    };

    // 键盘收起由 visualViewport 变化驱动，这里只做一次兜底重算，
    // 防 iOS 偶发漏发 resize 让高度停在键盘态。
    const handleFocusOut = (event: FocusEvent) => {
        if (android && !isTextEntryElement(event.target)) return;
        window.setTimeout(handleViewportChange, 180);
    };

    // 键盘弹出时锁死外层滚动：只放行可滚区内部滚动，其余 touchmove 一律拦掉。
    // 不锁的话 iOS 会在输入框聚焦时随手势把整页顶飞（visualViewport.offsetTop 漂移、露出底层色块、闪烁）。
    const handleTouchMove = (event: TouchEvent) => {
        if (!document.body.classList.contains('ios-keyboard-open')) return;
        const target = event.target as Element | null;
        // textarea 有自己的原生滚动与选区手势，不能按外层背景拦截。
        if (target?.closest('textarea, input, [contenteditable="true"], .overflow-y-auto')) return;
        // 不少弹层的滚动写在 short: 或 CSS 里，没有上面那个类名，有的变矮后才滚得动，按实际能不能滚放行。
        for (let node = target; node; node = node.parentElement) {
            if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return;
        }
        event.preventDefault();
    };

    window.addEventListener('resize', handleSafeAreaChange);
    window.addEventListener('orientationchange', handleSafeAreaChange);
    window.visualViewport?.addEventListener('resize', handleViewportChange);
    window.visualViewport?.addEventListener('scroll', handleViewportChange);
    // 位置被写回时只在 window 上派发 scroll。这里只跟随，不再拉一次，免得和浏览器来回抢
    window.addEventListener('scroll', followVisibleTop, { passive: true });
    if (android) {
        window.addEventListener('pageshow', handleViewportChange);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) handleViewportChange();
        });
    }
    if (useKeyboardFixes) {
        document.addEventListener('focusin', handleFocusIn);
        document.addEventListener('focusout', handleFocusOut);
        // 安卓无键盘时不让全页滑动等待主线程处理 touchmove。iOS 保留常驻监听。
        let listening = false;
        syncKeyboardMode = (open, covers) => {
            if (open !== isSoftKeyboardOpen()) {
                document.body.classList.toggle('ios-keyboard-open', open);
                window.dispatchEvent(new Event(KEYBOARD_CHANGE_EVENT));
            }
            // 窗口跟着键盘一起变矮时整页推不动，不拦滑动
            const needed = ios || (open && covers);
            if (needed === listening) return;
            listening = needed;
            if (needed) document.addEventListener('touchmove', handleTouchMove, { passive: false });
            else document.removeEventListener('touchmove', handleTouchMove);
        };
    }
    // 插件的事件比可视高度可靠：不受输入法高矮、分屏和开着键盘转屏的影响。第一次事件之前按可视高度判断。
    if (nativeAndroid && Capacitor.isPluginAvailable('Keyboard')) {
        const report = (height: number) => { nativeKeyboardHeight = height; setViewportVars(true); };
        // 切到后台期间键盘可能被系统收走而没有事件，回来先按可视高度判断，等下一次事件
        document.addEventListener('visibilitychange', () => { if (document.hidden) nativeKeyboardHeight = null; });
        // 弹出、收起在动画前后各报一次，两次都听，高度以后一次为准
        void Promise.all([
            Keyboard.addListener('keyboardWillShow', info => report(info.keyboardHeight)),
            Keyboard.addListener('keyboardDidShow', info => report(info.keyboardHeight)),
            Keyboard.addListener('keyboardWillHide', () => report(0)),
            Keyboard.addListener('keyboardDidHide', () => report(0)),
        ]).catch(error => console.warn('[Keyboard] 监听键盘事件失败，按可视高度判断', error));
    }
    setViewportVars();

    // iOS standalone 冷启动时 env() / JS probe 偶发都给 0；resize / orientationchange 整场可能都不触发，
    // 缓存就会被锁在 0，底部控件整场贴 home 条。这里在启动后阶梯式重探几次，遇到任一边还没锁定就再试。
    if (useStandaloneFixes) {
        const RETRY_DELAYS_MS = [120, 500, 1500, 3000];
        for (const delay of RETRY_DELAYS_MS) {
            window.setTimeout(() => {
                const containedStatusBar = document.documentElement.hasAttribute('data-ios-status-bar-contained');
                if (cachedTopInset !== null && cachedBottomInset !== null &&
                    (!containedStatusBar || (cachedTopInset === 0 && cachedBottomInset === 0))) return;
                setViewportVars();
            }, delay);
        }
    }
};
