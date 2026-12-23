import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { APIConfig, CharacterProfile, UserProfile } from '../../../types';
import { trackEvent } from '../../../utils/analytics';
import {
    answerChristmasPrayer,
    ChristmasFrostGlyph,
    ChristmasKeepsake,
    ChristmasKeepsakeMotif,
    ChristmasPrayerEcho,
    ChristmasVigilBundle,
    createChristmasFallbackBundle,
    detectPrior2026Seasons,
    isDialogueApiReady,
    prepareChristmasVigilBundle,
} from '../../../utils/christmas2026/prompts';
import {
    ChristmasEventChatCard,
    createChristmasEventChatCard,
} from '../../../utils/christmasChatCard';
import { shareOrDownloadBlob } from '../../../utils/shareExport';
import TokenImg from '../../os/TokenImg';
import { ChristmasSoundToggle, useChristmasSoundscape } from './ChristmasSoundscape';
import './ChristmasVigilEvent.css';
import { NightCardView, NightEnding, Postmarks } from './NightCards';
import { paintWinterScene } from './winterScene';
import { chooseGlassReply, glassLayout, paintGlassPair, type GlassReply, type GlassLayout } from './GlassArt';
import { cardAt, collected, endings, resolveEnding, type ChristmasJourney, type Side } from '../../../utils/christmas2026/journey';
import { NightQueue, offlineStatus, prepareNextLines, type Readings } from '../../../utils/christmas2026/nightQueue';

export const CHRISTMAS_RECORD_KEY = 'christmas_2026';
export type ChristmasSessionMode = 'fresh' | 'replay' | 'glass';

export type ChristmasStage =
    | 'post'
    | 'ending'
    | 'cover'
    | 'loading'
    | 'act1_arrival'
    | 'act1_wipe'
    | 'act2_frost_creep'
    | 'act2_candles'
    | 'act3_prayer'
    | 'act3_answering'
    | 'act3_echo'
    | 'act4_vigil';

export interface FrostPoint {
    x: number; // 0..1
    y: number; // 0..1
}

export interface EphemeralStroke {
    points: FrostPoint[];
    createdAt: number;
}

export interface ChristmasReplaySnapshot {
    version: 1;
    runId: string;
    bundle: ChristmasVigilBundle;
    userCandleX: number;
    charCandleX: number;
    userPrayerText: string;
    userStrokes: FrostPoint[][];
    echo: ChristmasPrayerEcho;
    completedAt: number;
    keptId?: ChristmasKeepsake['id'];
    journey?: ChristmasJourney;
}

export interface ChristmasReturnPayload {
    message: string;
    card: ChristmasEventChatCard;
    replaySnapshot: ChristmasReplaySnapshot;
}

interface ChristmasVigilSessionProps {
    char: CharacterProfile;
    user: UserProfile;
    apiConfig: APIConfig;
    sessionMode?: ChristmasSessionMode;
    glassDrawing?: Pick<ChristmasReplaySnapshot,'userStrokes'|'userPrayerText'> & {reply?:GlassReply};
    glassReply?: GlassReply;
    onGlassReply?: (reply:GlassReply) => void;
    replaySnapshot?: ChristmasReplaySnapshot | null;
    onClose: () => void;
    onCollectJourney?: (journey: ChristmasJourney) => void;
    onPersistRecord?: (payload: ChristmasReturnPayload) => void | Promise<void>;
    onReturnToChat?: (payload: ChristmasReturnPayload) => Promise<void> | void;
    onToast?: (message: string, type?: 'info' | 'success' | 'error') => void;
}

interface DialogueQueue {
    lines: string[];
    index: number;
    tag?: string;
    onFinish: () => void;
}

interface SnowParticle {
    x: number;
    y: number;
    r: number;
    speed: number;
    drift: number;
    phase: number;
    layer: 0 | 1 | 2;
}

interface SparkParticle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    color: string;
}

const FROST_W = 360;
const FROST_H = 640;
const KEEPSAKE_X: [number, number, number] = [0.22, 0.5, 0.78];
const KEEPSAKE_Y_RATIO = 0.64;
const SILL_TOP_RATIO = 0.75;
const CHAR_CANDLE_DEFAULT_X = 0.63;
const USER_CANDLE_START_X = 0.21;

