import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { paintWinterScene } from '../winterScene';
import { makeFireworks } from './fireworks';
import { Fir } from './Postcard';
import { hasMistPane, type Drawing } from './marks';

export function fitCanvas(canvas: HTMLCanvasElement) {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 2, 1700 / Math.max(w, h));
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const ctx = canvas.getContext('2d');
    ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { w, h, ctx };
}

function lightWindow(ctx: CanvasRenderingContext2D, w: number, h: number) {
    paintWinterScene(ctx, w, h, { spruces: false });
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#030d20a6');
    shade.addColorStop(.35, '#071e39aa');
    shade.addColorStop(.51, '#0c25468c');
    shade.addColorStop(.76, '#17325530');
    shade.addColorStop(1, '#091322cc');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    // Warm bulbs follow the painted arch. Keep the middle of the pane clear.
    const rx = Math.min(w * .431, h * .5), ry = h * .217;
    ctx.beginPath();
    ctx.ellipse(w / 2, h * .249, rx, ry, 0, Math.PI, 2 * Math.PI);
    ctx.strokeStyle = '#e8ba7766';
    ctx.lineWidth = .75;
    ctx.stroke();
    for (let i = 0; i <= 32; i++) {
        const a = i * Math.PI / 32, x = w / 2 + rx * Math.cos(a), y = h * .249 - ry * Math.sin(a);
        const r = i % 4 ? 1.24 : 1.9;
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 9);
        glow.addColorStop(0, '#ffd381bf');
        glow.addColorStop(1, '#ff9e4200');
        ctx.fillStyle = glow;
        ctx.fillRect(x - r * 9, y - r * 9, r * 18, r * 18);
        ctx.fillStyle = '#ffedbb';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
    // Condensation gathers near the two cold edges of the pane.
    for (const left of [true, false]) {
        ctx.save();
        ctx.translate(left ? w * .063 : w * .937, h * .249);
        if (!left) ctx.scale(-1, 1);
        ctx.save();
        ctx.scale(1, h * .265 / (w * .19));
        const mist = ctx.createRadialGradient(0, w * .19, 0, 0, w * .19, w * .19);
        mist.addColorStop(0, '#cedce434');
        mist.addColorStop(1, '#cedce400');
        ctx.fillStyle = mist;
        ctx.fillRect(0, 0, w * .19, w * .38);
        ctx.restore();
        for (let i = 0; i < 85; i++) {
            const r = .5 + (i * .373) % 1;
            const x = ((i * .618) % 1) ** 3 * w * .135, y = (i * i * .0753) % .5 * h;
            ctx.fillStyle = '#edfcff42';
            ctx.beginPath();
            ctx.ellipse(x, y, r, r * (i % 8 ? 1.2 : 2.5), 0, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}

type Props = { show: boolean; reduced: boolean; drawing: Drawing; boom: () => void; paused: boolean };
export function Sky({ show, reduced, drawing, boom, paused }: Props) {
    const backdrop = useRef<HTMLCanvasElement>(null);
    const sky = useRef<HTMLCanvasElement>(null);
    const strokes = useRef(drawing);
    strokes.current = drawing;
    const sound = useRef(boom);
    sound.current = boom;
    const elapsed = useRef(0);
    const play = useRef<ReturnType<typeof makeFireworks>>();

    useLayoutEffect(() => {
        const layer = backdrop.current!, film = sky.current!;
        function resize() {
            const { ctx, w, h } = fitCanvas(layer);
            fitCanvas(film);
            if (ctx) lightWindow(ctx, w, h);
            play.current = undefined;
        }
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(layer);
        return () => observer.disconnect();
    }, []);
    useEffect(() => { elapsed.current = 0; play.current = undefined; }, [show]);
    useEffect(() => {
        if (paused) return;
        const film = sky.current!, ctx = film.getContext('2d');
        if (!ctx) return;
        let frame = 0, last = performance.now();
        const draw = (time: number) => {
            frame = requestAnimationFrame(draw);
            if (time - last < (reduced ? 200 : show ? 16 : 33)) return;
            elapsed.current += Math.min(.25, (time - last) * .001);
            last = time;
            const w = film.clientWidth, h = film.clientHeight;
            if (!w || !h) return;
            const sec = elapsed.current;
            ctx.clearRect(0, 0, w, h);
            if (show) {
                ctx.fillStyle = '#02092366';
                ctx.fillRect(0, 0, w, h);
                if (!play.current) {
                    const square = hasMistPane(strokes.current);
                    const gw = Math.min(w * .88, h * (square ? .54 : .405)), gh = square ? gw : gw * 4 / 3;
                    play.current = makeFireworks(w, h,
                        { x: (w - gw) / 2, y: h * .45 - gh / 2, w: gw, h: gh },
                        strokes.current, () => sound.current());
                }
                play.current.paint(ctx, sec, reduced);
            }
            if (!reduced) {
                for (let i = 0; i < 96; i++) {
                    const t = (i * 7.37) % 1;
                    const x = w * (.07 + .86 * (i * .618 % 1)) + Math.sin(i + sec * .47) * 8;
                    const y = (.1 + (i * i * .07437 + sec * (.016 + .036 * t)) % .7) * h;
                    ctx.beginPath();
                    ctx.arc(x, y, .45 + t * t * 1.8, 0, Math.PI * 2);
                    ctx.fillStyle = i % 2 ? '#f5f8ffd6' : '#c5e2ff80';
                    ctx.fill();
                }
            }
        };
        frame = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(frame);
    }, [show, reduced, paused]);
    return <>
        <canvas className="fv5-panorama" ref={backdrop} aria-hidden="true"/>
        <svg className="fv5-fir fv5-distant" viewBox="-106 -252 212 262" aria-hidden="true">
            <ellipse cy="-1" rx="92" ry="7" fill="#09213c" opacity=".6"/>
            <Fir sky="midnight" lights={false}/>
        </svg>
        <svg className="fv5-fir" viewBox="-101 -274 202 282" aria-hidden="true">
            <ellipse cy="-1" rx="86" ry="7" fill="#09213c" opacity=".65"/>
            <Fir sky="midnight"/>
        </svg>
        <canvas className="fv5-panorama" ref={sky} aria-hidden="true"
            onPointerDown={e => {
                if (!show || reduced || !e.isPrimary) return;
                const bounds = e.currentTarget.getBoundingClientRect();
                play.current?.launch(e.clientX - bounds.left, Math.min(bounds.height * .52, e.clientY - bounds.top), elapsed.current);
            }}/>
    </>;
}

export function Coffee() {
    return <svg className="fv5-cups" viewBox="0 0 380 130" aria-hidden="true">
        <path fill="#141725" d="M-500 86H880V520H-500Z"/>
        <path d="M-500 86H880M-500 98H880" fill="none" stroke="#c49c6f" opacity=".54" />
        {[0, 1].map(i => <g key={i} transform={i ? 'translate(331 0) scale(-.92 .96)' : 'translate(46 -4)'}>
            <ellipse cx="30" cy="95" rx="51" ry="6" fill="#050b1a"/>
            <ellipse cx="30" cy="91" rx="46" ry="4" fill="#776055" stroke="#dfbf91"/>
            <path d="M5 57 Q-18 49 -8 69 Q-4 76 11 77" stroke="#c99e71" strokeWidth="5" fill="none"/>
            <path d="M0 51 Q2 91 20 92 H44 Q60 91 62 51 Z" fill={i ? '#63363c' : '#1c3a42'} stroke="#e4b884" />
            <path d="M4 60Q32 65 58 60M9 78Q31 81 52 78" stroke="#dfb584" fill="none" opacity=".7"/>
            <path fill="#ffe6a8" d="M32 63 33 68 38 70 33 71 32 77 30 71 25 70 30 68Z"/>
            <ellipse cx="31" cy="51" rx="31" ry="4.5" fill="#301d1f" stroke="#f8cf95" strokeWidth="2"/>
            <path className="fv5-steam" d="M22 44C10 30 43 30 26 9M36 43C25 29 49 34 42 18"
                fill="none" stroke="#ffe8d5" strokeWidth="2" strokeLinecap="round" />
        </g>)}
    </svg>;
}
