import React, { useId } from 'react';

// 远景只有几处亮面。列车和倒影引用同一段轨道，纸纹由剧场统一叠加。
function Specks({seed = 0}: {seed?:number}) {
    const scattered = Array.from({length:175},(_,i)=>{
        const x=(17*i*i + 61*i + seed*3)%431;
        const y=(83*i + i*i*7 + seed)%797;
        const r=.26+(i*37%15)*.046;
        return `M${x} ${y}l${r} ${r} -${r} ${r} -${r} -${r}Z`;
    });
    return <path d={scattered.join('')} fill="currentColor"/>;
}

export const Afterlight = React.memo(function Afterlight({plain=false,seed=0}: {plain?:boolean;seed?:number}) {
    return <div className={'st-sky'+(plain?' st-plain':'')} aria-hidden="true">
        <svg viewBox="0 0 430 797" preserveAspectRatio="xMidYMid slice"><Specks seed={seed}/></svg>
    </div>;
});

export function Ornament() {
    return <svg className="st-ornament" viewBox="0 0 140 23" aria-hidden="true" fill="currentColor">
        <path d="M1 20Q43 7 96 9Q50 10 1 20M106 9Q126 8 140 12Q122 10 106 9"/>
        <path d="M101 2Q101 9 107 9Q101 10 101 17Q100 10 95 9Q100 9 101 2"/>
    </svg>;
}

// 只有入口能看到完整的车。正文只用字和光。
function Carriages() {
    return <>
        <path d="M-128 15H57Q80 15 82 34H-128Z" fill="#141530"/>
        {Array.from({length:5},(_,i)=><g key={i} transform={`translate(${-140+i*44} 12)`}>
            <rect width={44} height="21" rx="3" fill="#141530"/>
            <path d="M3 1H40M2 16H42" stroke="#db9991" strokeWidth=".65"/>
            {[4,10,16,24,30,36].map((x,k)=>
                <rect key={x} x={x} y="5" width="4.2" height="7" rx=".7" fill={(i*3+k)%7===0?'#6f566b':'#ffe7b4'}/>)}
            <path d="M15 0l4-5 5 5M15-5h8" fill="none" stroke="#141530"/>
        </g>)}
        <path d="M79 15Q89 20 90 30H79ZM-140 32H90V35H-140Z" fill="#141530"/>
        <path d="M81 19L85 23H81Z" fill="#ffe5a3"/>
        <circle cx="88" cy="28" r="1.7" fill="#fff6dc"/>
    </>;
}

