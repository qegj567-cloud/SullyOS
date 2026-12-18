import { loadPetRuntime, type Project } from '../../utils/desktopPet/runtime';
import React, { useEffect, useRef, useState } from 'react';
import { photoMembers, type PhotoFigure, type YearPhoto } from '../../utils/yearReview/photo';
import type { YearReviewPageId } from '../../utils/yearReview/copy';
import TokenImg from '../os/TokenImg';
import './yearPhoto.css';

export function FigureImage({ figure, lazy }: { figure: PhotoFigure; lazy?: boolean }) {
    const [failed, setFailed] = useState<string>();
    const { src } = figure.look;
    if (!src && figure.project) return <span className="text-xs">载入造型</span>;
    if (failed === src) return <span className="text-xs text-slate-500">缺图</span>;
    return <TokenImg value={src} alt={figure.name} loading={lazy ? 'lazy' : 'eager'} draggable={false}
        className="h-auto max-h-full w-auto max-w-full" onError={() => setFailed(src)} />;
}

// 底下保留已解码的静态图，减少动态、加载失败和导出时都能直接显示。
function LivePet({ project, partner, gesture }: { project: Project; partner?: Project; gesture?: string }) {
    const host = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        const root = host.current;
        if (!root || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        const target = document.createElement('span');
        if (gesture) target.dataset.gesture = gesture;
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
                if (active) player.play('idle');
            }
            if (!active) { dispose(); return; }
            root.dataset.ready = 'true';
        }).catch(() => { target.remove(); });
        return () => {
            active = false;
            delete root.dataset.ready;
            dispose?.();
            target.remove();
        };
    }, [project, partner, gesture]);
    return <span ref={host} className={partner ? "yr-pair" : "yr-live"} data-html2canvas-ignore="true" aria-hidden="true" />;
}

function Pine({ x, y, size }: { x: number; y: number; size: number }) {
    return <g transform={`translate(${x} ${y}) scale(${size})`}>
        <path d="M-2 0V-23H2V0Z" fill="#79674f" />
        <path d="M0-76L-14-48L-8-49L-20-30L-12-31L-25-9Q0-4 25-9L12-31L20-30L8-49L14-48Z" fill="#557666" />
        <path d="M0-76L-14-48L-6-50L0-55L8-50L14-48ZM-12-43L-20-30L-10-32L-3-37L-14-35ZM13-25L24-9L14-12L5-18L17-15Z" fill="#fffdf4" />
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
        <path d="M258 112V89L278 72L299 89V112Z" fill="#c37a55"/>
        <path d="M289 79V69H295V84M273 112V98H282V112" fill="#825343"/>
        <path d="M254 91L278 70L303 91" fill="none" stroke="#fffcf3" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M263 94H270V101H263ZM286 94H293V101H286Z" fill="#ffe498"/>
        <path d="M0 121Q90 150 192 119T360 126V180H0Z" fill="#e5ede9"/>
        <path d="M0 144Q88 114 177 134T360 130V180H0Z" fill="#fffef9"/>
        <g fill="#c1d5cd">
            {[0,1,2,3,4,5].map(i=><ellipse key={i} cx={12+i*13} cy={173-i*3+(i%2)*5} rx="4" ry="1.8" />)}
        </g>
        <g fill="#fff">{Array.from({length: 44}, (_,i)=>
            <circle key={i} cx={(i*47+9)%360} cy={(i*i*13+7*i+9)%128} r={i%3*0.55+0.8} />)}</g>
        <path d="M82 23l2 8 6 2-6 2-2 8-2-8-6-2 6-2ZM237 12l2 6 5 2-5 2-2 6-2-6-5-2 5-2Z" fill="#fffdf2" />
        {pair && <g transform="translate(180 21) scale(.85)">
            <g className="yr-heart">
                <path d="M0 10C-2 8-11 2-11-3A5.7 5.7 0 0 1 0-5a5.7 5.7 0 0 1 11 2C11 2 2 8 0 10Z" fill="#dc797a" stroke="#fff9eb" strokeWidth="1.6" />
                <path d="M-7-3q0-2 2-2" stroke="#fff9eb" strokeWidth="1.6" strokeLinecap="round" fill="none" />
            </g>
        </g>}
    </svg>;
}

