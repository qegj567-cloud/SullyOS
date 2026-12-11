import type { AvatarTouchRegion, Live2DTouchElement, Live2DTouchBinding } from '../types';
import { resolveAvatarTouchRegion, resolveAvatarTouchTarget, partForTouchZone, type AvatarTouchZone } from './avatarTouchParts';
import type { AvatarTouchHit } from './avatarTouch';

export const LIVE2D_TOUCH_ZONE_COLORS: Record<AvatarTouchZone, string> = {
  head: '#f5c86a', face: '#ff8fb7', hand: '#77d9dd', body: '#9ba8ff', other: '#c6cbd5',
};
export const LIVE2D_TOUCH_ZONE_LABELS = { head: '头部', face: '脸', hand: '手臂和手', body: '身体', other: '其他' } as const;
export type Live2DTouchProbe = AvatarTouchHit & { elementId?: string };
type Point = { x: number; y: number };
type Target = Pick<Live2DTouchProbe, 'zone' | 'part' | 'elementId' | 'source' | 'rawAreas'>;
type Mesh = { index: number; elements: Live2DTouchElement[] };
export interface Live2DTouchCatalog { meshes: Mesh[]; elements: Live2DTouchElement[] }
type CubismID = { getString(): { s: string } };
interface TouchInternal {
  originalWidth: number;
  originalHeight: number;
  hitAreas: Record<string, { id: string; index: number }>;
  getDrawableIDs(): string[];
  getDrawableVertices(index: number): Float32Array;
  coreModel: {
    getDrawableParentPartIndex(index: number): number;
    getPartCount(): number;
    getPartId(index: number): CubismID;
    getPartParentPartIndices?(): ArrayLike<number>;
    getDrawableRenderOrders(): ArrayLike<number>;
    getDrawableVertexIndices(index: number): ArrayLike<number>;
    getDrawableVertexUvs(index: number): ArrayLike<number>;
    getDrawableTextureIndex(index: number): number;
    getDrawableOpacity(index: number): number;
    getDrawableDynamicFlagIsVisible(index: number): boolean;
    getDrawableMasks(): ArrayLike<ArrayLike<number>>;
    getDrawableMaskCounts(): ArrayLike<number>;
    getDrawableInvertedMaskBit(index: number): boolean;
  };
}
/** VTS mesh tags are ArtMesh records in the optional Cubism UserData file. */
export async function loadLive2DTouchNames(refs: { DisplayInfo?: string; UserData?: string }) {
  const read = async (url?: string) => {
    if (!url) return null;
    try {
      const response = await fetch(url);
      return response.ok ? await response.json() : null;
    } catch { return null; }
  };
  const [display, user] = await Promise.all([read(refs.DisplayInfo), read(refs.UserData)]);
  const names = new Map<string, string>();
  for (const row of Array.isArray(display?.Parts) ? display.Parts : []) {
    if (typeof row?.Id === 'string' && typeof row.Name === 'string' && row.Name.trim()) names.set('part:' + row.Id, row.Name.trim());
  }
  for (const row of Array.isArray(user?.UserData) ? user.UserData : []) {
    if (row?.Target === 'ArtMesh' && typeof row.Id === 'string' && typeof row.Value === 'string' && row.Value.trim()) {
      names.set('drawable:' + row.Id, row.Value.trim());
    }
  }
  return names;
}

export function buildLive2DTouchCatalog(internal: TouchInternal, names: Map<string, string>): Live2DTouchCatalog {
  const all = new Map<string, Live2DTouchElement>();
  const register = (kind: Live2DTouchElement['kind'], raw: string, name?: string, parentName?: string) => {
    const id = kind + ':' + raw;
    const existing = all.get(id);
    if (existing) return existing;
    const element = { id, kind, name: name || names.get(id) || raw, ...(parentName ? { parentName } : {}) };
    all.set(id, element);
    return element;
  };
  const core = internal.coreModel;
  const parents = core.getPartParentPartIndices?.();
  const parts = Array.from({ length: core.getPartCount() }, (_, index) => core.getPartId(index).getString().s);
  const hitAreas = new Map(Object.entries(internal.hitAreas || {}).map(([name, hit]) => [hit.id, name]));
  const meshes = internal.getDrawableIDs().map((id, index) => {
    const lineage: Live2DTouchElement[] = [];
    const seen = new Set<number>();
    for (let part = core.getDrawableParentPartIndex(index); part >= 0 && parts[part] && !seen.has(part); part = parents?.[part] ?? -1) {
      seen.add(part);
      lineage.push(register('part', parts[part]));
    }
    const elements = [register('drawable', id, undefined, lineage.map(part => part.name).join(' / '))];
    const hitName = hitAreas.get(id);
    if (hitName) elements.push(register('hitArea', id, hitName));
    return { index, elements: [...elements, ...lineage] };
  });
  return { meshes, elements: [...all.values()] };
}

