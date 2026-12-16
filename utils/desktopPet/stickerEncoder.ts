import { zlibSync } from 'fflate';
import { GIFEncoder } from 'gifenc';
import type { StickerVariant } from './stickers';
import { indexedFrames } from './indexedFrames';
const u32 = (n: number) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});
function chunk(name: string, bytes: Uint8Array): ArrayBuffer {
  const result = new Uint8Array(bytes.length + 12);
  result.set(u32(bytes.length));
  result.set(new TextEncoder().encode(name), 4);
  result.set(bytes, 8);
  let crc = 0xffffffff;
  for (const byte of result.subarray(4, -4)) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  result.set(u32(~crc), result.length - 4);
  return result.buffer;
}
function frameControl(
  sequence: number,
  delay: number,
  frame: { width: number; height: number; left: number; top: number },
) {
  const data = new Uint8Array(26),
    dv = new DataView(data.buffer);
  dv.setUint32(0, sequence);
  dv.setUint32(4, frame.width);
  dv.setUint32(8, frame.height);
  dv.setUint32(12, frame.left);
  dv.setUint32(16, frame.top);
  dv.setUint16(20, delay);
  dv.setUint16(22, 1000);
  return chunk('fcTL', data);
}

function createGifEncoder(size: number, frames: number, delay: number) {
  const indexed = indexedFrames(size, true);
  async function finish(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const { colors, fullFrame } = indexed.finish();
    const palette = Array.from({ length: colors.length / 3 }, (_, i) =>
      [colors[3 * i], colors[3 * i + 1], colors[3 * i + 2]]);
    if (palette.length === 1) palette.push([0, 0, 0]);
    const gif = GIFEncoder();
    for (let i = 0; i < frames; i++) {
      if (signal && i % 3 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      // Disposal 2 clears the previous pose before painting transparent regions.
      gif.writeFrame(fullFrame(i), size, size, {
        palette: i === 0 ? palette : undefined, delay, repeat: 0,
        transparent: true, transparentIndex: 0, dispose: 2,
      });
    }
    gif.finish();
    return new Blob([gif.bytesView()], { type: 'image/gif' });
  }
  return { add: indexed.add, finish };
}

export function createEncoder(size: number, frames: number, delay: number, variant: StickerVariant) {
  if (variant === 'gif') return createGifEncoder(size, frames, delay);
  const indexed = variant === 'chat';

  const header = new Uint8Array(13);
  header.set(u32(size));
  header.set(u32(size), 4);
  header.set([8, indexed ? 3 : 6], 8);
  const parts: BlobPart[] = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('acTL', new Uint8Array([...u32(frames), 0, 0, 0, 0])),
  ];
  const palette = indexed ? indexedFrames(size) : null;
  let sequence = 0;
  function append(
    i: number,
    frame: { width: number; height: number; left: number; top: number; bytes: Uint8Array },
  ) {
    parts.push(frameControl(sequence++, delay, frame));
    if (!i) parts.push(chunk('IDAT', frame.bytes));
    else {
      const bytes = new Uint8Array(4 + frame.bytes.length);
      bytes.set(u32(sequence++));
      bytes.set(frame.bytes, 4);
      parts.push(chunk('fdAT', bytes));
    }
  }

  let current = 0;
  function add(pixels: Uint8ClampedArray) {
    const i = current++;
    if (palette) palette.add(pixels);
    else {
      // Original exports stay RGBA. Deflate one frame at a time and release its pixels.
      const stride = size * 4,
        raw = new Uint8Array((stride + 1) * size);
      for (let y = 0; y < size; y++) {
        const row = y * (stride + 1);
        raw[row] = 1;
        for (let x = 0; x < stride; x++)
          raw[row + 1 + x] = pixels[y * stride + x] - (x < 4 ? 0 : pixels[y * stride + x - 4]);
      }
      append(i, { width: size, height: size, left: 0, top: 0, bytes: zlibSync(raw, { level: 5 }) });
    }
  }

  async function finish(signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (palette) {
      const { colors, alpha, encodeNext } = palette.finish();
      parts.push(chunk('PLTE', colors), chunk('tRNS', alpha));
      for (let i = 0; i < frames; i++) {
        if (signal && i % 3 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
        append(i, encodeNext(i));
      }
    }
    parts.push(chunk('IEND', new Uint8Array()));
    return new Blob(parts, { type: 'image/png' });
  }

  return { add, finish };
}
