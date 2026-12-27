// 桌面整理时飞在最上层的图标副本：拿起、跟手、松手后飞向落点，三段共用一套弹簧，速度自然衔接。
// 真条目在这期间隐藏，副本落稳后才显示。规则见 docs/launcher-layout.md「拖动和放下的动画」。

type Spring = { at: number; velocity: number };
/** response：大约多少秒走完一次；damping：1 不回弹，越小回弹越明显 */
type Feel = { response: number; damping: number };

const FOLLOW: Feel = { response: 0.12, damping: 1 };
const LIFT: Feel = { response: 0.3, damping: 0.7 };
const SETTLE: Feel = { response: 0.38, damping: 0.82 };
/** 落点一直在动（比如翻页没停）时最多追这么久 */
const SETTLE_LIMIT_MS = 1000;

/** 把弹簧往目标推进一段时间。拆成 4ms 的小步算，60Hz 和 120Hz 屏幕手感一致。 */
export function stepSpring(spring: Spring, target: number, { response, damping }: Feel, seconds: number): void {
    const omega = 2 * Math.PI / response;
    for (let left = seconds; left > 0; left -= 0.004) {
        const dt = Math.min(left, 0.004);
        spring.velocity += (omega * omega * (target - spring.at) - 2 * damping * omega * spring.velocity) * dt;
        spring.at += spring.velocity * dt;
    }
}

export const prefersReducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 两个位置差多少。格子和底栏图标宽度不同，图标都是水平居中、靠上，所以对齐中线和顶边。 */
export const rectOffset = (from: DOMRect, to: DOMRect) => ({
    x: to.left + to.width / 2 - from.left - from.width / 2,
    y: to.top - from.top,
});

export type DragGhost = {
    /** 跟着手指走：相对拿起时的位移 */
    follow: (x: number, y: number) => void;
    /** 飞向条目现在的位置。find 每帧重新找：放下后条目可能换页重建，页面也可能还在滚动 */
    settle: (find: () => HTMLElement | null | undefined) => void;
    /** 立刻去掉副本、显示真条目 */
    remove: () => void;
};

/** lift：手里拿着的那一项，以手指按住的点为中心放大；让位的条目不传。 */
export function createDragGhost(element: HTMLElement, rect: DOMRect, lift?: { grabX: number; grabY: number; scale: number }): DragGhost {
    const ghost = element.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('data-launcher-item');
    ghost.removeAttribute('data-launcher-kind');
    ghost.classList.remove('launcher-edit-item');
    ghost.classList.add('launcher-drag-ghost');
    Object.assign(ghost.style, {
        position: 'fixed',
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        margin: '0',
        pointerEvents: 'none',
        visibility: '',
        // 手里那一项压在让位的条目上面
        zIndex: lift ? '10000' : '9999',
        transformOrigin: lift ? `${lift.grabX}px ${lift.grabY}px` : 'center',
    });

    // 图标按下时自带缩小效果，从眼前的大小开始放大，不先跳回原大小
    const button = element.querySelector<HTMLElement>(':scope > button');
    const pressed = button ? button.getBoundingClientRect().width / button.offsetWidth || 1 : 1;
    const x: Spring = { at: 0, velocity: 0 };
    const y: Spring = { at: 0, velocity: 0 };
    const scale: Spring = { at: lift ? pressed : 1, velocity: 0 };
    const target = { x: 0, y: 0, scale: lift?.scale ?? 1 };
    const reduced = prefersReducedMotion();
    let find: Parameters<DragGhost['settle']>[0] | undefined;
    let hidden: HTMLElement | undefined;
    let last: number | undefined;
    let settledAt: number | undefined;
    let frame = 0;

    // 用 visibility：条目的 opacity 带过渡，用它隐藏会和副本叠出重影
    const hide = (item: HTMLElement) => {
        if (hidden !== item) hidden?.style.removeProperty('visibility');
        hidden = item;
        item.style.visibility = 'hidden';
    };
    const paint = () => { ghost.style.transform = `translate3d(${x.at}px, ${y.at}px, 0) scale(${scale.at})`; };
    const remove = () => {
        cancelAnimationFrame(frame);
        ghost.remove();
        hidden?.style.removeProperty('visibility');
    };
    const tick = (now: number) => {
        const seconds = last === undefined ? 1 / 60 : Math.min((now - last) / 1000, 1 / 15);
        last = now;
        if (find) {
            const item = find();
            // 桌面卸载了，或者条目所在的页没有渲染
            if (!item) return remove();
            hide(item);
            Object.assign(target, rectOffset(rect, item.getBoundingClientRect()));
            settledAt ??= now;
        }
        if (reduced) {
            Object.assign(x, { at: target.x, velocity: 0 });
            Object.assign(y, { at: target.y, velocity: 0 });
            Object.assign(scale, { at: target.scale, velocity: 0 });
        } else {
            stepSpring(x, target.x, find ? SETTLE : FOLLOW, seconds);
            stepSpring(y, target.y, find ? SETTLE : FOLLOW, seconds);
            stepSpring(scale, target.scale, find ? SETTLE : LIFT, seconds);
        }
        paint();
        const still = Math.hypot(x.at - target.x, y.at - target.y) < 0.5 && Math.hypot(x.velocity, y.velocity) < 20
            && Math.abs(scale.at - target.scale) < 0.004;
        if (settledAt !== undefined && (still || now - settledAt > SETTLE_LIMIT_MS)) {
            remove();
            // 副本不带名字和删除角标，落稳后让它们淡入
            hidden?.querySelectorAll(':scope > button > span, .launcher-widget-remove')
                .forEach(part => part.animate?.([{ opacity: 0 }, {}], 180));
            return;
        }
        frame = requestAnimationFrame(tick);
    };

    paint();
    document.body.appendChild(ghost);
    hide(element);
    // 先按原样排一次，再加类名，阴影和名字才会过渡而不是直接变
    void ghost.offsetWidth;
    ghost.classList.add('is-flying');
    if (lift) ghost.classList.add('is-lifted');
    frame = requestAnimationFrame(tick);

    return {
        follow: (nextX, nextY) => { target.x = nextX; target.y = nextY; },
        settle: next => {
            find = next;
            // 让位的条目此刻已经在新位置重建好，等到下一帧再藏会闪出一帧重影
            const item = next();
            if (item) hide(item);
            target.scale = 1;
            ghost.classList.remove('is-lifted');
        },
        remove,
    };
}
