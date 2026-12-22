import React from 'react';
import type { Skin } from './bazaarScript';

const milk = '#fff8e5', rose = '#ed647c', blush = '#ffa5af', leaf = '#919f6c', sage = '#b7c595';
const gold = '#f6bc59', honey = '#d98a43', cocoa = '#673f30';

function Star({ x, y, size = 1, color = gold }: { x:number; y:number; size?:number; color?:string }) {
    return <path transform={'translate(' + x + ' ' + y + ') scale(' + size + ')'} fill={color}
        d="M-4-4Q-1-17 3-5Q18-6 6 3Q10 15 0 8Q-12 15-6 3Q-18-4-4-4Z"/>;
}

function Bow({ x, y, scale = 1, color = rose }: { x:number; y:number; scale?:number; color?:string }) {
    return <g transform={'translate(' + x + ' ' + y + ') scale(' + scale + ')rotate(-6)'}>
        <path fill={color} d="M-2-1q-8 13-19 17l7 2 1 6Q0 12 2 0M-1 2q1 10 13 24l1-6 7-1Q9 11 3-2"/>
        <path d="M0 1Q-23-22-24-8Q-24 5-1 0Q23 6 24-7Q22-22 0 1" fill="none" stroke={color} strokeWidth="6.5"/>
        <circle r="5" fill={color === rose ? '#c84b60' : gold}/>
    </g>;
}

function CandyJar({ x, y, mint = false }: { x:number; y:number; mint?:boolean }) {
    return <g transform={`translate(${x} ${y})`}>
        <path d="M-21 33V26H21V33Q32 37 32 50V80Q32 88 23 88H-22Q-32 88-32 78V50Q-32 37-21 33" fill="#b0d5ce"/>
        <rect x="-27" y="48" width="54" height="35" rx="8" fill="#ecfaf1"/>
        {[-16,0,16].map((dx,i)=><g key={i} transform={`translate(${dx} 52) rotate(${i*18-16})`}>
            <path d="M-3 3V-35Q-3-49 7-49Q16-49 16-38" fill="none" stroke={milk} strokeWidth="10" strokeLinecap="round"/>
            <path d="M-3 3V-35Q-3-49 7-49Q16-49 16-38" fill="none" stroke={mint?'#65a298':rose} strokeWidth="10" strokeDasharray="6 7"/>
        </g>)}
        {Array.from({length:9},(_,i)=><circle key={i} cx={i%3*15-16} cy={50+Math.floor(i/3)*12} r="8" fill={[blush,gold,milk,rose,sage][i%5]}/>)}
        <rect x="-25" y="22" width="50" height="10" rx="4" fill={mint?leaf:rose}/>
        <rect x="-26" y="57" width="52" height="17" rx="5" fill={milk}/>
        <Star x={0} y={66} size={.69} color={honey}/>
    </g>;
}

