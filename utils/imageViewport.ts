/**
 * 看大图和裁剪共用的缩放、平移算法。
 * 坐标以画框中心为原点，单位是画框宽高的百分比；box 是图片在 1 倍时占画框的百分比：
 * 看图是完整显示（不超过 100），裁剪是铺满（不小于 100）。
 */
export type Point = { x: number; y: number };
export type Box = { w: number; h: number };
export type Pose = Point & { scale: number };

export const REST: Pose = { scale: 1, x: 0, y: 0 };

/** 图片比画框大的方向可以拖到边缘为止，不够大的方向固定居中。 */
export function clampPose({ scale, x, y }: Pose, box: Box): Pose {
    const clamp = (value: number, size: number) => {
        const limit = Math.max(0, (size * scale - 100) / 2);
        return Math.max(-limit, Math.min(limit, value)) || 0;
    };
    return { scale, x: clamp(x, box.w), y: clamp(y, box.h) };
}

/** 缩放并平移：手势前位于 from 的那一点，之后落在 to。 */
export function movePose(pose: Pose, factor: number, from: Point, to: Point, box: Box, max: number): Pose {
    const scale = Math.max(1, Math.min(max, pose.scale * factor));
    const ratio = scale / pose.scale;
    return clampPose({ scale, x: to.x - (from.x - pose.x) * ratio, y: to.y - (from.y - pose.y) * ratio }, box);
}

/** 图片铺满画框（多出的部分在画框外）时，1 倍的大小。aspect 是画框的宽高比。 */
export function coverBox(width: number, height: number, aspect: number): Box {
    const ratio = width / height / aspect;
    return ratio >= 1 ? { w: ratio * 100, h: 100 } : { w: 100, h: 100 / ratio };
}

/** 画框里看得到的那一块在原图上的位置，单位是原图像素。 */
export function cropRect(width: number, height: number, pose: Pose, box: Box) {
    const shownW = box.w * pose.scale, shownH = box.h * pose.scale;
    return {
        x: ((shownW - 100) / 2 - pose.x) / shownW * width,
        y: ((shownH - 100) / 2 - pose.y) / shownH * height,
        width: 100 / shownW * width,
        height: 100 / shownH * height,
    };
}
