type ImageOptions = { maxWidth?: number, quality?: number, forceJpeg?: boolean, flattenGif?: boolean, skipCompression?: boolean, outputType?: 'image/webp' };

/** 不经压缩、原样保存的上限，再大可能让应用崩溃 */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

/**
 * 全站共用的图片压缩：长边默认 1200、质量 0.85。PNG / WebP 保持格式以保留透明，其余转 JPEG；
 * GIF / skipCompression 直接返回原文件（File 本身即 Blob，不经 Canvas 重绘）。
 * 动态 WebP 和 APNG 会被压成第一帧，要保留动画先用 isAnimatedImage 判断。
 */
export const processImageToBlob = async (file: Blob, options?: ImageOptions): Promise<Blob> => {
    // 有的系统认不出格式、类型为空，留给下面的解码去判断
    if (file.type && !file.type.startsWith('image/')) throw new Error('请上传图片文件');
    const keepsGif = file.type === 'image/gif' && !options?.flattenGif;
    if ((keepsGif || options?.skipCompression) && file.size > MAX_IMAGE_BYTES) throw new Error('图片不能超过 50 MB');
    if (keepsGif && !options?.skipCompression) return file;
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve(); img.onerror = () => reject(new Error('图片加载失败，请更换为 JPG 或 PNG 图片', { cause: `${file.type || '未知格式'}，${file.size} 字节` })); img.src = url;
        });
        // 存原图前也先试着打开：损坏的文件、此设备不支持的格式存下来只会是一片空白
        if (options?.skipCompression) return file;
        const scale = Math.min(1, (options?.maxWidth || 1200) / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法处理图片');
        const mimeType = options?.outputType ?? (!options?.forceJpeg && (file.type === 'image/png' || file.type === 'image/webp') ? file.type : 'image/jpeg');
        // JPEG 没有透明，不垫底色的话透明处会变成黑色
        if (mimeType === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
            blob => blob ? resolve(blob) : reject(new Error('图片压缩失败')), mimeType, options?.quality ?? 0.85,
        ));
    } finally { URL.revokeObjectURL(url); }
};

/** 同 processImageToBlob，产出 base64 data URL。新代码存图用 Blob（utils/blobRef.ts），不用这个。 */
export const processImage = async (file: Blob, options?: ImageOptions): Promise<string> => {
    const blob = await processImageToBlob(file, options);
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('文件读取失败', { cause: reader.error }));
        reader.readAsDataURL(blob);
    });
};

/** 按文件头认图片格式，用于类型为空或扩展名不可靠的文件；认不出或读不出时返回 null。 */
export async function sniffImageMime(blob: Blob): Promise<string | null> {
    try {
        const head = String.fromCharCode(...new Uint8Array(await blob.slice(0, 32).arrayBuffer()));
        if (head.startsWith('\x89PNG')) return 'image/png';
        if (head.startsWith('\xff\xd8')) return 'image/jpeg';
        if (/^GIF8[79]a/.test(head)) return 'image/gif';
        if (head.startsWith('RIFF') && head.startsWith('WEBP', 8)) return 'image/webp';
        if (head.startsWith('BM')) return 'image/bmp';
        if (head.startsWith('ftyp', 4)) {
            // 主格式可能只写通用的 mif1，真正的格式在后面的兼容列表里
            if (/avi[fs]/.test(head.slice(8))) return 'image/avif';
            if (/hei[cxms]|hev[cxms]/.test(head.slice(8))) return 'image/heic';
            if (/^mif1|^msf1/.test(head.slice(8))) return 'image/heif';
        }
        return null;
    } catch {
        return null; // 调用方都有兜底；文件真的读不出时，后续读取会报出原因
    }
}

/** PNG 是不是 APNG：acTL 块按规定出现在第一个 IDAT 之前。文件头里两个都没找到时返回 undefined。 */
export async function isAnimatedPng(blob: Blob): Promise<boolean | undefined> {
    const header = new DataView(await blob.slice(0, 256 * 1024).arrayBuffer());
    for (let offset = 8; offset + 8 <= header.byteLength;) {
        const type = header.getUint32(offset + 4);
        if (type === 0x6163544c) return true;  // acTL
        if (type === 0x49444154) return false; // IDAT
        offset += 12 + header.getUint32(offset);
    }
}

/** 会动的图，画进画布就只剩第一帧。GIF 一律算动图。 */
export async function isAnimatedImage(blob: Blob): Promise<boolean> {
    if (blob.type === 'image/gif' || blob.type === 'image/apng') return true;
    if (blob.type === 'image/png') return await isAnimatedPng(blob) === true;
    if (blob.type !== 'image/webp') return false;
    // 扩展格式（VP8X）的标志字节里，第 2 位表示有动画
    const header = new DataView(await blob.slice(0, 21).arrayBuffer());
    return header.byteLength > 20 && header.getUint32(12) === 0x56503858 && (header.getUint8(20) & 2) !== 0;
}
