import { createExtraMotion } from './extraMotion.js';
import { firstReactions, moreReactions, thirdReactions } from './stickerCatalog';
import { loadPetRuntime, type Project } from './runtime';
import { createMotion } from './reactionMotion.js';

import { prepareDrawing } from './drawParts';
import { hiddenFeatures } from './faceVisibility';

const nativeEyes = ['eyes', 'sclera', 'iris', 'lid', 'glint'];
const featureLayers = {
  eyes: [...nativeEyes,'sl','sr','morningEyes','weep','dropR','singEyes','dizzyEyes'],
  brows: ['brows'],
  nose: ['nose'],
  mouth: ['mouth','sm','90','sweetSmile','smallFrown'],
  effects: ['s0','s1','s2','s3','s4','s5','dropR'],
};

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

function clipPortrait(ctx:CanvasRenderingContext2D) {
  ctx.beginPath();
  ctx.rect(-60, -60, 520, 381);
  ctx.clip();
}

export async function prepareReactions(project: Project, sully: boolean, signal: AbortSignal) {
  signal.throwIfAborted();
  const hidden = new Set(hiddenFeatures(project));
  const skip = new Set([...hidden].flatMap(key=>featureLayers[key]));
  const hideFace = project.hideFace === true;
  const runtime = await loadPetRuntime();
  signal.throwIfAborted();
  const { sources, tone, eyeColors, browColors, eyesOverHair, browsOverHair } = await runtime.stickerLayers(project);
  signal.throwIfAborted();
  if (sully) {
    const { default: exclusive } = await import('./sullyReactions.json');
    delete sources.eyes;
    delete sources.throughEyes;
    Object.assign(sources, exclusive);
  }
  // Some original sticker packs supply separate eye and mouth images.
  // Keep their hair layers and the user's face accessories.
  for (const key of skip) delete sources[key];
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
  const drawPart = prepareDrawing(tone, sully ? ['#b56bae', '#b56bae'] : eyeColors, browColors, hidden);
  // Share a single transparent layer between the two sticker sizes. Capture
  // the live blink and gaze transforms, not the face from an earlier frame.
  const throughHair = eyesOverHair && images.fronthair;
  const throughLayers = browsOverHair ? [...nativeEyes, 'brows'] : nativeEyes;
  let eyes: CanvasRenderingContext2D | null | undefined;
  function layerPainter(c: CanvasRenderingContext2D) {
    let captured = false;
    return function paint(ids: string | number | (string | number)[]) {
      for (const k of Array.isArray(ids) ? ids : [ids]) {
        if (skip.has(String(k))) continue;
        const img = images[k];
        if (!img) {
          drawPart(c, String(k));
          continue;
        }
        c.save();
        if (['torso', 'coatBack', 'back2', 'back1', 'earhair'].includes(String(k))) {
          clipPortrait(c);
        }
        c.drawImage(img, -60, -60, 520, 520);
        if (throughHair && throughLayers.includes(String(k))) {
          if (eyes === undefined) eyes = document.createElement('canvas').getContext('2d');
          if (eyes) {
            if (!captured) {
              if (eyes.canvas.width < c.canvas.width) eyes.canvas.width = c.canvas.width;
              if (eyes.canvas.height < c.canvas.height) eyes.canvas.height = c.canvas.height;
              eyes.setTransform(1, 0, 0, 1, 0, 0);
              eyes.clearRect(0, 0, eyes.canvas.width, eyes.canvas.height);
            }
            eyes.setTransform(c.getTransform());
            eyes.drawImage(k === 'eyes' ? images.throughEyes ?? img : img, -60, -60, 520, 520);
            captured = true;
          }
        } else if (k === 'earhair' && captured && eyes) {
          // Side locks obscure the moving eyes even where the fringe overlaps.
          // Use the same swing, crop and scale as the visible hair on this frame.
          eyes.save();
          eyes.setTransform(c.getTransform());
          clipPortrait(eyes);
          eyes.globalCompositeOperation = 'destination-out';
          eyes.drawImage(img, -60, -60, 520, 520);
          eyes.restore();
        } else if (k === 'fronthair' && captured && eyes) {
          // Only the part behind the moving fringe shows through. A single
          // opacity pass keeps brows, sclera, iris and glint together at 40%.
          eyes.setTransform(c.getTransform());
          eyes.globalCompositeOperation = 'destination-in';
          eyes.drawImage(img, -60, -60, 520, 520);
          eyes.globalCompositeOperation = 'source-over';
          c.setTransform(1, 0, 0, 1, 0, 0);
          c.globalAlpha *= 0.4;
          c.drawImage(eyes.canvas, 0, 0);
          captured = false;
        }
        c.restore();
      }
    };
  }
  const first = createMotion(layerPainter, hideFace);
  const more = createExtraMotion(layerPainter, tone, hideFace, hidden.has('effects'), hidden.has('eyes'));
  return (scene: number, phase: number) => {
    if (scene < firstReactions.length) return first(scene, phase);
    const index = scene - firstReactions.length;
    if (index < moreReactions.length) return more(index, phase);
    return more(thirdReactions[index - moreReactions.length].pose, phase);
  };
}
