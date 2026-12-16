// @vitest-environment jsdom
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {expect, it} from 'vitest';

const studio = resolve('public/like520/vector-studio');
const load = (name: string) => import(resolve(studio, name + '.js').replaceAll('\\', '/'));
const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="472" height="472" viewBox="0 0 472 472">${body}</svg>`;
const shelf = (...images: string[]) => ({fronthair: {selected: 0, items: images.map(png => ({
  name: '手绘前发', png, bounds: [0, 0, 472, 472], mount: [1, 0, 0, 1, 0, 0],
}))}});

it('round-trips hand-drawn fills and strokes alongside existing PNG artwork', async () => {
  const {cleanSvg, svgData} = await load('vectorArtwork');
  const {readArtwork} = await load('customArtwork');
  const drawing = cleanSvg(svg(`
    <path fill="#946c4e" d="M20 40 Q40 10 60 40 L40 60 Z"/>
    <path fill="none" stroke="#38291e" stroke-width="3" stroke-linecap="round" d="M20 40 Q40 10 60 40"/>
  `));
  const vector = svgData(drawing);
  const png = 'data:image/png;base64,' + readFileSync('public/room3d/face/highlight-original-02.png', 'base64');
  const {items} = readArtwork(JSON.parse(JSON.stringify(shelf(vector, png)))).fronthair;
  expect(items[1].png).toBe(png);
  expect(items[0].png).toMatch(/^data:image\/svg\+xml;base64,/);
  const restored = cleanSvg(atob(items[0].png.split(',')[1]));
  expect(restored.querySelector('path[fill="#946c4e"]')?.getAttribute('d')).toContain('Q');
  expect(restored.querySelector('path[stroke="#38291e"]')?.getAttribute('stroke-width')).toBe('3');
});

it('expands repeated SVG stickers with independent gradient and shape references', async () => {
  const {cleanSvg, svgData, expandVectorImages} = await load('vectorArtwork');
  const source = svgData(cleanSvg(svg(`
    <defs><linearGradient id="ink">
      <stop offset="0" stop-color="#38291e"/><stop offset="1" stop-color="#cab6a7"/>
    </linearGradient></defs>
    <path id="lock" fill="url(#ink)" d="M0 0 L10 30 L20 0 Z"/>
    <use href="#lock" x="20"/>
  `)));
  const copy = `<g><image width="472" height="472" href="${source}"/></g>`;
  const root = new DOMParser().parseFromString(svg(copy + copy), 'image/svg+xml').querySelector('svg')!;
  expandVectorImages(root);
  expect(root.querySelector('image')).toBeNull();
  const ids = Array.from(root.querySelectorAll('[id]'), el => el.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const group of root.children) {
    const gradient = group.querySelector('linearGradient')!;
    const path = group.querySelector('path')!;
    expect(gradient.querySelectorAll('stop')).toHaveLength(2);
    expect(path.getAttribute('fill')).toBe(`url(#${gradient.id})`);
    expect(group.querySelector('use')?.getAttribute('href')).toBe('#' + path.id);
  }
});

it('keeps editor-exported gradients and Chinese layer names through cropping and project reload', async () => {
  const {vectorFile, cropVector, readVector} = await load('vectorArtwork');
  const file = svg('<defs><style>.发片{fill:url(#发色)}</style><linearGradient id="发色"><stop stop-color="#482719"/></linearGradient></defs>' +
    '<g id="图层_1" style="enable-background:new 0 0 472 472;"><path class="发片" d="M70 90h20v10z"/></g>');
  const data = await vectorFile({size:file.length, text:async()=>file});
  const stored = cropVector(data, [70,90,90,100]);
  const source = Buffer.from(readVector(stored).split(',')[1],'base64').toString();
  expect(source).toContain('viewBox="70 90 20 10"');
  expect(source).toContain('id="图层_1"');
  expect(source).toContain('fill="url(#发色)"');
  expect(source).not.toContain('<style');
});

it.each([
  '<script>void 0</script>',
  '<path d="M0 0 L1 1" onclick="void 0"/>',
  '<image href="https://example.invalid/pixel.png" width="10" height="10"/>',
  '<path fill="url(https://example.invalid/paint.svg#p)"/>',
  '<animate attributeName="fill" to="red"/>',
  '<foreignObject width="20" height="20"/>',
  '<use href="#missing"/>',
  '<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>',
])('rejects unsafe artwork from files and saved projects alike (%s)', async node => {
  const {cleanSvg} = await load('vectorArtwork');
  const {readArtwork} = await load('customArtwork');
  const text = svg('<path fill="#946c4e" d="M0 0 L10 30 L20 0 Z"/>' + node);
  expect(() => cleanSvg(text)).toThrow();
  expect(() => readArtwork(shelf('data:image/svg+xml;base64,' + btoa(text)))).toThrow();
});
