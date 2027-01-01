import cloud from '../../presets/chat/snow-knit/cloud.svg?raw';
import blush from '../../presets/chat/snow-knit/blush.svg?raw';

// Only the two original nine-slice bubbles are size-independent. A new
// drawing or a different slicing scheme must continue to use the source SVG.
const surfaces = [
    { selector: '.sully-bubble-ai.sully-bubble-tail-visible', svg: cloud, cuts: '21 26 23 31 fill', scaled: '63 78 69 93 fill' },
    { selector: '.sully-bubble-user.sully-bubble-tail-visible', svg: blush, cuts: '21 31 23 26 fill', scaled: '63 93 69 78 fill' },
];
const cached = new Map<string, Promise<string>>();
function raster(svg: string) {
    let result = cached.get(svg);
    if (!result) {
        result = (async () => {
            const image = new Image();
            image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth * 3;
            canvas.height = image.naturalHeight * 3;
            const ctx = canvas.getContext('2d');
            if (!ctx || !canvas.width || !canvas.height) throw Error('No bubble surface');
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            const url = canvas.toDataURL();
            if (!url.startsWith('data:image/png')) throw Error('No bubble encoder');
            return url;
        })();
        cached.set(svg, result);
        result.catch(() => cached.delete(svg));
    }
    return result;
}

export async function paintSnowBubbles(sheet: CSSStyleSheet, loaded: Map<string, Blob>, current: () => boolean) {
    for (const rule of Array.from(sheet.cssRules)) {
        const {selectorText, style} = rule as CSSStyleRule;
        const spec = surfaces.find(s => s.selector === selectorText);
        if (!spec || style.borderImageSlice !== spec.cuts) continue;
        const url = style.borderImageSource.match(/^url\("([^"]+)"\)$/)?.[1];
        if (!url) continue;
        const raw = url.startsWith('data:image/svg+xml;base64,') && url.length < 1800
            ? atob(url.slice(url.indexOf(',') + 1)) : await loaded.get(url)?.text();
        if (!raw || raw.trim().replace(/\r\n/g, '\n') !== spec.svg.trim().replace(/\r\n/g, '\n')) continue;
        const png = await raster(spec.svg);
        if (!current()) return;
        style.setProperty('border-image-source', 'url("' + png + '")', style.getPropertyPriority('border-image-source'));
        style.setProperty('border-image-slice', spec.scaled, style.getPropertyPriority('border-image-slice'));
    }
}
