import {resolveObjectURL} from 'node:buffer';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {prepareReactions} from './prepareReactions';
import {reactions} from './stickerCatalog';

// Trace both branches of the real workshop renderer. A missing image normally
// falls through to the hand-drawn sheet, which includes entire alternate faces.
const layers = vi.hoisted((): string[] => []);
vi.mock('./runtime', () => ({
  loadPetRuntime: async () => ({
    stickerLayers: async () => ({sources: {skin:'skin', faceWear:'faceWear', fronthair:'fronthair'}}),
  }),
}));
vi.mock('./sullyReactions.json', () => ({
  default: {mouth:'mouth', iris:'iris', brows:'brows', earhair:'earhair'},
}));
vi.mock('./drawParts', () => ({
  prepareDrawing: () => (_ctx: unknown, key: string) => layers.push(key),
}));

beforeEach(() => {
  vi.stubGlobal('Image', class {
    src = '';
    async decode() {this.src = await resolveObjectURL(this.src)!.text();}
  });
  vi.stubGlobal('Path2D', class {});
  const ctx = {
    ...Object.fromEntries(('save restore translate rotate scale setTransform clearRect beginPath closePath ' +
      'rect roundRect ellipse arc clip fill stroke moveTo lineTo quadraticCurveTo').split(' ').map(k => [k, () => {}])),
    createLinearGradient: () => ({addColorStop() {}}),
    drawImage(image: {src: string}) {layers.push(image.src);},
    set strokeStyle(color: string) {if (color === '#ff8692') layers.push('blush');},
  };
  vi.stubGlobal('document', {createElement: () => ({getContext: () => ctx})});
});
afterEach(() => vi.unstubAllGlobals());

function trace(draw: Awaited<ReturnType<typeof prepareReactions>>, index: number) {
  layers.length = 0;
  const scene = reactions[index];
  draw(index, scene.start / scene.frames);
  return layers.slice();
}

it('隐藏五官覆盖所有动作的原眼、手绘表情、腮红和泪滴，保留面具、手和道具', async () => {
  const signal = new AbortController().signal;
  const normal = await prepareReactions({}, false, signal);
  const hidden = await prepareReactions({hideFace:true}, false, signal);
  const expressions = new Set((
    'eyes brows sclera iris lid glint mouth sl sr sm weep dropR morningEyes dozeEyes hugFace sweetSmile ' +
    'smallFrown singEyes hugEyes dizzyEyes 13 34 70 90 135 155 s0 s1 s2 s3 s4 s5 blush'
  ).split(' '));
  const facial = (key: string) => expressions.has(key) || key.startsWith('reaction-face-');
  for (const [i, scene] of reactions.entries()) {
    const before = trace(normal, i);
    expect(before.some(facial), scene.name).toBe(true);
    const after = trace(hidden, i);
    expect(after, scene.name).toEqual(before.filter(key => !facial(key)));
    expect(after, scene.name).toEqual(expect.arrayContaining(['skin', 'fronthair', 'faceWear']));
  }
});

it('旧表情导出也严格按布尔值隐藏，不被专属眼嘴覆盖', async () => {
  const native = reactions.findIndex(scene => scene.pose === 'reaction-melon');
  for (const hideFace of [undefined, false, 'true', true]) {
    const draw = await prepareReactions({hideFace}, true, new AbortController().signal);
    const painted = trace(draw, native);
    expect(painted).toEqual(expect.arrayContaining(['earhair', 'faceWear', '120', '121', '122']));
    for (const key of ['iris', 'mouth', 'brows']) expect(painted.includes(key)).toBe(hideFace !== true);
  }
});
