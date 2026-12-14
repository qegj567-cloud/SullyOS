import type {LayerPainter} from './reactionMotion.js';
export function createExtraMotion(layerPainter: LayerPainter, tone?: string | null, hideFace?: boolean): (scene: number | string, phase: number) => HTMLCanvasElement;