const createRunId = (): string =>
    globalThis.crypto?.randomUUID?.() || `xmas-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function createSnowParticles(): SnowParticle[] {
    const list: SnowParticle[] = [];
    for (let i = 0; i < 78; i++) {
        const layer = (i % 3) as 0 | 1 | 2;
        list.push({
            x: Math.random(),
            y: Math.random(),
            r: layer === 0 ? 1.0 + Math.random() * 0.9 : layer === 1 ? 1.6 + Math.random() * 1.2 : 2.5 + Math.random() * 1.6,
            speed: layer === 0 ? 0.016 + Math.random() * 0.012 : layer === 1 ? 0.032 + Math.random() * 0.018 : 0.052 + Math.random() * 0.025,
            drift: 0.012 + Math.random() * 0.022,
            phase: Math.random() * Math.PI * 2,
            layer,
        });
    }
    return list;
}

/** 绘制窗台上六种几何光学记忆信物 */
function drawKeepsakeMotif(
    ctx: CanvasRenderingContext2D,
    motif: ChristmasKeepsakeMotif,
    cx: number,
    cy: number,
    revealed: boolean,
    read: boolean,
    timeSec: number,
) {
    ctx.save();
    ctx.translate(cx, cy);
    const pulse = revealed && !read ? 0.85 + 0.15 * Math.sin(timeSec * 3.1) : 1;

    // Warm sill halo behind object
    const glowR = revealed ? 38 * pulse : 24;
    const grad = ctx.createRadialGradient(0, 2, 2, 0, 2, glowR);
    grad.addColorStop(0, revealed ? 'rgba(248, 207, 134, 0.42)' : 'rgba(235, 192, 122, 0.18)');
    grad.addColorStop(1, 'rgba(248, 207, 134, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 2, glowR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = revealed ? '#f6dfb2' : 'rgba(226, 208, 176, 0.62)';
    ctx.fillStyle = revealed ? 'rgba(246, 214, 156, 0.18)' : 'rgba(210, 192, 162, 0.08)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (motif) {
        case 'cup': {
            // Porcelain winter mug + rising steam breath
            ctx.beginPath();
            ctx.roundRect(-11, -6, 20, 18, [2, 2, 6, 6]);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(10, 2, 4.5, -Math.PI * 0.48, Math.PI * 0.48);
            ctx.stroke();
            const steamShift = Math.sin(timeSec * 2.2) * 1.8;
            ctx.beginPath();
            ctx.moveTo(-4, -10);
            ctx.quadraticCurveTo(-6 + steamShift, -15, -3, -20);
            ctx.moveTo(3, -10);
            ctx.quadraticCurveTo(5 - steamShift, -16, 2, -21);
            ctx.strokeStyle = revealed ? 'rgba(246, 229, 198, 0.7)' : 'rgba(226, 208, 176, 0.32)';
            ctx.stroke();
            break;
        }
        case 'ornament': {
            ctx.beginPath();
            ctx.arc(0, 2, 12, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.rect(-3.5, -13, 7, 3);
            ctx.stroke();
            // Star facet inside bauble
            ctx.beginPath();
            ctx.moveTo(0, -4);
            ctx.lineTo(0, 8);
            ctx.moveTo(-6, 2);
            ctx.lineTo(6, 2);
            ctx.stroke();
            break;
        }
        case 'ticket': {
            ctx.beginPath();
            ctx.roundRect(-15, -8, 30, 18, 3);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.setLineDash([2, 2.5]);
            ctx.moveTo(5, -7);
            ctx.lineTo(5, 9);
            ctx.stroke();
            ctx.setLineDash([]);
            break;
        }
        case 'note': {
            ctx.beginPath();
            ctx.moveTo(-12, -11);
            ctx.lineTo(7, -11);
            ctx.lineTo(12, -6);
            ctx.lineTo(12, 11);
            ctx.lineTo(-12, 11);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(7, -11);
            ctx.lineTo(7, -6);
            ctx.lineTo(12, -6);
            ctx.moveTo(-7, -2);
            ctx.lineTo(6, -2);
            ctx.moveTo(-7, 4);
            ctx.lineTo(3, 4);
            ctx.stroke();
            break;
        }
        case 'key': {
            ctx.beginPath();
            ctx.arc(-7, 1, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-1, 1);
            ctx.lineTo(14, 1);
            ctx.lineTo(14, 6);
            ctx.moveTo(9, 1);
            ctx.lineTo(9, 5);
            ctx.stroke();
            break;
        }
        case 'snowglobe':
        default: {
            ctx.beginPath();
            ctx.arc(0, -1, 12, Math.PI * 0.85, Math.PI * 0.15, false);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.roundRect(-10, 7, 20, 5, 2);
            ctx.stroke();
            ctx.fillStyle = '#f8e6c1';
            ctx.beginPath();
            ctx.arc(-3, -3, 1.3, 0, Math.PI * 2);
            ctx.arc(4, -1, 1.1, 0, Math.PI * 2);
            ctx.arc(0, -6, 1.0, 0, Math.PI * 2);
            ctx.fill();
            break;
        }
    }
    ctx.restore();
}

/** 角色在霜窗上划出的几何印记路径（归一化坐标相对于锚点） */
function getGlyphPoints(glyph: ChristmasFrostGlyph, cx: number, cy: number, rx: number, ry: number): FrostPoint[] {
    const pts: FrostPoint[] = [];
    switch (glyph) {
        case 'moon': {
            for (let i = 0; i <= 24; i++) {
                const a = -Math.PI * 0.65 + (i / 24) * Math.PI * 1.3;
                pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
            }
            break;
        }
        case 'orbit': {
            for (let i = 0; i <= 28; i++) {
                const a = (i / 28) * Math.PI * 2;
                pts.push({
                    x: cx + Math.cos(a) * rx * 1.15,
                    y: cy + Math.sin(a) * ry * 0.55 - Math.cos(a) * ry * 0.22,
                });
            }
            break;
        }
        case 'wave': {
            for (let i = 0; i <= 24; i++) {
                const t = i / 24;
                pts.push({
                    x: cx - rx * 1.1 + t * rx * 2.2,
                    y: cy + Math.sin(t * Math.PI * 2) * ry * 0.45,
                });
            }
            break;
        }
        case 'candle': {
            pts.push(
                { x: cx, y: cy + ry * 0.9 },
                { x: cx, y: cy - ry * 0.2 },
                { x: cx - rx * 0.24, y: cy - ry * 0.55 },
                { x: cx, y: cy - ry * 0.95 },
                { x: cx + rx * 0.24, y: cy - ry * 0.55 },
                { x: cx, y: cy - ry * 0.2 },
            );
            break;
        }
        case 'heart_open': {
            // An unclosed, breathing winter heart contour
            for (let i = 2; i <= 24; i++) {
                const t = (i / 26) * Math.PI * 2;
                const hx = 16 * Math.pow(Math.sin(t), 3) / 16;
                const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16;
                pts.push({ x: cx + hx * rx, y: cy + hy * ry });
            }
            break;
        }
        case 'star':
        default: {
            pts.push(
                { x: cx, y: cy - ry },
                { x: cx + rx * 0.26, y: cy - ry * 0.26 },
                { x: cx + rx, y: cy },
                { x: cx + rx * 0.26, y: cy + ry * 0.26 },
                { x: cx, y: cy + ry },
                { x: cx - rx * 0.26, y: cy + ry * 0.26 },
                { x: cx - rx, y: cy },
                { x: cx - rx * 0.26, y: cy - ry * 0.26 },
                { x: cx, y: cy - ry },
            );
            break;
        }
    }
    return pts;
}

/** 绘制物理贝塞尔烛火：包含干扰偏斜（turbulence）、并排稳态光晕（settled）与轻点摇曳（bow） */
function drawPhysicalCandle(
    ctx: CanvasRenderingContext2D,
    x: number,
    sillY: number,
    variant: 'user' | 'char',
    timeSec: number,
    options: {
        turbulence: number; // 0..1 when pushed too close
        leanDir: number; // -1 or +1 away from the other candle
        harmonyPreview: boolean;
        settled: boolean;
        dragging: boolean;
        bowImpulse: number;
        label: string;
    },
) {
    const { turbulence, leanDir, harmonyPreview, settled, dragging, bowImpulse, label } = options;
    const bodyW = 18;
    const bodyH = variant === 'char' ? 46 : 42;
    const baseY = sillY + 14;
    const wickTopY = baseY - bodyH - 5;

    ctx.save();

    // Drag affordance ring when waiting for user to move their candle
    if (variant === 'user' && !settled) {
        const ringPulse = 1 + 0.08 * Math.sin(timeSec * 3.2);
        ctx.strokeStyle = dragging
            ? 'rgba(248, 214, 148, 0.72)'
            : harmonyPreview
                ? 'rgba(246, 222, 168, 0.65)'
                : 'rgba(235, 206, 152, 0.34)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.ellipse(x, baseY + 3, 22 * ringPulse, 7 * ringPulse, 0, 0, Math.PI * 2);
        ctx.stroke();
    }

    // Brass saucer holder
    ctx.fillStyle = '#3b2e22';
    ctx.strokeStyle = 'rgba(238, 204, 148, 0.48)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(x, baseY + 2, 15, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Beeswax / Frost-wax cylinder body
    const bodyGrad = ctx.createLinearGradient(x - bodyW / 2, wickTopY, x + bodyW / 2, baseY);
    if (variant === 'user') {
        bodyGrad.addColorStop(0, '#f3dfb9');
        bodyGrad.addColorStop(1, '#bfa173');
    } else {
        bodyGrad.addColorStop(0, '#e3ecf8');
        bodyGrad.addColorStop(1, '#9fb3cc');
    }
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(x - bodyW / 2, baseY - bodyH, bodyW, bodyH, [4, 4, 2, 2]);
    ctx.fill();

    // Wick
    ctx.strokeStyle = '#241b14';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, baseY - bodyH);
    ctx.lineTo(x, wickTopY);
    ctx.stroke();

    // Flame physics
    const naturalSway = Math.sin(timeSec * 2.7 + (variant === 'char' ? 1.4 : 0)) * (settled ? 1.1 : 1.9);
    const turbJitter = turbulence > 0
        ? leanDir * (7.5 * turbulence) + Math.sin(timeSec * 29 + (variant === 'char' ? 2 : 0)) * 5.2 * turbulence
        : 0;
    const bowOffset = bowImpulse * Math.sin(timeSec * 14) * 5;
    const tipX = x + naturalSway + turbJitter + bowOffset;

    const brightness = turbulence > 0
        ? Math.max(0.42, 1 - turbulence * 0.52)
        : settled
            ? 1.15
            : harmonyPreview
                ? 1.06
                : 0.94;
    const flameH = (settled ? 25 : 21) * (1 - turbulence * 0.28);
    const flameW = (settled ? 8.2 : 7.2) * (1 + turbulence * 0.18);
    const tipY = wickTopY - flameH;

    // Outer ambient glow
    const haloRadius = (settled ? 92 : harmonyPreview ? 74 : 56) * brightness;
    const halo = ctx.createRadialGradient(x, wickTopY - flameH * 0.45, 2, x, wickTopY - flameH * 0.45, haloRadius);
    if (variant === 'user') {
        halo.addColorStop(0, `rgba(255, 219, 148, ${0.38 * brightness})`);
        halo.addColorStop(0.45, `rgba(242, 172, 88, ${0.14 * brightness})`);
        halo.addColorStop(1, 'rgba(242, 172, 88, 0)');
    } else {
        halo.addColorStop(0, `rgba(232, 240, 255, ${0.34 * brightness})`);
        halo.addColorStop(0.45, `rgba(244, 206, 142, ${0.13 * brightness})`);
        halo.addColorStop(1, 'rgba(180, 208, 248, 0)');
    }
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, wickTopY - flameH * 0.45, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    // Teardrop outer flame
    const flameGrad = ctx.createLinearGradient(x, wickTopY, tipX, tipY);
    flameGrad.addColorStop(0, variant === 'user' ? 'rgba(235, 138, 56, 0.92)' : 'rgba(154, 194, 246, 0.9)');
    flameGrad.addColorStop(0.45, `rgba(255, 215, 132, ${0.95 * Math.min(1, brightness)})`);
    flameGrad.addColorStop(1, 'rgba(255, 248, 225, 0.96)');

    ctx.fillStyle = flameGrad;
    ctx.beginPath();
    ctx.moveTo(x, wickTopY + 1);
    ctx.bezierCurveTo(
        x - flameW,
        wickTopY - flameH * 0.22,
        tipX - flameW * 0.45,
        wickTopY - flameH * 0.76,
        tipX,
        tipY,
    );
    ctx.bezierCurveTo(
        tipX + flameW * 0.45,
        wickTopY - flameH * 0.76,
        x + flameW,
        wickTopY - flameH * 0.22,
        x,
        wickTopY + 1,
    );
    ctx.fill();

    // Bright inner core
    ctx.fillStyle = 'rgba(255, 252, 242, 0.92)';
    ctx.beginPath();
    ctx.ellipse(
        x + (tipX - x) * 0.25,
        wickTopY - flameH * 0.28,
        flameW * 0.28,
        flameH * 0.28,
        (tipX - x) * 0.02,
        0,
        Math.PI * 2,
    );
    ctx.fill();

    // Subtle name caption beneath saucer
    ctx.font = '500 11px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(226, 216, 198, 0.68)';
    ctx.fillText(label, x, baseY + 18, 44);

    ctx.restore();
}

function drawReplyStar(ctx: CanvasRenderingContext2D, p: FrostPoint, w: number, h: number, t: number, opacity: number) {
    if (t<=0) return;
    const r = Math.min(26,w*.027);
    const x = Math.max(2*r,Math.min(w-2*r,p.x*w+(p.x>.76?-2:2)*r));
    const y = Math.max(.12*h,Math.min(h*.68,p.y*h-r));
    const pts = getGlyphPoints('star',x,y,r,r);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.strokeStyle = '#e0faff';
    ctx.shadowColor = '#87d5ff';
    ctx.shadowBlur = r*.6;
    ctx.lineCap = 'round';
    ctx.lineWidth = r*.18;
    ctx.beginPath();
    ctx.moveTo(pts[0].x,pts[0].y);
    for (const point of pts.slice(1,Math.ceil(pts.length*Math.min(t,1)))) ctx.lineTo(point.x,point.y);
    ctx.stroke();
    ctx.restore();
}

export const ChristmasVigilSession: React.FC<ChristmasVigilSessionProps> = ({
    char,
    user,
    apiConfig,
    sessionMode = 'fresh',
    glassDrawing, glassReply, onGlassReply,
    replaySnapshot = null,
    onClose,
    onCollectJourney,
    onPersistRecord,
    onReturnToChat,
    onToast,
}) => {
    const userName = (user.name || '你').trim() || '你';
    const priorSeasons = useMemo(() => detectPrior2026Seasons(char), [char]);
    const apiReady = useMemo(() => isDialogueApiReady(apiConfig, char), [apiConfig, char]);

    // 可从约会页单独打开。与邮路和重温存档隔离，画完直接回到来时的页面。
    const glass = sessionMode === 'glass';
    const [stage, setStage] = useState<ChristmasStage>(glass ? (glassDrawing ? 'act4_vigil' : 'act3_prayer') : 'cover');
    const [loadingPhase, setLoadingPhase] = useState<'recalling' | 'weaving'>('recalling');
    const [apiConfirmOpen, setApiConfirmOpen] = useState(false);

    const [bundle, setBundle] = useState<ChristmasVigilBundle>(() =>
        replaySnapshot?.bundle || createChristmasFallbackBundle(char, user, priorSeasons),
    );
    const [runId, setRunId] = useState<string>(() => replaySnapshot?.runId || createRunId());

    const replay = sessionMode === 'replay';
    const archive = char.specialMomentRecords?.[CHRISTMAS_RECORD_KEY]?.customData;
    const [found, setFound] = useState(() => collected(archive?.journey?.found ?? replaySnapshot?.journey?.found ?? archive?.replaySnapshot?.journey?.found));
    const [journey, setJourney] = useState<ChristmasJourney | undefined>(() => {
        const saved = replaySnapshot?.journey;
        if (!saved || !collected([saved.ending]).length || !Array.isArray(saved.path) ||
            ![9,10].includes(saved.path.length) || !saved.path.every(v => v===0 || v===1)) return;
        return {...saved, found:collected(saved.found), lines:Array.isArray(saved.lines)
            ? saved.lines.slice(0,10).map(v => typeof v==='string' ? v.slice(0,60) : '') : undefined};
    });
    const [path, setPath] = useState<Side[]>([]);
    const [lines, setLines] = useState<Readings>({});
    const readLines = useRef<string[]>([]);
    const [album, showAlbum] = useState(false);
    const [cost, setCost] = useState(offlineStatus);
    const queue = useRef<NightQueue>();
    const vigil = useRef<Promise<ChristmasVigilBundle | undefined>>();
    const mounted = useRef(true);
    const stored = useRef<ChristmasReturnPayload>();
    const [saveFailed, setSaveFailed] = useState(false);
    const [keptId, keep] = useState<ChristmasKeepsake['id'] | undefined>(replaySnapshot?.keptId);
    const held = bundle.keepsakes.find(k => k.id === keptId);
    const heldRef = useRef(held);
    heldRef.current = held;
    const [inspected, inspect] = useState<ChristmasKeepsake>();
    const [showAll, revealAll] = useState(false);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; queue.current?.stop(true); };
    }, []);
    const leave = () => {
        queue.current?.stop(true);
        onClose();
    };

    // Act 1 keepsakes state
    const [revealedKeepsakes, setRevealedKeepsakes] = useState<Record<string, boolean>>({});
    const [readKeepsakes, setReadKeepsakes] = useState<Record<string, boolean>>({});

    // Act 2 candles state
    const [userCandleX, setUserCandleX] = useState<number>(() => replaySnapshot?.userCandleX ?? (glass ? 0.39 : USER_CANDLE_START_X));
    const [charCandleX] = useState<number>(() => replaySnapshot?.charCandleX ?? CHAR_CANDLE_DEFAULT_X);
    const [candlesSettled, setCandlesSettled] = useState<boolean>(glass);
    const [candleDragging, setCandleDragging] = useState<boolean>(false);
    const [hadTurbulenceOnce, setHadTurbulenceOnce] = useState<boolean>(false);

    // Act 3 frost writing & prayer
    const [userPrayerText, setUserPrayerText] = useState<string>(() => glassDrawing?.userPrayerText ?? replaySnapshot?.userPrayerText ?? '');
    const [userStrokes, setUserStrokes] = useState<FrostPoint[][]>(() => glassDrawing?.userStrokes ?? replaySnapshot?.userStrokes ?? []);
    const [originalGlass] = useState(() => glass && glassDrawing
        ? chooseGlassReply(char.id + userName, userStrokes, userPrayerText, glassDrawing.reply)
        : undefined);
    const art = useRef<GlassReply | undefined>(originalGlass);
    const penStart = useRef(-Infinity);
    const [echo, setEcho] = useState<ChristmasPrayerEcho | null>(() => replaySnapshot?.echo ?? null);

    // Act 4 open-ended vigil state
    const [recordSaved, setRecordSaved] = useState<boolean>(sessionMode === 'replay' || Boolean(originalGlass));
    const [ambientWhisper, setAmbientWhisper] = useState<string>('');
    const [isExportingCard, setIsExportingCard] = useState<boolean>(false);
    const [isReturningChat, setIsReturningChat] = useState<boolean>(false);

    // Active bottom dialogue queue
    const [dialogue, setDialogue] = useState<DialogueQueue | null>(null);

    const sound = useChristmasSoundscape(stage !== 'cover');

    // Canvas & offscreen frost buffer refs
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const frostCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const snowRef = useRef<SnowParticle[]>(createSnowParticles());
    const sparksRef = useRef<SparkParticle[]>([]);

    // Mutable refs read inside 60fps animation loop without re-binding RAF
    const stageRef = useRef(stage);
    stageRef.current = stage;
    const bundleRef = useRef(bundle);
    bundleRef.current = bundle;
    const revealedRef = useRef(revealedKeepsakes);
    revealedRef.current = revealedKeepsakes;
    const readRef = useRef(readKeepsakes);
    readRef.current = readKeepsakes;
    const userCandleXRef = useRef(userCandleX);
    userCandleXRef.current = userCandleX;
    const charCandleXRef = useRef(charCandleX);
    charCandleXRef.current = charCandleX;
    const candlesSettledRef = useRef(candlesSettled);
    candlesSettledRef.current = candlesSettled;
    const candleDraggingRef = useRef(candleDragging);
    candleDraggingRef.current = candleDragging;
    const userStrokesRef = useRef(userStrokes);
    userStrokesRef.current = userStrokes;
    const ephemeralStrokesRef = useRef<EphemeralStroke[]>([]);
    const activeStrokeRef = useRef<FrostPoint[] | null>(null);
    const userPrayerTextRef = useRef(userPrayerText);
    userPrayerTextRef.current = userPrayerText;
    const echoRef = useRef(echo);
    echoRef.current = echo;
    const dialogueOpenRef = useRef(false);
    dialogueOpenRef.current = Boolean(dialogue);

    // Progress counters inside canvas gestures
    const act2CreepStrokesRef = useRef(0);
    const act2CreepTriggeredRef = useRef(false);
    const charMarkStartAtRef = useRef<number>(0);
    const candleBowRef = useRef<{ user: number; char: number }>({ user: 0, char: 0 });
    const fingerRef = useRef<number>();
    const echoTimeRef = useRef(0);
    const secondFlame = useRef<{at:number; key:'char'|'user'}>();
    const pointerModeRef = useRef<'none' | 'wipe' | 'candle' | 'trace'>('none');
    const lastPointerRef = useRef<FrostPoint | null>(null);

    /** 初始化或重置离屏冰霜纹理层 */
    const fillFrostLayer = useCallback((alpha = 0.86) => {
        if (typeof document === 'undefined') return;
        if (!frostCanvasRef.current) {
            const off = document.createElement('canvas');
            off.width = FROST_W;
            off.height = FROST_H;
            frostCanvasRef.current = off;
        }
        const fctx = frostCanvasRef.current.getContext('2d');
        if (!fctx) return;
        fctx.clearRect(0, 0, FROST_W, FROST_H);

        const frostGrad = fctx.createLinearGradient(0, 0, 0, FROST_H);
        frostGrad.addColorStop(0, `rgba(216, 229, 246, ${alpha})`);
        frostGrad.addColorStop(0.55, `rgba(202, 218, 239, ${alpha * 0.92})`);
        frostGrad.addColorStop(1, `rgba(186, 204, 228, ${alpha * 0.96})`);
        fctx.fillStyle = frostGrad;
        fctx.fillRect(0, 0, FROST_W, FROST_H);

        // Subtle crystalline ice needles along window edges
        fctx.strokeStyle = 'rgba(242, 248, 255, 0.24)';
        fctx.lineWidth = 1;
        for (let i = 0; i < 64; i++) {
            const edgeX = i % 2 === 0 ? Math.random() * 58 : FROST_W - Math.random() * 58;
            const edgeY = Math.random() * FROST_H;
            const angle = Math.random() * Math.PI * 2;
            const len = 10 + Math.random() * 22;
            fctx.beginPath();
            fctx.moveTo(edgeX, edgeY);
            fctx.lineTo(edgeX + Math.cos(angle) * len, edgeY + Math.sin(angle) * len);
            fctx.stroke();
        }
    }, []);

    useEffect(() => {
        fillFrostLayer(glass ? 0.76 : 0.86);
        if (glass) charMarkStartAtRef.current = performance.now();
    }, [fillFrostLayer, glass]);

    const openDialogue = useCallback((lines: string[], onFinish: () => void, tag?: string) => {
        const valid = lines.filter(Boolean);
        if (valid.length === 0) {
            onFinish();
            return;
        }
        setDialogue({ lines: valid, index: 0, tag, onFinish });
    }, []);

    const advanceDialogue = () => {
        if (!dialogue) return;
        sound.unlock();
        if (dialogue.index+1 < dialogue.lines.length) {
            setDialogue({...dialogue, index: dialogue.index+1});
        } else {
            setDialogue(null);
            dialogue.onFinish();
        }
    };

    /** 构建通关返回载荷并在进入第四幕时立即持久化，彻底消除「无结局界面会不会没存档」的焦虑 */
    const buildReturnPayload = useCallback(
        (finalEcho: ChristmasPrayerEcho): ChristmasReturnPayload => {
            const snapshot: ChristmasReplaySnapshot = {
                version: 1,
                runId,
                bundle,
                userCandleX: userCandleXRef.current,
                charCandleX: charCandleXRef.current,
                userPrayerText: userPrayerTextRef.current.trim(),
                userStrokes: userStrokesRef.current,
                echo: finalEcho,
                completedAt: Date.now(),
                keptId, journey,
            };
            const card = createChristmasEventChatCard({
                runId,
                charName: char.name,
                charAvatar: char.avatar,
                userName,
                timestamp: snapshot.completedAt,
                relationFrame: bundle.relationFrame,
                keepsakeLabels: bundle.keepsakes.filter(k => readKeepsakes[k.id]).map(k => k.label),
                keptLabel: held?.label,
                endingTitle: journey ? endings[journey.ending][0] : undefined,
                twoCandlesLine: bundle.twoCandlesLines[bundle.twoCandlesLines.length - 1] || '',
                charWindowWord: bundle.charWindowMark.word,
                userPrayerText: snapshot.userPrayerText,
                userDrewFrost: snapshot.userStrokes.length > 0,
                charFrostWord: finalEcho.charFrostWord,
                echoLines: finalEcho.replyLines,
            });
            return {
                message: finalEcho.returnChatMessage || bundle.fallbackPrayerEcho.returnChatMessage,
                card,
                replaySnapshot: snapshot,
            };
        },
        [bundle, char.avatar, char.name, runId, userName, readKeepsakes, held, keptId, journey],
    );

    const saveNight = async (payload: ChristmasReturnPayload) => {
        setSaveFailed(false);
        try {
            if (glass && art.current) onGlassReply?.(art.current);
            await onPersistRecord?.(payload);
            if (!mounted.current || (glass && stored.current !== payload)) return;
            setRecordSaved(Boolean(onPersistRecord));
            if (glass) return;
            trackEvent('完成圣诞特别活动守夜', {
                模式: bundle.source === 'llm' ? '模型记忆' : '基础守夜',
                祈愿方式: payload.card.userPrayerText ? '写字留痕' : payload.card.userDrewFrost ? '无言指痕' : '静坐留白',
            });
        } catch {
            if (mounted.current && (!glass || stored.current === payload)) setSaveFailed(true);
        }
    };
    const enterAct4Vigil = (finalEcho: ChristmasPrayerEcho) => {
        setStage('act4_vigil');
        if (replay || stored.current) return;
        stored.current = buildReturnPayload(finalEcho);
        void saveNight(stored.current);
    };

    // Act 2A timer fallback: if user watches frost creep back for 7s after wiping, gently proceed to candles
    useEffect(() => {
        if (stage !== 'act2_frost_creep') return;
        act2CreepStrokesRef.current = 0;
        act2CreepTriggeredRef.current = false;
        const timer = window.setTimeout(() => {
            if (stageRef.current !== 'act2_frost_creep' || act2CreepTriggeredRef.current) return;
            act2CreepTriggeredRef.current = true;
            openDialogue(bundleRef.current.frostCreepLines, () => {
                setStage('act2_candles');
            });
        }, 4200);
        return () => window.clearTimeout(timer);
    }, [stage, openDialogue]);

    // 说完这一晚的几句话就停下来，给两个人留一段真正的安静。
    useEffect(() => {
        if (glass || stage !== 'act4_vigil') return;
        const timers = bundle.vigilWhispers.flatMap((line,i) => [
            window.setTimeout(() => setAmbientWhisper(line), 9500+i*29000),
            window.setTimeout(() => setAmbientWhisper(''), 16100+i*29000),
        ]);
        return () => timers.forEach(t => window.clearTimeout(t));
    }, [stage, bundle, glass]);

    const prepareLines = (q: NightQueue, chapter: 1|2, choices: Side[]) => {
        void q.run(chapter === 1 ? 0 : 1, signal => prepareNextLines(char,user,apiConfig,chapter,choices,signal),
            data => Object.keys(data).length > 0).then(data => {
            if (data && !q.stopped && mounted.current) setLines(prev => ({...prev, ...data}));
        });
    };

    const startFreshVigil = (online: boolean) => {
        if (replay || stage !== 'cover' || queue.current) return;
        sound.unlock();
        setApiConfirmOpen(false);
        setRunId(createRunId());
        setStage('post');
        if (online && apiReady) {
            const q = new NightQueue(setCost);
            queue.current = q;
            prepareLines(q, 1, []);
        }
        trackEvent('进入圣诞特别活动', { 模式: online && apiReady ? '模型生成' : '离线守夜' });
    };

    const pickCard = (side: Side, line: string) => {
        const next = [...path, side];
        readLines.current.push(line);
        setPath(next);
        sound.triggerKeepsakeGlow(path.length%3);
        if (replay) {
            if (journey && next.length === journey.path.length) setStage('ending');
            return;
        }
        const q = queue.current;
        if (q && !q.stopped) {
            if (next.length === 3) prepareLines(q, 2, next);
            if (next.length === 6) {
                vigil.current = q.run(2, signal => prepareChristmasVigilBundle({
                    char, user, globalApi: apiConfig, signal,
                    onPhase: phase => { if (!q.stopped && mounted.current) setLoadingPhase(phase); },
                }), data => data.source === 'llm');
            }
        }
        const ending = resolveEnding(next,found);
        if (!ending) return;
        const updated: ChristmasJourney = {
            ending, path: next, found: collected([...found, ending]), lines: readLines.current.slice(),
        };
        setJourney(updated);
        setFound(updated.found);
        setStage('ending');
        sound.triggerCandleHarmony();
        try { onCollectJourney?.(updated); }
        catch { onToast?.('暂时没能收好邮戳，回到窗边后会再试一次。','error'); }
    };
    const startAnotherRoute = () => {
        queue.current?.stop();
        vigil.current = undefined;
        setLines({});
        setPath([]);
        setJourney(undefined);
        readLines.current = [];
        setStage('post');
    };
    const goToWindow = async () => {
        sound.unlock();
        setStage('loading');
        const prepared = replay ? replaySnapshot?.bundle : await vigil.current;
        if (!mounted.current) return;
        const next = prepared ?? bundle;
        setBundle(next);
        fillFrostLayer(.8);
        setStage('act1_arrival');
        openDialogue(next.arrivalLines, () => setStage('act1_wipe'));
    };
    const startReplayFromBeginning = () => {
        sound.unlock();
        setUserCandleX(USER_CANDLE_START_X);
        trackEvent('进入圣诞特别活动',{ 模式: '重看记录' });
        if (journey) {
            setStage('post');
        } else {
            setJourney(undefined);
            void goToWindow();
        }
    };

    /** 重温存档：直接推门回到那晚的守夜窗前 */
    const jumpReplayToVigilWindow = useCallback(() => {
        sound.unlock();
        if (replaySnapshot) {
            setBundle(replaySnapshot.bundle);
            setUserCandleX(replaySnapshot.userCandleX);
            setUserPrayerText(replaySnapshot.userPrayerText);
            setUserStrokes(replaySnapshot.userStrokes || []);
            setEcho(replaySnapshot.echo);
        }
        setCandlesSettled(true);
        setRevealedKeepsakes({ k1: true, k2: true, k3: true });
        setReadKeepsakes({ k1: true, k2: true, k3: true });
        fillFrostLayer(0.66);
        charMarkStartAtRef.current = performance.now() - 3000;
        trackEvent('进入圣诞特别活动', { 模式: '直达守夜窗' });
        setStage('act4_vigil');
    }, [fillFrostLayer, replaySnapshot, sound]);

    const handleInspectKeepsake = (item: ChristmasKeepsake, index: number) => {
        if (dialogue) return;
        sound.triggerKeepsakeGlow(index);
        setReadKeepsakes(prev => ({...prev,[item.id]:true}));
        openDialogue(item.charLines, () => inspect(item), item.label);
    };
    const holdKeepsake = () => {
        if (!replay) keep(inspected?.id);
        setStage('act2_frost_creep');
        inspect(undefined);
    };

    /** 在离屏霜层上擦开一笔 */
    const wipeFrostAt = useCallback(
        (nx: number, ny: number, prev: FrostPoint | null, radiusPx = 27) => {
            const frost = frostCanvasRef.current;
            if (!frost) return;
            const fctx = frost.getContext('2d');
            if (!fctx) return;

            const x1 = nx * FROST_W;
            const y1 = ny * FROST_H;
            const x0 = prev ? prev.x * FROST_W : x1;
            const y0 = prev ? prev.y * FROST_H : y1;

            fctx.save();
            fctx.globalCompositeOperation = 'destination-out';
            const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 7));
            for (let s = 0; s <= steps; s++) {
                const t = s / steps;
                const px = x0 + (x1 - x0) * t;
                const py = y0 + (y1 - y0) * t;
                const g = fctx.createRadialGradient(px, py, radiusPx * 0.18, px, py, radiusPx);
                g.addColorStop(0, 'rgba(0,0,0,0.92)');
                g.addColorStop(0.6, 'rgba(0,0,0,0.45)');
                g.addColorStop(1, 'rgba(0,0,0,0)');
                fctx.fillStyle = g;
                fctx.beginPath();
                fctx.arc(px, py, radiusPx, 0, Math.PI * 2);
                fctx.fill();
            }
            fctx.restore();

            // Ice crystal sparkles falling from finger
            if (sparksRef.current.length < 48 && Math.random() < 0.65) {
                sparksRef.current.push({
                    x: nx,
                    y: ny,
                    vx: (Math.random() - 0.5) * 0.04,
                    vy: 0.03 + Math.random() * 0.05,
                    life: 1,
                    color: '#e8f1ff',
                });
            }
            sound.triggerFrostBrush(0.65);

            if (stageRef.current === 'act1_wipe') {
                KEEPSAKE_X.forEach((kx, idx) => {
                    // 整条线段都参与命中，避免低采样率设备快速划过时漏掉物件。
                    const dx = x1-x0, dy = y1-y0;
                    const px = kx*FROST_W-x0, py = KEEPSAKE_Y_RATIO*FROST_H-y0;
                    const t = Math.min(1,Math.max(0,(px*dx+py*dy)/(dx*dx+dy*dy || 1)));
                    const id = bundleRef.current.keepsakes[idx].id;
                    if (Math.hypot(px-t*dx,py-t*dy)<42 && !revealedRef.current[id]) {
                        sound.triggerKeepsakeGlow(idx);
                        setRevealedKeepsakes(r => ({...r,[id]:true}));
                    }
                });
            }
        },
        [sound],
    );

    /** Canvas Pointer Events */
    const toNormPoint = (e: React.PointerEvent<HTMLCanvasElement>): FrostPoint => {
        const rect = e.currentTarget.getBoundingClientRect();
        return {
            x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
            y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
        };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (dialogueOpenRef.current || !e.isPrimary || e.button !== 0) return;
        fingerRef.current = e.pointerId;
        sound.unlock();
        const pt = toNormPoint(e);
        const curStage = stageRef.current;

        if (curStage === 'loading' || curStage === 'act1_wipe' || curStage === 'act2_frost_creep') {
            e.preventDefault();
            e.currentTarget.setPointerCapture?.(e.pointerId);
            pointerModeRef.current = 'wipe';
            lastPointerRef.current = pt;
            wipeFrostAt(pt.x, pt.y, null, curStage === 'act2_frost_creep' ? 24 : 29);
            return;
        }

        if (curStage === 'act2_candles' && !candlesSettledRef.current) {
            // Grab user's candle anywhere near it or along the sill
            const distToUserCandle = Math.hypot(pt.x - userCandleXRef.current, (pt.y - SILL_TOP_RATIO) * 1.1);
            if (distToUserCandle < 0.18 || pt.y > SILL_TOP_RATIO - 0.12) {
                e.preventDefault();
                e.currentTarget.setPointerCapture?.(e.pointerId);
                pointerModeRef.current = 'candle';
                setCandleDragging(true);
                const clampedX = Math.max(0.11, Math.min(0.89, pt.x));
                userCandleXRef.current = clampedX;
                setUserCandleX(clampedX);
            }
            return;
        }

        if (curStage === 'act4_vigil' && Math.abs((pt.y-SILL_TOP_RATIO)*e.currentTarget.clientHeight+30)<50) {
            const dist = [Math.abs(pt.x-userCandleXRef.current),Math.abs(pt.x-charCandleXRef.current)];
            if (Math.min(...dist)*e.currentTarget.clientWidth<32) {
                const first = dist[0] < dist[1] ? 'user' : 'char';
                candleBowRef.current[first] = 1;
                secondFlame.current = {at:performance.now()+400,key:first==='user'?'char':'user'};
                sound.triggerKeepsakeGlow(first==='user'?0:1);
                return;
            }
        }
        if (((curStage === 'act3_prayer' && !replay) || curStage === 'act4_vigil') && pt.y < SILL_TOP_RATIO - 0.02) {
            e.preventDefault();
            e.currentTarget.setPointerCapture?.(e.pointerId);
            pointerModeRef.current = 'trace';
            activeStrokeRef.current = [pt];
            lastPointerRef.current = pt;
            wipeFrostAt(pt.x, pt.y, null, 9);
            return;
        }

    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (e.pointerId !== fingerRef.current) return;
        const mode = pointerModeRef.current;
        if (mode === 'none') return;
        const pt = toNormPoint(e);

        if (mode === 'wipe') {
            wipeFrostAt(pt.x, pt.y, lastPointerRef.current, stageRef.current === 'act2_frost_creep' ? 24 : 29);
            lastPointerRef.current = pt;
            return;
        }

        if (mode === 'candle') {
            const clampedX = Math.max(0.11, Math.min(0.89, pt.x));
            userCandleXRef.current = clampedX;
            setUserCandleX(clampedX);
            const gap = Math.abs(clampedX - charCandleXRef.current);
            if (gap < 0.095) {
                sound.triggerCandleTurbulence();
                if (!hadTurbulenceOnce) setHadTurbulenceOnce(true);
            }
            return;
        }

        if (mode === 'trace' && activeStrokeRef.current) {
            const clampedPt = { x: pt.x, y: Math.min(SILL_TOP_RATIO - 0.025, pt.y) };
            const prev = lastPointerRef.current;
            if (!prev || Math.hypot(clampedPt.x - prev.x, clampedPt.y - prev.y) > 0.006) {
                activeStrokeRef.current.push(clampedPt);
                wipeFrostAt(clampedPt.x, clampedPt.y, prev, 9);
                lastPointerRef.current = clampedPt;
            }
        }
    };

    const handlePointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
        if (e && e.pointerId !== fingerRef.current) return;
        fingerRef.current = undefined;
        const mode = pointerModeRef.current;
        pointerModeRef.current = 'none';
        lastPointerRef.current = null;

        if (mode === 'wipe' && stageRef.current === 'act2_frost_creep') {
            act2CreepStrokesRef.current += 1;
            if (act2CreepStrokesRef.current >= 3 && !act2CreepTriggeredRef.current) {
                act2CreepTriggeredRef.current = true;
                window.setTimeout(() => {
                    if (stageRef.current !== 'act2_frost_creep') return;
                    openDialogue(bundleRef.current.frostCreepLines, () => {
                        setStage('act2_candles');
                    });
                }, 650);
            }
            return;
        }

        if (mode === 'candle') {
            setCandleDragging(false);
            const gap = Math.abs(userCandleXRef.current - charCandleXRef.current);
            if (gap < 0.095) {
                // Forced overlap: gently push back so the player feels the two wicks cannot occupy the same spot
                setHadTurbulenceOnce(true);
                const dir = userCandleXRef.current <= charCandleXRef.current ? -1 : 1;
                const rebound = Math.max(0.14, Math.min(0.86, charCandleXRef.current + dir * 0.27));
                setUserCandleX(rebound);
                return;
            }
            if (gap >= 0.095 && gap <= 0.34) {
                if (replay && replaySnapshot) setUserCandleX(replaySnapshot.userCandleX);
                // Honest side-by-side placement! Both flames steady and brighten together
                setCandlesSettled(true);
                sound.triggerCandleHarmony();
                for (let i = 0; i < 18; i++) {
                    sparksRef.current.push({
                        x: (userCandleXRef.current + charCandleXRef.current) * 0.5 + (Math.random() - 0.5) * 0.18,
                        y: SILL_TOP_RATIO - 0.06,
                        vx: (Math.random() - 0.5) * 0.06,
                        vy: -0.04 - Math.random() * 0.07,
                        life: 1,
                        color: '#ffd993',
                    });
                }
                window.setTimeout(() => {
                    if (!mounted.current) return;
                    openDialogue(bundleRef.current.twoCandlesLines, () => {
                        charMarkStartAtRef.current = performance.now();
                        // Gently restore a smooth sheet of frost on upper glass so Act 3 frost writing shines clearly
                        fillFrostLayer(0.76);
                        setStage('act3_prayer');
                    });
                }, 650);
            }
            return;
        }

        if (mode === 'trace' && activeStrokeRef.current) {
            const finished = activeStrokeRef.current;
            activeStrokeRef.current = null;
            if (finished.length > 1) {
                if (stageRef.current === 'act3_prayer') {
                    setUserStrokes(prev => [...prev, finished]);
                    echoTimeRef.current = performance.now();
                } else if (stageRef.current === 'act4_vigil') {
                    ephemeralStrokesRef.current.push({ points: finished, createdAt: performance.now() });
                }
            }
        }
    };

    const handleClearUserFrostStrokes = () => {
        setUserStrokes([]);
        fillFrostLayer(0.76);
    };

    const answering = useRef(false);
    const playGlass = (reply: GlassReply, persist: boolean) => {
        art.current = reply;
        penStart.current = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? -Infinity : performance.now();
        const result: ChristmasPrayerEcho = {
            charFrostWord: reply.caption, replyLines: reply.words,
            returnChatMessage: reply.words.at(-1) || reply.caption, source:'prebaked',
        };
        setEcho(result);
        sound.unlock();
        sound.triggerPrayerEcho();
        setStage('act3_echo');
        fillFrostLayer(.76);
        ephemeralStrokesRef.current = [];
        if (persist) {
            stored.current = buildReturnPayload(result);
            void saveNight(stored.current);
        }
        openDialogue(reply.words, () => setStage('act4_vigil'));
    };
    const editGlass = () => {
        // Keep the last saved sheet intact until the new reply is requested.
        art.current = undefined;
        answering.current = false;
        stored.current = undefined;
        setRecordSaved(false);
        setSaveFailed(false);
        setEcho(null);
        ephemeralStrokesRef.current = [];
        fillFrostLayer(.76);
        setStage('act3_prayer');
    };
    const handleSubmitPrayer = async () => {
        if (answering.current || stage !== 'act3_prayer') return;
        if (glass) {
            if ((!userStrokes.length && !userPrayerText.trim()) || activeStrokeRef.current) return;
            answering.current = true;
            playGlass(chooseGlassReply(char.id + userName, userStrokes, userPrayerText, glassReply), true);
            return;
        }
        answering.current = true;
        sound.unlock();
        setStage('act3_answering');
        const options = { char, user, globalApi:apiConfig, bundle, userPrayerText, userDrewStroke: userStrokes.length>0, keptId };
        const q = queue.current;
        let answered = replay ? replaySnapshot?.echo : undefined;
        if (!glass && !replay && q && !q.stopped && userPrayerText.trim()) {
            answered = await q.run(3,signal => answerChristmasPrayer({...options,signal}),result => result.source === 'live');
        }
        const result = answered ?? await answerChristmasPrayer({...options,offline:true});
        if (!mounted.current) return;
        setEcho(result);
        sound.triggerPrayerEcho();
        setStage('act3_echo');
        openDialogue(result.replyLines, () => enterAct4Vigil(result));
    };

    const handleReturnChatClick = async () => {
        if (isReturningChat || !stored.current || !recordSaved || replay) return;
        setIsReturningChat(true);
        try {
            await onReturnToChat?.(stored.current);
            trackEvent('圣诞守夜带着记录回私聊');
        } catch {
            // 父级已提示，可携同一次守夜的 runId 重试。
        } finally {
            if (mounted.current) setIsReturningChat(false);
        }
    };

    const handleExportPostcard = async () => {
        if (isExportingCard) return;
        setIsExportingCard(true);
        try {
            const W = 1080;
            // Draw a clean final frame at print resolution, even when the pen is still moving.
            const rect = canvasRef.current?.getBoundingClientRect();
            const printPair = glass && art.current && rect?.width && rect.height ? art.current : undefined;
            const H = printPair && rect ? Math.round(W * SILL_TOP_RATIO * rect.height / rect.width) + 426 : 1520;
            const out = document.createElement('canvas');
            out.width = W;
            out.height = H;
            const c = out.getContext('2d');
            if (!c) throw new Error('Canvas unavailable');

            const sillY = printPair ? H - 426 : H * .72;
            paintWinterScene(c,W,sillY);
            c.fillStyle = 'rgba(13,32,61,.4)';
            c.fillRect(0,0,W,sillY);
            c.strokeStyle = 'rgba(245,217,155,.6)';
            c.lineWidth = 2;
            c.strokeRect(34,34,W-68,sillY-34);

            const finalEcho = echo || { ...bundle.fallbackPrayerEcho, source: 'fallback' as const };
            if (printPair && rect) {
                c.save();
                c.scale(W / rect.width,W / rect.width);
                paintGlassPair(c,rect.width,rect.height,glassLayout(userStrokes,rect.width,rect.height),
                    userStrokes,printPair,userName,char.name,userPrayerText,1);
                c.restore();
            } else {
            // Render user's actual frost finger-strokes!
            if (userStrokes.length > 0) {
                c.save();
                c.strokeStyle = 'rgba(255, 236, 198, 0.78)';
                c.shadowColor = 'rgba(248, 206, 134, 0.55)';
                c.shadowBlur = 14;
                c.lineWidth = 6;
                c.lineCap = 'round';
                c.lineJoin = 'round';
                for (const stroke of userStrokes) {
                    if (stroke.length < 2) continue;
                    c.beginPath();
                    c.moveTo(stroke[0].x * W, stroke[0].y * H);
                    for (let i = 1; i < stroke.length; i++) {
                        c.lineTo(stroke[i].x * W, stroke[i].y * H);
                    }
                    c.stroke();
                }
                c.restore();
            }

            const lastStroke = userStrokes.at(-1);
            if (lastStroke?.length) drawReplyStar(c,lastStroke[lastStroke.length-1],W,H,1,1);

            // Render char's frost glyph & frost words
            const glyphPts = getGlyphPoints(bundle.charWindowMark.glyph, W * 0.72, sillY * 0.32, 46, 46);
            if (glyphPts.length > 1) {
                c.save();
                c.strokeStyle = 'rgba(218, 234, 255, 0.78)';
                c.shadowColor = 'rgba(180, 212, 255, 0.5)';
                c.shadowBlur = 12;
                c.lineWidth = 4;
                c.lineCap = 'round';
                c.beginPath();
                c.moveTo(glyphPts[0].x, glyphPts[0].y);
                for (let i = 1; i < glyphPts.length; i++) c.lineTo(glyphPts[i].x, glyphPts[i].y);
                c.stroke();
                c.restore();
            }

            c.textAlign = 'center';
            c.font = '600 36px "Noto Serif SC", "Songti SC", serif';
            c.fillStyle = 'rgba(232, 241, 255, 0.88)';
            c.fillText(finalEcho.charFrostWord || bundle.charWindowMark.word, W * 0.72, sillY * 0.42);

            if (userPrayerText.trim()) {
                c.font = '500 32px "Noto Serif SC", "Songti SC", serif';
                c.fillStyle = 'rgba(252, 234, 198, 0.9)';
                const letters = Array.from(userPrayerText.trim());
                c.fillText('「'+letters.slice(0,12).join('')+(letters.length>12?'…':'')+'」', W*.3,sillY*.42,W*.48);
            }

            }

            // Wooden sill
            const wood = c.createLinearGradient(0, sillY, 0, H);
            wood.addColorStop(0, '#271e19');
            wood.addColorStop(0.16, '#1a1412');
            wood.addColorStop(1, '#0e0c0d');
            c.fillStyle = wood;
            c.fillRect(0, sillY, W, H - sillY);
            c.strokeStyle = 'rgba(246, 212, 152, 0.28)';
            c.lineWidth = 2;
            c.beginPath();
            c.moveTo(54, sillY);
            c.lineTo(W - 54, sillY);
            c.stroke();

            // Two steady side-by-side candles scaled up
            c.save();
            c.scale(2.4, 2.4);
            drawPhysicalCandle(c, (userCandleX * W) / 2.4, sillY / 2.4 - 6, 'user', 1.2, {
                turbulence: 0,
                leanDir: -1,
                harmonyPreview: false,
                settled: true,
                dragging: false,
                bowImpulse: 0,
                label: userName,
            });
            drawPhysicalCandle(c, (charCandleX * W) / 2.4, sillY / 2.4 - 6, 'char', 1.2, {
                turbulence: 0,
                leanDir: 1,
                harmonyPreview: false,
                settled: true,
                dragging: false,
                bowImpulse: 0,
                label: char.name,
            });
            c.restore();

            // Editorial footer inscription on dark sill below candles
            c.textAlign = 'left';
            c.fillStyle = '#f6efe2';
            c.font = '600 44px "Noto Serif SC", "Songti SC", serif';
            c.fillText(printPair ? '第六分钟   /   一起画玻璃' : '雪夜有回音' + (journey ? '   /   '+endings[journey.ending][0] : ''),82,sillY+168,900);

            c.fillStyle = '#b4c4dc';
            c.font = '400 24px "PingFang SC", system-ui, sans-serif';
            c.fillText('2026 · 圣诞   /   '+userName+' & '+char.name+(held ? '   /   '+held.label : ''),82,sillY+217,900);

            const quote = printPair ? printPair.words.at(-1) || printPair.caption : finalEcho.replyLines[0] || bundle.twoCandlesLines[0] || '';
            c.fillStyle = '#e7decb';
            c.font = '400 27px "Noto Serif SC", "Songti SC", serif';
            const inscription = [userPrayerText.trim(),quote].filter(Boolean);
            c.font = '400 24px "SimSun", serif';
            let y = sillY+266;
            for (const [i,value] of inscription.entries()) {
                const letters = Array.from(value);
                const limit = userPrayerText.trim() && i===0 ? 4 : Math.min(3,Math.floor((H-y-16)/30)+1);
                for (let j=0;j<limit && letters.length;j++) {
                    const s = letters.splice(0,34).join('');
                    c.fillText(s+(j===limit-1 && letters.length?'…':''),82,y,910);
                    y += 30;
                }
                c.fillStyle = '#f3c57a';
            }

            const blob = await new Promise<Blob>((resolve, reject) => {
                out.toBlob(b => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
            });
            const res = await shareOrDownloadBlob({
                blob,
                fileName: `christmas_vigil_${char.name}_2026.png`,
                shareTitle: glass ? '第六分钟 · 一起画玻璃' : '雪夜有回音 · 2026 圣诞守夜留念',
            });
            if (res !== 'cancelled') {
                trackEvent('导出圣诞守夜霜窗明信片');
                onToast?.(res === 'shared' ? '明信片已分享' : '明信片已下载', 'success');
            }
        } catch (err) {
            console.error('[Christmas2026] Export postcard failed:', err);
            onToast?.('明信片生成失败，可直接截图留存', 'error');
        } finally {
            setIsExportingCard(false);
        }
    };

    // Main 60fps Multi-Layer Physical Canvas Render Loop
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let rafId = 0;
        let lastTs = performance.now();

        let pairLayout: {forLines:FrostPoint[][]; w:number; h:number; box:GlassLayout} | undefined;
        const scenery = document.createElement('canvas');
        const syncSize = () => {
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const rect = canvas.getBoundingClientRect();
            const targetW = Math.max(1, Math.round(rect.width * dpr));
            const targetH = Math.max(1, Math.round(rect.height * dpr));
            if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
                scenery.width = targetW;
                scenery.height = Math.round(targetH*SILL_TOP_RATIO);
                const bg = scenery.getContext('2d');
                if (bg) {
                    bg.scale(dpr,dpr);
                    paintWinterScene(bg,targetW/dpr,scenery.height/dpr);
                }
            }
        };
        syncSize();
        window.addEventListener('resize', syncSize);

        const renderFrame = (now: number) => {
            const dt = Math.min(0.06, Math.max(0.001, (now - lastTs) / 1000));
            lastTs = now;
            const timeSec = now / 1000;

            syncSize();
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const W = canvas.width / dpr;
            const H = canvas.height / dpr;
            const sillY = H * SILL_TOP_RATIO;
            const curStage = stageRef.current;

            ctx.save();
            ctx.scale(dpr, dpr);

            ctx.drawImage(scenery,0,0,W,sillY);

            // 2. Parallax Falling Snow Outside
            const snowSpeedMult = curStage === 'act2_frost_creep' ? 1.45 : 1.0;
            for (const p of snowRef.current) {
                p.y += p.speed * snowSpeedMult * dt;
                p.x += Math.sin(timeSec * 0.9 + p.phase) * p.drift * dt;
                if (p.y > SILL_TOP_RATIO + 0.02) {
                    p.y = -0.02;
                    p.x = Math.random();
                }
                if (p.x < -0.02) p.x = 1.02;
                if (p.x > 1.02) p.x = -0.02;

                const alpha = p.layer === 0 ? 0.3 : p.layer === 1 ? 0.48 : 0.63;
                ctx.fillStyle = `rgba(230, 240, 255, ${alpha})`;
                ctx.beginPath();
                ctx.arc(p.x * W, p.y * H, p.r*.57, 0, Math.PI * 2);
                ctx.fill();
            }

            // 窗外的物件轮廓和指尖使用同一套全屏坐标。
            const objects = curStage === 'act1_wipe' || curStage === 'act1_arrival' || curStage === 'act2_frost_creep';

            // 5. Autonomous Frost Regrowth on offscreen frost buffer (Act 2 strong creep, Act 4 gentle misting)
            const frostCanvas = frostCanvasRef.current;
            if (frostCanvas && curStage !== 'cover' && curStage !== 'post' && curStage !== 'ending') {
                const fctx = frostCanvas.getContext('2d');
                if (fctx) {
                    const regrowRate =
                        curStage === 'act2_frost_creep'
                            ? 0.34 * dt
                            : curStage === 'act4_vigil'
                                ? 0.038 * dt
                                : 0;
                    if (regrowRate > 0) {
                        fctx.save();
                        fctx.globalCompositeOperation = 'source-over';
                        fctx.fillStyle = `rgba(206, 222, 242, ${regrowRate})`;
                        fctx.fillRect(0, 0, FROST_W, FROST_H);
                        fctx.restore();
                    }
                }
                // Composite frost over the window glass pane (above the sill)
                ctx.save();
                ctx.beginPath();
                ctx.rect(0, 0, W, sillY);
                ctx.clip();
                ctx.globalAlpha = objects ? .68 : .32;
                ctx.drawImage(frostCanvas, 0, 0, W, H);
                ctx.restore();
            }

            if (objects) {
                bundleRef.current.keepsakes.forEach((item,idx) => {
                    const x = KEEPSAKE_X[idx]*W, y = H*KEEPSAKE_Y_RATIO;
                    const isLit = !!revealedRef.current[item.id];
                    ctx.save();
                    const shade = ctx.createRadialGradient(x,y,0,x,y,50);
                    shade.addColorStop(0,'#0d233eee');
                    shade.addColorStop(1,'#0d233e00');
                    ctx.fillStyle = shade;
                    ctx.fillRect(x-50,y-50,100,100);
                    drawKeepsakeMotif(ctx,item.motif,x,y,isLit,!!readRef.current[item.id],timeSec);
                    ctx.restore();
                });
            }
            // 7. Act 3 & Act 4 Luminous Frost Traces & Words on the Glass
            const showFrostMarks =
                curStage === 'act3_prayer' ||
                curStage === 'act3_answering' ||
                curStage === 'act3_echo' ||
                curStage === 'act4_vigil';

            if (showFrostMarks) {
                const curBundle = bundleRef.current;
                const elapsedMark = Math.max(0, (now - charMarkStartAtRef.current) / 1100);
                const markProgress = Math.min(1, elapsedMark);

                // Char's animated frost glyph on upper-right pane
                const glyphPts = getGlyphPoints(curBundle.charWindowMark.glyph, W * 0.72, sillY * 0.32, 24, 24);
                if (!glass && glyphPts.length > 1 && markProgress > 0) {
                    const count = Math.max(2, Math.floor(glyphPts.length * markProgress));
                    ctx.save();
                    ctx.strokeStyle = 'rgba(222, 236, 255, 0.78)';
                    ctx.shadowColor = 'rgba(182, 212, 255, 0.55)';
                    ctx.shadowBlur = 10;
                    ctx.lineWidth = 2.2;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    ctx.beginPath();
                    ctx.moveTo(glyphPts[0].x, glyphPts[0].y);
                    for (let i = 1; i < count; i++) {
                        ctx.lineTo(glyphPts[i].x, glyphPts[i].y);
                    }
                    ctx.stroke();

                    if (markProgress > 0.65) {
                        const wordAlpha = Math.min(1, (markProgress - 0.65) / 0.35) * 0.88;
                        ctx.font = '500 15px "Noto Serif SC", "Songti SC", serif';
                        ctx.textAlign = 'center';
                        ctx.fillStyle = `rgba(232, 242, 255, ${wordAlpha})`;
                        ctx.fillText(curBundle.charWindowMark.word, W * 0.72, sillY * 0.32 + 39, W*.4);
                    }
                    ctx.restore();
                }

                const pair = glass && art.current;
                if (pair) {
                    const sheet = userStrokesRef.current;
                    if (!pairLayout || pairLayout.forLines !== sheet || pairLayout.w !== W || pairLayout.h !== H) {
                        pairLayout = {forLines: sheet,w:W,h:H,box:glassLayout(sheet,W,H)};
                    }
                    paintGlassPair(ctx,W,H,pairLayout.box,sheet,pair,userName,char.name,
                        userPrayerTextRef.current,Math.min(1,(now-penStart.current)/3200));
                }

                // In free drawing mode the extra doodles are temporary, not part of the signed picture.
                const baseLines = pair ? [] : userStrokesRef.current;
                const allUserStrokes = activeStrokeRef.current
                    ? [...baseLines, activeStrokeRef.current] : baseLines;

                if (allUserStrokes.length > 0) {
                    ctx.save();
                    ctx.strokeStyle = 'rgba(255, 233, 192, 0.82)';
                    ctx.shadowColor = 'rgba(248, 205, 132, 0.55)';
                    ctx.shadowBlur = 10;
                    ctx.lineWidth = 2.8;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    for (const stroke of allUserStrokes) {
                        if (stroke.length < 2) continue;
                        ctx.beginPath();
                        ctx.moveTo(stroke[0].x * W, stroke[0].y * H);
                        for (let i = 1; i < stroke.length; i++) {
                            ctx.lineTo(stroke[i].x * W, stroke[i].y * H);
                        }
                        ctx.stroke();
                    }
                    ctx.restore();
                }

                const last = userStrokesRef.current.at(-1);
                if (!glass && last?.length && !activeStrokeRef.current) {
                    drawReplyStar(ctx,last[last.length-1],W,H,(now-echoTimeRef.current-280)/650,1);
                }

                // Act 4 ephemeral vigil doodles (gently mist away over 14 seconds)
                if (ephemeralStrokesRef.current.length > 0) {
                    ephemeralStrokesRef.current = ephemeralStrokesRef.current.filter(s => now - s.createdAt < 14000);
                    for (const s of ephemeralStrokesRef.current) {
                        const age = (now - s.createdAt) / 14000;
                        drawReplyStar(ctx,s.points[s.points.length-1],W,H,(now-s.createdAt-320)/700,1-age);
                        const a = (1 - age) * 0.75;
                        if (s.points.length < 2) continue;
                        ctx.save();
                        ctx.strokeStyle = `rgba(255, 235, 198, ${a})`;
                        ctx.lineWidth = 2.4;
                        ctx.lineCap = 'round';
                        ctx.beginPath();
                        ctx.moveTo(s.points[0].x * W, s.points[0].y * H);
                        for (let i = 1; i < s.points.length; i++) {
                            ctx.lineTo(s.points[i].x * W, s.points[i].y * H);
                        }
                        ctx.stroke();
                        ctx.restore();
                    }
                }

                // Etched user prayer text & char's answering frost word once submitted
                if (!glass && (curStage === 'act3_answering' || curStage === 'act3_echo' || curStage === 'act4_vigil')) {
                    const pText = userPrayerTextRef.current.trim();
                    if (pText) {
                        ctx.save();
                        ctx.font = '500 14.5px "Noto Serif SC", "Songti SC", serif';
                        ctx.textAlign = 'center';
                        ctx.fillStyle = 'rgba(255, 235, 196, 0.88)';
                        ctx.shadowColor = 'rgba(248, 205, 132, 0.45)';
                        ctx.shadowBlur = 8;

                        const letters = Array.from(pText);
                        const lineSize = Math.max(8,Math.floor(W*.42/14.5));
                        ctx.shadowColor = 'rgba(4,11,40,.94)';
                        ctx.shadowBlur = 5;
                        for(let i=0;i<Math.min(3,Math.ceil(letters.length/lineSize));i++){
                            let ln = letters.slice(i*lineSize,(i+1)*lineSize).join('');
                            if(i===2 && letters.length>lineSize*3) ln += '…';
                            ctx.fillText(ln,W*.275,sillY*.5+i*21,W*.44);
                        }
                        ctx.restore();
                    }
                }

                if (!glass && (curStage === 'act3_echo' || curStage === 'act4_vigil') && echoRef.current) {
                    ctx.save();
                    ctx.font = '600 16.5px "Noto Serif SC", "Songti SC", serif';
                    ctx.textAlign = 'center';
                    ctx.fillStyle = 'rgba(249, 219, 158, 0.94)';
                    ctx.shadowColor = 'rgba(249, 208, 132, 0.65)';
                    ctx.shadowBlur = 12;
                    ctx.shadowColor = '#091735'; ctx.fillText(`「${echoRef.current.charFrostWord}」`,W*.73,sillY*.5,W*.42);
                    ctx.restore();
                }
            }

            // 8. Warm Wooden Windowsill
            const sillGrad = ctx.createLinearGradient(0, sillY, 0, H);
            sillGrad.addColorStop(0, '#1c243e');
            sillGrad.addColorStop(0.14, '#13172a');
            sillGrad.addColorStop(1, '#080b17');
            ctx.fillStyle = sillGrad;
            ctx.fillRect(0, sillY, W, H - sillY);

            // Sill top rim highlight
            ctx.strokeStyle = candlesSettledRef.current
                ? 'rgba(248, 212, 148, 0.38)'
                : 'rgba(214, 226, 242, 0.2)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(0, sillY);
            ctx.lineTo(W, sillY);
            ctx.stroke();

            // 9. Two Physical Vigil Candles (Act 2B onward, plus calm preview on Cover)
            const showCandles =
                curStage === 'cover' ||
                curStage === 'act2_candles' ||
                curStage === 'act3_prayer' ||
                curStage === 'act3_answering' ||
                curStage === 'act3_echo' ||
                curStage === 'act4_vigil';

            if (showCandles) {
                const ux = curStage === 'cover' ? 0.39 : userCandleXRef.current;
                const cx = curStage === 'cover' ? 0.61 : charCandleXRef.current;
                const gap = Math.abs(ux - cx);
                const settled = curStage === 'cover' ? true : candlesSettledRef.current;
                const turbulence = !settled && gap < 0.095 ? Math.min(1, (0.095 - gap) / 0.085) : 0;
                const harmonyPreview = !settled && gap >= 0.095 && gap <= 0.34;
                const userLean = ux <= cx ? -1 : 1;

                if (secondFlame.current && now>secondFlame.current.at) {
                    candleBowRef.current[secondFlame.current.key] = 1;
                    secondFlame.current = undefined;
                }
                const keepsake = heldRef.current;
                if (keepsake && curStage !== 'cover') {
                    const x = ux < .32 ? .87 : .15;
                    drawKeepsakeMotif(ctx,keepsake.motif,W*x,sillY-5,true,true,timeSec);
                }

                // Decay bow impulses
                candleBowRef.current.user = Math.max(0, candleBowRef.current.user - dt * 1.8);
                candleBowRef.current.char = Math.max(0, candleBowRef.current.char - dt * 1.8);

                // Shared golden warmth between the two settled candles
                if (settled || harmonyPreview) {
                    const midX = ((ux + cx) * 0.5) * W;
                    const bridgeGlow = ctx.createRadialGradient(midX, sillY - 22, 4, midX, sillY - 22, 128);
                    bridgeGlow.addColorStop(0, settled ? 'rgba(250, 210, 136, 0.22)' : 'rgba(250, 210, 136, 0.12)');
                    bridgeGlow.addColorStop(1, 'rgba(250, 210, 136, 0)');
                    ctx.fillStyle = bridgeGlow;
                    ctx.beginPath();
                    ctx.arc(midX, sillY - 22, 128, 0, Math.PI * 2);
                    ctx.fill();
                }

                drawPhysicalCandle(ctx, ux * W, sillY, 'user', timeSec, {
                    turbulence,
                    leanDir: userLean,
                    harmonyPreview,
                    settled,
                    dragging: candleDraggingRef.current,
                    bowImpulse: candleBowRef.current.user,
                    label: userName,
                });

                drawPhysicalCandle(ctx, cx * W, sillY, 'char', timeSec, {
                    turbulence,
                    leanDir: -userLean,
                    harmonyPreview,
                    settled,
                    dragging: false,
                    bowImpulse: candleBowRef.current.char,
                    label: char.name,
                });
            }

            // 10. Floating Ice / Ember Sparks
            sparksRef.current = sparksRef.current.filter(sp => sp.life > 0.02);
            for (const sp of sparksRef.current) {
                sp.x += sp.vx * dt;
                sp.y += sp.vy * dt;
                sp.life -= dt * 1.45;
                ctx.fillStyle = sp.color;
                ctx.globalAlpha = Math.max(0, sp.life * 0.8);
                ctx.beginPath();
                ctx.arc(sp.x * W, sp.y * H, 1.8, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            }

            ctx.restore();
            rafId = window.requestAnimationFrame(renderFrame);
        };

        rafId = window.requestAnimationFrame(renderFrame);
        return () => {
            window.cancelAnimationFrame(rafId);
            window.removeEventListener('resize', syncSize);
        };
    }, [char.name, userName, glass]);

    // Compute live tactile gesture whisper text
    const gestureHint = useMemo(() => {
        if (dialogue) return '';
        if (stage === 'loading') {
            return loadingPhase === 'recalling'
                ? '正在从今年的共同记忆里辨认雪夜……（可以先用手指擦擦窗霜）'
                : '正在点亮窗台上的烛火……';
        }
        if (stage === 'act1_wipe') {
            if (inspected) return '';
            return Object.keys(revealedKeepsakes).length ? '轻点亮起的小物，听听它的故事' : '在窗台的三处微光上擦一擦';
        }
        if (stage === 'act2_frost_creep') {
            return '冬夜的寒气漫上来了……试着擦擦看';
        }
        if (stage === 'act2_candles' && !candlesSettled) {
            const gap = Math.abs(userCandleX - charCandleX);
            if (candleDragging && gap < 0.095) {
                return '太近了，往旁边挪一点。';
            }
            if (candleDragging && gap >= 0.095 && gap <= 0.34) {
                return '留出这一寸距离，两簇火光反而都稳住了 · 松手放下';
            }
            if (hadTurbulenceOnce) {
                return `不用强行重叠在一起——试着把蜡烛并排放在 ${char.name} 旁边`;
            }
            return '把左边的蜡烛移近另一盏，中间留一点空。';
        }
        if (stage === 'act3_prayer') {
            if (glass) return userStrokes.length ? '' : '先在窗上画一笔，或写句话';
            return replay ? '这是那晚留下的霜窗' : '可以写一句话，画一笔，或者留白。';
        }
        if (stage === 'act3_answering') {
            return `${char.name} 正在听见霜上的痕迹……`;
        }
        return '';
    }, [
        inspected,
        glass,
        userStrokes.length,
        replay,
        candleDragging,
        candlesSettled,
        char.name,
        charCandleX,
        dialogue,
        hadTurbulenceOnce,
        loadingPhase,
        readKeepsakes,
        revealedKeepsakes,
        stage,
        userCandleX,
    ]);

    const content = (
        <div
            className="xmas-vigil"
            data-stage={stage}
            onContextMenu={e => e.preventDefault()}
            onDragStart={e => e.preventDefault()}
        >
            <canvas
                ref={canvasRef}
                className="xmas-vigil__canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onLostPointerCapture={handlePointerUp}
            />

            {/* Top Bar */}
            <header className="xmas-vigil__topbar">
                <div className="xmas-vigil__topbar-left">
                    <div className="xmas-vigil__char-pill">
                        {char.avatar ? (
                            <TokenImg value={char.avatar} className="xmas-vigil__char-avatar" alt={char.name} />
                        ) : (
                            <span className="xmas-vigil__char-fallback">{char.name?.[0] || 'C'}</span>
                        )}
                        <span>{char.name}</span>
                    </div>
                    {recordSaved && stage === 'act4_vigil' && (
                        <div className="xmas-vigil__saved-seal" data-testid="christmas-saved-seal">
                            <span className="xmas-vigil__saved-dot" />
                            <span>今夜已留存</span>
                        </div>
                    )}
                </div>

                <div className="xmas-vigil__topbar-right">
                    <ChristmasSoundToggle muted={sound.muted} onToggle={sound.toggleMute} />
                    <button
                        type="button"
                        className="xmas-vigil__exit-btn"
                        onClick={leave}
                        aria-label={glass ? '返回圣诞约会' : '退出圣诞守夜'}
                    >
                        <span>{glass ? '返回约会' : '离开'}</span>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>
            </header>

            {cost.stage !== 'local' && (
                <div className="xn-cost" role="status" aria-live="polite">
                    <span>{cost.stage === 'running' ? 'API '+cost.count+'/4 · '+cost.current+'生成中'
                        : cost.stage === 'stopped' ? '已停用 API · 本局离线'
                        : 'API '+cost.count+'/4 · '+(cost.fallback?'已用本地内容补足':cost.count===4 || stage==='act4_vigil' || stage==='act3_echo' ? '本局调用结束':cost.count===3?'还可写字回信':'等待下一章')}</span>
                    {((cost.stage !== 'stopped' && cost.count < 4 && stage!=='act4_vigil' && stage!=='act3_echo') || cost.stage==='running')
                        ? <button type="button" data-night="stop" onClick={()=>queue.current?.stop()}>停止调用</button> : null}
                </div>
            )}

            {stage==='post' && !album && <NightCardView key={path.length} path={path} name={char.name}
                line={replay ? journey?.lines?.[path.length] : lines[cardAt(path).id]}
                replay={replay ? journey?.path[path.length] : undefined} onPick={pickCard}/>}
            {stage==='ending' && journey && <NightEnding run={{...journey,found}} onNext={goToWindow}
                onAgain={replay ? undefined : startAnotherRoute} onBook={()=>showAlbum(true)}/>}
            {album && <Postmarks found={found} close={()=>showAlbum(false)}/>}

            {/* Tactile Gesture Whisper */}
            {gestureHint && (
                <div className="xmas-vigil__gesture-hint">
                    <span className="xmas-vigil__gesture-pill">{gestureHint}</span>
                </div>
            )}

            {/* Cover Stage */}
            {stage === 'cover' && (
                <section className="xmas-vigil__cover">
                    <div className="xmas-vigil__cover-panel">
                        <p className="xn-cover-meta">SULLYOS &nbsp; ✦ &nbsp; NOËL &nbsp; 2026</p>
                        <h1 className="xmas-vigil__title">雪夜有回音</h1>
                        <p className="xmas-vigil__lead">平安夜，一封没有地址的信。<br/>和 {char.name} 一起，找到收信的人。</p>
                        <div className="xmas-vigil__cover-actions">
                            {sessionMode === 'replay' && replaySnapshot ? (
                                <>
                                    <button
                                        type="button"
                                        className="xmas-vigil__primary-btn"
                                        data-christmas-action="replay-jump-vigil"
                                        onClick={jumpReplayToVigilWindow}
                                    >
                                        <span>直接回到那扇守夜窗</span>
                                    </button>
                                    <button
                                        type="button"
                                        className="xmas-vigil__ghost-btn"
                                        data-christmas-action="replay-from-start"
                                        onClick={startReplayFromBeginning}
                                    >
                                        <span>从头重温那晚（不调用模型）</span>
                                    </button>
                                </>
                            ) : (
                                <button
                                    type="button"
                                    className="xmas-vigil__primary-btn"
                                    data-christmas-action="open-api-confirm"
                                    onClick={() => setApiConfirmOpen(true)}
                                >
                                    <span>拆开第一封信</span>
                                </button>
                            )}
                            <button type="button" className="xn-link" data-night="album" onClick={()=>showAlbum(true)}>
                                邮戳册 · {found.length} / 7
                            </button>
                        </div>
                    </div>
                </section>
            )}

            {/* Act 1 Revealed Keepsake Hotspots */}
            {stage === 'act1_wipe' && !dialogue && (
                <div className="xmas-vigil__keepsake-spots">
                    {bundle.keepsakes.map((item, idx) => {
                        if (!revealedKeepsakes[item.id] && !showAll) return null;
                        const isRead = Boolean(readKeepsakes[item.id]);
                        return (
                            <button
                                key={item.id}
                                type="button"
                                className={`xmas-vigil__keepsake-btn ${isRead ? 'is-read' : ''}`}
                                style={{ left: `${KEEPSAKE_X[idx] * 100}%` }}
                                onClick={() => handleInspectKeepsake(item, idx)}
                            >
                                {isRead ? `✓ ${item.label}` : item.label}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Bottom Narrative / Composer / Open Vigil Dock */}
            <div className="xmas-vigil__bottom-stage">
                {stage==='act1_wipe' && !dialogue && (inspected ? (
                    <div className="xmas-vigil__vigil-dock">
                        <button type="button" className="xmas-vigil__primary-btn" data-night="keep" onClick={holdKeepsake}>
                            {replay ? '回到那晚的烛光里' : '把「'+inspected.label+'」留在手边'}
                        </button>
                        <button type="button" className="xn-link" onClick={()=>inspect(undefined)}>再看看别的</button>
                    </div>
                ) : !showAll && Object.keys(revealedKeepsakes).length < 3 ? (
                    <button type="button" className="xn-skip" onClick={()=>{
                        KEEPSAKE_X.forEach(x => wipeFrostAt(x,KEEPSAKE_Y_RATIO,null,58));
                        revealAll(true);
                    }}>一起擦开窗霜</button>
                ) : null)}
                {stage==='act2_candles' && !candlesSettled && !dialogue && (
                    <button type="button" data-night="place" className="xn-skip" onClick={()=>{
                        userCandleXRef.current = charCandleX-.2;
                        setUserCandleX(userCandleXRef.current);
                        pointerModeRef.current='candle';
                        handlePointerUp();
                    }}>并排放好</button>
                )}
                {dialogue && (
                    <div
                        className="xmas-vigil__dialogue-box"
                        role="button"
                        tabIndex={0}
                        onClick={advanceDialogue}
                        onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                advanceDialogue();
                            }
                        }}
                    >
                        <div className="xmas-vigil__dialogue-meta">
                            <span className="xmas-vigil__speaker">{glass && dialogue.lines[dialogue.index].startsWith('*') ? '窗玻璃上' : char.name}</span>
                            {dialogue.tag && <span className="xmas-vigil__memory-tag">{dialogue.tag}</span>}
                        </div>
                        <p className="xmas-vigil__dialogue-text">{glass ? dialogue.lines[dialogue.index].replace(/^\*/,'') : dialogue.lines[dialogue.index]}</p>
                        <div className="xmas-vigil__dialogue-next">
                            <span>
                                {dialogue.index + 1} / {dialogue.lines.length} · 轻触继续
                            </span>
                        </div>
                    </div>
                )}

                {!dialogue && stage === 'act3_prayer' && (
                    <div className="xmas-vigil__prayer-sheet">
                        <p className="xmas-vigil__prayer-invite">
                            <strong style={{ color: '#f2ce8d', fontWeight: 600 }}>{char.name}：</strong>
                            {glass ? '你先画，我来补上另一半。' : replay ? '那一晚' : bundle.charWindowMark.inviteLine}
                        </p>
                        {replay ?
                            <p className="xmas-vigil__prayer-invite">{userPrayerText || (userStrokes.length?'在窗上画了一笔。':'一起静静坐了一会儿。')}</p>
                        : <div className="xmas-vigil__prayer-input-row">
                            <input
                                type="text"
                                className="xmas-vigil__prayer-input"
                                value={userPrayerText}
                                maxLength={120}
                                onChange={e => setUserPrayerText(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                                        e.preventDefault();
                                        void handleSubmitPrayer();
                                    }
                                }}
                                aria-label="窗上的话"
                                placeholder="今晚想写点什么？"
                            />
                        </div>}
                        <div className="xmas-vigil__prayer-actions">
                            {!replay && userStrokes.length > 0 && (
                                <button
                                    type="button"
                                    className="xmas-vigil__clear-stroke-btn"
                                    onClick={handleClearUserFrostStrokes}
                                >
                                    重画指痕
                                </button>
                            )}
                            <button
                                type="button"
                                className="xmas-vigil__submit-prayer-btn"
                                data-christmas-action="submit-prayer"
                                disabled={glass && !userStrokes.length && !userPrayerText.trim()}
                                onClick={() => void handleSubmitPrayer()}
                            >
                                {glass ? '画好了，换你' : replay ? '重听那晚的回音' : userPrayerText.trim()
                                    ? queue.current && !queue.current.stopped ? '写下这句话 · 调用 1 次 API' : '写下这句话'
                                    : userStrokes.length ? '留住这一笔' : '就这样坐一会儿'}
                            </button>
                        </div>
                    </div>
                )}

                {!dialogue && stage === 'act4_vigil' && (
                    <>
                        {ambientWhisper && (
                            <div className="xmas-vigil__ambient-whisper">
                                {char.name}：「{ambientWhisper}」
                            </div>
                        )}
                        <div className="xmas-vigil__vigil-dock">
                            {glass ? (
                                <div className="xmas-vigil__vigil-row">
                                    <button type="button" className="xn-link" data-glass="replay"
                                        onClick={() => art.current && playGlass(art.current,false)}>重看合画</button>
                                    <button type="button" className="xn-link" data-glass="edit"
                                        onClick={editGlass}>接着画</button>
                                </div>
                            ) : <p className="xmas-vigil__vigil-note">
                                试试在窗上画一笔，或轻碰一盏烛火
                            </p>}
                            {saveFailed && <button type="button" className="xn-link" onClick={()=>stored.current && void saveNight(stored.current)}>未能留存 · 重试</button>}
                            {sessionMode === 'fresh' && onReturnToChat && recordSaved && (
                                <button
                                    type="button"
                                    className="xmas-vigil__primary-btn"
                                    data-christmas-action="return-to-chat"
                                    disabled={isReturningChat}
                                    onClick={() => void handleReturnChatClick()}
                                >
                                    <span>{isReturningChat ? '正在写进私聊……' : '把守夜卡片带回聊天'}</span>
                                </button>
                            )}
                            <div className="xmas-vigil__vigil-row">
                                <button
                                    type="button"
                                    className="xmas-vigil__ghost-btn"
                                    disabled={isExportingCard}
                                    onClick={() => void handleExportPostcard()}
                                >
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <rect x="3" y="4" width="18" height="16" rx="2" />
                                        <path d="M7 15l3-3 3 3 4-4 3 3" />
                                    </svg>
                                    <span>{isExportingCard ? '生成中……' : '保存明信片'}</span>
                                </button>
                                <button
                                    type="button"
                                    className="xmas-vigil__ghost-btn"
                                    data-night="music"
                                    onClick={sound.toggleMusic}
                                >
                                    <span>{sound.musicPlaying ? '停止八音盒' : '听《平安夜》'}</span>
                                </button>
                            </div>
                        </div>
                    </>
                )}
            </div>

            {/* Transparent API Call Count Confirmation Modal */}
            {apiConfirmOpen && (
                <div
                    className="xmas-vigil__modal-backdrop"
                    onMouseDown={e => {
                        if (e.target === e.currentTarget) setApiConfirmOpen(false);
                    }}
                >
                    <div className="xmas-vigil__confirm-card" role="dialog" aria-modal="true" aria-labelledby="xmas-api-confirm-title">
                        <h3 id="xmas-api-confirm-title" className="xmas-vigil__confirm-title">
                            今晚怎么走？
                        </h3>
                        <p className="xmas-vigil__confirm-desc">
                            {apiReady
                                ? '角色版最多 4 次对话请求，按服务商计费。前两章各准备下一章对白，第三章准备窗边回忆，写字再用 1 次。会发送角色设定、选择、近期聊天、回忆和写下的话。记忆召回可能另计向量费用。可随时停止，已发出的请求仍可能计费。'
                                : '常规九张牌，集齐线索还有隐藏章。左右划动，或轻点两侧选项。每个选择都会把信送往不同的地方。全程 0 次 API 调用。'}
                        </p>
                        {archive?.replaySnapshot && <p className="xmas-vigil__confirm-desc">走到守夜窗时会替换上次的回放，收集过的结局都保留。</p>}
                        {apiReady && <button type="button" className="xn-link" data-night="offline" onClick={()=>startFreshVigil(false)}>玩离线版 · 0 次调用</button>}
                        <div className="xmas-vigil__confirm-actions">
                            <button
                                type="button"
                                className="xmas-vigil__ghost-btn"
                                data-christmas-action="cancel-api-confirm"
                                onClick={() => setApiConfirmOpen(false)}
                            >
                                先等等
                            </button>
                            <button
                                type="button"
                                className="xmas-vigil__primary-btn"
                                data-christmas-action="confirm-start-vigil"
                                onClick={() => startFreshVigil(apiReady)}
                            >
                                {apiReady ? '同意并开始' : '出发'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );

    if (typeof document !== 'undefined') {
        return createPortal(content, document.body);
    }
    return content;
};

export default ChristmasVigilSession;
