import { useLayoutEffect, useRef, type PointerEvent, type RefObject } from 'react';

type Point = { x: number; y: number };
type Transform = (scale: number, from: Point, to: Point) => void;
type Drag = {
    id: string; origin: Point; start: Point; rect: DOMRect; moved: boolean;
    fingers: Map<number, Point>;
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const relative = (rect: DOMRect, point: Point) => ({
    x: (point.x - rect.left) / rect.width * 100 - 50,
    y: (point.y - rect.top) / rect.height * 100 - 50,
});

/** Both cameras use frame percentages. Only the Christmas camera opts into pinch and wheel zoom. */
export function useSARPhotoDrag(stage: RefObject<HTMLElement | null>, move: (id: string, x: number, y: number) => void,
    transform?: Transform) {
    const drag = useRef<Drag | null>(null);
    const zoom = useRef(transform);
    useLayoutEffect(() => { zoom.current = transform; });
    const enabled = !!transform;
    useLayoutEffect(() => {
        const el = stage.current;
        if (!enabled || !el) return;
        const wheel = (event: WheelEvent) => {
            if (!event.deltaY) return;
            event.preventDefault();
            event.stopPropagation();
            if (drag.current) return;
            const anchor = relative(el.getBoundingClientRect(), { x: event.clientX, y: event.clientY });
            const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1);
            zoom.current?.(Math.exp(-Math.max(-240, Math.min(240, delta)) * .002), anchor, anchor);
        };
        el.addEventListener('wheel', wheel, { passive: false });
        return () => {
            el.removeEventListener('wheel', wheel);
            drag.current = null;
        };
    }, [stage, enabled]);

    const start = (event: PointerEvent, id: string, origin: Point) => {
        if (!stage.current || event.button !== 0) return;
        const active = drag.current;
        if (active ? (!transform || event.pointerType !== 'touch' || active.fingers.size >= 2) : !event.isPrimary) return;
        const rect = active?.rect ?? stage.current.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        event.preventDefault();
        event.stopPropagation();
        // A quick release or OS cancellation can retire a touch before capture.
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { return; }
        const point = { x: event.clientX, y: event.clientY };
        const state = active ?? { id, origin, start: point, moved: false, rect, fingers: new Map<number, Point>() };
        state.fingers.set(event.pointerId, point);
        if (active) {
            state.id = 'background';
            state.moved = true;
        }
        drag.current = state;
        return state.id;
    };
    const update = (event: PointerEvent) => {
        const p = drag.current, prev = p?.fingers.get(event.pointerId);
        if (!p || !prev) return;
        const point = { x: event.clientX, y: event.clientY };
        if (!p.moved && transform && distance(point, p.start) < 4) return;
        p.moved = true;
        p.fingers.set(event.pointerId, point);
        if (transform && p.id === 'background') {
            let other: Point | undefined;
            for (const [id, finger] of p.fingers) if (id !== event.pointerId) other = finger;
            // Keep the point under the two fingers stationary as their distance changes.
            if (other) {
                transform(Math.max(8, distance(point, other)) / Math.max(8, distance(prev, other)),
                    relative(p.rect, midpoint(prev, other)), relative(p.rect, midpoint(point, other)));
            } else transform(1, relative(p.rect, prev), relative(p.rect, point));
        } else {
            move(p.id, p.origin.x + (point.x - p.start.x) / p.rect.width * 100,
                p.origin.y + (point.y - p.start.y) / p.rect.height * 100);
        }
    };
    const stop = (event: PointerEvent) => {
        const state = drag.current;
        if (!state?.fingers.delete(event.pointerId)) return;
        if (!state.fingers.size) drag.current = null;
    };
    return { start, active: () => !!drag.current,
        handlers: { onPointerMove: update, onPointerUp: stop, onPointerCancel: stop, onLostPointerCapture: stop } };
}
