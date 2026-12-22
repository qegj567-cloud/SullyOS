import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Portrait } from './CompanyScene';
import type { FaceLine } from '../../../../utils/christmas2026/fifthFaces';
import { GLASS_PATHS } from '../GlassArt';
import { windowLight } from '../window/WindowLight';
import { clamp, inks, type Color, type Half, type Motif, type Pt, type XY } from '../window/stencils';
import {
    clipLine, companion, coverage, endOf, joinStamp, openStamp, stamp, startSize, stroke,
    vacant, writeText, type InkEvent, type Sheet,
} from '../window/ink';
import { frostBase, paintPane } from '../window/studio';
import { point, pointLimit, recordMark, restoreSheet, strokeLimit, type Drawing, type Mark } from './marks';
import type { WindowSound } from './sound';

type Props = {
    name: string; banter?: string[]; sketches?: Motif[]; drawing: Drawing; onDraw: (d: Drawing) => void;
    reduced: boolean; paused: boolean; sound: WindowSound; count: () => void;
    waitingForMidnight?: boolean; onRetryMidnight?: () => void;
};
type Tool = 'mist' | 'pen' | 'erase' | 'stamp' | 'text';
type Tray = 'kit' | 'pen' | 'stamp' | 'text' | 'motifs' | 'clear';
type Gesture = { id: number; points: Pt[]; width: number; color: Color; erase: boolean; mist: boolean };
const palette: [Tool, string, string][] = [
    ['mist','擦雾','M8 12V4a1.8 1.8 0 0 1 3.6 0v6-1a1.7 1.7 0 0 1 3.4 0v1a1.7 1.7 0 0 1 3.4 0v1a1.7 1.7 0 0 1 3.4 0v4c0 4-2.5 7-7 7h-1c-3 0-4.6-1.2-6-3L3 13.6c-1.6-2 1-4.1 3-2.4l2 2.2V12'],
    ['pen','彩笔','M5 15 16 4Q20 1 21 7L9 19 3 21Z M14 6 18 10M5 15 9 19'],
    ['erase','补雾','M3 15 12 4Q13 3 15 4L21 10 12 20H8ZM8 10 16 17M10 20H22'],
    ['stamp','图章','M9 13C10 10 5 5 9 3Q12 1 15 4C19 5 14 10 15 13M7 13H17Q21 13 21 18H3Q3 13 7 13M5 21H19'],
    ['text','题字','M4 7V4H20V7M12 4V20M8 20H16'],
];
const suggestions: Motif[] = ['雪人','圣诞树','小屋','牵手猫','纸飞机','月亮','热可可','流星','铃铛','姜饼人','小鹿','雪花','礼盒','爱心','垂耳兔','企鹅'];
const bounds = { left: .025, right: .975, top: .025, bottom: .975 };
const lastPoint = (e: InkEvent, t: number) => {
    for (let i = e.paths.length - 1; i >= 0; i--) {
        const p = clipLine(e.paths[i].points, t).at(-1);
        if (p) return p;
    }
};

function Edge() {
    return <svg className="fv5-edge" viewBox="0 0 400 400" aria-hidden="true">
        <rect x="0" y="0" width="400" height="400" rx="54" fill="none" stroke="#e7c185" strokeWidth="1.7"/>
        <rect x="-4" y="-4" width="408" height="408" rx="58" fill="none" stroke="#e7c185" opacity=".45"/>
        {[0, 1, 2, 3].map(i => <g key={i} transform={'rotate(' + i * 90 + ' 200 200)'}>
            <path fill="#142342" d="M-6-6H72Q-4-4-6 72Z"/>
            <path fill="#f2d293" d="M-5-5H42Q1 3-5 42ZM11 15Q16 4 26 4Q21 12 11 15M5 23Q1 14 7 9Q11 12 5 23M28 7Q26-1 38 1Q35 6 28 7"/>
            <path fill="#fff1cc" d="M20 8Q22 20 31 21Q22 22 20 36Q19 22 10 21Q19 20 20 8"/>
            <circle cx="5" cy="59" r="1.6" fill="#ffdfa7"/><circle cx="58" cy="5" r="1.6" fill="#ffdfa7"/>
        </g>)}
    </svg>;
}

