import React, { useEffect, useRef, useState } from 'react';
import type { DrinkCraftConfig } from '../../types';
import {
    appendStirStroke,
    computeStrokeMixGain,
    createRibbonPresetStrokes,
    judgeDrink,
    type DrinkCategory,
} from '../../utils/bank/cafeDrinkMix';
import type { PatisserieCategorySpec } from '../../utils/bankPatisseriePsd';
import { CafeDrinkGlass } from './CafeDrinkGlass';

interface Props {
    category: DrinkCategory;
    spec: PatisserieCategorySpec;
    layers: Record<string, string | null>;
    companion: string;
    amount: number;
    craft?: DrinkCraftConfig;
    onChangeMix: (amount: number, nextCraft?: DrinkCraftConfig) => void;
}

export function CafeStirBar({
    category,
    spec,
    layers,
    companion,
    amount,
    craft,
    onChangeMix,
}: Props) {
    const [showNote, setShowNote] = useState(false);
    const [shaking, setShaking] = useState(false);
    const [spoonPos, setSpoonPos] = useState<{ x: number; y: number } | null>(null);
    const [ribbonStep, setRibbonStep] = useState(0);
    const dragRef = useRef<{ id: number; x: number; y: number } | null>(null);
    const shakeTimerRef = useRef<number>(0);

    useEffect(() => () => window.clearTimeout(shakeTimerRef.current), []);

    function normalizedPoint(el: HTMLDivElement, clientX: number, clientY: number) {
        const rect = el.getBoundingClientRect();
        const x = (clientX - rect.left) / Math.max(1, rect.width);
        const y = (clientY - rect.top) / Math.max(1, rect.height);
        return {
            x: Math.max(0.08, Math.min(0.92, x)),
            y: Math.max(0.08, Math.min(0.92, y)),
        };
    }

    function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const pt = normalizedPoint(e.currentTarget, e.clientX, e.clientY);
        dragRef.current = { id: e.pointerId, x: pt.x, y: pt.y };
        setSpoonPos(pt);
        setShowNote(false);
    }

    function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
        if (!dragRef.current || dragRef.current.id !== e.pointerId) return;
        const pt = normalizedPoint(e.currentTarget, e.clientX, e.clientY);
        const dx = pt.x - dragRef.current.x;
        const dy = pt.y - dragRef.current.y;
        setSpoonPos(pt);
        if (Math.hypot(dx, dy) < 0.045) return;

        const seg: [number, number, number, number] = [dragRef.current.x, dragRef.current.y, pt.x, pt.y];
        dragRef.current = { id: e.pointerId, x: pt.x, y: pt.y };
        const nextStrokes = appendStirStroke(craft?.strokes, seg);
        const gain = computeStrokeMixGain(seg);
        const nextAmount = Math.min(100, Math.max(6, amount + gain));
        onChangeMix(nextAmount, {
            ...craft,
            technique: nextAmount > 74 ? 'shaken' : 'swirled',
            strokes: nextStrokes,
        });
    }

    function endDrag() {
        dragRef.current = null;
        setSpoonPos(null);
    }

    function handleQuickRibbon() {
        const preset = createRibbonPresetStrokes(ribbonStep);
        setRibbonStep((n) => n + 1);
        let strokes = craft?.strokes || [];
        for (const seg of preset) strokes = appendStirStroke(strokes, seg);
        const nextAmount = Math.min(68, Math.max(24, amount + 20));
        setShowNote(false);
        onChangeMix(nextAmount, {
            ...craft,
            technique: 'swirled',
            strokes,
        });
    }

    function handleShake() {
        setShowNote(false);
        setShaking(true);
        window.clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = window.setTimeout(() => setShaking(false), 420);
        onChangeMix(92, {
            ...craft,
            technique: 'shaken',
            strokes: [],
        });
    }

    function handleResetStrata() {
        setShowNote(false);
        onChangeMix(0, {
            ...craft,
            technique: 'layered',
            strokes: [],
        });
    }

    const verdict = judgeDrink(category, layers, amount, craft);

    return (
        <>
            <div className="atelier-pedestal">
                <div
                    className="atelier-drink-touch"
                    role="img"
                    aria-label="当前特调（可直接在杯面滑动搅拌）"
                    data-shaking={shaking ? 'true' : 'false'}
                    onContextMenu={(e) => e.preventDefault()}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onLostPointerCapture={endDrag}
                >
                    <CafeDrinkGlass
                        spec={spec}
                        layers={layers}
                        amount={amount}
                        craft={craft}
                        tastingGlass={Boolean(spoonPos)}
                    />
                    {spoonPos && (
                        <span
                            className="cafe-spoon-cursor"
                            style={{ left: `${spoonPos.x * 100}%`, top: `${spoonPos.y * 100}%` }}
                        />
                    )}
                </div>
            </div>

            <div className="atelier-stir-bar" role="group" aria-label="吧台手法">
                <button type="button" onClick={handleQuickRibbon}>
                    挑云纹
                </button>
                <button type="button" onClick={handleShake}>
                    雪克摇
                </button>
                {amount > 0 && (
                    <button type="button" onClick={handleResetStrata}>
                        重分层
                    </button>
                )}
                <button type="button" onClick={() => setShowNote((v) => !v)}>
                    {showNote ? '收起品鉴' : '试饮笺'}
                </button>
            </div>

            {showNote && (
                <aside className="atelier-tasting-note" role="status" onClick={() => setShowNote(false)}>
                    <header>
                        <strong>{verdict.title}</strong>
                        <span>{verdict.total}分</span>
                    </header>
                    <p>
                        {companion}：「{verdict.line}」
                    </p>
                </aside>
            )}
        </>
    );
}
