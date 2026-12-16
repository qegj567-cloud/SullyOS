import type { Live2DTouchFrame } from './live2dTouchGeometry';
import type { AvatarTouchRegion } from '../types';
import { LIVE2D_TOUCH_ZONE_COLORS, LIVE2D_TOUCH_ZONE_LABELS, pickLive2DTouch, sampleLive2DTouch } from './live2dTouchGeometry';
import type { AvatarTouchZone } from './avatarTouch';

type Point = { x: number; y: number };
type StageScreenTransform = { getScreenCTM(): Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'> | null };

/** Convert viewport CSS pixels into the stage's untransformed SVG pixel grid. */
export function clientToStagePoint(stage: StageScreenTransform | null, clientX: number, clientY: number): Point | null {
  const matrix = stage?.getScreenCTM();
  if (!matrix) return null;
  const { a, b, c, d, e, f } = matrix;
  const determinant = a * d - b * c;
  if (!Number.isFinite(determinant) || determinant === 0) return null;
  const x = clientX - e, y = clientY - f;
  return { x: (d * x - c * y) / determinant, y: (a * y - b * x) / determinant };
}

interface ProjectedModel {
  internalModel: { originalWidth: number; originalHeight: number; localTransform: { apply(point: Point, out: Point): Point } };
  toModelPosition(point: Point, out: Point): Point;
  toGlobal(point: Point, out: Point): Point;
}
export function live2DLocalPoint(model: ProjectedModel, x: number, y: number) {
  const point = model.toModelPosition({ x, y }, { x: 0, y: 0 });
  return { x: point.x / model.internalModel.originalWidth, y: point.y / model.internalModel.originalHeight };
}
/** Matrix from the normalized model canvas to stage CSS pixels, including anchor, layout and camera. */
export function live2DTouchProjection(model: ProjectedModel) {
  const internal = model.internalModel;
  const project = (x: number, y: number) => {
    const local = internal.localTransform.apply({ x, y }, { x: 0, y: 0 });
    return model.toGlobal(local, { x: 0, y: 0 });
  };
  const origin = project(0, 0), right = project(internal.originalWidth, 0), bottom = project(0, internal.originalHeight);
  return { a: right.x - origin.x, b: right.y - origin.y, c: bottom.x - origin.x, d: bottom.y - origin.y, x: origin.x, y: origin.y };
}
const palette = Object.fromEntries(Object.entries(LIVE2D_TOUCH_ZONE_COLORS).map(([zone, color]) =>
  [zone, [parseInt(color.slice(1,3),16), parseInt(color.slice(3,5),16), parseInt(color.slice(5,7),16)]])) as Record<AvatarTouchZone, number[]>;

/** Bounded, editor-only mask. Sample on screen so zooming also increases calibration detail. */
export function paintLive2DTouchOverlay(canvas: HTMLCanvasElement, mask: HTMLCanvasElement, model: ProjectedModel, frame: Live2DTouchFrame, regions: AvatarTouchRegion[], includeAuto: boolean, previewIds?: ReadonlySet<string> | null) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const ctx = canvas.getContext('2d'), scratch = mask.getContext('2d');
  if (!ctx || !scratch) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const scale = Math.min(1, 230 / Math.max(w, h));
  const mw = Math.max(1, Math.round(w * scale)), mh = Math.max(1, Math.round(h * scale));
  if (mask.width !== mw || mask.height !== mh) { mask.width = mw; mask.height = mh; }
  const img = scratch.createImageData(mw, mh);
  const o = live2DLocalPoint(model, 0, 0), right = live2DLocalPoint(model, w, 0), bottom = live2DLocalPoint(model, 0, h);
  const ax = (right.x - o.x) / mw, ay = (right.y - o.y) / mw;
  const bx = (bottom.x - o.x) / mh, by = (bottom.y - o.y) / mh;
  const anchors = new Map<AvatarTouchZone, { x: number; y: number; length: number }>();
  for (let y = 0; y < mh; y++) {
    let run = 0, last: AvatarTouchZone | undefined;
    for (let x = 0; x < mw; x++) {
      const mx = o.x + (x + .5) * ax + (y + .5) * bx, my = o.y + (x + .5) * ay + (y + .5) * by;
      const hit = regions.length ? pickLive2DTouch(frame, regions, { x: mx, y: my }) : sampleLive2DTouch(frame, mx, my);
      if (!hit || (!includeAuto && hit.source !== 'live2d-custom-region') || (previewIds?.size && (!hit.elementId || !previewIds.has(hit.elementId)))) {
        last = undefined;
        continue;
      }
      const rgb = palette[hit.zone], i = (y * mw + x) * 4;
      img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; img.data[i + 3] = 108;
      run = hit.zone === last ? run + 1 : 1;
      last = hit.zone;
      if ((anchors.get(hit.zone)?.length ?? 4) < run) anchors.set(hit.zone, { x: x - run / 2, y, length: run });
    }
  }
  scratch.putImageData(img, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(mask, 0, 0, w, h);
  ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3;
  for (const [zone, point] of anchors) {
    const label = LIVE2D_TOUCH_ZONE_LABELS[zone];
    const x = point.x / mw * w, y = point.y / mh * h;
    ctx.strokeStyle = '#15151c'; ctx.strokeText(label, x, y);
    ctx.fillStyle = '#ffffff'; ctx.fillText(label, x, y);
  }
}
