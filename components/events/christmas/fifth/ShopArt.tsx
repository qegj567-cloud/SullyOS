import React, { useId } from 'react';

const berry = '#e95b76', blush = '#ff9fb2', butter = '#ffdfa1', ivory = '#fff4dc', leaf = '#619581', cocoa = '#70453b';

function Spark({ x, y, size = 1, color = butter }: { x: number; y: number; size?: number; color?: string }) {
    return <path transform={'translate(' + x + ' ' + y + ')scale(' + size + ')'} fill={color}
        d="M0 -10C2 -11 3 -5 5 -4C7 -3 12 -4 11 -1Q10 1 6 3C4 5 8 11 4 10Q0 8 -1 7C-5 8 -8 11 -8 8L-7 3C-14 -2 -13 -4 -5 -4Q-2 -10 0 -10" />;
}

function Snowberries({ x, y, scale }: { x:number; y:number; scale:number }) {
    return <g transform={'translate('+x+' '+y+')scale('+scale+' '+Math.abs(scale)+')'}>
        <path d="M-60 0Q-70 -34 -39 -38C-34 -70 6 -66 14 -42Q43 -53 56 -18L61 3" fill="#8bb398"/>
        <path d="M-53 -28Q-46 -38 -36 -36C-31 -67 4 -63 14 -41Q29 -46 39 -36Q40 -26 21 -28Q2 -13 -9 -26Q-40 -14 -53 -28" fill="#f7f8e9"/>
        <path d="M-11 0Q16 -36 -4 -100M2 -49Q13 -71 37 -69M-1 -74Q-22 -67 -32 -80" fill="none" stroke={leaf} strokeWidth="4" strokeLinecap="round"/>
        <path d="M1 -78Q23 -80 23 -100Q0 -95 1 -78M16 -61Q22 -41 43 -51Q38 -61 16 -61M1 -46Q-5 -68 -22 -55Q-20 -42 1 -46" fill={leaf}/>
        {[[-7,-101],[2,-97],[-32,-81],[-23,-86],[38,-70],[34,-78]].map(([cx,cy],i) =>
            <circle key={i} cx={cx} cy={cy} r="6" fill={i%2 ? blush : berry}/>)}
    </g>;
}

function Lamp({ x,y,s }: { x:number; y:number; s:number }) {
    return <g transform={'translate('+x+' '+y+')scale('+s+')'}>
        <circle cy="-85" r="37" fill="#ffe1a52e"/>
        <path d="M0 -2V-72M-11 0H10" stroke="#44395f" strokeWidth="8" strokeLinecap="round"/>
        <rect x="-7" y="-68" width="14" height="7" rx="3.5" fill={butter}/>
        <circle cy="-85" r="18" fill={butter}/><circle cy="-87" r="13" fill={ivory}/>
        <path d="M-21 -94Q-15 -111 0 -110Q17 -111 21 -94Q0 -90 -21 -94" fill={berry}/>
        <path d="M-14 -103Q-4 -114 10 -107" stroke={ivory} strokeWidth="5" strokeLinecap="round" fill="none"/>
    </g>;
}

