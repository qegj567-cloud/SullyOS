import { expect, it } from 'vitest';
import { placeReplyStickers, REPLY_STICKER_STRIP_TOP } from './diaryStickers';

it('回信贴纸落在页脚那一条里、左右不出页，互相错开', () => {
    for (let round = 0; round < 200; round++) {
        const stickers = placeReplyStickers(['🌿', '☁️', '⭐']);
        stickers.forEach((sticker, i) => {
            expect(sticker.y).toBeGreaterThan(REPLY_STICKER_STRIP_TOP);
            expect(sticker.y).toBeLessThan(95);
            expect(sticker.x).toBeGreaterThan(10);
            expect(sticker.x).toBeLessThan(90);
            if (i) expect(sticker.x - stickers[i - 1].x).toBeGreaterThan(15);
        });
    }
    expect(placeReplyStickers([])).toEqual([]);
});