type Atlas = { width: number; height: number; alpha: Uint8Array };
/** Keep only a bounded alpha channel for taps and calibration. Pixi owns the source textures. */
export function readTouchAtlas(source?: CanvasImageSource): Atlas | null {
  if (!source) return null;
  const image = source as HTMLImageElement;
  const originalWidth = image.naturalWidth || image.width;
  const originalHeight = image.naturalHeight || image.height;
  if (!(originalWidth > 0 && originalHeight > 0)) return null;
  const scale = Math.min(1, 1024 / Math.max(originalWidth, originalHeight));
  const canvas = document.createElement('canvas');
  const width = canvas.width = Math.max(1, Math.round(originalWidth * scale));
  const height = canvas.height = Math.max(1, Math.round(originalHeight * scale));
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const alpha = new Uint8Array(width * height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3];
    return { width, height, alpha };
  } catch { return null; }
  finally { canvas.width = canvas.height = 1; }
}

const GRID = 24;
type Triangle = { mesh: number; ax: number; ay: number; bx: number; by: number; cx: number; cy: number; det: number; ia: number; ib: number; ic: number };
interface FrameMesh {
  id: string; opacity: number; uv: ArrayLike<number>; atlas?: Atlas | null; maskIds?: Set<number>; inverted: boolean;
  target: Target; priority: number; area?: Target; areaPriority: number;
}
type Cell = Triangle[];
export interface Live2DTouchFrame { cells: Cell[]; meshes: FrameMesh[]; maxAreaPriority: number }
const clamp = (n: number, limit: number) => Math.max(0, Math.min(limit, n));
const gridCell = (value: number) => clamp(Math.floor(value * GRID), GRID - 1);
function namedTarget(element: Live2DTouchElement) {
  const rawId = element.id.slice(element.id.indexOf(':') + 1);
  const label = element.name + ' ' + rawId;
  if (/前髪|後髪|发丝|髮絲|刘海|瀏海|ponytail|braid/i.test(label)) return { zone: 'head', part: 'hair' } as const;
  if (/五官|眉|瞳|まぶた|まつげ/i.test(label)) return { zone: 'face', part: 'face' } as const;
  if (/胳膊|手臂|前臂|上臂|二の腕|forearm/i.test(label)) return { zone: 'hand', part: 'arm' } as const;
  if (/衣服|上衣|脖子|胴体|torso|shirt|jacket|necklace/i.test(label)) return { zone: 'body', part: 'body' } as const;
  return resolveAvatarTouchTarget([label]);
}
const hitSource = (element: Live2DTouchElement) => element.kind === 'hitArea' ? 'live2d-hit-area' : 'live2d-mesh';
export function buildLive2DTouchFrame(internal: TouchInternal, catalog: Live2DTouchCatalog, bindings: Live2DTouchBinding[], atlases: (Atlas | null)[]): Live2DTouchFrame {
  const mapping = new Map(bindings.map(binding => [binding.elementId, binding]));
  const core = internal.coreModel, orders = core.getDrawableRenderOrders();
  const masks = core.getDrawableMasks(), counts = core.getDrawableMaskCounts();
  const cells: Cell[] = Array.from({ length: GRID * GRID }, () => []);
  const meshes: FrameMesh[] = [];
  // Front to back, matching the order in which the Cubism renderer composites these meshes.
  const ordered = [...catalog.meshes].sort((a, b) => orders[b.index] - orders[a.index]);
  for (const { index, elements } of ordered) {
    // A user's correction on a part applies to all its meshes, even if AI labeled the children.
    const explicit = elements.find(e => mapping.has(e.id) && mapping.get(e.id)?.source !== 'ai')
      || elements.find(e => mapping.has(e.id));
    const element = explicit || elements.find(e => namedTarget(e).part !== 'other') || elements[0];
    const mapped = mapping.get(element.id);
    const target: Target = { ...(mapped ? { zone: mapped.zone, part: mapped.part || partForTouchZone(mapped.zone) } : namedTarget(element)),
      source: hitSource(element), elementId: elements[0].id, rawAreas: [element.name] };
    const hit = elements.find(e => e.kind === 'hitArea');
    const hitMapping = hit && mapping.get(hit.id);
    meshes[index] = { id: elements[0].id, opacity: core.getDrawableDynamicFlagIsVisible(index) ? core.getDrawableOpacity(index) : 0,
      uv: core.getDrawableVertexUvs(index), atlas: atlases[core.getDrawableTextureIndex(index)],
      maskIds: counts[index] ? new Set(Array.from(masks[index]).slice(0, counts[index])) : undefined,
      inverted: core.getDrawableInvertedMaskBit(index), target,
      priority: mapped ? (mapped.source === 'ai' ? 2 : 3) : target.part !== 'other' ? 1 : 0,
      areaPriority: hitMapping ? (hitMapping.source === 'ai' ? 2 : 3) : hit && namedTarget(hit).part !== 'other' ? 1 : 0,
      area: hit && { ...(hitMapping ? { zone: hitMapping.zone, part: hitMapping.part || partForTouchZone(hitMapping.zone) } : namedTarget(hit)),
        elementId: hit.id, source: 'live2d-hit-area', rawAreas: [hit.name] } };
    const vertices = internal.getDrawableVertices(index), indices = core.getDrawableVertexIndices(index);
    const w = internal.originalWidth, h = internal.originalHeight;
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const ia = indices[i] * 2, ib = indices[i + 1] * 2, ic = indices[i + 2] * 2;
      const ax = vertices[ia] / w, ay = vertices[ia + 1] / h;
      const bx = vertices[ib] / w - ax, by = vertices[ib + 1] / h - ay;
      const cx = vertices[ic] / w - ax, cy = vertices[ic + 1] / h - ay;
      const det = bx * cy - by * cx;
      if (!Number.isFinite(det) || Math.abs(det) < 1e-12) continue;
      const triangle: Triangle = { mesh: index, ax, ay, bx, by, cx, cy, det, ia, ib, ic };
      const x0 = gridCell(ax + Math.min(0, bx, cx)), x1 = gridCell(ax + Math.max(0, bx, cx));
      const y0 = gridCell(ay + Math.min(0, by, cy)), y1 = gridCell(ay + Math.max(0, by, cy));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells[y * GRID + x].push(triangle);
    }
  }
  return { cells, meshes, maxAreaPriority: meshes.reduce((max, mesh) => Math.max(max, mesh.areaPriority), 0) };
}

