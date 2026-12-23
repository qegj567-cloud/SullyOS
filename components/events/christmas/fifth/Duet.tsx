import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Portrait } from './CompanyScene';
import type { FaceLine } from '../../../../utils/christmas2026/fifthFaces';
import { handSignature, handSketch } from './handArt';
import { windowLight } from '../window/WindowLight';
import { glassView, room } from '../window/glassView';
import { handTextTipPoint } from '../window/mist';
import { clamp, inks, knownMotif, type Motif, type Pt, type XY } from '../window/stencils';
import { clipLine, coverage, endOf, startSize, stroke, type InkEvent, type Sheet } from '../window/ink';
import { frostBase, paintPane } from '../window/studio';
import { fingerWidth, pointLimit, recordMark, restoreSheet, strokeLimit, undoMine, type Drawing, type Mark } from './marks';
import type { WindowSound } from './sound';

type Props = {
    name: string; user?: string; banter?: string[]; sketches?: Motif[]; drawing: Drawing; onDraw: (d: Drawing) => void;
    reduced: boolean; paused: boolean; sound: WindowSound; count: () => void;
    waitingForMidnight?: boolean; onRetryMidnight?: () => void;
};
type Gesture = { id: number; points: Pt[]; width: number; color: typeof inks[0]; erase: false; mist: true };
const viewOf = (canvas: HTMLCanvasElement | null) => glassView(canvas?.clientWidth || 390, canvas?.clientHeight || 844);
const lastPoint = (e: InkEvent, t: number) => {
    if (e.kind === 'text' && e.mist) {
        const pts = e.paths[0]?.points;
        const start = pts?.[0]?.t ?? 0;
        const end = pts?.[pts.length - 1]?.t ?? start;
        if (!pts?.[0] || end <= start) return undefined;
        return handTextTipPoint(e.text || '', pts[0], e.width, clamp((t - start) / (end - start)));
    }
    for (let i = e.paths.length - 1; i >= 0; i--) {
        const p = clipLine(e.paths[i].points, t).at(-1);
        if (p) return p;
    }
};