// 橱窗后面隔着一排有积雪的屋顶，两件货物在玻璃内侧上秤。
export function ShopWindow() {
    return <svg className="bz-scene" viewBox="0 0 390 310" preserveAspectRatio="none" aria-hidden>
        <path fill="#fceccc" d="M0 0H390V310H0z"/>
        <path fill="#fff7dd" d="M28 0h334v247H28z"/>
        <path fill="#fae5d5" d="M28 123q64-23 134 7t133-6q23-11 67-10v70H28Z"/>
        <path fill="#f9ddbf" d="M28 149Q119 97 207 148T362 140V199H28Z"/>
        {[4,13,5,20,8,16,2,13,0,12,5,17,3].map((h,i)=>
            <g key={i} transform={'translate(' + (26+i*26) + ' ' + (144+h) + ')'}>
                <path fill={i%2 ? '#e7baa3' : '#eeb7ab'} d="M0 0 12-12 27 0V51H0Z"/>
                <path fill={milk} d="M-2 0 12-15 28-1 26 3 12-9 1 3Z"/>
                <path fill="#fff0b9" d="M5 6h5v8H5ZM15 6h5v8h-5Z"/>
            </g>)}
        <path fill="#f6e3be" d="M185 0h19v240h-19zM9 124h369v13H9z"/>
        <path fill="#fff4d7" d="M190 15h9v223h-9zM11 126h365v6H11z"/>
        <path fill={milk} d="M0 173Q64 161 132 174T278 176T390 168V260H0Z"/>
        <CandyJar x={17} y={106} mint/><CandyJar x={374} y={105}/>
        <path fill="#ffdeab" d="M0 193Q120 188 390 194v18H0z"/>
        <path fill="#efb085" d="M0 202q202-3 390 0v8H0z"/>
        <path fill="#f9c8b3" d="M0 206h390v104H0z"/>
        <path fill="#ffdfbe" d="M0 206H390V247H0Z"/>
        <path fill="#ffeccf" d="M0 237h390v7H0zM0 265h390v4H0z"/>
        <path stroke="#e1a68a" strokeWidth="1.7" d="M0 43q24 22 57-20M390 42Q360 73 326 21M33 18v58M360 12v63" fill="none"/>
        <g className="bz-chimes">
            <Star x={33} y={78} size={1.2}/><Star x={360} y={74} size={1.18}/>
            <circle cx="33" cy="63" r="4" fill={rose}/><circle cx="360" cy="59" r="4" fill={rose}/>
        </g>
        <g transform="scale(1 .68)">
            <path fill="#efb198" opacity=".5" d="M0 0h390v31Q195 54 0 32z"/>
            {Array.from({ length: 13 }, (_,i) =>
                <path key={i} transform={'translate(' + (i*30) + ' 0)'}
                    fill={i%2 ? '#fffbeb' : '#f58b9a'} d={i%2 ? 'M-1-1h32v24q-1 17-15 16Q0 39-1 23Z' : 'M-1-1h32v25q0 17-15 17Q1 41-1 24Z'}/>)}
            <path fill="none" stroke="#fbc7b8" strokeWidth="3" strokeDasharray="2 8" d="M0 16h390"/>
        </g>
        <Bow x={14} y={31} scale={.76}/><Bow x={376} y={31} scale={.78}/>
        <Star x={195} y={158} size={.7}/><Star x={182} y={184} size={.45} color={blush}/>
        <Star x={207} y={130} size={.4} color={blush}/>
    </svg>;
}

function Face({ x = 80, y, peer, active }: { x?:number; y:number; peer:boolean; active:boolean }) {
    return <g transform={'translate(' + x + ' ' + y + ')'}>
        <ellipse cx="-23" cy="5" rx="7" ry="4.2" fill={blush}/><ellipse cx="23" cy="5" rx="7" ry="4.2" fill={blush}/>
        <g stroke={cocoa} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path d={active ? 'M-18-7l6 5-6 3M18-6l-6 4 6 3' : peer ? 'M-20-4l9 3M20-4l-9 3' : 'M-15-5v5M15-5v5'}/>
            {active ? <ellipse cy="5" rx="3.6" ry="4.6" stroke="none" fill={cocoa}/> :
                <path d={peer ? 'M-4 5q4-1 8 0' : 'M-5 3q5 8 10 0'} strokeWidth="3"/>}
        </g>
    </g>;
}