function triangleAlpha(t: Triangle, mesh: FrameMesh, x: number, y: number, geometryOnly = false): number {
  const px = x - t.ax, py = y - t.ay;
  const b = (px * t.cy - py * t.cx) / t.det, c = (t.bx * py - t.by * px) / t.det, a = 1 - b - c;
  if (a < -1e-7 || b < -1e-7 || c < -1e-7) return 0;
  if (geometryOnly) return 1;
  const atlas = mesh.atlas;
  if (!atlas) return 0;
  const { uv } = mesh;
  const u = a * uv[t.ia] + b * uv[t.ib] + c * uv[t.ic];
  const v = 1 - (a * uv[t.ia + 1] + b * uv[t.ib + 1] + c * uv[t.ic + 1]);
  return atlas.alpha[clamp(Math.floor(v * atlas.height), atlas.height - 1) * atlas.width + clamp(Math.floor(u * atlas.width), atlas.width - 1)] / 255;
}
/** Same triangle, alpha, clipping and draw-order test powers both preview and actual taps. */
export function sampleLive2DTouch(frame: Live2DTouchFrame, x: number, y: number): Target | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const cell = frame.cells[gridCell(y) * GRID + gridCell(x)];
  let visible: FrameMesh | undefined;
  let area: FrameMesh | undefined;
  for (const t of cell) {
    const mesh = frame.meshes[t.mesh];
    if (mesh.area && mesh.areaPriority > (area?.areaPriority ?? 0) && triangleAlpha(t, mesh, x, y, true)) area = mesh;
    if (visible || mesh.opacity <= 0.02 || triangleAlpha(t, mesh, x, y) * mesh.opacity < 0.04) continue;
    if (mesh.maskIds) {
      const ids = mesh.maskIds;
      const covered = cell.some(mask => ids.has(mask.mesh) && triangleAlpha(mask, frame.meshes[mask.mesh], x, y) > 0.04);
      if (covered === mesh.inverted) continue;
    }
    visible = mesh;
    if (mesh.priority >= frame.maxAreaPriority) return mesh.target;
  }
  if (!visible) return null;
  if (area?.area && area.areaPriority > visible.priority) return { ...area.area, elementId: visible.id };
  return visible.target;
}

export function pickLive2DTouch(frame: Live2DTouchFrame, regions: AvatarTouchRegion[], point: Point): Target | null {
  const pixel = sampleLive2DTouch(frame, point.x, point.y);
  if (!pixel) return null;
  const manual = resolveAvatarTouchRegion(regions, point.x, point.y);
  return manual ? { ...pixel, ...manual, source: 'live2d-custom-region', rawAreas: ['custom:' + manual.regionId, ...pixel.rawAreas] } : pixel;
}
