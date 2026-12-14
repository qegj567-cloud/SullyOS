import { createExtraMotion } from './extraMotion.js';
import { firstReactions, moreReactions, thirdReactions } from './stickerCatalog';
import { loadPetRuntime, type Project } from './runtime';
import { createMotion } from './reactionMotion.js';

import { prepareDrawing } from './drawParts';

async function decode(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

async function loadLayer(source: string) {
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
  try {
    return await decode(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareReactions(project: Project, sully: boolean, signal: AbortSignal) {
  signal.throwIfAborted();
  const hideFace = project.hideFace === true;
  const runtime = await loadPetRuntime();
  signal.throwIfAborted();
  const { sources, tone, eyeColors, browColors } = await runtime.stickerLayers(project);
  signal.throwIfAborted();
  if (sully) {
    const { default: exclusive } = await import('./sullyReactions.json');
    delete sources.eyes;
    Object.assign(sources, exclusive);
  }
  // Some original sticker packs supply separate eye and mouth images.
  // Keep their hair layers and the user's face accessories.
  if (hideFace) {
    for (const key of ['eyes', 'brows', 'sclera', 'iris', 'lid', 'glint', 'mouth']) delete sources[key];
  }
  signal.throwIfAborted();
  const images: Record<string, HTMLImageElement> = {};
  const layers = Object.entries(sources);
  for (let i = 0; i < layers.length; i += 3) {
    signal.throwIfAborted();
    await Promise.all(
      layers.slice(i, i + 3).map(async ([key, source]) => {
        images[key] = await loadLayer(source);
      }),
    );
  }
  signal.throwIfAborted();
  const drawPart = prepareDrawing(tone, sully ? ['#b56bae', '#b56bae'] : eyeColors, browColors);
  function layerPainter(c: CanvasRenderingContext2D) {
    return function paint(ids: string | number | (string | number)[]) {
      for (const k of Array.isArray(ids) ? ids : [ids]) {
        const img = images[k];
        if (!img) {
          drawPart(c, String(k));
          continue;
        }
        c.save();
        if (['torso', 'coatBack', 'back2', 'back1', 'earhair'].includes(String(k))) {
          c.beginPath();
          c.rect(-60, -60, 520, 381);
          c.clip();
        }
        c.drawImage(img, -60, -60, 520, 520);
        c.restore();
      }
    };
  }
  const first = createMotion(layerPainter, hideFace);
  const more = createExtraMotion(layerPainter, tone, hideFace);
  return (scene: number, phase: number) => {
    if (scene < firstReactions.length) return first(scene, phase);
    const index = scene - firstReactions.length;
    if (index < moreReactions.length) return more(index, phase);
    return more(thirdReactions[index - moreReactions.length].pose, phase);
  };
}
