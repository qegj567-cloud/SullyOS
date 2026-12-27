// 这一下是从哪里按下的。模块加载时就开始记：收起动作常在输入框聚焦后才挂上，那次按下已经过去了。
let pressed: EventTarget | null = null;
if (typeof document !== 'undefined') document.addEventListener('pointerdown', event => { pressed = event.target; }, true);

/**
 * 在一块区域外面点按或滑动时触发，用来收起键盘或面板。返回取消监听的函数。
 *
 * 不听 pointerdown：键盘或面板一收页面就重排，手指底下换成别的选项，抬手会点到旁边的一项。
 * 点按等 click（目标已经定了），滑动等浏览器接手（pointercancel）。
 * 从里面按下的不算：在输入框里拖选文字、到外面才松手，浏览器会把 click 派发到两处的共同上层。
 */
export const onOutsideGesture = (isInside: (target: Element) => boolean, handler: () => void): (() => void) => {
    const inside = (target: EventTarget | null) => target instanceof Element && isInside(target);
    const settled = (event: Event) => { if (!inside(pressed) && !inside(event.target)) handler(); };
    document.addEventListener('click', settled, true);
    document.addEventListener('pointercancel', settled, true);
    return () => {
        document.removeEventListener('click', settled, true);
        document.removeEventListener('pointercancel', settled, true);
    };
};
