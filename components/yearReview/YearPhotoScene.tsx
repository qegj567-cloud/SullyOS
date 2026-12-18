import { loadPetRuntime, type PetPlayer, type Project } from '../../utils/desktopPet/runtime';
import React, { useEffect, useRef, useState } from 'react';
import { photoMembers, type PhotoFigure, type YearPhoto } from '../../utils/yearReview/photo';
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
function LivePet({ project }: { project: Project }) {
    const host = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        const root = host.current;
        if (!root || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        const target = document.createElement('span');
        root.append(target);
        let active = true;
        let player: PetPlayer | undefined;
        void loadPetRuntime().then(async runtime => {
            if (!active) return;
            const next = await runtime.mountVectorPet(target, project);
            if (!active) { next.dispose(); return; }
            player = next;
            player.play('idle');
            root.dataset.ready = 'true';
        }).catch(() => { target.remove(); });
        return () => {
            active = false;
            delete root.dataset.ready;
            player?.dispose();
            target.remove();
        };
    }, [project]);
    return <span ref={host} className="yr-live" data-html2canvas-ignore="true" aria-hidden="true" />;
}

function Pine({ x, y, size }: { x: number; y: number; size: number }) {
    return <g transform={`translate(${x} ${y}) scale(${size})`}>
        <path d="M-2 0V-23H2V0Z" fill="#79674f" />
        <path d="M0-76L-14-48L-8-49L-20-30L-12-31L-25-9Q0-4 25-9L12-31L20-30L8-49L14-48Z" fill="#557666" />
        <path d="M0-76L-14-48L-6-50L0-55L8-50L14-48ZM-12-43L-20-30L-10-32L-3-37L-14-35ZM13-25L24-9L14-12L5-18L17-15Z" fill="#fffdf4" />
    </g>;
}

// 单个内联 SVG 让分享图片也保留远景。人物单独渲染，支持手办柜的 blobref。
function Winter() {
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
    </svg>;
}

export default function YearPhotoScene({ photo }: { photo: YearPhoto }) {
    const members = photoMembers(photo);
    return <div className="yr-scene" role="img" aria-label={members.length ? '年度合影，' + members.map(m => m.figure.name).join('、') : '冬日雪景'}>
        <Winter />
        <div className="yr-snow" aria-hidden="true" />
        <div className="yr-cast">{members.map(({ slot, figure }) =>
            <div key={slot + figure.id + figure.look.label} className="yr-figure" data-small={slot === 'pet' && members.length > 1}>
                {figure.project && <LivePet project={figure.project} />}
                <FigureImage figure={figure} />
            </div>)}</div>
    </div>;
}