export function Toy({ skin, peer = false, active = false }: { skin: Skin; peer?: boolean; active?: boolean }) {
    const body = peer ? leaf : rose, rim = peer ? '#788954' : '#cb4a64', tint = peer ? sage : blush;
    const accent = peer ? rose : gold;
    const face = (y:number, x?:number) => <Face x={x} y={y} peer={peer} active={active}/>;
    return <svg className={'bz-toy' + (active ? ' bz-alive' : '')} viewBox="0 0 160 144" data-skin={skin} aria-hidden>
        <g strokeLinecap="round" strokeLinejoin="round">
            {skin === 'press' && <>
                <path fill={rim} d="M17 123Q16 112 37 112l89 1q17 0 17 12l-2 10Q84 144 18 135Z"/>
                <path fill={body} d="M16 124q-1-16 15-17l93-1q22 0 20 18Q83 130 16 124Z"/>
                <path fill={milk} d="M33 118l7-11h82l7 9q-36 4-96 2"/>
                <path fill={honey} d="M54 70h51v40H54z"/>
                <g className="bz-plunger">
                    <path fill={rim} d="M25 65q-1-15 17-15h75q17 0 17 14v26q0 13-13 13l-80 1q-15 0-16-15Z"/>
                    <path fill={blush} d="M25 68q0-16 13-16h82q16 0 15 17l-1 11q0 13-17 15l-75 1q-18 0-17-17Z"/>
                    <path fill={milk} d="M31 70q0-12 12-12h75q10 0 11 10v11q0 13-13 13l-72 1q-13 0-13-13Z"/>
                    {face(75)}
                    <path fill={gold} d="M44 51 35 20q-2-7 4-5l22 15L76 9q4-7 8 0l15 20 19-13q8-5 7 3l-10 32Z"/>
                    <path fill={body} d="M42 45q39-5 75-1l1 12q-38-3-77 1z"/>
                    <circle cx="36" cy="17" r="6.3" fill={body}/><circle cx="80" cy="9" r="7" fill={body}/><circle cx="123" cy="17" r="6" fill={body}/>
                    <Star x={80} y={38} size={1.12} color={milk}/>
                </g>
                <Bow x={126} y={105} scale={.63} color={accent}/>
            </>}
            {skin === 'clock' && <>
                <path fill="none" d="M51 36Q54 7 80 10Q108 8 109 39M80 19v14M32 38l18 15m78-14-18 17" stroke={honey} strokeWidth="7"/>
                <path fill={gold} d="M68 18q0-3 4-3h17q4 0 4 4t-5 4H72q-5 0-4-5"/>
                <g className="bz-bells">
                    <circle cx="27" cy="16" r="5" fill={gold}/><circle cx="133" cy="17" r="5" fill={gold}/>
                    <path fill={body} d="M14 50Q-4 22 30 13Q45 9 54 23ZM107 23Q118 9 133 14Q163 26 146 52Z"/>
                    <path d="M14 49 54 23M107 23l39 28" stroke={rim} strokeWidth="6"/>
                    <path fill="none" stroke={tint} strokeWidth="5" d="M17 32q0-5 9-10M120 21q11-2 18 8"/>
                </g>
                <path d="M36 134 46 104l17 8-14 24q-6 8-13-2M123 134l-9-28-18 7 13 23q8 9 14-2" fill={honey}/>
                <path d="M27 82Q24 23 81 26Q131 22 133 82Q131 137 80 133Q28 135 27 82" fill={rim}/>
                <path d="M27 78Q26 23 80 25Q130 24 133 78Q131 130 79 127Q28 133 27 78" fill={body}/>
                <circle cx="80" cy="77" r="43" fill={milk}/>
                {Array.from({length:12},(_,i)=><path key={i} transform={'rotate(' + i*30 + ' 80 77)'} d="M80 39v4" stroke={i%3 ? gold : body} strokeWidth="3.7"/>)}
                <path d="m66 57 14 14" stroke="#af7049" strokeWidth="4.7"/>
                <path d="M80 71l18-19" stroke={rose} strokeWidth="4.3" className="bz-minute"/>
                <circle cx="80" cy="71" r="4.5" fill={gold}/>
                {face(89)}<Bow x={119} y={42} scale={.6} color={accent}/>
            </>}
            {skin === 'radio' && <>
                <g className="bz-antenna">
                    <path d="M34 63 110 13" stroke={honey} strokeWidth="5"/>
                    <Star x={110} y={13} size={1.2}/>
                </g>
                <path d="M52 51Q43 32 61 33l40-1q12 0 9 17" fill="none" stroke={rim} strokeWidth="7"/>
                <path d="M42 120v13M118 119v14" stroke="#a37353" strokeWidth="15"/>
                <path fill={rim} d="M9 61q1-17 21-16l102-1q19 1 19 19l-1 48q0 22-20 22l-99 1q-23-1-22-23Z"/>
                <path fill={body} d="M9 63q0-19 21-18l102-1q19 1 19 19v43q-2 19-22 19l-97 1q-23-1-23-22Z"/>
                <path fill={tint} d="M17 67q-2-14 15-14l95 1q15 0 15 8t-11 9l-107 1q-6 0-7-5"/>
                <path d="M27 62h104" stroke={milk} strokeWidth="6" strokeDasharray=".1 7.5"/>
                <path className="bz-tune" d="M69 56v12" stroke={rose} strokeWidth="5"/>
                <rect x="18" y="78" width="83" height="40" rx="12" fill={milk}/>
                {face(97,60)}
                {[86,111].map(cy => <g key={cy}><circle cx="124" cy={cy} r="11" fill={gold}/><path d={'M121 ' + (cy+3) + 'l6-7'} stroke={milk} strokeWidth="4"/></g>)}
                <Bow x={35} y={43} scale={.64} color={accent}/>
            </>}
            {skin === 'jar' && <>
                <path d="M43 34q4 14-8 23Q23 64 25 88l2 30q1 17 18 19l70 1q20-1 20-21V77q0-11-12-23l-7-20Z" fill="#b4d4c2"/>
                <path d="M44 57q-15 15-12 39v20q1 13 15 14h66q17 0 15-16V83q2-11-14-25Z" fill="#e2f2d7"/>
                <path d="M31 88q7-12 21-6 18 5 35-6t41-2v39q0 17-16 17H50q-19-1-19-17Z" fill="#ee7c89"/>
                <path d="M36 97q-1-16 15-17h61q13 0 12 18t-14 17l-58 1q-16 1-16-19" fill={milk}/>
                {face(97)}
                <path fill="none" d="M39 73l4-7m-6 57 5 2" stroke="#fff" strokeWidth="5"/>
                <g className="bz-lid">
                    <path fill={rim} d="M34 29q1-6 11-6h68q13 0 13 6v17H34Z"/>
                    <path fill={tint} d="M34 32 21 54q4 10 17 4 11 10 21 1 8 9 20 0 13 11 24 0 9 11 19-1 12 6 17-4l-14-25Z"/>
                    <path fill={body} d="M34 24q1-6 10-6l69-1q13 0 13 8v16l-93 1Z"/>
                    <path d="M42 28h74" stroke={tint} strokeWidth="9" strokeDasharray="1 10"/>
                    <path d="M32 44h95" stroke={gold} strokeWidth="5"/>
                    <Bow x={82} y={43} scale={.86} color={peer ? rose : '#d44f66'}/>
                </g>
            </>}
            {skin === 'tin' && <>
                <path d="M26 39h108l-2 83q-1 16-52 17-52 0-53-16Z" fill={honey}/>
                <path d="M26 40h108v81q-4 13-54 12-51 0-54-13Z" fill={body}/>
                <path fill="#ffe6c3" d="M26 64q50 12 108 0v44q-54 15-108-1Z"/>
                <path fill={milk} d="M41 91q-1-25 38-25t39 24q0 25-39 25t-38-24"/>
                {face(89)}
                <path fill="none" stroke={tint} strokeWidth="4.3" d="M38 118q32 10 84 1"/>
                <ellipse cx="80" cy="40" rx="55" ry="16" fill={gold}/>
                <ellipse cx="80" cy="38" rx="44" ry="10" fill="#ffe9ad"/>
                <g className="bz-ring">
                    <path fill={honey} d="M93 39Q50 34 52 13Q56-3 77 9Q89 16 93 39Z"/>
                    <ellipse cx="68" cy="18" rx="8" ry="5" transform="rotate(25 68 18)" fill={milk}/>
                </g>
                <Star x={36} y={82} size={.62}/><Star x={123} y={95} size={.67}/>
                <Bow x={124} y={53} scale={.62} color={accent}/>
            </>}
            {skin === 'box' && <>
                <path d="M24 57h112l-2 67q1 12-13 13l-81 1q-15-1-15-14Z" fill={rim}/>
                <path d="M24 59h112l-1 58q0 12-14 12H39q-15 1-14-12Z" fill={body}/>
                <path d="M66 59h29v77H66Z" fill={gold}/>
                <Star x={37} y={116} size={.55} color={milk}/><Star x={122} y={114} size={.68} color={milk}/>
                <path fill={milk} d="M41 97q0-17 17-17l44 1q16 0 16 17t-17 18H57q-16 0-16-19"/>
                {face(97)}
                <g className="bz-lid">
                    <path d="M15 46q0-6 12-6h106q12 0 12 8v19q0 6-7 6H20q-6 0-6-6Z" fill={tint}/>
                    <path d="M64 40h32v33H64z" fill={gold}/>
                    <path d="M26 56h27m56 0h24" stroke={milk} strokeWidth="6" strokeDasharray="1 10"/>
                    <Bow x={80} y={36} scale={1.8} color={accent}/>
                </g>
            </>}
        </g>
    </svg>;
}

