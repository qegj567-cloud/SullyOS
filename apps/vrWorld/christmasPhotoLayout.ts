export type Point = { x: number; y: number };
export type Pose = Point & { id: string; scale: number; flip: boolean; costume?: string | null };
export type View = Point & { zoom: number };
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
export const frame = { w: 1296, h: 1120, x: 48, y: 44, width: 1200, height: 900 };
export const maxZoom = 3.5;
export const fullFrame: View = { x: 0, y: 0, zoom: 1 };
export const poseWidth = (actor: Pose) => actor.scale * 36;

export function arrange(actors: Pose[]): Pose[] {
    const front = actors.length > 5 ? Math.ceil(actors.length / 2) : actors.length;
    // A second row adds space above the first, not larger heads.
    const scale = Math.min(1, 95 / (30 * Math.min(5, actors.length)));
    return actors.map((actor, i) => {
        const back = i >= front, count = back ? actors.length - front : front;
        const pitch = Math.min(30, scale * 35, 95 / count);
        return { ...actor, x: 50 + ((back ? i - front : i) - (count - 1) / 2) * pitch,
            y: (back ? 65 : 96) + (i === 1 ? 2 : 0), scale };
    });
}

export function constrain(p: Pose): Pose {
    const width = poseWidth(p);
    return { ...p, x: clamp(p.x, width * .42, 100 - width * .42), y: clamp(p.y, width * 4/3, 100) };
}

// Image dimensions after cover, in percentages of the visible photo. A tall room
// already has vertical travel at 1x, before the user does any zooming.
export function coverSize(width: number, height: number) {
    const ratio = (width / height) / (frame.width / frame.height);
    return { width: Math.max(100, ratio * 100), height: Math.max(100, 100 / ratio) };
}
type Size = ReturnType<typeof coverSize>;
const center = { x: 0, y: 0 };
export function transformView(view: View, size: Size, zoom: number, from = center, to = from): View {
    zoom = clamp(zoom, 1, maxZoom);
    const scale = zoom / view.zoom;
    const axis = (key: keyof Point, length: number) => {
        const limit = (length * zoom - 100) / 2;
        return clamp(to[key] + (view[key] - from[key]) * scale, -limit, limit);
    };
    return { x: axis('x', size.width), y: axis('y', size.height), zoom };
}

export function initialView(id: string, size: Size): View {
    if (id !== 'sar') return fullFrame;
    // Start just above the gifts, with the star and the tree clear of the front row.
    return transformView({ x: .085 * size.width, y: .182 * size.height, zoom: 1 }, size, 1.35);
}