// 每章用同一个全身舞台，改变天色、远景和两人的动作。
const chapters = {
    firstDay: ['dawn', 'hello'], total: ['day', 'chat'], topChar: ['dusk', 'nod'],
    hours: ['night', 'sleep'], meet: ['day', 'hello'], memory: ['night', 'stars'],
    life: ['dawn', 'dance'], everyone: ['day', 'dance'], keywords: ['dusk', 'chat'],
    letter: ['dusk', 'letter'], cover: ['day', 'lean'], summary: ['day', 'pose'],
} as const satisfies Record<YearReviewPageId, readonly [string, string]>;

const skies = {
    dawn: ['#fbe6cf', '#e2bea4', '#bd8a72', '#fffbce'],
    day: ['#dbece9', '#b4d2c6', '#79a396', '#fff2bd'],
    dusk: ['#f7ded9', '#d6b5b6', '#ad8d99', '#fff3d4'],
    night: ['#3d4a69', '#596688', '#7786a0', '#ffedb4'],
};

function Chapter({ page }: { page: YearReviewPageId }) {
    const [time, action] = chapters[page];
    const [sky, far, near, sun] = skies[time];
    const night = time === 'night';
    return <svg className="absolute inset-0 h-full w-full" viewBox="0 0 360 108" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
        <path fill={sky} d="M0 0H360V108H0Z"/>
        <circle cx="288" cy="30" r="17" fill={sun}/>
        {night && <circle cx="295" cy="24" r="15" fill={sky}/>}
        <path d="M0 52Q38 26 103 59T215 59T360 58V108H0Z" fill={far}/>
        <path d="M0 50Q50 77 115 63T239 74Q308 53 360 42V108H0Z" fill={near}/>
        <path d="M0 81Q50 67 108 79T246 79T360 70V108H0Z" fill="#f6f6ef"/>
        <Pine x={30} y={82} size={.76}/><Pine x={61} y={83} size={.48}/>
        <Pine x={334} y={82} size={.64}/>
        <path d="M0 87Q75 103 158 90T360 91V108H0Z" fill="#fffef8"/>
        <g fill="#fffcef">
            {Array.from({length: 21}, (_,i) => <circle key={i} cx={(i*47+9)%360} cy={(i*i*13+7*i+9)%64} r={i%3*.4+.55}/>)}
            <path d="M89 14l1.5 6 5 1.5-5 1.5-1.5 6-1.5-6-5-1.5 5-1.5Z"/>
        </g>
        {action === 'letter' ? <g transform="translate(100 35) rotate(-12)" stroke="#b67d70" strokeWidth="1.4">
            <rect width="23" height="15" rx="2" fill="#fffbef"/><path d="M1 1l10.5 8L22 1" fill="none"/>
        </g> : action === 'chat' ? <g transform="translate(98 25)" fill="#fffefa">
            <rect width="30" height="18" rx="9"/><path d="M19 16l7 5-2-7Z"/>
            {[8,15,22].map(cx=><circle key={cx} cx={cx} cy="9" r="1.7" fill={near}/>)}
        </g> : action === 'dance' ? <path d="M105 39V22l15-4v16M105 26l15-4" fill="none" stroke={near} strokeWidth="3" strokeLinecap="round"/> : null}
        {action === 'dance' && <g fill={near}><ellipse cx="101" cy="39" rx="5" ry="3.6"/><ellipse cx="116" cy="34" rx="5" ry="3.6"/></g>}
    </svg>;
}

export default function YearPhotoScene({ photo, page = 'cover', compact, poster }: { photo: YearPhoto; page?: YearReviewPageId; compact?: boolean; poster?: boolean }) {
    const members = photoMembers(photo);
    const pair = members.length === 2;
    const left = photo.user?.project, right = photo.char?.project;
    return <div className="yr-scene" data-compact={compact || undefined} data-pair={pair || undefined} role="img" aria-label={members.length ? '年度合影，' + members.map(m => m.figure.name).join('、') : '冬日雪景'}>
        {!poster && (compact ? <Chapter page={page} /> : <Winter pair={pair} />)}
        <div className="yr-snow" aria-hidden="true" />
        {left && right && <LivePet project={left} partner={right} gesture={chapters[page][1]} />}
        <div className="yr-cast">{members.map(({ slot, figure }) =>
            <div key={slot + figure.id + figure.look.label} className="yr-figure"
                data-body={(figure.project?.figure as { body?: string } | undefined)?.body}>
                {!(left && right) && figure.project && <LivePet project={figure.project} />}
                <FigureImage figure={figure} />
            </div>)}</div>
    </div>;
}