// Keep the cached glass and all animations outside React's render loop.
// The save stores final geometry. Only the actor’s current drawing has a live clock.
export function Duet({ name, user, banter, sketches, drawing, onDraw, reduced, paused, sound, count,
    waitingForMidnight, onRetryMidnight }: Props) {
    const surface = useRef<HTMLCanvasElement>(null);
    const background = useRef<HTMLCanvasElement>(null);
    const tip = useRef<HTMLSpanElement>(null);
    const gesture = useRef<Gesture>();
    const [writing, setWriting] = useState(false);
    const partners = drawing.filter(m => m.by === 'partner' && m.style?.kind === 'asset').length;
    const signed = drawing.some(m => m.by === 'partner' && m.style?.kind === 'text' && m.style?.mist);
    const needSign = Boolean(user && name.trim() && !signed);
    const nextMotif = sketches?.[partners];
    const voice = Math.max(0, partners - 1);
    // Drawing may start before the dialogue arrives. Preserve each line's portrait index.
    const lines = (banter ?? []).flatMap((text, i) => typeof text === 'string' && text.trim()
        ? [{ text: text.trim(), face: ('banter' + i) as FaceLine }] : []);
    const line = lines[Math.min(voice, lines.length - 1)];
    const [aim, target] = useState<XY>();
    const [moving, move] = useState(false);
    const scene = useRef<{ drawing: Drawing; events: Sheet }>();
    if (!scene.current || scene.current.drawing !== drawing) scene.current = { drawing, events: restoreSheet(drawing) };
    const sheet = scene.current.events;
    const play = useRef<{ mark: InkEvent; saved: Mark; since: number; duration: number; pausedAt?: number }>();
    const frame = useRef<number>();
    const short = Array.from(name).length > 6 ? 'TA' : name;
    const hasMine = drawing.some(m => m.by === 'me');
    const retry = waitingForMidnight ? undefined : onRetryMidnight;
    const full = drawing.length >= strokeLimit;
    const noRoom = drawing.length >= strokeLimit - 1;
    const crowded = useMemo(() => coverage(sheet) > .43, [sheet]);

    function paint() {
        frame.current = undefined;
        const canvas = surface.current, sceneNow = scene.current;
        if (!canvas || !sceneNow) return;
        const active = play.current;
        const t = active ? (active.pausedAt ?? performance.now()) - active.since : Infinity;
        const playing = active && !reduced && t < active.duration;
        // All completed player strokes are visible immediately, even if the
        // actor is mid-line. Undo can change the index of the animated layer.
        let events = sceneNow.events;
        if (playing) {
            const i = sceneNow.drawing.indexOf(active.saved);
            if (i >= 0) {
                events = events.slice();
                events[i] = { ...events[i], paths: active.mark.paths };
            }
        }
        paintPane(canvas, frostBase(false), events, playing ? t : Infinity, gesture.current);
        if (tip.current) {
            const p = playing && lastPoint(active.mark, t);
            tip.current.hidden = !p;
            if (p) {
                const screen = viewOf(canvas).screen(p);
                tip.current.style.left = screen.x + 'px';
                tip.current.style.top = screen.y + 'px';
            }
        }
        if (playing) {
            if (!paused) frame.current = requestAnimationFrame(paint);
        } else if (active) { play.current = undefined; move(false); }
    }
    function refresh() {
        if (frame.current !== undefined) cancelAnimationFrame(frame.current);
        paint();
    }
    useLayoutEffect(() => {
        background.current?.getContext('2d')?.drawImage(windowLight(), 0, 0);
    }, []);
    useLayoutEffect(() => {
        const active = play.current;
        if (active && paused) active.pausedAt ??= performance.now();
        if (active && !paused && active.pausedAt !== undefined) {
            active.since += performance.now() - active.pausedAt;
            active.pausedAt = undefined;
        }
        refresh();
        return () => {
            if (frame.current !== undefined) cancelAnimationFrame(frame.current);
            frame.current = undefined;
        };
    }, [sheet, reduced, paused]);
    function change(next: Drawing, events?: Sheet) {
        scene.current = { drawing: next, events: events || restoreSheet(next) };
        onDraw(next);
    }
    // The character follows their own finite plan. Player pointer events
    // and pen lifts must not restart this timer.
    useEffect(() => {
        if ((!needSign && !knownMotif(nextMotif)) || paused || moving || noRoom || crowded) return;
        const id = window.setTimeout(() => {
            const current = scene.current;
            if (!current || document.hidden || play.current || current.drawing.length >= strokeLimit - 1) return;
            const live = gesture.current;
            const occupied = live ? stroke(current.events, live.points, 'pen', 0, live.color, live.width) : current.events;
            const view = viewOf(surface.current);
            const mark = needSign
                ? handSignature(current.events, name, user || '', view.safe, occupied)
                : knownMotif(nextMotif)
                    ? handSketch(current.events, nextMotif, view.size, view.safe, occupied, Math.min(1/3, .41 * room(view.visible)))
                    : undefined;
            if (!mark) return;
            const saved = recordMark(mark);
            if (!reduced) {
                play.current = { mark, saved, since: performance.now(), duration: endOf([mark]) };
                move(true);
            }
            sound.pencil(true);
            // A player may still be dragging a finger across the glass.
            const next = [...current.drawing, saved];
            const settled = { ...mark, paths: mark.paths.map(line => ({
                ...line, points: line.points.map(p => ({ ...p, t: 0 })),
            })) };
            change(next, [...current.events, settled]);
        }, needSign ? 1500 : partners || signed ? 3800 : 1700);
        return () => window.clearTimeout(id);
    }, [needSign, signed, name, user, nextMotif, partners, paused, moving, noRoom, crowded, reduced]);
    function begin(id: number, p: XY) {
        if (gesture.current || full || paused) return;
        gesture.current = { id, color: inks[0], erase: false, mist: true,
            width: fingerWidth(viewOf(surface.current).size), points: [{ ...p, t: 0 }] };
        setWriting(true);
        sound.pencil(false);
        refresh();
    }
    function cursor(e: React.PointerEvent<HTMLCanvasElement>) {
        const b = e.currentTarget.getBoundingClientRect();
        return glassView(b.width, b.height).point(e.clientX - b.left, e.clientY - b.top);
    }
    function trace(e: React.PointerEvent<HTMLCanvasElement>) {
        const g = gesture.current;
        if (!g || g.id !== e.pointerId) return;
        const p = cursor(e), prev = g.points.at(-1)!;
        if (Math.hypot(p.x - prev.x, p.y - prev.y) < .0022) return;
        if (g.points.length === pointLimit) g.points = g.points.filter((_, i) => i % 2 === 0);
        g.points.push({ ...p, t: 0 });
        if (frame.current === undefined) frame.current = requestAnimationFrame(paint);
    }
    function finish(e?: React.PointerEvent<HTMLCanvasElement>) {
        const g = gesture.current;
        if (!g || (e && g.id !== e.pointerId)) return;
        if (e?.type === 'pointerup') trace(e);
        gesture.current = undefined;
        setWriting(false);
        const current = scene.current!;
        const next = stroke(current.events, g.points, 'pen', 0, g.color, g.width, true);
        change([...current.drawing, recordMark(next.at(-1)!)], next);
    }

    return <section className="fv5-duet" data-speaking={moving} data-writing={writing}>
        <div className="fv5-easel">
            <canvas ref={background} width={startSize} height={startSize} aria-hidden="true"/>
            <canvas data-act="glass" ref={surface} width={startSize} height={startSize} role="button" tabIndex={0}
                aria-label="用指尖在雾窗上画画，方向键选择位置，回车落笔"
                onPointerDown={e => {
                    if (!e.isPrimary || e.button !== 0 || gesture.current) return;
                    e.preventDefault(); target(undefined); e.currentTarget.setPointerCapture?.(e.pointerId); begin(e.pointerId, cursor(e));
                }}
                onPointerMove={trace} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
                onContextMenu={e => e.preventDefault()} onBlur={() => target(undefined)}
                onKeyDown={e => {
                    const p = aim || { x: .5, y: .5 };
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        begin(-1, glassView(rect.width, rect.height).point(p.x * rect.width, p.y * rect.height));
                        finish(); return;
                    }
                    if (!e.key.startsWith('Arrow')) return;
                    e.preventDefault();
                    target({ x: clamp(p.x + (e.key === 'ArrowLeft' ? -.035 : e.key === 'ArrowRight' ? .035 : 0)),
                        y: clamp(p.y + (e.key === 'ArrowUp' ? -.035 : e.key === 'ArrowDown' ? .035 : 0)) });
                }} />
            {aim && <span aria-hidden="true" className="fv5-aim" style={{ left: aim.x * 100 + '%', top: aim.y * 100 + '%' }}/>}
            <span ref={tip} hidden className="fv5-finger" aria-hidden="true"/>
        </div>
        {line && <div className="fv5-quote" key={line.face} aria-live="polite">
            <Portrait line={line.face} mini mood={moving ? 'happy' : 'normal'}/>
            <div><small>{short}</small><p>{/^「/.test(line.text) ? line.text : '「' + line.text + '」'}</p></div>
        </div>}
        {!hasMine && <i aria-hidden="true" className="fv5-hint">用指尖在雾上画</i>}
        {full && <span role="status" className="fv5-limit">雾窗画满了，可以撤回一笔。</span>}
        {hasMine && <button type="button" data-act="undo" aria-label="撤回我的上一笔" disabled={writing}
            onClick={() => change(undoMine(drawing))}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5 3 10l5 5M4 10h10a6 6 0 0 1 6 6v2"/></svg>
        </button>}
        <button type="button" className="fv5-midnight" data-act={retry ? 'retry-midnight' : 'count'}
            disabled={writing || waitingForMidnight} onClick={retry ?? count}>
            {waitingForMidnight ? '正在准备倒数…' : retry ? '倒数准备失败，点此重试' : '一起倒数'}
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 1 3.1 7.3L23 9l-6 5.3 1.8 7.7-6.8-4.2L5.2 22 7 14.3 1 9l7.9-.7Z"/></svg>
        </button>
    </section>;
}
