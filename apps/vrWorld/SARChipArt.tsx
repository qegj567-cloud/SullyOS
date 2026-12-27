import React, { memo, useLayoutEffect, useRef } from 'react';
import alterEgoCover from '../../assets/sar/alter-ego-cover.png';
import {
    ArrowsClockwise, Bandaids, BookOpenText, Brain, CastleTurret, ClockCounterClockwise,
    CloudSlash, Crown, Diamond, DoorOpen, Envelope, Feather, Fingerprint, Fire, Flag, FlowerLotus, GameController,
    Gavel, Gear, GraduationCap, HandHeart, Heart, HourglassHigh, HourglassLow, IdentificationCard, Key,
    Lightning, LinkBreak, LockKeyOpen, MagicWand, MaskHappy, MaskSad, PersonSimpleWalk, Planet, Robot, Scales, Scroll,
    ShieldCheck, Shuffle, Snowflake, Spiral, StarFour, SunHorizon, Sword, Train, Tree, Users, UsersThree, Waves,
} from '@phosphor-icons/react';
import type { SARModuleDefinition, SARModulePool } from '../../utils/vrWorld/sarGacha';

// Match each chip's stable number, independent of archive order, pagination and quantity.
const emblems = {
    variant: [
        PersonSimpleWalk, CloudSlash, Shuffle, LinkBreak, HourglassLow, FlowerLotus, Bandaids, Crown, Feather,
        MaskSad, Scales, UsersThree, Lightning, Sword, Fingerprint, HandHeart, Diamond, Users, Robot,
        IdentificationCard, Brain, BookOpenText, HourglassHigh, ClockCounterClockwise, SunHorizon,
    ],
    story: [
        CastleTurret, Scroll, Fire, ShieldCheck, GraduationCap, Gear, GameController, Train, Waves, Snowflake,
        Spiral, Planet, Gavel, Tree, Heart, MagicWand, ArrowsClockwise, Envelope, DoorOpen, Flag, MaskHappy,
        StarFour, Key, LockKeyOpen,
    ],
};

type Pen = CanvasRenderingContext2D;
type Ink = string | CanvasGradient;
const tau = Math.PI * 2;
const gold = '#f6d69a';

function disc(c: Pen, x: number, y: number, r: number, fill: Ink | null, edge?: Ink) {
    c.beginPath(); c.arc(x, y, r, 0, tau);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (edge) { c.strokeStyle = edge; c.stroke(); }
}

function gleam(c: Pen, x: number, y: number, size: number, light: string) {
    const glow = c.createRadialGradient(x, y, 0, x, y, size);
    glow.addColorStop(0, light); glow.addColorStop(1, light.slice(0, 7) + '00');
    disc(c, x, y, size, glow);
}

function path(c: Pen, d: string, fill: Ink | null, stroke?: Ink) {
    const p = new Path2D(d);
    if (fill) { c.fillStyle = fill; c.fill(p); }
    if (stroke) { c.strokeStyle = stroke; c.stroke(p); }
}

function star(c: Pen, x: number, y: number, size: number, color = gold) {
    c.save(); c.translate(x, y); c.scale(size / 10, size / 10);
    path(c, 'M0 -14 Q1 -1 10 0 Q1 1 0 14 Q-1 1 -10 0 Q-1 -1 0 -14', color);
    c.restore();
}

function rays(c: Pen, x: number, y: number, r: number, length: number, count: number) {
    c.save(); c.translate(x, y); c.strokeStyle = '#ffdfa988'; c.lineWidth = .8;
    c.beginPath();
    for (let i = 0; i < count; i++) {
        c.moveTo(0, r); c.lineTo(0, r + length * (i % 4 === 0 ? 1 : i % 2 ? .28 : .52)); c.rotate(tau / count);
    }
    c.stroke(); c.restore();
}

function gate(c: Pen, tone: string) {
    gleam(c, 150, 220, 180, '#ffbe6488');
    for (const r of [100, 109, 129]) disc(c, 150, 177, r, null, '#ffd69e80');
    rays(c, 150, 177, 112, 48, 80);
    const door = 'M86 306 V174 Q86 130 150 83 Q214 130 214 174 V306Z';
    const light = c.createLinearGradient(0, 85, 0, 299);
    light.addColorStop(0, '#f68b79'); light.addColorStop(.6, '#ffcf8e'); light.addColorStop(1, '#fffbd2');
    path(c, door, light, gold);
    disc(c, 150, 222, 37, '#fffae8');
    for (const side of [1, -1]) {
        c.save(); if (side < 0) { c.translate(300, 0); c.scale(-1, 1); }
        path(c, 'M0 314 L0 268 L26 269 V207 L34 192 L42 207 V272 H54 V127 L63 89 L72 127 V292 H83 V174 Q84 129 150 79 Q92 145 93 175 V310Z', '#281a36', gold);
        path(c, 'M45 303 V197 L63 167 L80 197 V301 M74 184 V162 Q77 114 150 68', null, gold);
        path(c, 'M56 248 V198 L63 182 L70 198 V248Z', tone, gold);
        for (const y of [139, 144, 261, 268]) c.fillRect(49, y, 28, 2);
        star(c, 63, 86, 7); star(c, 33, 192, 4);
        c.restore();
    }
    for (let i = 0; i < 14; i++) {
        const r = 25 + i * 9;
        c.fillStyle = '#301e3a'; c.fillRect(150 - r, 294 + i * 6, 2 * r, 6);
        c.fillStyle = gold; c.fillRect(150 - r, 294 + i * 6, 2 * r, 1.4);
    }
    path(c, 'M135 293 Q143 278 144 269 Q150 260 156 269 L163 292Z', '#2b1c32');
    disc(c, 150, 262, 4, '#2b1c32');
    star(c, 150, 80, 14, '#fff7d4');
}

