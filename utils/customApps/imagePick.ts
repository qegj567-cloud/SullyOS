// sully.images.pick() 选中的图片在交给 App 之前怎么处理。设计见 docs/custom-apps.md「选取图片」。
// 一律经画布重新编码成 JPEG：照片里的拍摄位置这类附带信息随之去掉，长边缩到上限以内，大小可控。
// 压缩复用主应用发图用的 processImageToBlob；动图只取第一帧（flattenGif），同样经画布，不原样交出去。
import { processImageToBlob } from '../file';
import { IMAGE_PICK_MAX_SIDE, VISION_IMAGE_MAX_LENGTH } from './limits';
import type { CustomAppPickedImage } from './types';

const readDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('图片读取失败'));
  reader.readAsDataURL(blob);
});

/**
 * 重新编码好的图片能不能交给 App：要是 JPEG 的内嵌数据，长度在识图收得下的范围里（也就过得了渲染器 img src 的上限）。
 * 交不出去的返回 null，选图弹窗提示换一张。
 */
export function acceptPickedImage(dataUrl: string, width: number, height: number): CustomAppPickedImage | null {
  if (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length > VISION_IMAGE_MAX_LENGTH) return null;
  if (!(width > 0 && height > 0)) return null;
  return { dataUrl, width, height };
}

/** 把用户选的文件变成交给 App 的图片。不是图片、读不出来、处理后太大都返回 null。 */
export async function encodePickedImage(file: File): Promise<CustomAppPickedImage | null> {
  if (!file.type.startsWith('image/')) return null;
  try {
    const blob = await processImageToBlob(file, { maxWidth: IMAGE_PICK_MAX_SIDE, quality: 0.85, forceJpeg: true, flattenGif: true });
    // 原图本来就小于上限时尺寸不变，宽高从编码后的图上量，不用自己推算
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    bitmap.close();
    return acceptPickedImage(await readDataUrl(blob), width, height);
  } catch {
    return null;
  }
}