// Keep the cached glass and all animations outside React's render loop.
// Only completed actions enter the save. The reply animates on top of that snapshot.
export function Duet({ name, banter, sketches, drawing, onDraw, reduced, paused, sound, count,
    waitingForMidnight, onRetryMidnight }: Props) {
    const surface = useRef<HTMLCanvasElement>(null);
    const background = useRef<HTMLCanvasElement>(null);
    const tip = useRef<HTMLSpanElement>(null);
    const gesture = useRef<Gesture>();
    const [writing, setWriting] = useState(false);
    const [redo, store] = useState<Mark[]>([]);
    const [auto, enable] = useState(true);
    const [pending, wait] = useState(!drawing.length);
    // Drawing may start before the dialogue arrives. Preserve each line's portrait index.
    const [voice, setVoice] = useState(0);
    const lines = (banter ?? []).flatMap((text, i) => typeof text === 'string' && text.trim()
        ? [{ text: text.trim(), face: ('banter' + i) as FaceLine }] : []);
    const line = lines[Math.min(voice, lines.length - 1)];
    const [tray, show] = useState<Tray>();
    const [tool, select] = useState<Tool>('mist');
    const [ink, tint] = useState<Color>(inks[0]);
    const [weight, setWeight] = useState(1);
    const [shape, setShape] = useState<Half>('星');
    const [text, write] = useState('');
    const [aim, target] = useState<XY>();
    const [moving, move] = useState(false);
    const scene = useRef<{ drawing: Drawing; events: Sheet }>();
    if (!scene.current || scene.current.drawing !== drawing) scene.current = { drawing, events: restoreSheet(drawing) };
    const sheet = scene.current.events;
    const play = useRef<{ mark: InkEvent; since: number; duration: number }>();
    const frame = useRef<number>();
    const [error, warn] = useState('');
    const short = Array.from(name).length > 6 ? 'TA' : name;
    const partners = useMemo(() => sheet.filter(e => e.by === 'partner').length, [sheet]);
    const half = useMemo(() => sheet.some(e => e.stamp) ? openStamp(sheet, 'me') : undefined, [sheet]);
    const full = drawing.length >= strokeLimit;

    function paint() {
        frame.current = undefined;
        const canvas = surface.current, sceneNow = scene.current;
        if (!canvas || !sceneNow) return;
        const active = play.current;
        const t = active ? performance.now() - active.since : Infinity;
        const playing = active && !reduced && !paused && t < active.duration;
        const live = gesture.current;
        paintPane(canvas, frostBase(false), sceneNow.events, playing ? t : Infinity,
            tool === 'text' || tool === 'stamp' ? undefined : live);
        if (tip.current) {
            const p = playing && lastPoint(active.mark, t - active.mark.at);
            tip.current.hidden = !p;
            if (p) {
                tip.current.style.left = p.x * 100 + '%';
                tip.current.style.top = p.y * 100 + '%';
            }
        }
        if (playing) frame.current = requestAnimationFrame(paint);
        else if (active) { play.current = undefined; move(false); }
    }
    function refresh() {
        if (frame.current !== undefined) cancelAnimationFrame(frame.current);
        paint();
    }
    useLayoutEffect(() => {
        background.current?.getContext('2d')?.drawImage(windowLight(), 0, 0);
    }, []);
    useLayoutEffect(() => {
        refresh();
        return () => {
            if (frame.current !== undefined) cancelAnimationFrame(frame.current);
            frame.current = undefined;
        };
    }, [sheet, reduced, paused, tool]);
    function change(next: Drawing, events?: Sheet) {
        scene.current = { drawing: next, events: events || restoreSheet(next) };
        onDraw(next);
        show(undefined);
        warn('');
    }
    function commit(event: InkEvent, reply = false) {
        if (full || !event) return;
        store([]);
        if (reply && !reduced) {
            play.current = { mark: event, since: performance.now() - event.at, duration: endOf([event]) };
            move(true);
        }
        change([...drawing, recordMark(event)], [...sheet, event]);
        wait(!reply && event.kind !== 'erase' && !event.stamp?.right);
        if (reply && voice + 1 < lines.length) setVoice(voice + 1);
    }
    function answer(chosen?: Motif, first = false, manual = false) {
        if (full || gesture.current || moving) return;
        const mine = openStamp(sheet, 'partner');
        if ((!mine || chosen) && !first && coverage(sheet) > .43) {
            wait(false);
            warn('窗上快画满了，用「补雾」腾出一点空位。');
            return;
        }
        const index = sheet.filter(e => e.by === 'partner' && e.kind === 'asset').length;
        const motif = chosen || (sketches?.length ? sketches[index % sketches.length] : undefined);
        // The shared ink helper can invent a motif. Here only join a half stamp or draw a chosen motif.
        if (!first && !mine?.stamp && !motif) {
            if (manual) show('motifs');
            return;
        }
        // A direct request for a particular object takes priority over a pending
        // half stamp. Preserve its occupied space when finding a place to draw.
        const placement = chosen && mine ? sheet.map(e => e.stamp ? { ...e, stamp: undefined } : e) : sheet;
        const e = (first ? stamp(sheet, '星', { x: .49, y: .36 }, 'partner', endOf(sheet), undefined, bounds)
            : companion(placement, motif, endOf(sheet), bounds)).at(-1)!;
        if (e.kind === 'asset') {
            e.width = Math.min(.022, e.width * 1.22);
            // A coloured illustration stays legible against the lit roofs.
            if (chosen || partners % 2 || e.paths[0].points[0].y > .52) delete e.mist;
        }
        sound.pencil(true);
        commit(e, true);
    }
    useEffect(() => {
        if (!auto || paused || !pending || moving || writing || tray || full) return;
        // Wait for a real pause in drawing. Never keep adding marks on an idle screen.
        const id = window.setTimeout(() => {
            if (!document.hidden && !gesture.current && scene.current?.drawing === drawing) {
                if (partners >= 7 && !openStamp(sheet, 'partner')) { wait(false); return; }
                answer(undefined, !drawing.length);
            }
        }, !drawing.length ? 2800 : sheet.at(-1)?.stamp ? 620 : 1420);
        return () => window.clearTimeout(id);
    }, [auto, paused, pending, moving, writing, tray, drawing, banter, sketches]);
    function stopReply() {
        play.current = undefined;
        move(false);
        wait(false);
        refresh();
    }
    function useTool(t: Tool) {
        select(t);
        show(t === 'mist' || t === 'erase' ? undefined : t);
        warn('');
    }
    function begin(id: number, p: XY) {
        if (gesture.current || full || tray === 'clear' || paused) return;
        const size = surface.current?.clientWidth || 340;
        if (play.current) stopReply();
        gesture.current = { id, color: ink, erase: tool === 'erase', mist: tool === 'mist',
            width: clamp((tool === 'mist' ? 12 : tool === 'erase' ? 26 : [1.9, 3.3, 6][weight]) / size, .003, .18),
            points: [{ ...p, t: 0 }] };
        setWriting(true);
        sound.pencil(false);
        refresh();
    }
    function cursor(e: React.PointerEvent<HTMLCanvasElement>) {
        const b = e.currentTarget.getBoundingClientRect();
        return point((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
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
    function place(p: XY) {
        if (tool === 'text' && !text.trim()) { warn('先写几个字，再点一下窗面。'); show('text'); return; }
        const next = tool === 'stamp' ? stamp(sheet, shape, p, 'me', endOf(sheet), undefined, bounds)
            : writeText(sheet, text, p, endOf(sheet), bounds);
        commit(next.at(-1)!);
        useTool('mist');
        write('');
    }
    function finish(e?: React.PointerEvent<HTMLCanvasElement>) {
        const g = gesture.current;
        if (!g || (e && g.id !== e.pointerId)) return;
        if (e?.type === 'pointerup') trace(e);
        gesture.current = undefined;
        setWriting(false);
        if (tool === 'stamp' || tool === 'text') { place(g.points.at(-1)!); return; }
        if (g.erase && !drawing.length) { refresh(); return; }
        const event = stroke(sheet, g.points, g.erase ? 'erase' : 'pen', endOf(sheet), g.color, g.width, g.mist).at(-1)!;
        if (g.erase && !event.targets.length) { refresh(); return; }
        commit(event);
    }

    function button(id: string, label: React.ReactNode, act: () => void, disabled = false, pressed?: boolean) {
        return <button type="button" data-act={id} key={id} aria-pressed={pressed}
            disabled={writing || disabled} onClick={act}>{label}</button>;
    }
    function tools() {
        switch (tray) {
            case 'kit': return palette.map(([id, label, icon]) => button(id, <>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d={icon}/></svg>{label}
            </>, () => useTool(id), false, tool === id));
            case 'pen': return <>
                {inks.map((color, i) => <button type="button" key={color} data-color={color} disabled={writing}
                    aria-label={['奶油白', '冰蓝', '莓粉', '杉青', '蜂蜜金'][i]} aria-pressed={ink === color}
                    onClick={() => tint(color)}><i style={{ color }}/></button>)}
                {button('weight', ['细', '中', '粗'][weight], () => setWeight((weight + 1) % 3))}
            </>;
            case 'stamp': return <>
                {(['星', '心'] as Half[]).map(v => button('half-' + v, '半颗' + v, () => setShape(v), false, shape === v))}
                {button('place', '盖在空处', () => place(vacant(sheet, undefined, .34, bounds)), full)}
            </>;
            case 'text': return <>
                <input value={text} maxLength={20} aria-label="玻璃题字" placeholder="写好后轻点窗面"
                    onChange={e => write(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && text.trim()) {
                        e.preventDefault(); place(vacant(sheet, undefined, .37, bounds));
                    } }}/>
                {button('place', '写上去', () => place(vacant(sheet, undefined, .37, bounds)), !text.trim() || full)}
            </>;
            case 'motifs': return suggestions.map(m => <button type="button" key={m} data-motif={m} disabled={writing || moving || full}
                onClick={() => answer(m)}>
                <svg aria-hidden="true" viewBox="0 0 100 100">
                    {GLASS_PATHS[m].split('|').map((d, i) => <path key={i} d={d} stroke={inks[(i + 1) % inks.length]}/>)}
                </svg>{m}</button>);
            case 'clear': return <>
                <span>擦掉两个人的画？</span>
                {button('clear-cancel', '取消', () => show(undefined))}
                {button('clear-confirm', '擦掉', () => {
                    stopReply(); store([]); useTool('mist'); change([]);
                })}
            </>;
            default: return null;
        }
    }
    const activeTool = palette.find(([id]) => id === tool)!;
    return <section className="fv5-duet" data-tray={tray || 'closed'} data-tool={tool} data-speaking={moving}
        onKeyDown={e => { if (e.key === 'Escape' && tray && !e.nativeEvent.isComposing) {
            e.stopPropagation(); e.preventDefault(); show(undefined);
        } }}>
        <div className="fv5-studio">
            <div className="fv5-lines">
                <h2>一起画一张窗画</h2>
                <div className={line ? 'fv5-quote' : 'fv5-guide'} aria-live="polite">
                    {line ? <>
                        <Portrait line={line.face} mini mood={moving?'happy':'normal'}/>
                        <small>{short}</small>
                        <p key={line.face}>{/^「/.test(line.text) ? line.text : '「' + line.text + '」'}</p>
                    </> : <>
                        <small>画具提示</small>
                        <p>图章能盖半颗星或半颗心。「点一幅画」里还有 {suggestions.length} 种图案。</p>
                    </>}
                </div>
            </div>
            <div className="fv5-easel">
                <canvas ref={background} width={startSize} height={startSize} aria-hidden="true"/>
                <canvas data-act="glass" ref={surface} width={startSize} height={startSize} role="button" tabIndex={0}
                    aria-label={'在玻璃上' + activeTool[1] + '，方向键选择位置，回车落笔'}
                    onPointerDown={e => {
                        if (!e.isPrimary || e.button !== 0 || gesture.current) return;
                        e.preventDefault(); target(undefined); e.currentTarget.setPointerCapture?.(e.pointerId); begin(e.pointerId, cursor(e));
                    }}
                    onPointerMove={trace} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
                    onContextMenu={e => e.preventDefault()} onBlur={() => target(undefined)}
                    onKeyDown={e => {
                        const p = aim || { x: .5, y: .5 };
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault(); begin(-1, p); finish(); return;
                        }
                        if (!e.key.startsWith('Arrow')) return;
                        e.preventDefault();
                        target(point(p.x + (e.key === 'ArrowLeft' ? -.035 : e.key === 'ArrowRight' ? .035 : 0),
                            p.y + (e.key === 'ArrowUp' ? -.035 : e.key === 'ArrowDown' ? .035 : 0)));
                    }} />
                <Edge/>
                {aim && <span aria-hidden="true" className="fv5-aim" style={{ left: aim.x * 100 + '%', top: aim.y * 100 + '%' }}/>}
                <span ref={tip} hidden className="fv5-finger" aria-hidden="true"/>
                {!writing && !drawing.length && tool === 'mist' && <i>用指尖在雾上画</i>}
                <span role="status" className="fv5-glass-msg">{full ? '窗上画满了，撤回几笔就能接着画。' : error}</span>
            </div>
            <div className="fv5-pencils">
                <div className="fv5-rail">
                    {button('kit', <><svg aria-hidden="true" viewBox="0 0 24 24" style={{ color: tool === 'pen' ? ink : undefined }}>
                        <path d={tray || tool === 'mist' ? palette[1][2] : activeTool[2]}/></svg>{tray ? '收起' : '画具'}</>,
                        () => show(tray ? undefined : 'kit'), false, !!tray)}
                    {button('undo', '撤回', () => {
                        stopReply(); store([...redo, drawing.at(-1)!]);
                        change(drawing.slice(0, -1), sheet.slice(0, -1));
                    }, !drawing.length)}
                    {!!redo.length && button('redo', '重做', () => {
                        stopReply(); change([...drawing, redo.at(-1)!]); store(redo.slice(0, -1));
                    })}
                    {button('clear', '清空', () => show('clear'), !drawing.length)}
                    {button('auto', auto ? '暂停接画' : '继续接画', () => {
                        if (auto) stopReply();
                        else wait(!drawing.length || drawing.at(-1)?.by === 'me');
                        enable(!auto);
                    }, false, auto)}
                </div>
                {tray && <div className="fv5-palette">{tools()}</div>}
                {!tray && <div className="fv5-duet-options">
                    {half && button('complete', '我补另一半', () => {
                        const e = joinStamp(sheet).at(-1)!;
                        commit(e); sound.pencil(true);
                    }, moving || full)}
                    {button('partner', moving ? '接画中…' : '换你来画', () => answer(undefined, !drawing.length && !sketches?.length, true), moving || full)}
                    {button('motifs', '点一幅画', () => show('motifs'), moving || full)}
                </div>}
            </div>
            {waitingForMidnight ? button('count', '正在准备倒数…', count, true)
                : onRetryMidnight ? button('retry-midnight', '倒数准备失败，点此重试', onRetryMidnight, tray === 'clear')
                : button('count', '一起倒数', count, tray === 'clear')}
        </div>
    </section>;
}
