import { describe, expect, it } from 'vitest';
import { clampPose, coverBox, cropRect, movePose, REST } from './imageViewport';

describe('看图与裁剪的缩放平移', () => {
    it('缩放时手指下的那一点不动', () => {
        const box = { w: 100, h: 100 }, at = { x: 20, y: -30 };
        const pose = movePose(REST, 2, at, at, box, 4);
        expect(pose.scale).toBe(2);
        // 原来在 at 的图上那一点，变换后仍在 at
        expect(pose.x + at.x * 2).toBeCloseTo(at.x);
        expect(pose.y + at.y * 2).toBeCloseTo(at.y);
    });

    it('倍数不越界，缩回 1 倍时回到居中', () => {
        const box = { w: 100, h: 60 };
        const big = movePose(REST, 99, { x: 40, y: 20 }, { x: 40, y: 20 }, box, 4);
        expect(big.scale).toBe(4);
        expect(movePose(big, 0.01, { x: 0, y: 0 }, { x: 0, y: 0 }, box, 4)).toEqual(REST);
    });

    it('只能拖到图片边缘，不够大的方向不动', () => {
        expect(clampPose({ scale: 2, x: 999, y: -999 }, { w: 100, h: 40 })).toEqual({ scale: 2, x: 50, y: 0 });
    });

    it('不动直接确认时取最大的居中方块，横图竖图都一样', () => {
        expect(cropRect(1600, 900, REST, coverBox(1600, 900, 1))).toEqual({ x: 350, y: 0, width: 900, height: 900 });
        const tall = cropRect(900, 1600, REST, coverBox(900, 1600, 1));
        expect(tall.x).toBeCloseTo(0); expect(tall.y).toBeCloseTo(350);
        expect(tall.width).toBeCloseTo(900); expect(tall.height).toBeCloseTo(900);
    });

    it('拖到边缘时取到原图的边，不越出原图', () => {
        const box = coverBox(1600, 900, 390 / 540);
        const pose = movePose(REST, 2, { x: 0, y: 0 }, { x: 9999, y: 9999 }, box, 3.5);
        const rect = cropRect(1600, 900, pose, box);
        expect(rect.x).toBeCloseTo(0); expect(rect.y).toBeCloseTo(0);
        expect(rect.width / rect.height).toBeCloseTo(390 / 540);
        const other = cropRect(1600, 900, movePose(pose, 1, { x: 0, y: 0 }, { x: -9999, y: -9999 }, box, 3.5), box);
        expect(other.x + other.width).toBeCloseTo(1600); expect(other.y + other.height).toBeCloseTo(900);
    });
});
