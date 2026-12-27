import React, { useId } from 'react';

// 同一行的排字在本次播放中保持不变。西文单词和标点尽量一起走。
const pieces = (s: string) => s.match(/[\p{Script=Latin}\d'’]+|[^\s]\p{M}*|\s+/gu) || [];
const dice = (i: number) => {
    const n = Math.sin(i * 73.153) * 43758.545;
    return n - Math.floor(n);
};

export function Snips({ text = '', seed = 0, hero = false }: {text?: string; seed?: number; hero?: boolean}) {
    const parts = pieces(text);
    return <span className={'dt-snips' + (hero ? ' dt-display' : '')}>
        {parts.map((t,i) => {
            if (!t.trim()) return t;
            const r = (n: number) => dice(seed * 2.12 + i * 5.71 + n);
            const printed = hero ? i % 4 === seed % Math.min(4,parts.length) : parts.length > 2 && i === (seed + 1) % parts.length;
            return <span className={printed ? 'dt-print' : undefined} key={i}
                style={{
                    '--delay': Math.min(i,13) * 38 + 'ms',
                    '--angle': ((r(2) - .5) * (hero ? 12 : 8)) + 'deg',
                    '--offset': ((r(3) - .5) * (hero ? .32 : .22)) + 'em',
                    fontSize: (hero ? .83 + r(4)*.31 : .92 + r(4)*.22) + 'em',
                    fontFamily: i % 4 === 1 ? 'var(--dt-sans)' : i % 4 === 3 ? 'var(--dt-hand)' : undefined,
                    fontWeight: i % 3 === 0 ? 600 : 400,
                } as React.CSSProperties}>{t}</span>;
        })}
    </span>;
}

// 同一条朱线从标题绕到票根。两道手势的端点故意不闭合。
export function Pencil({ underline = false }: {underline?: boolean}) {
    return <svg className="dt-pencil" viewBox="0 0 150 68" preserveAspectRatio="none" aria-hidden="true">
        <path fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" vectorEffect="non-scaling-stroke" pathLength={1}
            d={underline ? 'M4 61Q54 43 147 48 Q108 48 60 60' : 'M119 9C70 -5 -9 16 6 43S128 69 144 37C161 5 79 -4 25 23'}/>
    </svg>;
}

export function EyeMark({ closed = false }: {closed?: boolean}) {
    return <svg className="dt-eye" viewBox="0 0 48 36" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
        <path d="M3 18Q24 41 45 18M24 30v4m-11-7-2 4m24-4 2 4M6 22l-3 3m39-3 3 3"/>
        {!closed && <g><path d="M3 18Q24 -5 45 18M24 6V2m-11 7-2-4m24 4 2-4M6 14l-3-3m39 3 3-3"/>
            <circle cx="24" cy="18" r="7" />
            <path d="M24 12Q24 18 19 18Q24 18 24 24Q24 18 29 18Q24 18 24 12Z" fill="currentColor"/>
        </g>}
    </svg>;
}

// 纸面颗粒是小块静止的 SVG 滤镜纹理，活动的字、光和线不用逐帧重新计算噪声。
export const PaperGrain = React.memo(function PaperGrain() {
    const uid = 'grain' + useId().replace(/:/g,'');
    return <svg aria-hidden="true" className="dt-grain" width="100%" height="100%">
        <defs>
            <filter id={uid} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
                <feTurbulence type="fractalNoise" baseFrequency=".79" numOctaves="3" stitchTiles="stitch"/>
                <feColorMatrix type="saturate" values="0" />
            </filter>
            <pattern id={uid+'tile'} width="152" height="152" patternUnits="userSpaceOnUse">
                <rect width="152" height="152" filter={`url(#${uid})`}/>
            </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${uid}tile)`}/>
    </svg>;
});

export const Night = React.memo(function Night({ series, quiet }: { series?: 'lost' | 'cats'; quiet?: boolean }) {
    return <div aria-hidden="true" className={'dt-night'+(quiet ? ' dt-quiet' : '')} data-world={series}>
        <div className="dt-fog"/>
        <svg className="dt-stars" width="100%" height="100%">
            {Array.from({length:94},(_,i)=><circle key={i} fill="currentColor" cx={dice(i+55)*100+'%'} cy={dice(i*5+2)*94+'%'}
                opacity={.26+dice(i+250)*.65} r={i%19===0 ? 1.5 : .3+dice(i+160)*.65}/>)}
        </svg>
    </div>;
});

export function CatMoon() {
    return <span className="dt-threshold" data-gate="moon" aria-hidden="true">
        <span className="dt-halo"/>
        <span className="dt-plane"/>
        <span className="dt-light"/>
        <span className="dt-aperture">
                <span className="dt-crescent"/>
                <svg className="dt-sleeper" viewBox="0 0 80 80" fill="currentColor">
                    <path d="M21 77Q15 67 24 49L29 35Q22 29 24 18L22 5Q23 3 34 12Q41 10 47 12L58 4L56 21Q57 28 50 35L54 47Q63 61 57 77Z"/>
                    <path d="M54 72Q82 81 72 53Q67 40 76 36" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>
                </svg>
        </span>
        <svg className="dt-thread" viewBox="0 0 380 330" fill="none">
            <path d="M-16 238 C71 290 355 71 305 65 S77 154 99 199 S261 242 398 139" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" pathLength={1}/>
            <g stroke="var(--dt-paper)" strokeWidth=".7" opacity=".7">
                <path d="M76 7V152m215 65v112M140 0v42m147 40V22" strokeDasharray="1 4"/>
                <path d="M76 122v26m-8-13h16m223 74v24m-8-12h16M140 25v19m-6-10h12"/>
            </g>
            <g fill="var(--dt-paper)">
                <path d="M76 121Q76 135 66 135Q76 135 76 149Q76 135 86 135Q76 135 76 121"/>
                <circle cx="307" cy="221" r="2.9"/><circle cx="140" cy="34" r="1.9"/>
            </g>
        </svg>
        <span className="dt-ripples">{Array.from({length:24},(_,i)=>
            <i key={i} style={{top:dice(i+1)*92+'%',left:(25+dice(i+59)*44)+'%',width:(2+dice(i+20)*9)+'%',opacity:dice(i+119)*.68}}/>)}</span>
    </span>;
}
