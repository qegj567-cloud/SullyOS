import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_STICKERS, stickerImageUrl } from '../diaryStickers';

// twemoji 的图片文件名会去掉变体选择符 fe0f（带 200d 的组合表情除外），
// 写成 2601-fe0f.png 会 404，贴纸面板里就露出裂图。
describe('交换日记默认贴纸', () => {
    it('存的是外部地址、不带 fe0f，显示时换成包内实际存在的图', () => {
        for (const url of DEFAULT_STICKERS) {
            expect(url).toMatch(/^https:\/\/cdnjs\.cloudflare\.com\/.+\/72x72\/[0-9a-f]+\.png$/);
            expect(stickerImageUrl(url)).toMatch(/^\/twemoji\//);
            expect(existsSync('public' + stickerImageUrl(url)), url).toBe(true);
        }
        const cloud = DEFAULT_STICKERS.find(url => url.endsWith('/2601.png'))!;
        expect(stickerImageUrl(cloud.replace('2601', '2601-fe0f'))).toBe('/twemoji/2601.png');
    });

    it('用户自己导入的贴纸原样使用', () => {
        const base = DEFAULT_STICKERS[0].replace(/[^/]+$/, '');
        for (const url of [base + '1f984.png', 'https://img.example/a.png', 'blobref:b_1', '🌿']) expect(stickerImageUrl(url)).toBe(url);
    });
});
