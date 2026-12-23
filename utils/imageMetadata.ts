/**
 * 分享前去掉图片里的附带信息（拍摄地点、时间、机型、内嵌缩略图等）。
 *
 * 本机的壁纸、聊天背景存的是照片原文件，附带信息也在里面。留在自己设备上没有问题，
 * 所以入库和备份都不处理，只在内容要交给别人时（分享文件、投稿、复制到剪贴板）过一遍。
 * JPEG / PNG / WebP 直接删对应的数据段，画面像素、动图和透明都不变；没有可删的就原样返回，
 * 作品指纹（utils/beautySourceBinding.ts）不会因此变化。
 */
import { blobToDataUrl } from '@rei-standard/blob-store';
import { processImageToBlob } from './file';

const ascii = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));

function join(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
}

/** 照片方向也记在附带信息里，删掉它竖拍的照片会躺倒，所以单独读出来留着。 */
function exifOrientation(segment: Uint8Array): number {
    if (ascii(segment, 4, 6) !== 'Exif\0\0' || segment.length < 24) return 1;
    const tiff = new DataView(segment.buffer, segment.byteOffset + 10, segment.length - 10);
    const little = tiff.getUint16(0) === 0x4949;
    const ifd = tiff.getUint32(4, little);
    if (ifd + 2 > tiff.byteLength) return 1;
    const count = tiff.getUint16(ifd, little);
    for (let i = 0; i < count; i++) {
        const entry = ifd + 2 + i * 12;
        if (entry + 12 > tiff.byteLength) break;
        if (tiff.getUint16(entry, little) === 0x0112) return tiff.getUint16(entry + 8, little);
    }
    return 1;
}

/** 只含「方向」一项的 EXIF 段。 */
const orientationSegment = (orientation: number) => new Uint8Array([
    0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, // Exif\0\0
    0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1,
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0,
    0, 0, 0, 0,
]);

