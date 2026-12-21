// @vitest-environment jsdom
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';

const studio = resolve('public/like520/vector-studio');
const load = (name: string) => import(resolve(studio, name + '.js').replaceAll('\\', '/'));
const whites = ['left-white', 'right-white'];

// jsdom has no SVG transform engine. Compare the actual paths, styles and
// exported layers with identity transforms instead of testing placement.
beforeEach(() => {
  vi.stubGlobal('DOMMatrix', class {
    a=1; b=0; c=0; d=1; e=0; f=0;
    translate(){return this;}
    scale(){return this;}
    rotate(){return this;}
    multiply(){return this;}
    inverse(){return this;}
    transformPoint(p: DOMPoint){return p;}
    toString(){return 'matrix(1 0 0 1 0 0)';}
  });
  vi.stubGlobal('DOMPoint', class {
    constructor(public x: number, public y: number) {}
    matrixTransform(){return this;}
  });
  vi.stubGlobal('fetch', async (url: string) => {
    const name = new URL(url).pathname.split('/').pop()!;
    return {ok:true, json:async () => JSON.parse(readFileSync(resolve(studio, 'pieces', name), 'utf8'))};
  });
});
afterEach(() => {vi.unstubAllGlobals();});

it('新建 Sully 沿用 V18 发型，眼白设置能还原，旧造型和其他角色不会自动套用', async () => {
  const {createSullyProject} = await load('sullyLook');
  const {loadPetAssets} = await load('vectorAssets');
  const {readSavedProject, readProject} = await load('geometry');
  const draft = createSullyProject();
  const {catalog} = await loadPetAssets(draft);
  const current = readSavedProject(JSON.parse(JSON.stringify(draft)), catalog);
  expect(current.version).toBe(18);
  expect(current.selected.fronthair).toBe('fronthair_sully');
  for (const key of whites) {
    expect(current.edits.eyes_sully[key]).toEqual({margin:-8, flank:-27, softThroughHair:true});
    delete draft.edits.eyes_sully[key];
  }
  const previous = readSavedProject(draft, catalog);
  for (const key of whites) expect(previous.edits.eyes_sully[key]).toBeUndefined();
  const custom = {margin:-3, flank:14};
  draft.edits.eyes_sully['left-white'] = {...custom, softThroughHair:'false'};
  draft.edits.eyes_01 = {'right-white':{...custom, softThroughHair:true}};
  const edited = readProject(draft, catalog);
  expect(edited.edits.eyes_sully['left-white']).toEqual(custom);
  expect(edited.edits.eyes_01['right-white']).toEqual(custom);
});

it('只压低遮发区眼白的亮度，实时造型和表情共用透叠，眼珠及睫毛保持原样', async () => {
  const {createSullyProject, stickerLayers} = await load('petRuntime');
  const {createPetScene} = await load('petScene');
  const {loadPetAssets} = await load('vectorAssets');
  const {readSavedProject} = await load('geometry');
  const draft = createSullyProject();
  const {catalog, figures} = await loadPetAssets(draft);
  const project = readSavedProject(draft, catalog);
  const scene = createPetScene({project, catalog, figureData:{...figures,previousHair:true}}).scene({scope:'all'});
  const overlay = scene.querySelector('[data-eyes-over-hair] > use');
  expect(overlay.getAttribute('style')).toContain('--through-sclera:.15');
  expect(overlay.getAttribute('opacity')).toBe('0.4');
  const {sources} = await stickerLayers(project);
  expect(sources.eyes).not.toContain('--through-sclera:');
  expect(sources.throughEyes).toContain('--through-sclera:.15');
  expect((await stickerLayers({...project, eyesOverHair:false})).sources.throughEyes).toBeUndefined();
  for (const key of whites) delete draft.edits.eyes_sully[key];
  const old = (await stickerLayers(draft)).sources;
  expect(old.eyes).not.toContain('var(--through-sclera');
  const parse = (xml: string) => new DOMParser().parseFromString(xml, 'image/svg+xml');
  const before = parse(old.eyes), after = parse(sources.eyes);
  for (const key of whites) {
    const selector = '[data-piece="'+key+'"]';
    const white = after.querySelector(selector)!;
    const original = before.querySelector(selector)!;
    expect(white.getAttribute('style')).toBe('opacity:var(--through-sclera,1)');
    expect(white.querySelector('path')!.getAttribute('d')).not.toBe(original.querySelector('path')!.getAttribute('d'));
    white.remove();
    original.remove();
  }
  expect(after.documentElement.outerHTML).toBe(before.documentElement.outerHTML);
});
