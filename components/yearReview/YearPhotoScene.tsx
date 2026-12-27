import { loadPetRuntime, type Project } from '../../utils/desktopPet/runtime';
import React, { useEffect, useRef, useState } from 'react';
import { photoMembers, type PhotoFigure, type YearPhoto } from '../../utils/yearReview/photo';
import type { YearReviewPageId } from '../../utils/yearReview/copy';
import TokenImg from '../os/TokenImg';
import { chapters, Cottage, PALETTES, Pine } from './YearSnowBackdrop';
import './yearPhoto.css';

export function FigureImage({ figure, lazy }: { figure: PhotoFigure; lazy?: boolean }) {
    const [failed, setFailed] = useState<string>();
    const { src } = figure.look;
    if (!src && figure.project) return <span className="text-xs">载入造型</span>;
    if (failed === src) return <span className="text-xs text-slate-500">缺图</span>;
    return <TokenImg value={src} alt={figure.name} loading={lazy ? 'lazy' : 'eager'} draggable={false}
        className="h-auto max-h-full w-auto max-w-full" onError={() => setFailed(src)} />;
}

type PokePhase = 'a' | 'b';

// 底下保留已解码的静态图，减少动态、加载失败和导出时都能直接显示。
export const LivePet = React.memo(function LivePet({ project, partner, gesture, motion, dir, poke }: {
    project: Project;
    partner?: Project;
    gesture?: string;
    /** 一个人时循环做的动作，默认站着 */
    motion?: string;
    dir?: number;
    /** 戳小人信号，只写入已有容器的 dataset 供帧循环顺带读取，不触发重挂载 */
    poke?: string;
}) {
    const host = useRef<HTMLSpanElement>(null);
    const targetRef = useRef<HTMLSpanElement | null>(null);
    useEffect(() => {
        const root = host.current;
        // 按板块保存时一页页翻得很快，图里用的又是底下的静态图，不必载入动作
        if (!root || root.closest('.yr-exporting') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        const target = document.createElement('span');
        targetRef.current = target;
        if (gesture) target.dataset.gesture = gesture;
        if (motion) target.dataset.motionLoop = '';
        root.append(target);
        let active = true;
        let dispose: (() => void) | undefined;
        void loadPetRuntime().then(async runtime => {
            if (!active) return;
            // 双人共用动作时间线，未分片的旧造型仍可用下方的静态合影。
            if (partner) {
                dispose = await runtime.mountPetEnsemble(target, [project, partner], 'yearPhoto', () => {});
            } else {
                const player = await runtime.mountVectorPet(target, project);
                dispose = () => player.dispose();
                if (active) player.play(motion ?? 'idle', dir);
            }
            if (!active) { dispose(); return; }
            root.dataset.ready = 'true';
        }).catch(error => {
            // 底下还垫着静态图
            console.warn('[YearReview] 合影动作没能播放，改用静态图', error);
            target.remove();
        });
        return () => {
            active = false;
            delete root.dataset.ready;
            if (targetRef.current === target) targetRef.current = null;
            dispose?.();
            target.remove();
        };
    }, [project, partner, gesture, motion, dir]);
    useEffect(() => {
        if (poke && targetRef.current) targetRef.current.dataset.poke = poke;
    }, [poke]);
    return <span ref={host} className={partner ? "yr-pair" : "yr-live"} data-html2canvas-ignore="true" aria-hidden="true" />;
});

function Heart() {
    return <g transform="translate(180 21) scale(.85)">
        <g className="yr-heart">
            <path d="M0 10C-2 8-11 2-11-3A5.7 5.7 0 0 1 0-5a5.7 5.7 0 0 1 11 2C11 2 2 8 0 10Z" fill="#dc797a" stroke="#fff9eb" strokeWidth="1.6" />
            <path d="M-7-3q0-2 2-2" stroke="#fff9eb" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        </g>
    </g>;
}

// 单个内联 SVG 让分享图片也保留远景。人物单独渲染，支持手办柜的 blobref。
function Winter({ pair }: { pair: boolean }) {
    return <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="0 0 360 180" xmlns="http://www.w3.org/2000/svg">
        <path fill="#dae5df" d="M0 0H360V180H0Z" />
        <circle cx="294" cy="42" r="26" fill="#fff0c9" />
        <path fill="#b5c9bf" d="M0 73Q67 44 122 78T240 77T360 71V180H0Z"/>
        <path fill="#90ad9f" d="M0 82Q77 108 149 83T274 88T360 80V180H0Z"/>
        <path fill="#f7f8f4" d="M0 104Q67 87 175 111T360 100V180H0Z"/>
        <Pine x={24} y={109} size={1.13}/><Pine x={58} y={104} size={0.65}/>
        <Pine x={340} y={113} size={0.95}/><Pine x={320} y={116} size={0.56}/>
        <Cottage />
        <path d="M0 121Q90 150 192 119T360 126V180H0Z" fill="#e5ede9"/>
        <path d="M0 144Q88 114 177 134T360 130V180H0Z" fill="#fffef9"/>
        <g fill="#c1d5cd">
            {[0,1,2,3,4,5].map(i=><ellipse key={i} cx={12+i*13} cy={173-i*3+(i%2)*5} rx="4" ry="1.8" />)}
        </g>
        <g fill="#fff">{Array.from({length: 44}, (_,i)=>
            <circle key={i} cx={(i*47+9)%360} cy={(i*i*13+7*i+9)%128} r={i%3*0.55+0.8} />)}</g>
        <path d="M82 23l2 8 6 2-6 2-2 8-2-8-6-2 6-2ZM237 12l2 6 5 2-5 2-2 6-2-6-5-2 5-2Z" fill="#fffdf2" />
        {pair && <Heart />}
    </svg>;
}

// 报告里小人直接站在整页景上：脚下一小堆雪，加上跟着这一章主题走的轻小道具。viewBox 与 .yr-scene 的长宽比一致。
function Mound({ page, pair, compact }: { page: YearReviewPageId; pair: boolean; compact?: boolean }) {
    const [time, action] = chapters[page];
    const ink = PALETTES[time].line;
    return <svg className="absolute inset-0 h-full w-full" viewBox={compact ? '0 0 360 108' : '0 0 360 180'} aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
        {!compact ? <>
            <path d="M66 166C96 150 136 143 180 143S264 150 294 166Q180 182 66 166Z" fill="#fffef8" />
            {pair && <Heart />}
        </> : <>
            <path d="M84 103C108 92 140 87 180 87S252 92 276 103Q180 114 84 103Z" fill="#fffef8" />
            {action === 'letter' ? <g transform="translate(100 35) rotate(-12)" stroke="#b67d70" strokeWidth="1.4">
                <rect width="23" height="15" rx="2" fill="#fffbef"/><path d="M1 1l10.5 8L22 1" fill="none"/>
            </g> : action === 'chat' ? <g transform="translate(96 24)" fill="#fffefa">
                <rect width="30" height="18" rx="9"/><path d="M19 16l7 5-2-7Z"/>
                {[8,15,22].map(cx=><circle key={cx} cx={cx} cy="9" r="1.7" fill={ink}/>)}
            </g> : action === 'dance' ? <>
                <path d="M105 39V22l15-4v16M105 26l15-4" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round"/>
                <g fill={ink}><ellipse cx="101" cy="39" rx="5" ry="3.6"/><ellipse cx="116" cy="34" rx="5" ry="3.6"/></g>
            </> : action === 'cheer' ? <g fill="#e6b34e">
                <path transform="translate(106 28)" d="M0-9L2.2-2.2L9 0L2.2 2.2L0 9L-2.2 2.2L-9 0L-2.2-2.2Z" />
                <path transform="translate(254 24) scale(.75)" d="M0-9L2.2-2.2L9 0L2.2 2.2L0 9L-2.2 2.2L-9 0L-2.2-2.2Z" />
                <circle cx="122" cy="18" r="2.2" fill={ink} opacity=".6" />
                <circle cx="240" cy="36" r="2" fill="#dc797a" opacity=".75" />
            </g> : action === 'sleep' ? <g fill={ink} fontFamily="system-ui, sans-serif" fontWeight="700">
                <text x="102" y="36" fontSize="14" opacity=".85">Z</text>
                <text x="115" y="25" fontSize="10" opacity=".6">z</text>
            </g> : action === 'stars' ? <g fill="#f0c96a">
                <path transform="translate(108 24) scale(.85)" d="M0-8L2-2L8 0L2 2L0 8L-2 2L-8 0L-2-2Z" />
                <path transform="translate(252 22) scale(.65)" d="M0-8L2-2L8 0L2 2L0 8L-2 2L-8 0L-2-2Z" />
                <circle cx="242" cy="34" r="1.8" fill="#fffdf4" />
            </g> : action === 'wish' ? <g>
                <path transform="translate(180 15)" d="M0-9L2.2-2.2L9 0L2.2 2.2L0 9L-2.2 2.2L-9 0L-2.2-2.2Z" fill="#e6b34e" />
                <circle cx="164" cy="20" r="1.6" fill="#fffdf4" />
                <circle cx="196" cy="20" r="1.6" fill="#fffdf4" />
            </g> : action === 'think' ? <g fill="#fffefa" stroke={ink} strokeWidth="1.4">
                <circle cx="116" cy="40" r="2.3" stroke="none" fill={ink} opacity=".5" />
                <circle cx="112" cy="33" r="3.4" stroke="none" fill={ink} opacity=".65" />
                <path d="M97 24a6 6 0 0 1 4-10.5 7 7 0 0 1 13-1 5.5 5.5 0 0 1 4 9.5H97Z" />
            </g> : action === 'wait' ? <g fill="#fffefa">
                <rect x="234" y="24" width="28" height="16" rx="8" />
                <circle cx="243" cy="32" r="1.6" fill={ink} opacity=".7" />
                <circle cx="248" cy="32" r="1.6" fill={ink} opacity=".7" />
                <circle cx="253" cy="32" r="1.6" fill={ink} opacity=".7" />
            </g> : action === 'hello' ? <g stroke={ink} strokeWidth="1.8" strokeLinecap="round" opacity=".75">
                <path d="M102 25l-6-4M106 20l-2-6M258 25l6-4M254 20l2-6" />
            </g> : null}
        </>}
    </svg>;
}

export default function YearPhotoScene({ photo, page = 'cover', compact, open = compact, poster }: {
    photo: YearPhoto;
    page?: YearReviewPageId;
    /** 封面以外各页的小尺寸 */
    compact?: boolean;
    /** 不要画框，小人直接站在整页雪景上 */
    open?: boolean;
    poster?: boolean;
}) {
    const members = photoMembers(photo);
    const pair = members.length === 2;
    const left = photo.user?.project, right = photo.char?.project;
    const [poke, setPoke] = useState<{
        left?: PokePhase;
        right?: PokePhase;
        signal?: string;
    }>({});
    const down = useRef<{ x: number; y: number } | null>(null);
    const seq = useRef(0);
    useEffect(() => {
        setPoke({});
    }, [page]);
    const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        down.current = { x: event.clientX, y: event.clientY };
    };
    const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
        const start = down.current;
        down.current = null;
        // 横向滑翻页或上下滑动时不触发重播
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) return;
        const nextId = ++seq.current;
        const flip = (phase?: PokePhase): PokePhase => (phase === 'a' ? 'b' : 'a');
        setPoke(prev => ({
            left: flip(prev.left),
            right: pair ? flip(prev.right) : prev.right,
            signal: `replay:${nextId}`,
        }));
    };
    return <div className="yr-scene" data-compact={compact || undefined} data-open={open || undefined} data-pair={pair || undefined}
        data-no-turn={members.length ? '' : undefined}
        data-poke-left={poke.left} data-poke-right={poke.right}
        onPointerDown={members.length ? onPointerDown : undefined}
        onClick={members.length ? onClick : undefined}
        role="img" aria-label={members.length ? '年度合影，' + members.map(m => m.figure.name).join('、') : '冬日雪景'}>
        {!poster && (open ? <Mound page={page} pair={pair} compact={compact} /> : <Winter pair={pair} />)}
        {!open && <div className="yr-snow" aria-hidden="true" />}
        {left && right && <LivePet project={left} partner={right} gesture={chapters[page][1]} poke={poke.signal} />}
        <div className="yr-cast">{members.map(({ slot, figure }) =>
            <div key={slot + figure.id + figure.look.label} className="yr-figure"
                data-body={(figure.project?.figure as { body?: string } | undefined)?.body}>
                {!(left && right) && figure.project && <LivePet project={figure.project} poke={poke.signal} />}
                <FigureImage figure={figure} />
            </div>)}</div>
    </div>;
}
