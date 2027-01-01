import React, { useLayoutEffect, useRef } from 'react';

interface TicketStageProps {
    canvas: React.RefObject<HTMLCanvasElement>;
    front?: string;
    title: string;
    signature: string;
    turns: number;
    onTurn: (step: number) => void;
    ready: boolean;
    error: string;
    holding: boolean;
}

const limit = (n: number, range = 1) => Math.max(-range, Math.min(n, range));
const rotation = (turns: number) => 'rotateY(' + turns * 180 + 'deg)';

interface Drag {
    id: number;
    startX: number;
    startY: number;
    rect: DOMRect;
    reduced: boolean;
    moved: boolean;
}

// Hold the hit area still. Only the two pre-painted surfaces and their light strips move.
export default function TicketStage({canvas,front,title,signature,turns,onTurn,ready,error,holding}: TicketStageProps) {
    const deck = useRef<HTMLButtonElement>(null);
    const card = useRef<HTMLSpanElement>(null);
    const drag = useRef<Drag | null>(null);
    const skipClick = useRef(false);
    const frame = useRef<number | null>(null);
    const reverse = turns % 2 !== 0;

    function settle(step: number) {
        const active = drag.current;
        drag.current = null;
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        frame.current = null;
        const node = card.current;
        if (node) {
            node.removeAttribute('data-pressed');
            node.style.transform = rotation(turns + step);
            node.style.removeProperty('--glint-x');
        }
        if (active && deck.current?.hasPointerCapture?.(active.id)) deck.current.releasePointerCapture(active.id);
        if (step) onTurn(step);
    }

    useLayoutEffect(() => {
        // A browser gesture, window switch or change of ticket must not strand a tilted card.
        const cancel = () => {
            if (!drag.current) return;
            skipClick.current = true;
            settle(0);
        };
        window.addEventListener('blur', cancel);
        return () => {
            window.removeEventListener('blur', cancel);
            cancel();
        };
    }, [holding, ready, turns]);

    function move(x: number, y: number) {
        const active = drag.current;
        if (!active) return;
        const {rect, startX, startY} = active;
        const dx = x - startX;
        if (Math.hypot(dx, y - startY) > 6) active.moved = true;
        if (active.reduced) return;
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => {
            frame.current = null;
            const node = card.current;
            if (!node || drag.current !== active) return;
            const u = limit((x - rect.left) / rect.width * 2 - 1);
            const v = limit((y - rect.top) / rect.height * 2 - 1);
            // Let the first part of a drag rock the foil before the horizontal turn.
            const progress = Math.max(0, limit((Math.abs(dx) / rect.width - .085) / .48));
            const yaw = Math.sign(dx) * progress * 180;
            const angle = turns * 180 + yaw + u * 10;
            node.style.transform = 'translateY(-3px) rotateZ(' + u * 2.5 + 'deg) rotateX(' +
                (-v * 13) + 'deg) rotateY(' + angle + 'deg) scale(1.018)';
            const side = Math.cos(angle * Math.PI / 180) < 0 ? -1 : 1;
            node.style.setProperty('--glint-x', (side * (u * 55 + v * 10)) + '%');
        });
    }
    function down(e: React.PointerEvent<HTMLButtonElement>) {
        if (!ready || !e.isPrimary || e.button !== 0 || drag.current || !card.current) return;
        skipClick.current = false;
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        drag.current = {id:e.pointerId,startX:e.clientX,startY:e.clientY,rect,reduced,moved:false};
        e.currentTarget.setPointerCapture(e.pointerId);
        if (!reduced) card.current.dataset.pressed = '';
        move(e.clientX, e.clientY);
    }
    function up(e: React.PointerEvent<HTMLButtonElement>) {
        const active = drag.current;
        if (!active || active.id !== e.pointerId) return;
        const dx = e.clientX - active.startX;
        skipClick.current = active.moved || Math.hypot(dx, e.clientY - active.startY) > 6;
        settle(Math.abs(dx) >= active.rect.width * .28 ? Math.sign(dx) : 0);
    }
    function cancel(e: React.PointerEvent<HTMLButtonElement>) {
        if (drag.current?.id === e.pointerId) {
            skipClick.current = true;
            settle(0);
        }
    }

    return <button type="button" ref={deck} className="express-proof" disabled={!ready}
        aria-label={reverse ? '查看车票正面' : '查看车票背面'}
        onPointerDown={down}
        onPointerMove={e => { if (drag.current?.id === e.pointerId) move(e.clientX, e.clientY); }}
        onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={cancel}
        onClick={e => {
            if (e.detail && skipClick.current) { skipClick.current = false; return; }
            if (!drag.current) onTurn(1);
        }}
        onKeyDown={e => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            if (!e.repeat && !drag.current) onTurn(e.key === 'ArrowLeft' ? -1 : 1);
        }}>
        <span ref={card} className="express-art" hidden={!ready} data-side={reverse ? 'back' : 'front'}
            style={{transform:rotation(turns)}}>
            <span className="express-face" aria-hidden={reverse}>
                {front && <img src={front} alt={title + '正面'} draggable={false}/>}
            </span>
            <span className="express-face express-back" aria-hidden={!reverse}>
                <canvas ref={canvas} aria-label={'车票背面 · '+signature}/>
            </span>
        </span>
        {!ready && <small role="status">{error || '正在准备车票…'}</small>}
    </button>;
}