// 再称一次只重播秤盘动画，不清空试用记录和回执。
export function Scale({ peer, run }: { peer:boolean; run:boolean }) {
    const body = peer ? leaf : rose;
    return <svg className={'bz-scale' + (run ? ' bz-running' : '')} viewBox="0 0 164 51" aria-hidden>
        <ellipse cx="82" cy="45" rx="77" ry="6" fill="#c98364" opacity=".24"/>
        <path fill={peer ? '#788954' : '#ce5364'} d="M20 14Q25 6 37 6h90q15 0 17 9l8 23q2 8-8 8H20q-11 0-8-9Z"/>
        <path fill={body} d="M20 11h124l6 22q3 8-6 8H20q-11-1-7-9Z"/>
        <path fill={honey} d="M5 2h154l-4 10q-1 3-6 3H17q-8 0-9-4Z"/>
        <path d="M8 5h148" stroke={gold} strokeWidth="8" strokeLinecap="round"/>
        <path d="M16 4h62" stroke="#ffeaac" strokeWidth="3" strokeLinecap="round"/>
        <path d="M56 37Q58 7 82 8Q108 8 109 37Z" fill="#fff5d8" />
        <path d="M64 31q3-16 18-16t19 16" fill="none" stroke={gold} strokeWidth="4" strokeDasharray="2 3"/>
        <path className="bz-needle" d="M82 34l8-14" stroke="#df5068" strokeWidth="3.5" strokeLinecap="round"/>
        <circle cx="82" cy="34" r="4.3" fill={cocoa}/>
        <Star x={36} y={27} size={.65} color={milk}/><Star x={128} y={27} size={.65} color={milk}/>
    </svg>;
}

