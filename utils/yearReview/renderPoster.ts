import { loadPetRuntime } from '../desktopPet/runtime';
import { photoMembers, type YearPhoto } from './photo';

async function drawBlob(ctx: CanvasRenderingContext2D, blob: Blob, x: number, y: number, w: number, h: number) {
    const url = URL.createObjectURL(blob);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        ctx.drawImage(image, x, y, w, h);
    } finally {
        URL.revokeObjectURL(url);
    }
}

// 直接按海报的原始像素绘制矢量图。页面里的 SVG 和透明桌宠缩略图各自有独立的缩放比例。
export async function renderYearPoster(poster: HTMLElement, photo: YearPhoto): Promise<HTMLCanvasElement> {
    const svg = poster.querySelector<SVGSVGElement>(':scope > svg')?.cloneNode(true) as SVGSVGElement | undefined;
    if (!svg || !poster.offsetWidth) throw Error('missing poster');
    svg.removeAttribute('style');
    svg.removeAttribute('xmlns'); // XMLSerializer 会写入 SVG 命名空间
    const canvas = document.createElement('canvas');
    canvas.width = svg.width.baseVal.value;
    canvas.height = svg.height.baseVal.value;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('canvas unavailable');
    const xml = new XMLSerializer().serializeToString(svg);
    await drawBlob(ctx, new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }), 0, 0, canvas.width, canvas.height);

    const scene = poster.querySelector<HTMLElement>('.yr-scene');
    if (scene) {
        const scale = canvas.width / poster.offsetWidth;
        ctx.scale(scale, scale);
        ctx.translate(scene.offsetLeft, scene.offsetTop);
        // 取静态排版位置，避免把入场动画或某一帧歪头的外接矩形当作人物尺寸。
        const figures = Array.from(scene.querySelectorAll<HTMLElement>('.yr-figure'));
        for (const figure of figures) {
            const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = figure;
            ctx.beginPath();
            ctx.ellipse(x + w / 2, y + h * .95, w * .3, h * .04, 0, 0, Math.PI * 2);
            ctx.fillStyle = '#b3c8bf73';
            ctx.fill();
        }
        const members = photoMembers(photo);
        for (const [index, figure] of figures.entries()) {
            const img = figure.querySelector('img');
            if (!img?.naturalWidth || !img.offsetWidth) throw Error('missing portrait');
            const box = [figure.offsetLeft + img.offsetLeft, figure.offsetTop + img.offsetTop, img.offsetWidth, img.offsetHeight] as const;
            const project = members[index]?.figure.project;
            if (project) {
                try {
                    // 逐个生成，避免同时在内存里保留两张高清透明图。
                    const runtime = await loadPetRuntime();
                    await drawBlob(ctx, await runtime.exportPetPortrait(project), ...box);
                    continue;
                } catch {
                    // 离线缺少部件时仍可用合影已解码的缩略图。
                }
            }
            ctx.drawImage(img, ...box);
        }
    }
    return canvas;
}
