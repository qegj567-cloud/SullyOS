/** 把报告的一页变成图片：单页分享和「按板块保存」共用。 */
import type { YearPhoto } from '../../utils/yearReview/photo';
import { renderYearPoster } from '../../utils/yearReview/renderPoster';

async function capturePage(target: HTMLElement) {
    const { default: capture } = await import('html2canvas');
    // html2canvas 量基线时往本页 body 末尾插一个带 img 的探针；全局样式把 img 设成 block 后量出来偏大，
    // 文字整体画低，字越大低得越多，大字会压到下面一行。截图期间把探针里的 img 改回行内。
    const baselineFix = document.createElement('style');
    baselineFix.textContent = 'body > div:last-child img { display: inline-block !important; }';
    document.head.appendChild(baselineFix);
    // 整页雪景铺在截图范围外面，截图时搬进克隆节点，上下各让出原来多铺的那一段，存下来和屏幕上看到的对得上
    const backdrop = target.closest('.yr-snowy')?.querySelector<HTMLElement>(':scope > .yr-backdrop');
    const view = target.parentElement?.getBoundingClientRect();
    const around = backdrop?.getBoundingClientRect();
    return capture(target, {
        backgroundColor: backdrop ? getComputedStyle(backdrop.parentElement!).backgroundColor : '#f5f6f4', logging: false, useCORS: true, scale: 3,
        // 克隆出来的节点会把翻页的淡入动画从头再放一遍，截到的是半透明的样子
        onclone: (doc, element) => {
            const still = doc.createElement('style');
            still.textContent = '.yr-snowy *, .yr-snowy *::before { animation: none !important; transition: none !important; }';
            doc.head.appendChild(still);
            // SVG 单独画成一张图，用的是截图那一刻写进去的行内样式，动画走到一半的虚线和透明度要改回来
            element.querySelectorAll<SVGElement>('.yr-axon').forEach(node => { node.style.strokeDasharray = 'none'; });
            element.querySelectorAll<SVGElement>('.yr-lamp').forEach(node => { node.style.opacity = '1'; });
            element.querySelector('.yr-snow')?.remove();
            element.querySelector('.yr-signal')?.remove();
            const scenery = doc.querySelector<HTMLElement>('.yr-snowy > .yr-backdrop');
            if (!scenery || !view || !around) return;
            scenery.querySelector('.yr-flight')?.remove();
            scenery.querySelector<SVGElement>('.yr-parked')?.style.setProperty('opacity', '1');
            scenery.style.top = `${around.top - view.top}px`;
            scenery.style.bottom = `${view.bottom - around.bottom}px`;
            Object.assign(element.style, { position: 'relative', zIndex: '0' });
            element.prepend(scenery);
        },
    }).finally(() => baselineFix.remove());
}

/** 等小人和头像都画好再截。live 变成 false（面板关了）就不截了，返回 null。 */
export async function makePageImage(target: HTMLElement, photo: YearPhoto, live: () => boolean): Promise<HTMLCanvasElement | null> {
    // 小人的姿势图还在画就等一等，最多 8 秒，画不出来会自己退回缩略图
    for (let i = 0; i < 80 && live() && target.querySelector('[data-perch-pending]'); i++) await new Promise(resolve => setTimeout(resolve, 100));
    // 头像这类图片没解码完就截，会截出空白；坏图不拦着，按缺图截
    await Promise.all(Array.from(target.querySelectorAll('img'), img => img.decode().catch(() => undefined)));
    if (!live()) return null;
    return target.matches('.yr-poster') ? renderYearPoster(target, photo) : capturePage(target);
}

export async function canvasBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, .85));
    if (!blob) throw new Error('empty image');
    return blob;
}