export function NightTrain() {
    const id='st'+useId().replace(/\W/g,'');
    const ref=(key:string)=>'url(#'+id+key+')';
    return <svg className="st-train" aria-hidden="true" viewBox="0 0 440 440" preserveAspectRatio="xMidYMid slice">
        <defs>
            <linearGradient id={id+'sky'} x2="0" y2="1">
                <stop stopColor="#0c1026"/><stop offset=".25" stopColor="#292d59"/>
                <stop offset=".46" stopColor="#7468a0"/><stop offset=".607" stopColor="#e29598"/>
                <stop offset=".61" stopColor="#815d82"/><stop offset=".78" stopColor="#393456"/>
                <stop offset="1" stopColor="#0d1026"/>
            </linearGradient>
            <linearGradient id={id+'moon'} x2=".12" y2="1">
                <stop stopColor="#fffbdb"/><stop offset=".43" stopColor="#ffe6c3"/>
                <stop offset=".86" stopColor="#ffb092"/><stop offset="1" stopColor="#ff8f84" stopOpacity=".2"/>
            </linearGradient>
            <radialGradient id={id+'haze'}>
                <stop stopColor="#ffdebd"/><stop offset=".52" stopColor="#ffb4a3" stopOpacity=".48"/>
                <stop offset="1" stopColor="#f69e99" stopOpacity="0"/>
            </radialGradient>
            <linearGradient id={id+'wake'} x2="0" y2="1">
                <stop stopColor="#ffcead" stopOpacity=".68"/><stop offset="1" stopColor="#e8aabd" stopOpacity="0"/>
            </linearGradient>
            <clipPath id={id+'water'}>
                <path d={Array.from({length:39},(_,i)=>`M${(i*13%17)-12} ${270+i*2.18}h460v${i%3*.55+.62}H-12Z`).join('')}/>
            </clipPath>
            <g id={id+'crossing'}>
                <path d="M-32 251L470 146" fill="none" stroke="#17152f" strokeWidth="2"/>
                <path d="M-32 254L470 149" fill="none" stroke="#271f3f" strokeWidth=".7"/>
                <g transform="translate(219 166) rotate(-11.8) scale(.94)">
                    <g className="st-carriages">
                        <Carriages/>
                        <ellipse cx="88" cy="28" rx="18" ry="13" fill={ref('haze')}/>
                    </g>
                </g>
                <path d="M16 241V194M65 230V181M389 164V121M13 198h9M61 185h10M385 125h10M-5 198Q29 194 65 181Q245 162 389 121Q430 119 465 106"
                    stroke="#211d3e" strokeWidth=".95" fill="none"/>
            </g>
        </defs>
        <path d="M0 0H440V440H0Z" fill={ref('sky')}/>
        <ellipse cx="240" cy="215" rx="252" ry="208" fill={ref('haze')} opacity=".85"/>
        <ellipse cx="238" cy="266" rx="232" ry="15" fill={ref('haze')}/>
        <circle cx="239" cy="173" r="98" fill={ref('moon')}/>
        <g stroke="#fff0ce" strokeWidth=".6" fill="none">
            <path d="M116 236A138 138 0 0 1 365 117" opacity=".42"/>
            <path d="M301 59A130 130 0 0 1 366 202" strokeDasharray="1 6"/>
        </g>
        <g fill="#fff4df" opacity=".8">
            <path d="M0 204L131 195 78 202ZM23 189L101 186 73 189ZM222 232L433 219 440 225ZM358 212L420 210 394 213Z"/>
            <path d="M106 91Q106 103 116 104Q106 105 106 117Q105 105 96 104Q105 103 106 91M361 199Q361 207 368 208Q361 209 361 217Q360 209 354 208Q360 207 361 199"/>
        </g>
        <g color="#fff7dc" opacity=".72"><Specks/></g>
        <g fill="#503857" className="st-birds">
            <path d="M265 111Q271 111 274 115Q277 111 285 110Q277 112 274 118Q272 114 265 111M291 102Q296 101 298 104Q303 101 307 102Q301 103 298 106Q296 104 291 102M302 120Q306 119 308 122Q311 120 314 120L308 124Z"/>
        </g>
        <use href={'#'+id+'crossing'}/>
        <path d="M0 268V250L92 263L133 260L198 268L299 266L371 255L397 258L440 244V268Z" fill="#684768" opacity=".72"/>
        <path d="M0 268H440" stroke="#ffdeab" strokeWidth="1.2"/>
        <path d="M183 269H303L375 405H96Z" fill={ref('wake')}/>
        <g clipPath={ref('water')} opacity=".55">
            <g transform="translate(-10 417) scale(1.04 -.56)">
                <circle cx="239" cy="173" r="98" fill={ref('moon')}/>
                <use href={'#'+id+'crossing'}/>
            </g>
        </g>
        <g fill="#ffe6c3">
            {Array.from({length:32},(_,i)=><rect key={i} x={136+(i*31)%154} y={270+i*2.6}
                width={5+(i*29)%54} height={.6+i%3*.37} opacity={.77-i*.018}/>)}
        </g>
        <path fill="#11132c" d="M0 312L160 295L470 384V440H0Z"/>
        <path fill="#e99c98" d="M160 295L440 374V382L155 296Z"/>
        <path fill="#42405d" d="M148 301L440 396V398ZM0 315L155 296L0 317ZM0 367L253 365L0 372Z"/>
        <g transform="translate(127 289) rotate(-6)">
            <ellipse cx="-19" cy="21" rx="43" ry="2" fill="#090c20"/>
            <path d="M-19 20V-6Q-19-10-15-10H17Q21-10 21-6V20ZM-6-10V-15H7V-10" fill="#171328" stroke="#171328" strokeWidth="2.5"/>
            <path d="M-18-9H17Q21-9 21-6V18M7-12V-15H-5" stroke="#ffcda2" fill="none" strokeWidth="1.4"/>
            <path d="M-11-9V18M13-9V17" stroke="#754153" strokeWidth="2"/>
            <path d="M7-14L11-3" stroke="#ffe1b1"/><path d="M10-5L15-4L18 4L12 6L9-2Z" fill="#ffe1b1"/>
            <path fill="#e76e65" className="st-ribbon" d="M-4-13C-20-1-26-24-42-19S-63-5-82-17C-67-14-60-16-51-21C-29-35-19-10-4-16Z"/>
        </g>
        <path fill="#fff2cd" d="M353 289Q353 295 358 295Q353 296 353 303Q352 296 347 295Q352 295 353 289"/>
    </svg>;
}

export function Signal() {
    return <svg className="st-signal" viewBox="0 0 130 130" aria-hidden="true" fill="none" stroke="currentColor">
        <circle cx="65" cy="65" r="37" strokeWidth=".6" strokeDasharray="1 6.75"/>
        <path d="M65 33A32 32 0 1 0 97 65A35 35 0 0 1 65 33" fill="currentColor" stroke="none"/>
        <g className="st-hand">
            <path d="M65 65L84 17M65 65L53 56"/>
            <circle cx="65" cy="65" r="1.6" fill="currentColor"/>
        </g>
        <path d="M6 87Q135 52 124 46Q122 43 103 45" opacity=".52"/>
    </svg>;
}