function cleanJpeg(bytes: Uint8Array): Uint8Array {
    const parts = [bytes.subarray(0, 2)];
    let at = 2;
    let oriented = false;
    while (at + 1 < bytes.length && bytes[at] === 0xff) {
        const marker = bytes[at + 1];
        if (marker === 0xff) { at += 1; continue; }
        // 图像到此结束；后面可能还拼着带完整附带信息的第二张图（HDR、景深），一并去掉
        if (marker === 0xd9) { parts.push(bytes.subarray(at, at + 2)); return join(parts); }
        const end = at + 2 + (bytes[at + 2] << 8 | bytes[at + 3]);
        if (at + 3 >= bytes.length || end > bytes.length || end < at + 4) break;
        const segment = bytes.subarray(at, end);
        const keep = marker < 0xe0 || marker === 0xe0 || marker === 0xee
            || (marker === 0xe2 && ascii(segment, 4, 11) === 'ICC_PROFILE')
            || (marker > 0xef && marker !== 0xfe);
        if (keep) parts.push(segment);
        else if (marker === 0xe1 && !oriented) {
            const orientation = exifOrientation(segment);
            if (orientation >= 2 && orientation <= 8) { parts.push(orientationSegment(orientation)); oriented = true; }
        }
        at = end;
        if (marker !== 0xda) continue;
        // 扫描数据里的 FF 00 和 FF D0~D7 不是分段标记
        const start = at;
        for (at = bytes.indexOf(0xff, at); at >= 0; at = bytes.indexOf(0xff, at + 1)) {
            const next = bytes[at + 1];
            if (next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break;
        }
        if (at < 0) at = bytes.length;
        parts.push(bytes.subarray(start, at));
    }
    // 文件不完整：前面能认的已经处理，剩下的原样保留
    parts.push(bytes.subarray(at));
    return join(parts);
}

// 附加块只留影响显示的：透明、颜色、动图。文字、时间、EXIF 和不认识的都去掉。
const PNG_KEEP = new Set(['tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'mDCV', 'cLLI', 'sBIT', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT']);

function cleanPng(bytes: Uint8Array): Uint8Array {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const parts = [bytes.subarray(0, 8)];
    let at = 8;
    while (at + 12 <= bytes.length) {
        const end = at + 12 + view.getUint32(at);
        if (end > bytes.length) break;
        const type = ascii(bytes, at + 4, 4);
        // 首字母大写的是显示图片必需的块
        if (/^[A-Z]/.test(type) || PNG_KEEP.has(type)) parts.push(bytes.subarray(at, end));
        at = end;
        if (type === 'IEND') return join(parts);
    }
    parts.push(bytes.subarray(at));
    return join(parts);
}

function cleanWebp(bytes: Uint8Array): Uint8Array {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const parts = [bytes.slice(0, 12)];
    const limit = Math.min(bytes.length, 8 + view.getUint32(4, true));
    let at = 12;
    while (at + 8 <= limit) {
        const size = view.getUint32(at + 4, true);
        const end = Math.min(at + 8 + size + (size & 1), limit);
        const type = ascii(bytes, at, 4);
        if (type !== 'EXIF' && type !== 'XMP ') {
            const chunk = bytes.slice(at, end);
            if (type === 'VP8X') chunk[8] &= ~0x0c; // 头部「带有 EXIF / XMP」两个标记
            parts.push(chunk);
        }
        at = end;
    }
    const out = join(parts);
    new DataView(out.buffer).setUint32(4, out.length - 8, true);
    return out;
}

/** HEIC、AVIF、TIFF 没法按段删，只能重新编码。 */
async function reencode(bytes: Uint8Array, avif: boolean): Promise<Blob> {
    try {
        const source = new Blob([new Uint8Array(bytes)], { type: avif ? 'image/avif' : 'image/heic' });
        // 4096：iOS 画布面积上限约 1677 万像素
        return await processImageToBlob(source, { maxWidth: 4096, quality: 0.92, ...(avif ? { outputType: 'image/webp' as const } : { forceJpeg: true }) });
    } catch (cause) {
        // 处理不了就不分享，不能把拍摄地点悄悄带出去
        throw new Error('部分图片无法去除拍摄信息，请更换为 JPG 或 PNG 图片后重试', { cause });
    }
}

async function clean(bytes: Uint8Array): Promise<Uint8Array | Blob> {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return cleanJpeg(bytes);
    if (ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return cleanPng(bytes);
    if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return cleanWebp(bytes);
    if (ascii(bytes, 4, 4) === 'ftyp') return reencode(bytes, /^avi[fs]$/.test(ascii(bytes, 8, 4)));
    if (/^(II\*\0|MM\0\*)$/.test(ascii(bytes, 0, 4))) return reencode(bytes, false);
    return bytes; // GIF、SVG、BMP 不带拍摄信息
}

/** 单个图片文件；没有可去掉的信息时返回原对象。 */
export async function stripImageMetadata(image: Blob): Promise<Blob> {
    const bytes = new Uint8Array(await image.arrayBuffer());
    const cleaned = await clean(bytes);
    if (cleaned instanceof Blob) return cleaned;
    // 只会删数据段，长度没变就是什么都没删
    return cleaned.length === bytes.length ? image : new Blob([new Uint8Array(cleaned)], { type: image.type });
}

/** 处理一段文字（JSON、CSS）里内嵌的所有 base64 图片，其余内容一字不动。 */
export async function stripImageMetadataInText(text: string): Promise<string> {
    const header = /data:image\/[^,"'()\s]{1,100};base64,/gi;
    // 逐字找结尾，不用一条正则吃下整段 base64：几十 MB 的图会撑爆正则的回溯栈
    const notBase64 = /[^A-Za-z0-9+/=]/g;
    let out = '';
    let copied = 0;
    for (let match = header.exec(text); match; match = header.exec(text)) {
        const start = header.lastIndex;
        notBase64.lastIndex = start;
        const end = notBase64.exec(text)?.index ?? text.length;
        header.lastIndex = end;
        let binary: string;
        try { binary = atob(text.slice(start, end)); } catch { continue; } // 日志里截断的半截图片，浏览器也显示不了
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const image = new Blob([bytes], { type: match[0].slice(5, match[0].indexOf(';')) });
        const cleaned = await stripImageMetadata(image);
        if (cleaned === image) continue;
        out += text.slice(copied, match.index) + await blobToDataUrl(cleaned);
        copied = end;
    }
    return copied ? out + text.slice(copied) : text;
}

/** 可以写成 JSON 的对象，例如投稿的作品包。没有可去掉的信息时返回原对象。 */
export async function stripImageMetadataIn<T>(value: T): Promise<T> {
    const text = JSON.stringify(value);
    const cleaned = await stripImageMetadataInText(text);
    return cleaned === text ? value : JSON.parse(cleaned);
}
