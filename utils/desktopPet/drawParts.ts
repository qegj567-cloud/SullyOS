// Keep the SVG coordinates independent of the export scale.
import sheet from './handDrawn.svg?raw';
import type { FaceFeature } from './faceVisibility';

const palms = new Set('168 154 153 138 136 121 120 106 105 87 86 72 71 52 rh 31 30 9 8'.split(' '));
const eyeBands: Record<string, [number, number]> = {
  'reaction-face-0': [89, 234],
  'reaction-face-1': [0, 143],
  'reaction-face-2': [92, 211],
  'reaction-face-3': [110, 210],
  'reaction-face-4': [70, 164],
};
const crops: Record<string, [string, number]> = {
  singEyes: ['morningEyes', 87],
  hugEyes: ['hugFace', 63],
  dizzyEyes: ['135', 36],
};
// Each string mirrors the absolute M subpaths of one ink in handDrawn.svg.
// e eyes, b brows, m mouth, f effects, t tears. Keep holes with their parent
// contour so even-odd fills survive a partial hide.
export const faceContours: Record<string, string[]> = {
  '13': ['eem'],
  '34': ['eeffffffmff','ffffffff'],
  '70': ['eem'],
  '135': ['eeeeeeeeeeemffffff'],
  '155': ['eem'],
  dozeEyes: ['bbeefm','m','m','eeffffm'],
  hugFace: ['bbeem'],
  'reaction-face-0': ['bbeem'],
  'reaction-face-1': ['emmm'],
  'reaction-face-2': ['eem','eeeeemmm','eeeem'],
  'reaction-face-3': ['bbttmmm','bbeemmm'],
  'reaction-face-4': ['eem'],
};
const features: Record<string, FaceFeature> = { e:'eyes', b:'brows', m:'mouth', f:'effects', t:'eyes' };
type Ink = {path: Path2D; color: string; tag?: string};
function parseSheet(splitFace: boolean) {
  const result = new Map<string, { box: number[]; inks: Ink[] }>();
  const svg = new DOMParser().parseFromString(sheet, 'image/svg+xml');
  for (const part of svg.querySelectorAll('g[data-box]')) {
    const key = part.id.slice(5);
    result.set(key, {
      box: part.getAttribute('data-box')!.split(' ').map(Number),
      inks: Array.from(part.querySelectorAll('path')).flatMap((node,i): Ink[] => {
        const d = node.getAttribute('d')!, color = node.getAttribute('fill')!;
        const tags = splitFace && faceContours[key]?.[i];
        if (!tags) return [{path:new Path2D(d),color}];
        const contours = d.match(/M[^M]*/g)!;
        return Array.from(new Set(tags), tag => ({
          path:new Path2D(contours.filter((_,j)=>tags[j]===tag).join('')), color, tag,
        }));
      }),
    });
  }
  if (!result.size) throw new Error('未能载入表情素材');
  return result;
}
let shapes: ReturnType<typeof parseSheet> | undefined, splitShapes: typeof shapes;
export function prepareDrawing(tone?: string | null, eyes?: string[], brows?: string[], hidden?:ReadonlySet<FaceFeature>) {
  const drawings = hidden?.size ? (splitShapes ??= parseSheet(true)) : (shapes ??= parseSheet(false));
  return (ctx: CanvasRenderingContext2D, key: string) => {
    const crop = crops[key],
      part = drawings.get(crop?.[0] ?? key);
    if (!part) return;
    const [w, h, dx, dy] = part.box;
    const device = key === 'phone' || key === 'game';
    const palm = palms.has(key);
    ctx.save();
    if (palm) {
      const scale = ctx.canvas.width / 400;
      ctx.shadowColor = 'rgba(125,65,68,.25)';
      ctx.shadowBlur = 1.5 * scale;
      ctx.shadowOffsetY = 1.3 * scale;
    }
    if (!key.startsWith('reaction-face-')) ctx.scale(0.5, 0.5);
    if (crop) {
      ctx.translate(-w / 2, -crop[1] / 2);
      ctx.beginPath();
      ctx.rect(0, 0, w, crop[1]);
      ctx.clip();
    } else ctx.translate(dx - (device ? 200 : 0), dy - (device ? 130 : 0));
    for (const { color, path, tag } of part.inks) {
      if (tag && (hidden?.has(features[tag]) || (tag==='t' && hidden?.has('effects')))) continue;
      const band = crop ? [0, crop[1]] : eyeBands[key];
      if (color === '#000000' && band) {
        // Clip the ink path itself. Mouth, eyebrows, sclera and tears retain their own fills.
        ctx.save();
        ctx.clip(path, 'evenodd');
        const [top, bottom] = band;
        ctx.fillStyle = color;
        if (key === 'reaction-face-3' && brows) {
          // The two strokes above the closed lids are the drawn brows.
          ctx.fillStyle = brows[0] || color;
          ctx.fillRect(0, 0, w / 2, top);
          ctx.fillStyle = brows[1] || ctx.fillStyle;
          ctx.fillRect(w / 2, 0, w / 2, top);
          ctx.fillStyle = color;
        } else if (top) ctx.fillRect(0, 0, w, top);
        if (bottom < h) ctx.fillRect(0, bottom, w, h - bottom);
        ctx.fillStyle = eyes?.[0] || '#554559';
        ctx.fillRect(0, top, w / 2, bottom - top);
        ctx.fillStyle = eyes?.[1] || ctx.fillStyle;
        ctx.fillRect(w / 2, top, w / 2, bottom - top);
        ctx.restore();
      } else {
        ctx.fillStyle = palm && tone ? tone : color;
        ctx.fill(path, 'evenodd');
      }
    }
    ctx.restore();
  };
}