export function Parcel({ skin, peer }: { skin:Skin; peer:boolean }) {
    return <div className="bz-parcel" aria-hidden>
        <Toy skin={skin} peer={peer} active/>
        <svg viewBox="0 0 100 66">
            <ellipse cx="50" cy="60" rx="47" ry="5" fill="#edd3a4"/>
            <circle cx="26" cy="55" r="9" fill={cocoa}/><circle cx="75" cy="55" r="9" fill={cocoa}/>
            <path fill="#ecac6b" d="M15 13h70v40H15z"/>
            <path fill={gold} d="M15 13 3 25h33l14-12L63 25h34L85 13Z"/>
            <path fill={milk} d="M40 13h20v40H40Z"/>
            <Bow x={51} y={33} scale={.67}/>
        </svg>
    </div>;
}

export function Badge({ icon }: { icon:'chat'|'make'|'book'|'use'|'trial'|'star'|'stamp'|'bow' }) {
    return <svg aria-hidden className="bz-badge" viewBox="0 0 36 36" strokeLinecap="round" strokeLinejoin="round">
        {icon === 'chat' && <>
            <path fill={rose} d="M3 13Q2 5 15 4q13-1 14 9t-10 10L9 29l1-6Q3 22 3 13"/>
            <path d="M10 14h12" stroke={milk} strokeWidth="4" strokeDasharray=".1 5.7"/>
            <Star x={26} y={25} size={.85}/>
        </>}
        {icon === 'make' && <>
            <path fill={gold} d="M5 14h25v17H5z"/><path d="M3 13h29v6H3z" fill="#ffc880"/>
            <path d="M15 13h6v18h-6z" fill={rose}/><Bow x={18} y={13} scale={.51}/>
        </>}
        {icon === 'book' && <>
            <path fill={leaf} d="M5 7q0-3 4-3h21v27H9q-4 0-4-4Z"/>
            <path stroke={milk} strokeWidth="3" d="M12 10h12M12 16h7M9 27h21"/>
            <path fill={rose} d="M19 23h7v11l-3-3-4 3Z"/>
        </>}
        {icon === 'use' && <>
            <path d="M7 15h22v17H7z" fill={gold}/><path d="M11 13v-3q1-9 9-7 7 0 6 8l-1 9q-3 7-9 2" fill="none" stroke={rose} strokeWidth="4"/>
            <path d="M11 17h13" stroke={milk} strokeWidth="4" />
        </>}
        {icon === 'star' && <Star x={17} y={17} size={1.5}/>}
        {icon === 'stamp' && <>
            <path d="M13 17Q3 3 18 3Q32 2 23 17v3H13z" fill={leaf}/>
            <rect x="5" y="18" width="26" height="8" rx="4" fill={gold}/><path stroke={rose} strokeWidth="4" d="M7 31h22"/>
        </>}
        {icon === 'trial' && <>
            <path d="M18 3Q31 3 33 20T17 35Q2 34 3 20T18 3" fill={milk}/>
            <path fill={rose} d="M14 10q-1-2 3 1l10 8-13 8z"/>
        </>}
        {icon === 'bow' && <Bow x={18} y={14} scale={.64}/>}
    </svg>;
}
