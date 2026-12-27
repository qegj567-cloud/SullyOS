import { afterEach, describe, expect, it, vi } from 'vitest';
import { stripImageMetadata, stripImageMetadataIn, stripImageMetadataInText } from './imageMetadata';
import * as file from './file';

const text = (value: string) => Array.from(value, char => char.charCodeAt(0));
const be16 = (value: number) => [value >> 8, value & 255];
const be32 = (value: number) => [...be16(value >>> 16), ...be16(value & 0xffff)];
const segment = (marker: number, body: number[]) => [0xff, marker, ...be16(body.length + 2), ...body];
/** 只有「方向」一项，后面跟着假的拍摄地点。 */
const exif = (orientation: number, little = false) => {
    const n16 = (v: number) => little ? be16(v).reverse() : be16(v);
    const n32 = (v: number) => little ? be32(v).reverse() : be32(v);
    return segment(0xe1, [...text('Exif\0\0'), ...text(little ? 'II' : 'MM'), ...n16(42), ...n32(8), ...n16(1),
        ...n16(0x0112), ...n16(3), ...n32(1), ...n16(orientation), 0, 0, ...n32(0), ...text('GPS-SECRET')]);
};
const app0 = segment(0xe0, text('JFIF\0rest'));
const icc = segment(0xe2, text('ICC_PROFILE\0colors'));
const table = segment(0xdb, [1, 2, 3]);
// 扫描数据里带着 FF 00 和 FF D0，都不能当成分段标记
const scan = [...segment(0xda, [1]), 7, 0xff, 0, 0xd9, 0xff, 0xd0, 8, ...segment(0xc4, [4]), ...segment(0xda, [2]), 9];
const jpeg = (...head: number[][]) => [0xff, 0xd8, ...head.flat(), ...table, ...scan, 0xff, 0xd9];
const blob = (bytes: number[], type = 'image/jpeg') => new Blob([new Uint8Array(bytes)], { type });
const read = async (value: Blob) => [...new Uint8Array(await value.arrayBuffer())];
const ascii = async (value: Blob) => String.fromCharCode(...await read(value));
const dataUrl = (bytes: number[], type = 'image/jpeg') => `data:${type};base64,${btoa(String.fromCharCode(...bytes))}`;

afterEach(() => vi.restoreAllMocks());

describe('分享前去掉图片附带信息', () => {
    it('JPEG 去掉拍摄信息、备注和拼在后面的第二张图，画面数据不变', async () => {
        const second = jpeg(exif(1));
        const dirty = [...jpeg(app0, exif(1), segment(0xe2, text('MPF\0x')), segment(0xed, text('IPTC')), segment(0xfe, text('note')), icc), ...second];
        expect(await read(await stripImageMetadata(blob(dirty)))).toEqual(jpeg(app0, icc));
    });

    it.each([false, true])('竖拍照片保留方向，不保留地点（小端 %s）', async little => {
        const cleaned = await stripImageMetadata(blob(jpeg(exif(6, little))));
        expect(await ascii(cleaned)).not.toContain('GPS-SECRET');
        const bytes = await read(cleaned);
        expect(bytes.slice(2, 12)).toEqual([0xff, 0xe1, 0, 34, ...text('Exif\0\0')]);
        expect(bytes[31]).toBe(6);
        expect(bytes.slice(38)).toEqual(jpeg().slice(2));
        // 再处理一次不再变化
        expect(await stripImageMetadata(cleaned)).toBe(cleaned);
    });

    it('PNG 去掉文字、时间和 EXIF，保留透明与动图', async () => {
        const chunk = (type: string, body: number[]) => [...be32(body.length), ...text(type), ...body, 0, 0, 0, 0];
        const png = (...middle: number[][]) => [...text('\x89PNG\r\n\x1a\n'), ...chunk('IHDR', [1]), ...middle.flat(), ...chunk('IDAT', [5]), ...chunk('IEND', [])];
        const kept = [chunk('tRNS', [0]), chunk('acTL', [2]), chunk('fcTL', [3])];
        const dirty = png(chunk('eXIf', text('GPS')), kept[0], chunk('iTXt', text('x')), kept[1], chunk('tIME', [1]), kept[2]);
        expect(await read(await stripImageMetadata(blob([...dirty, 1, 2], 'image/png')))).toEqual(png(...kept));
    });

    it('WebP 去掉 EXIF 和 XMP，同时改对头部标记和长度', async () => {
        const chunk = (type: string, body: number[]) => [...text(type), ...be32(body.length).reverse(), ...body, ...(body.length % 2 ? [0] : [])];
        const webp = (flags: number, ...rest: number[][]) => {
            const body = [...text('WEBP'), ...chunk('VP8X', [flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...rest.flat()];
            return [...text('RIFF'), ...be32(body.length).reverse(), ...body];
        };
        const frame = chunk('ANMF', [1, 2, 3]);
        const dirty = webp(0x1e, frame, chunk('EXIF', text('GPS')), chunk('XMP ', text('place')));
        expect(await read(await stripImageMetadata(blob(dirty, 'image/webp')))).toEqual(webp(0x12, frame));
    });

    it('没有附带信息的图片和 GIF 原样返回，作品指纹不受影响', async () => {
        const clean = blob(jpeg(app0, icc)), gif = blob(text('GIF89a-original'), 'image/gif');
        expect(await stripImageMetadata(clean)).toBe(clean);
        expect(await stripImageMetadata(gif)).toBe(gif);
        const pack = { image: dataUrl(jpeg(app0)) };
        expect(await stripImageMetadataIn(pack)).toBe(pack);
    });

    it('JSON 和 CSS 里内嵌的图片都处理，其余内容不变', async () => {
        const dirty = dataUrl(jpeg(exif(1))), clean = dataUrl(jpeg());
        const wrap = (image: string) => JSON.stringify({ a: image, css: `.x{background:url("${image}")} .y{background:url(${image})}`, note: 'data:image/jpeg;base64, 说明', sound: 'data:audio/mp3;base64,AAAA' });
        expect(await stripImageMetadataInText(wrap(dirty))).toBe(wrap(clean));
        expect(await stripImageMetadataInText('日志 data:image/jpeg;base64,/9j/4… 截断')).toBe('日志 data:image/jpeg;base64,/9j/4… 截断');
    });

    it('几十 MB 的内嵌图片也能处理', async () => {
        const big = [0xff, 0xd8, ...exif(1), ...segment(0xda, [1])];
        const bytes = new Uint8Array(24 * 1024 * 1024).fill(1);
        bytes.set(big); bytes.set([0xff, 0xd9], bytes.length - 2);
        const { blobToDataUrl } = await import('@rei-standard/blob-store');
        const cleaned = await stripImageMetadataInText(JSON.stringify([await blobToDataUrl(new Blob([bytes], { type: 'image/jpeg' }))]));
        expect(atob(cleaned.slice(cleaned.indexOf(',') + 1, cleaned.indexOf(',') + 201))).not.toContain('GPS-SECRET');
    });

    it('HEIC 重新编码；浏览器无法解码时停止分享，并保留原因', async () => {
        const heic = blob([0, 0, 0, 24, ...text('ftypheic'), ...text('GPS')], 'image/heic');
        const encode = vi.spyOn(file, 'processImageToBlob').mockResolvedValueOnce(blob(jpeg()));
        expect(await read(await stripImageMetadata(heic))).toEqual(jpeg());
        const cause = new Error('图片加载失败');
        encode.mockRejectedValueOnce(cause);
        await expect(stripImageMetadata(heic)).rejects.toMatchObject({ message: expect.stringContaining('无法去除拍摄信息'), cause });
    });
});