function Critter({ kind, singing }: { kind:number; singing:boolean }) {
    const fur = ['#fff7e4','#f8aa6c','#dba47b','#f8f4ff'][kind];
    return <g className="fs-animal" key={kind+'-'+singing}>
        <ellipse cy="36" rx="47" ry="36" fill={fur}/>
        {[-1,1].map(side => <g key={side} transform={'scale('+side+' 1)'}>
            <ellipse cx="28" cy="62" rx="20" ry="11" fill={fur}/>
            <g className="fs-ears">
                {kind === 0 ? <>
                    <path d="M12 -32C7 -106 60 -123 50 -67Q47 -47 35 -28" fill={fur}/>
                    <path d="M23 -40C30 -105 58 -111 32 -36" fill="#ffb9b6"/>
                </> : kind === 1 ? <>
                    <path d="M25 -34C43 -70 52 -77 57 -67Q65 -43 48 -5" fill="#cc653f"/>
                    <path d="M32 -33Q59 -91 46 -11" fill="#ffc9a0"/>
                </> : kind === 2 ? <>
                    <circle cx="40" cy="-39" r="21" fill={fur}/><circle cx="40" cy="-39" r="12" fill="#f3b39e"/>
                </> : <path d="M18 -35 Q39 -44 50 -59Q61 -41 53 -18" fill={fur}/>}
            </g>
        </g>)}
        <path d="M-56 4C-59 -33 -34 -52 0 -52C35 -52 58 -30 57 0C56 24 36 33 1 34Q-53 33 -56 4" fill={fur}/>
        {kind === 1 && <path d="M-55 -10Q-24 -12 0 8Q24 -11 56 -10Q63 28 0 33Q-60 30 -55 -10" fill="#fff0d0"/>}
        {kind === 2 && <ellipse cy="6" rx="21" ry="14" fill="#f9d2a8"/>}
        {kind === 3 && <>
            <circle cx="-22" cy="-7" r="22" fill="#ffdf95"/><circle cx="22" cy="-7" r="22" fill="#ffdf95"/>
            <path d="M-10 -45L0 -38L11 -45 M-7 -33L0 -30L7 -33" stroke="#b5a2bc" strokeWidth="4.6" fill="none" strokeLinecap="round"/>
        </>}
        {[-1,1].map(side => <g key={side} transform={'scale('+side+' 1)'}>
            <ellipse cx="34" cy="6" rx="10" ry="5.5" fill="#ff9c9a"/>
            {singing ? <path d="M16 -6Q21 -15 28 -6" stroke={cocoa} strokeWidth="4" strokeLinecap="round" fill="none"/> :
                <g className="fs-eyelid">
                    <ellipse cx="22" cy="-7" rx={kind === 3 ? 8 : 4} ry={kind===3 ? 9 : 5} fill={cocoa}/>
                    <circle cx="23" cy="-9" r={kind===3 ? 2 : 1.3} fill={ivory}/>
                </g>}
        </g>)}
        <path d="M-5 0C-8 -5 7 -5 5 0L1 4Q0 6 -5 0" fill={kind===3?'#d49039':cocoa}/>
        {singing ? <ellipse cy="10" rx="5" ry="5.5" fill="#a04c49"/> :
            <path d="M-8 7Q-4 11 0 6Q4 11 8 7" stroke={cocoa} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" fill="none"/>}
        <path d="M-38 27Q-6 34 39 27" stroke={berry} fill="none" strokeWidth="15" strokeLinecap="round"/>
        <path d="M18 31Q25 52 50 55" stroke={berry} fill="none" strokeWidth="14" strokeLinecap="round"/>
        <path d="M-24 25L-26 35 M-5 27L-6 38 M31 24L33 34 M36 44L30 54" stroke={ivory} fill="none" strokeWidth="4.2" strokeLinecap="round"/>
        <Spark x={18} y={32} size={.68} color={butter}/>
    </g>;
}

function Clearing({ kind, view }: { kind:number; view:number }) {
    return <>
        <path d="M0 48C79 -20 123 63 200 21Q292 -11 360 30V207H0" fill="#bde6d5"/>
        <path d="M0 140Q120 30 198 96T360 67V211H0" fill="#a0d1bf"/>
        <Snowberries x={103} y={150} scale={-.6}/>
        <Snowberries x={318} y={158} scale={-1.13}/>
        <Snowberries x={33} y={154} scale={1.14}/>
        <path d="M0 149Q65 130 139 153T360 139V220H0" fill="#f7f8e9"/>
        <path d="M0 194Q144 202 228 183T360 175V220H0" fill="#e8f1da"/>
        <ellipse cx="183" cy="184" rx="68" ry="9" fill="#cee2c9"/>
        <g transform="translate(182 118)"><Critter kind={kind} singing={view===2}/></g>
        <g transform="translate(75 160)">
            <path d="M-8 -20Q-12 -3 -7 2Q-2 6 7 2Q9 -3 7 -20" fill="#e9c799"/>
            <path d="M-20 -15C-27 -17 -13 -39 0 -39C16 -39 26 -15 19 -14Q0 -10 -20 -15" fill={berry}/>
            <circle cx="-7" cy="-29" r="4" fill={ivory}/><circle cx="10" cy="-20" r="3" fill={ivory}/>
        </g>
        <g transform="translate(286 181) rotate(7)">
            <rect x="-21" y="-34" width="42" height="37" rx="7" fill="#f1989f"/>
            <rect x="-25" y="-39" width="50" height="11" rx="5" fill="#ffb7b3"/>
            <path d="M-5 -39H5V3H-5" fill={ivory}/>
            <circle cy="-20" r="13" fill={ivory}/>
            <g fill={berry}>
                <ellipse cy="-16" rx="6" ry="4.5"/>
                <circle cx="-6" cy="-22" r="2.5"/><circle cy="-25" r="2.5"/><circle cx="6" cy="-22" r="2.5"/>
            </g>
        </g>
        <g fill="#ce5b6c" transform="translate(260 80)rotate(12)" className={view===2?'fs-song':''}>
            <path d="M-1 9V-15Q11 -22 18 -19V4H14V-11L3 -8V9" />
            <ellipse cx="-4" cy="10" rx="7" ry="5"/><ellipse cx="12" cy="5" rx="7" ry="5"/>
        </g>
        {[[87,41],[298,28],[12,73],[235,21],[101,184],[328,155],[54,186],[101,96],[262,178],[336,43],[130,29]].map(([x,y],i) =>
            i%3 ? <circle key={x+'-'+y} cx={x} cy={y} r={i%2?2.5:4} fill="#fff9ef"/> :
                <Spark key={x+'-'+y} x={x} y={y} size={.7} color="#f7b95c"/>)}
    </>;
}

// A real magnifying lens: the clipped duplicate is drawn about the local focus point.
export function FieldStudy({ view, kind, lens }: { view:number; kind:number; lens?:[number,number] }) {
    const uid = useId().replace(/:/g,'');
    const [x,y] = lens || [[74,135],[182,116],[255,78]][view];
    const angle = x > 232 ? 38 : -40;
    return <svg viewBox="0 0 360 216" aria-hidden="true">
        <defs><clipPath id={uid+'-zoom'}><circle cx={x} cy={y} r="39"/></clipPath></defs>
        <g id={uid+'-specimen'}><Clearing kind={kind} view={view}/></g>
        <g clipPath={'url(#'+uid+'-zoom)'}>
            <use href={'#'+uid+'-specimen'} transform={'translate('+x+' '+y+')scale(1.38)translate('+-x+' '+-y+')'}/>
        </g>
        <g transform={'translate('+x+' '+y+')'}>
            <g transform={'rotate('+angle+')'}>
                <path d="M0 38L0 71" stroke="#3b756a" strokeWidth="14" strokeLinecap="round"/>
                <path d="M0 53L0 78" stroke="#f07b7a" strokeWidth="19" strokeLinecap="round"/>
                <path d="M-9 53H9" stroke="#ffe090" strokeWidth="5" strokeLinecap="round"/>
            </g>
            <circle r="40" fill="#efffff12" stroke="#3b756a" strokeWidth="6.5"/>
            <path d="M-28 -10Q-25 -21 -14 -25" stroke="#fff" strokeWidth="5.5" fill="none" strokeLinecap="round"/>
        </g>
    </svg>;
}

export function Flask({ second, active }: { second:boolean; active:boolean }) {
    const color = second ? '#ff8598' : '#73bdad';
    return <svg viewBox="0 0 84 68" aria-hidden="true">
        <ellipse cx="42" cy="61" rx="30" ry="5" fill="#dbdbc5"/>
        <path d="M33 12L32 25Q3 55 22 61H63Q79 56 52 25L51 12" fill="#bfe6dc"/>
        <path d="M24 40Q32 36 43 40Q54 43 60 39Q77 58 59 58H24Q11 57 24 40" fill={color}/>
        <rect x="29" y="10" width="26" height="7" rx="3.5" fill="#93bfb4"/>
        <rect x="33" y="4" width="18" height="8" rx="3" fill="#d39b67" className={active?'fs-cork':''}/>
        <circle cx="31" cy="47" r="3" fill={ivory}/><circle cx="40" cy="52" r="2" fill={ivory}/>
        <Spark x={53} y={46} size={.55} color={butter}/>
        {active && <g className="fs-bubbles">
            <circle cx="64" cy="18" r="6" fill={color}/><circle cx="59" cy="5" r="3" fill={color}/>
            <Spark x={17} y={22} size={.6} color="#f2b758"/>
        </g>}
    </svg>;
}

function Projection({ shot, kind, alt }: { shot:number; kind:number; alt:boolean }) {
    const mx = [255,166,78][shot];
    const px = [90,148,190][shot];
    return <>
        <rect x="0" y="0" width="360" height="180" fill={['#927db5','#597693','#6563a0','#698fac'][kind]}/>
        <circle cx={mx} cy={shot===1?47:56} r="36" fill={alt ? '#fd97b2' : '#ffe8aa'}/>
        {Array.from({length:30},(_,i) => <circle key={i} cx={i*47%330} cy={i*37%120} r={i%3?1.4:2.2} fill={ivory}/>)}
        {[44,160,291].map((x,i)=><Spark key={i} x={x} y={i===1?25:54} size={.63}/>)}
        <path d="M0 95Q54 43 123 102T255 77T360 100V182H0" fill="#755e91"/>
        <path d="M0 134Q79 71 183 132T360 85V182H0" fill="#544877"/>
        {kind===2 ? <g transform={'translate('+(342-px)+' '+[57,94,81][shot]+')rotate('+[12,-16,-5][shot]+')'}>
            <path d="M-35 2L-100 20L-82 5L-141 -12L-80 -14L-106 -22L-36 -12" fill="#ffc570" />
            <path d="M-52 -15Q-66 -21 -81 -13L-70 1L-88 5Q-74 13 -44 13" fill="#ff817b"/>
            <path d="M-54 0C-60 -39 39 -30 64 2C35 35 -57 35 -54 0" fill="#fff2d9"/>
            <path d="M29 -19Q21 0 29 21L60 7Q68 2 61 -2Q47 -15 29 -19" fill={berry}/>
            <path d="M-45 -13Q-68 -55 -27 -43L-6 -23M-44 16Q-66 54 -31 44L-8 27" fill={blush}/>
            <circle cx="-3" r="18" fill="#edac66"/><circle cx="-3" r="13" fill="#a2d1c4"/>
            <path d="M-14 3Q-20 -9 -14 -9Q-9 -7 -9 -3M5 3Q2 -9 8 -9Q12 -7 10 3" fill={ivory}/>
            <ellipse cx="-3" cy="5" rx="11" ry="8" fill={ivory}/>
            <circle cx="-7" cy="5" r="1.5" fill={cocoa}/><circle cx="2" cy="5" r="1.5" fill={cocoa}/>
        </g> : <>
            <path d="M0 142Q115 125 180 143T360 116V183H0" fill={kind===0?'#b698ba':'#e4eaed'}/>
            <Lamp x={54} y={137} s={.87}/><Lamp x={293} y={134} s={1.04}/>
            {kind === 0 ? <g transform={'translate('+px+' 97)rotate('+[8,-13,2][shot]+')'}>
                <path d="M0 -54V48Q0 63 14 52L15 46" stroke={butter} strokeWidth="6" fill="none" strokeLinecap="round" />
                <path d="M-75 0C-78 -12 -55 -49 -5 -53Q60 -55 76 -6Q80 5 67 0Q43 -6 39 2Q24 -5 0 3Q-17 -4 -35 1Q-46 -4 -75 0" fill="#da4769"/>
                <path d="M-37 1Q-31 -53 -1 -52Q30 -48 39 2Q21 -5 0 3Q-16 -5 -37 1" fill={blush}/>
                <circle cx="1" cy="-54" r="5" fill={ivory}/>
                <Spark x={-13} y={-19} size={.55} color={ivory}/>
            </g> : kind===1 ? <g transform={'translate('+(px-36)+' 80)'}>
                <rect x="0" y="0" width="139" height="63" rx="17" fill={berry}/>
                <path d="M0 38H139" stroke={butter} strokeWidth="7"/>
                <path d="M36 -3L56 -19L76 -3" stroke={butter} strokeWidth="4" fill="none" strokeLinejoin="round" />
                {[6,37,68,99].map(i => <rect key={i} x={i} y="6" width="27" height="24" rx="6" fill={ivory}/>)}
                <path d="M98 27V12Q76 6 83 28" fill="#f3a677"/>
                <circle cx="29" cy="61" r="12" fill="#554067"/><circle cx="108" cy="61" r="12" fill="#554067"/>
                <circle cx="29" cy="61" r="5" fill={ivory}/><circle cx="108" cy="61" r="5" fill={ivory}/>
                <circle cx="128" cy="49" r="6" fill={butter}/>
                <path d="M133 46L230 8V83L133 53" fill="#ffefb74a"/>
            </g> : <g transform={'translate('+px+' 110)rotate('+[-14,6,14][shot]+')'}>
                <path d="M-22 15L-62 -14 M-52 -8L-52 -21M23 14L57 -15M49 -9L57 -7" stroke="#8b5659" fill="none" strokeWidth="5.5" strokeLinecap="round"/>
                <ellipse cy="16" rx="36" ry="34" fill="#fff6e5"/><circle cy="-27" r="27" fill="#fff6e5"/>
                <path d="M-27 -6Q0 4 26 -7 M8 -1L26 24" stroke="#ec5473" fill="none" strokeWidth="12" strokeLinecap="round"/>
                <path d="M-27 -36Q-9 -85 26 -38" fill="#e45e7b"/>
                <path d="M-28 -36L27 -36" stroke={blush} strokeWidth="12" strokeLinecap="round"/>
                <circle cx="4" cy="-62" r="8" fill={ivory}/>
                <circle cx="-14" cy="-23" r="3" fill={cocoa}/><circle cx="4" cy="-23" r="3" fill={cocoa}/>
                <path d="M-9 -22L-23 -17L-6 -16" fill="#fc9448"/>
                <circle cy="16" r="4" fill="#836079"/><circle cy="29" r="4" fill="#836079"/>
            </g>}
            {kind===0 && <path d="M28 28L20 42M57 14L49 28M88 21L80 35M118 5L110 19M156 9L148 23M192 15L184 29M226 12L218 26M269 27L261 41M309 21L301 35M335 42L327 56M212 77L204 91M242 68L234 82M274 82L266 96M56 90L48 104M83 80L75 94M31 110L23 124"
                className="fs-drizzle" fill="none" stroke="#b2dcdf" strokeWidth="4" strokeLinecap="round" />}
        </>}
        {alt && [1,2,3].map(i => <Spark key={i} x={204+i*19} y={38+i*17} size={1-i*.12} color={butter}/>)}
    </>;
}

function Spool({ x,y,small=false }: { x:number; y:number; small?:boolean }) {
    return <g transform={'translate('+x+' '+y+')scale('+(small?.81:1)+')'}>
        <g className="fs-spool">
            <circle r="30" fill="#ffdb9e"/><circle r="24" fill="#fbac86"/>
            {[0,72,144,216,288].map(d=><circle key={d} transform={'rotate('+d+')'} cy="-16" r="6.5" fill="#774661"/>)}
            <circle r="5" fill={ivory}/>
        </g>
    </g>;
}

export function Movie({ shot, kind, alt }: { shot:number; kind:number; alt:boolean }) {
    const uid = 'film'+useId().replace(/:/g,'');
    return <svg viewBox="0 0 360 254" aria-hidden="true">
        <defs><clipPath id={uid}><rect x="19" y="8" width="322" height="153" rx="24"/></clipPath></defs>
        <rect x="11" y="0" width="338" height="170" rx="32" fill={ivory}/>
        <g key={kind+'-'+shot+'-'+alt} clipPath={'url(#'+uid+')'} className="fs-cut">
            <Projection kind={kind} shot={shot} alt={alt}/>
        </g>
        <g transform="translate(0 4)">
            <path d="M135 208L209 118H286L140 221" fill="#ffd58d42" className="fs-light"/>
            <path d="M57 226L50 245 M99 226L105 245" stroke="#ffae9d" strokeWidth="9" strokeLinecap="round" />
            <rect x="29" y="187" width="90" height="49" rx="12" fill="#f16f88"/>
            <path d="M114 198H126L142 190Q149 185 149 194V226Q149 234 143 230L126 220H114" fill="#ffcf97"/>
            <rect x="118" y="197" width="9" height="25" rx="4" fill="#e95476"/>
            <rect x="41" y="204" width="30" height="21" rx="6" fill="#fff0cc"/>
            <path d="M46 211H65M46 217H60" stroke="#b58586" strokeWidth="3" strokeLinecap="round"/>
            <Spark x={94} y={214} color={ivory} size={.9}/>
            <Spool x={42} y={165}/><Spool x={99} y={169} small/>
        </g>
        <Spark x={168} y={232} color={blush} size={.75}/><Spark x={326} y={206} size={.8}/>
        <path d="M329 42C290 27 304 -3 327 14C339 -3 365 15 329 42" fill={blush}/>
    </svg>;
}
