// Prepaint only the static, size-independent noise surfaces. Keep the editable
// SVGs in the preset. Matching by content also covers previously installed CSS.
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const dir = new URL('../presets/chat/', import.meta.url);
const css = await readFile(new URL('silver-halo.css',dir), 'utf8');
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge',headless:true});
try {
    const page = await browser.newPage();
    await page.route(/^https?:/, route => route.abort());
    const surfaces = [];
    for (const [, name, encoded] of css.matchAll(/--halo-(night|psyche|pay):\s*url\("data:image\/svg\+xml,([^"]+)"\)/g)) {
        const svg = decodeURIComponent(encoded);
        const [, w, h] = svg.match(/viewBox="0 0 (\d+) (\d+)" preserveAspectRatio="none"/);
        if (!svg.includes('<feTurbulence')) throw Error('Check the new artwork for ' + name);
        const url = await page.evaluate(async ({src,w,h}) => {
            const image = new Image();
            image.src = src;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = w * 2; canvas.height = h * 2;
            const ctx = canvas.getContext('2d', {willReadFrequently:true});
            ctx.drawImage(image,0,0,canvas.width,canvas.height);
            return canvas.toDataURL('image/webp',.96);
        }, {src:'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'), w,h});
        if (!url.startsWith('data:image/webp;base64,')) throw Error('No WebP encoder');
        surfaces.push({name,size:Buffer.byteLength(svg),sha256:createHash('sha256').update(svg).digest('hex'),url});
        console.log(name, w,h, url.length);
    }
    if (surfaces.length !== 3) throw Error('Expected three silver halo surfaces');
    await writeFile(new URL('silver-halo-textures.generated.json',dir), JSON.stringify(surfaces,null,2)+'\n');

    // The circular lines between these two stacks remain the author's SVG.
    // These gradients use explicit percentage radii, so resizing their raster
    // preserves the stops at every portrait aspect ratio. No screen-size cache.
    const stack = css.match(/\.sully-chat-root\s*\{[^{}]*?\bbackground:\s*([^;]+?var\(--halo-orbits\)[^;]+?)\s*!important;/)?.[1];
    const parts = stack?.split(/,\s*var\(--halo-orbits\) center \/ 100% 100% no-repeat,\s*/);
    if (parts?.length !== 2) throw Error('Review the Silver Halo backdrop');
    await page.setViewportSize({width: 236, height: 418});
    const backdrop = {stack: stack.replace(/\s+/g, ' '), front: '', back: ''};
    for (const [index, layer] of parts.entries()) {
        await page.setContent('<style>html { background:' + layer + ' }</style>');
        const png = await page.screenshot({omitBackground: true});
        const url = await page.evaluate(async src => {
            const image = new Image();
            image.src = src;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.width; canvas.height = image.height;
            canvas.getContext('2d').drawImage(image, 0, 0);
            return canvas.toDataURL('image/webp', .94);
        }, 'data:image/png;base64,' + png.toString('base64'));
        if (!url.startsWith('data:image/webp;base64,')) throw Error('No WebP encoder');
        backdrop[index ? 'back' : 'front'] = url;
    }
    await writeFile(new URL('silver-halo-backdrop.generated.json',dir), JSON.stringify(backdrop,null,2)+'\n');
} finally { await browser.close(); }
