import type {LayerPainter} from './reactionMotion.js';
export function createExtraMotion(layerPainter: LayerPainter, tone?: string | null, hideFace?: boolean, hideEffects?: boolean, hideEyes?: boolean): (scene: number | string, phase: number) => HTMLCanvasElement;
