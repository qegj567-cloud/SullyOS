// 选取图片交给 App 之前的把关。画布重新编码本身要真实浏览器，这里只钉住「交得出去的是什么」。
import { describe, expect, it } from 'vitest';
import { acceptPickedImage } from './imagePick';
import { IMAGE_PICK_MAX_SIDE, RENDER_MAX_STRING_LENGTH, VISION_IMAGE_MAX_LENGTH } from './limits';

describe('选来的图片能不能交给 App', () => {
  it('重新编码过的 JPEG 内嵌数据原样交出，带宽高', () => {
    expect(acceptPickedImage('data:image/jpeg;base64,AAAA', 1568, 1024)).toEqual({ dataUrl: 'data:image/jpeg;base64,AAAA', width: 1568, height: 1024 });
  });

  it('不是重新编码出来的 JPEG（原样读出来的 PNG、网络地址）不交', () => {
    expect(acceptPickedImage('data:image/png;base64,AAAA', 10, 10)).toBeNull();
    expect(acceptPickedImage('https://example.com/a.jpg', 10, 10)).toBeNull();
  });

  it('超过识图收得下的长度、宽高不对都不交', () => {
    expect(acceptPickedImage(`data:image/jpeg;base64,${'A'.repeat(VISION_IMAGE_MAX_LENGTH)}`, 10, 10)).toBeNull();
    expect(acceptPickedImage('data:image/jpeg;base64,AAAA', 0, 10)).toBeNull();
  });

  it('上限之间的关系：交得出去的图放得进 img 的 src，最大的图按每像素 1 字节估也在上限以内', () => {
    expect(VISION_IMAGE_MAX_LENGTH).toBeLessThan(RENDER_MAX_STRING_LENGTH);
    // 1568 × 1568 的 JPEG，0.85 质量下照片远低于每像素 1 字节；base64 再乘 4/3
    expect(Math.ceil((IMAGE_PICK_MAX_SIDE ** 2 * 4) / 3)).toBeLessThan(VISION_IMAGE_MAX_LENGTH);
  });
});
