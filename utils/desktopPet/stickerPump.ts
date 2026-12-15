import type { StickerVariant } from './stickers';

// Compression lives in a dedicated worker. Older WebViews and offline sessions
// without a cached worker can still encode locally, yielding between frames.
type Painter = (ctx: CanvasRenderingContext2D, index: number) => void | Promise<void>;
export async function encode(
  size: number,
  frames: number,
  delay: number,
  variant: StickerVariant,
  signal: AbortSignal,
  paint: Painter,
) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('设备无法绘制表情');
  ctx.imageSmoothingQuality = 'high';
  async function frame(i: number) {
    signal.throwIfAborted();
    ctx!.resetTransform();
    ctx!.clearRect(0, 0, size, size);
    await paint(ctx!, i);
    signal.throwIfAborted();
    return ctx!.getImageData(0, 0, size, size).data;
  }
  let rendering = false;
  let worker: Worker | undefined;
  let rejectPending: ((reason: unknown) => void) | undefined;
  const cancel = () => rejectPending?.(signal.reason);
  try {
    signal.throwIfAborted();
    worker = new Worker(new URL('./stickerWorker.ts', import.meta.url), { type: 'module' });
    const send = (message: unknown, transfer: Transferable[] = []) =>
      new Promise<Blob | null>((resolve, reject) => {
        rejectPending = reject;
        worker!.onmessage = (e) => (e.data === 'error' ? reject(Error('编码失败')) : resolve(e.data));
        worker!.onerror = (e) => {
          e.preventDefault();
          reject(Error('后台编码器不可用'));
        };
        worker!.onmessageerror = () => reject(Error('读取动图失败'));
        worker!.postMessage(message, transfer);
      });
    signal.addEventListener('abort', cancel, { once: true });
    await send({ size, frames, delay, variant });
    for (let i = 0; i < frames; i++) {
      rendering = true;
      const pixels = await frame(i);
      rendering = false;
      const result = await send({ pixels, last: i === frames - 1 }, [pixels.buffer]);
      if (result instanceof Blob) return result;
    }
  } catch (error) {
    signal.throwIfAborted();
    if (
      rendering ||
      (!worker &&
        !(error instanceof DOMException || error instanceof ReferenceError || error instanceof TypeError))
    )
      throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    worker?.terminate();
  }
  const { createEncoder } = await import('./stickerEncoder');
  const encoder = createEncoder(size, frames, delay, variant);
  let slice = performance.now();
  for (let i = 0; i < frames; i++) {
    if (performance.now() - slice > 8) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      slice = performance.now();
    }
    encoder.add(await frame(i));
  }
  return encoder.finish(signal);
}
