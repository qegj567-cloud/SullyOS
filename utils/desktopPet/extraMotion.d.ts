import type {LayerPainter} from './reactionMotion.js';
export function createExtraMotion(layerPainter: LayerPainter, tone?: string | null): (scene: number | string, phase: number) => HTMLCanvasElement;