function paint(c: Pen, pool: SARModulePool, face: 'cover' | 'back' | 'chip', number: number, tone: string) {
    const world = pool === 'story', back = face === 'back';
    const night = world ? '#261527' : '#11172e';
    const sky = c.createLinearGradient(0, 0, 0, 468);
    sky.addColorStop(0, night); sky.addColorStop(.38, back ? night : tone);
    sky.addColorStop(.65, back ? '#29263f' : world ? '#feaf77' : '#aaa5e6'); sky.addColorStop(.83, night);
    c.fillStyle = sky; c.fillRect(0, 0, 300, 468);
    let seed = number + 85;
    const noise = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 215; i++) {
        const x = noise() * 300, y = noise() * 430;
        if (i % 16 === 0) star(c, x, y, 2 + noise() * 4, '#fffad7');
        else disc(c, x, y, noise() * 1.35, '#fff8ebae');
    }
    if (back || face === 'chip') {
        const y = back ? 234 : 184;
        gleam(c, 150, y, 144, '#ffe0ab70');
        rays(c, 150, y, 88, 64, 80);
        for (const r of [87, 96, 117]) disc(c, 150, y, r, null, '#ffdf9eb8');
        disc(c, 150, y, 77, night, gold);
        c.save(); c.translate(150, y); c.rotate(number * .37);
        for (let i = 0; i < 8; i++) {
            path(c, 'M-27 73 L0 108 L27 73', null, '#ffdc98');
            star(c, 0, 109, 6); c.rotate(tau / 8);
        }
        c.restore();
        if (back) {
            star(c, 150, y, 60); star(c, 150, y, 42, night); star(c, 150, y, 24);
        } else {
            disc(c, 150, y, 68, null, '#ffdfa97a');
            gleam(c, 150, y, 70, tone + '99');
            for (let layer = 0; layer < 3; layer++) {
                c.beginPath(); c.moveTo(0, 430);
                for (let x = 0; x <= 302; x += 2) {
                    const altitude = 316 + layer * 19 - Math.abs(150 - x) * .23 + Math.sin(x * .037 + number + layer) * 11;
                    c.lineTo(x, altitude + noise() * 5);
                    if (world && x % 12 === 0) c.lineTo(x + 2, altitude - noise() * 37);
                }
                c.lineTo(300, 430); c.fillStyle = [tone + 'aa', night + 'ad', night][layer]; c.fill();
            }
        }
    } else gate(c, tone);
    if (!back) {
        const shade = c.createLinearGradient(0, 298, 0, 468);
        shade.addColorStop(0, night + '00'); shade.addColorStop(.51, night); shade.addColorStop(1, '#090c21');
        c.fillStyle = shade; c.fillRect(0, 298, 300, 170);
    }
    // Engraved frame, mirrored from a single corner.
    c.lineWidth = 1.3; c.strokeStyle = gold; c.strokeRect(8, 8, 284, 452);
    for (const sx of [1, -1]) for (const sy of [1, -1]) {
        c.save(); c.translate(sx < 0 ? 300 : 0, sy < 0 ? 468 : 0); c.scale(sx, sy);
        path(c, 'M150 15 H61 Q15 15 15 61 V234 M15 82 L24 61 L15 42 M82 15 L61 24 L42 15 M17 17 Q28 48 43 43 Q47 28 17 17Z', null, gold);
        star(c, 32, 32, 6); disc(c, 15, 91, 2.6, gold); disc(c, 91, 15, 2.6, gold);
        path(c, 'M15 114 Q34 157 15 187 M15 178 Q45 221 15 234', null, '#ffe1b2a6');
        c.restore();
    }
    star(c, 150, 18, 10); star(c, 150, 450, 10);
    if (face === 'cover') {
        star(c, 150, 348, 10); path(c, 'M53 348 H131 M169 348 H247', null, gold);
    }
}

export const SARChipArt = memo(function SARChipArt({ pool, chip, back = false }: {
    pool: SARModulePool; chip?: SARModuleDefinition; back?: boolean;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const number = chip ? Number(chip.id.slice(-2)) : 0;
    const Symbol = emblems[pool][number - 1] ?? StarFour;
    useLayoutEffect(() => {
        const el = canvas.current, c = el?.getContext('2d');
        if (!el || !c) return;
        const tone = getComputedStyle(el).getPropertyValue('--sar-card-accent').trim();
        c.setTransform(el.width / 300, 0, 0, el.height / 468, 0, 0);
        paint(c, pool, chip ? 'chip' : back ? 'back' : 'cover', number, tone || (pool === 'story' ? '#ad5266' : '#485a99'));
    }, [pool, chip, back, number]);
    // The artist's two profiles are the complete, text-free front plate.
    if (pool === 'variant' && !chip && !back) {
        return <img src={alterEgoCover} alt="" width={800} height={1248} draggable={false}/>;
    }
    return <>
        <canvas ref={canvas} aria-hidden="true" width={back ? 300 : 600} height={back ? 468 : 936}/>
        {chip && <Symbol className="sarg-emblem" weight="duotone" aria-hidden/>}
    </>;
});
