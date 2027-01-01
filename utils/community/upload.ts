// 交到社区去的内容在发出前的处理，应用内送审和问题反馈共用。
import { processImageToBlob } from '../file';
import { stripImageMetadata } from '../imageMetadata';
import { sniffImageMime } from '../customApps/package';

/** 按字符数，和后端的数法一致：一个表情算一个。 */
export const countCharacters = (value: string): number => Array.from(value.trim()).length;

/**
 * 选好的图片在上传前处理：去掉拍摄地点等附带信息，超过上限的压缩后再传。
 * 后端按文件头只收 PNG、JPEG、WebP，别的格式在这里就说明，不白传一遍。label 是提示里对这张图的称呼。
 */
export async function prepareUploadImage(file: Blob, maxBytes: number, label: string): Promise<Blob> {
  const stripped = await stripImageMetadata(file);
  const mime = sniffImageMime(new Uint8Array(await stripped.slice(0, 16).arrayBuffer()));
  if (!mime || mime === 'image/gif') throw new Error(`${label}仅支持 PNG、JPEG、WebP 格式`);
  if (stripped.size <= maxBytes) {
    // 损坏的图片在这里就报出来，不发给别人；原文件不变，读进内存免得重试时原文件已被移走
    await processImageToBlob(stripped, { maxWidth: 64 });
    return new Blob([await stripped.arrayBuffer()], { type: mime });
  }
  const compressed = await processImageToBlob(stripped, { maxWidth: 2560, forceJpeg: true });
  if (compressed.size > maxBytes) throw new Error(`${label}每张最多 ${Math.floor(maxBytes / 1024 / 1024)} MB`);
  return compressed;
}
