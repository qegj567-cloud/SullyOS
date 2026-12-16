import { unzlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { indexedFrames } from './indexedFrames';

describe('聊天动图压缩', () => {
  it('透明边缘、静止帧和消失的像素都能从差分帧还原', () => {
    const encoder = indexedFrames(3);
    const image = new Uint8ClampedArray(36);
    image.set([233, 135, 48, 255, 200, 100, 60, 93], 16);
    encoder.add(image);
    encoder.add(image);
    image.fill(0, 20, 24);
    encoder.add(image);
    const { alpha, colors, encodeNext } = encoder.finish();
    expect(alpha[0]).toBe(0);
    const first = encodeNext(0);
    expect(first).toMatchObject({ width: 3, height: 3, left: 0, top: 0 });
    const bytes = unzlibSync(first.bytes);
    expect(alpha[bytes[6]]).toBe(255);
    expect(colors.slice(bytes[6] * 3, bytes[6] * 3 + 3)).toEqual(Uint8Array.of(233, 135, 48));
    expect(alpha[bytes[7]]).toBe(93);
    expect(encodeNext(1)).toMatchObject({ width: 1, height: 1, top: 0, left: 0 });
    const clear = encodeNext(2);
    expect(clear).toMatchObject({ left: 2, top: 1, width: 1, height: 1 });
    expect(unzlibSync(clear.bytes)).toEqual(Uint8Array.of(0, 0));
  });
  it('颜色超过 256 种时仍保留透明索引和完整首帧', () => {
    const encoder = indexedFrames(32);
    const image = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < 1024; i++) image.set([(i % 32) * 8, (i >>> 5) * 8, 128, 255], i * 4);
    encoder.add(image);
    const { colors, alpha, encodeNext } = encoder.finish();
    expect(colors.length).toBe(256 * 3);
    expect(alpha[0]).toBe(0);
    expect(alpha.slice(1).every(a => a === 255)).toBe(true);
    expect(unzlibSync(encodeNext(0).bytes)).toHaveLength(33 * 32);
  });
});
