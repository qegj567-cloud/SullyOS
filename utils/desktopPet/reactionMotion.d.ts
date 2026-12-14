export type LayerPainter = (ctx: CanvasRenderingContext2D) => (keys: string | number | (string | number)[]) => void;
export function createMotion(layerPainter: LayerPainter, hideFace?: boolean): (scene: number, phase: number) => HTMLCanvasElement;
