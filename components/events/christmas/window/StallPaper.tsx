import { useId } from 'react';
import type { ReactNode } from 'react';
import type { Look, Place, Rewrite, Visit } from './stalls';
import { pieces } from './stalls';

const paper = '#fff0cf', shade = '#dfb77f', pine = '#246456', spruce = '#123e3d', red = '#b53e47',
    wine = '#77263d', navy = '#172d42', blue = '#6b9baa', gilt = '#de9240', gold = '#f8ca6c';

function Spark({ x, y, r = 1 }: { x: number; y: number; r?: number }) {
    return <path transform={`translate(${x} ${y}) scale(${r})`} fill="#ffdfa3" d="M0-8 Q1-1 6 0 Q1 1 0 8 Q-1 1-6 0 Q-1-1 0-8"/>;
}

function Fir({ x, y, k = 1 }: { x: number; y: number; k?: number }) {
    return <g transform={`translate(${x} ${y}) scale(${k})`}>
        <path d="M-2 2v-17h4V2" fill="#935441"/>
        <path d="M0-55L-12-30l4-1-10 17 6-1-9 11Q0 0 21-4l-9-11 6 1L8-31l4 1z" fill={spruce}/>
        <path d="M0-55L-12-30l4-1-10 17 6-1-9 11Q-10-2 0-2z" fill={pine}/>
        <path d="M0-55l-10 20 5-4 3 1 3-5 3 3 4 1zM-15-18l6-11-1 6 8-2zM7-14l5-1 6 9z" fill={paper}/>
        <circle cx="-5" cy="-16" r="2" fill={gold}/><circle cx="5" cy="-26" r="2" fill={red}/>
    </g>;
}

function Holly({ at }: { at: string }) {
    return <g transform={at}>
        <path fill={pine} d="M0 0Q-4-10-9-9Q-7-15-18-17Q-15-10-17-7Q-10-6-11-2ZM2 1Q4-10 8-10Q7-14 19-19Q16-13 19-9Q10-8 13-4Z"/>
        <path fill={spruce} d="M-2-1L-16-15-6-8ZM4-2L17-16 10-4Z"/>
        <circle cx="-4" cy="1" r="5" fill={wine}/><circle cx="4" cy="0" r="5" fill={red}/><circle cx="0" cy="-5" r="4" fill="#e56350"/>
        <circle cx="-1" cy="-6" r="1" fill={paper}/>
    </g>;
}

function Seal({ at, award = false }: { at: string; award?: boolean }) {
    return <g transform={at}>
        {Array.from({length: 12}, (_, i) => <circle key={i} cy="-15" r="5.5" transform={`rotate(${30*i})`} fill={award ? gilt : wine}/>)}
        <circle r="17" fill={award ? '#ffe09b' : '#cd4c46'}/><circle r="14" fill={award ? gold : red}/>
        <path fill={award ? '#aa582c' : gold} d="M0-11L3-4 11-3 5 2 7 10 0 6-7 10-5 2-11-3-3-4Z"/>
        <path fill={paper} opacity=".7" d="M-14-4Q-9-16 1-15Q-8-13-14-4"/>
    </g>;
}

function Backdrop({ children }: { children: ReactNode }) {
    const id = useId().replace(/:/g, '');
    return <svg viewBox="0 0 336 181" aria-hidden="true" focusable="false">
        <defs>
            <radialGradient id={id} cx=".49" cy=".65" r=".65">
                <stop stopColor="#826144"/><stop offset=".52" stopColor="#39434a"/><stop offset="1" stopColor="#102839"/>
            </radialGradient>
        </defs>
        <rect width="336" height="181" fill={`url(#${id})`} rx="21"/>
        <path d="M0 111Q56 102 112 128T240 110Q292 92 336 105V151H0" fill="#80969b" opacity=".24"/>
        <path d="M0 121Q46 111 121 136L336 117V151H0" fill="#d7dcca" opacity=".28"/>
        <Fir x={13} y={142} k={1.55}/><Fir x={43} y={143}/><Fir x={318} y={141} k={1.7}/><Fir x={290} y={143}/>
        <path fill="#704239" d="M0 139H336V161Q336 181 316 181H20Q0 181 0 161Z"/>
        <path fill="#a76949" d="M0 139H336V151H0ZM0 154H336V159H0Z"/>
        <path fill="#deb17a" d="M0 139H336V141H0ZM25 159L217 157 275 159ZM135 170L325 166 208 170Z"/>
        <ellipse cx="168" cy="154" rx="116" ry="13" fill="#4b2930" opacity=".62"/>
        <path fill="#b79663" d="M0 22Q84 62 168 5Q252 62 336 22V24Q252 65 168 7Q84 65 0 24Z"/>
        {[13,40,68,96,123,150,186,213,240,268,296,323].map((x,i) => {
            const y = [31,37,38,34,27,17,17,27,34,38,37,31][i];
            return <g key={x}><circle cx={x} cy={y} r="9" fill={gold} opacity=".15"/>
                <circle cx={x} cy={y} r="3" fill={i % 3 ? '#ffda87' : '#ea8874'}/></g>;
        })}
        <Spark x={28} y={60}/><Spark x={304} y={52} r={.75}/><Spark x={282} y={86} r={.48}/>
        {children}
    </svg>;
}

function Train({ at }: { at: string }) {
    return <g transform={at}>
        <path d="M0 0h-24v-19h7v10h10v-18H9V0" fill={red}/>
        <path d="M-24-19v-8h-3v-4h11v4h-2v8M-9-27h20v-4H-9" fill={spruce}/>
        <rect x="-3" y="-23" width="8" height="10" fill={gold}/><rect x="13" y="-16" width="24" height="16" fill={pine}/>
        <rect x="16" y="-25" width="17" height="12" fill={gilt}/><path d="M23-25h3v13h-3" fill={red}/>
        {[-18,1,18,31].map(x => <g key={x}><circle cx={x} r={5} fill={navy}/><circle cx={x} r={2.3} fill={gold}/></g>)}
        <path d="M-21-35c-7-5 10-5 5-12q11 6-2 10zM-11-46q13 3 18-3c2 7-14 9-18 3" fill={shade}/>
    </g>;
}

function Tag({ page, change, listed }: { page: number; change?: Rewrite; listed?: boolean }) {
    const open = page > 0;
    return <g transform={open ? 'rotate(-3 168 96)' : 'rotate(-7 168 96)'}>
        {open && <g className="six-foldout">
            <path fill={shade} d="M55 48L132 28V145L55 156ZM200 34L280 24V141L200 151Z"/>
            <path fill="#fae1b9" d="M58 44L132 28V141L58 153ZM200 30L278 22V138L200 147Z"/>
            <path d="M62 48L120 36V50L62 60ZM210 37L274 29V44L210 52Z" fill={red}/>
            {Array.from({length:5}, (_,i) => <path key={i} transform={`translate(0 ${i*9})`} d="M65 72l42-7v3l-42 7ZM226 64l43-6v3l-43 6Z" fill="#b98355"/>)}
            <Holly at="translate(86 131) scale(.85)"/>
        </g>}
        <path d="M111 51L136 21H199L225 51V154H111Z" fill={shade}/>
        <path d="M111 47L135 18H200L225 47V150H111Z" fill={paper}/>
        <path d="M118 49L139 25H196L218 49V142H118Z" fill={open ? '#e3cfaa' : pine}/>
        <path d="M122 50L140 28H194L214 50V137H122Z" fill={open ? paper : spruce}/>
        <circle cx="168" cy="37" r="7" fill={gilt}/><circle cx="168" cy="37" r="4" fill={navy}/>
        <path d="M165 39C140 16 163 2 179 9C193 17 181 34 170 38L170 35C200 4 143 1 168 36Z" fill="#db4b45"/>
        {open ? <><Train at="translate(158 110) scale(1.2)"/>
            <path fill={pine} d="M133 120h69v4h-69ZM148 128h39v3h-39Z"/>
            {page > 1 && <path fill={red} d="M218 48l48-5v30l-47 6zM217 70l14 14-12-1z"/>}
            {page > 2 && <Seal at="translate(244 115) rotate(12) scale(.83)"/>}
        </> : <><Fir x={168} y={120} k={1.25}/><Spark x={168} y={54}/>
            <path d="M133 83L203 75 206 101 136 109" fill={red}/>
            <path d="M144 91L195 85 195 89 144 95ZM151 98L188 94 188 97 151 101Z" fill={gold}/></>}
        {(listed || change === 'swap') && <g transform="translate(188 88) rotate(16)"><rect width="71" height="52" fill="#e8a652" rx="5"/>
            <path fill={pine} d="M21 8h6v11h10v6H27v11h-6V25H11v-6H21ZM49 8h6v28h-6V16l-5 4-4-5Z"/></g>}
        {change === 'early' && <g transform="translate(76 130) rotate(-42)"><path d="M0 0h110v12H0" fill={red}/>
            <path d="M0 0h110v4H0" fill="#ed8067"/><path d="M110 0l22 6-22 6" fill={shade}/><path d="M124 4l8 2-8 2" fill={navy}/></g>}
    </g>;
}

function Snowman({ at }: { at: string }) {
    return <g transform={at}>
        <circle cy="10" r="20" fill="#dfebe8"/><circle cy="-12" r="15" fill="#fff6e0"/>
        <path d="M-14-17q15-4 28 0v-6l-7-4q-15-7-21 4z" fill={pine}/>
        <circle cx="8" cy="-29" r="4.4" fill={gold}/><circle cx="-6" cy="-12" r="2" fill={navy}/>
        <path d="M-10-9l-17 5 18 1" fill="#e28d43"/><circle cy="9" r="2" fill={navy}/><circle cy="19" r="2" fill={navy}/>
    </g>;
}

function Film({ page, change, paused }: { page: number; change?: Rewrite; paused?: boolean }) {
    if (!page) return <g transform="rotate(-9 168 90)">
        <path fill={red} d="M42 42H294V80a12 12 0 0 0 0 24V141H42V104a12 12 0 0 0 0-24Z"/>
        <path fill={paper} d="M52 51H284V71a22 22 0 0 0 0 42V132H52V113a22 22 0 0 0 0-42Z"/>
        <rect x={62} y={59} width={149} height={63} rx={5} fill={pine}/>
        <Seal at="translate(103 90) scale(1.2)" award/>
        <path d="M141 70l37 20-37 20z" fill={paper}/>
        {Array.from({length:9}, (_,i) => <rect key={i} x="226" y={48+10*i} width="2" height="6" fill={wine}/>)}
        <Holly at="translate(252 96) scale(1)"/>
    </g>;
    return <g transform="rotate(-4 168 90)">
        <rect x="37" y="26" width="262" height="130" rx="6" fill="#192434"/>
        {Array.from({length:18}, (_,i) => <path key={i} transform={`translate(${45+14*i} 31)`} d="M0 0h8v7H0ZM0 113h8v7H0Z" fill={paper}/>)}
        <rect x="59" y="43" width="218" height="96" fill="#42667c"/>
        <circle cx="213" cy="71" r="21" fill="#ffdfa0"/>
        <path d="M59 109L96 69 116 92 151 66 184 91 230 84 277 110V138H59" fill="#324c60"/>
        <path d="M59 116Q120 124 168 110T277 121V138H59" fill="#e8e5ce"/>
        <Fir x={79} y={121} k={.9}/><Fir x={246} y={121}/>
        {change === 'swap' ? <g transform="translate(166 85)"><path d="M-29-20L27-24 30 11-26 14Z" fill={red}/>
            <path d="M-28 9l61 34-4 4-61-32M32 9l-61 36-4-5 60-35" fill={shade}/><Spark x={0} y={-6}/></g> :
            <>{page !== 2 && <Snowman at={page === 1 ? 'translate(122 93)' : 'translate(164 91)'}/>}
                <path transform={page === 1 ? 'translate(40 5)' : undefined} d="M146 91Q190 90 186 83T232 89l-5 7Q190 83 195 93T146 100" fill={red}/>
                {page === 3 && <path d="M156 98q12 8 2 25l11 3q9-18-3-30" fill={red}/>}</>}
        {(paused || change === 'early') && <g transform="translate(233 65)">
            <circle r="16" fill={paper}/><path d={paused ? 'M-7-7h5V7H-7ZM2-7h5V7H2Z' : 'M-9-3h5l8-6V9l-8-6h-5ZM7-7q8 7 0 14Q10 0 7-7'} fill={navy}/></g>}
    </g>;
}

function Mail({ page, change, detail }: { page: number; change?: Rewrite; detail?: Visit['detail'] }) {
    if (detail === 'decline') return <path fill={red} d="M68 73C98 174 199 38 295 88L263 96 273 119C180 68 115 203 47 100L72 107Z"/>;
    if (change === 'swap' || detail === 'host') return <g transform="translate(168 97)">
        <path fill={gilt} fillRule="evenodd" d="M-59-56H59C82 18-82 18-59-56M-50-45H50C59 0-59 0-50-45"/>
        <path d="M-43-66H43Q41 3 8 8L9 27 37 38H-37L-9 27-8 8Q-41 3-43-66" fill={gold}/>
        <path fill="#fff1bb" d="M-33-61q4 44 19 54Q-24-30-21-61Z"/>
        <rect x="-47" y="36" width="94" height="21" fill={wine} rx="6"/><Seal at="translate(1 -30)"/>
    </g>;
    return <>
        {[2,1,0].sort((a,b) => Number(a === page-1)-Number(b === page-1)).map(i => {
            const shown = page === i + 1;
            const x = 98 + 70*i;
            return <g key={i} transform={`translate(${x} ${shown ? 100 : 105}) rotate(${(i-1)*12})`} opacity={page > i + 1 ? .72 : 1}>
                {shown && <path d="M-66-39L-5-82Q0-87 5-82L66-39 0 16" fill={shade}/>}
                <rect x="-66" y="-39" width="132" height="81" rx="4" fill="#e1b079"/>
                {shown && <g className="six-pop"><rect x="-58" y="-68" width="116" height="80" fill="#fff6df"/>
                    <path d="M-46-51H46v4H-46ZM-41-41H42v3H-41ZM-44-30H40v3H-44Z" fill="#be8750"/></g>}
                <path fill="#f3d8a9" d="M-66-39L0 3 66-39V42H-66"/>
                <path fill={paper} d="M-66 42L-8-5Q0-11 8-5L66 42Z"/>
                {!shown && <path fill="#f7e1ba" d="M-66-39L-5 9Q0 14 5 9L66-39Z"/>}
                <Seal at="translate(0 6) scale(.74)" award={i===2}/>
            </g>;
        })}
        {page === 3 && <g transform="translate(137 104) rotate(-8)">
            <path d="M-17 1L-43 56-19 48-5 65 1 3 13 60 28 40 48 49 22-11" fill={change === 'early' ? pine : red}/>
            <Seal at="scale(1.55)" award/>
        </g>}
    </>;
}

function Puppet({ page, swap, side }: { page: number; swap: boolean; side: number }) {
    return <>
        <path fill="#223244" d="M50 25H286V148H50Z"/>
        {page > 0 && <><circle cx="159" cy="65" r="26" fill={gold}/><circle cx="168" cy="56" r="23" fill="#223244"/>
            <path d="M54 131L121 89 162 121 242 88 282 134V146H54Z" fill={blue}/>
            {[false,true].map((other,i) => {
                const x = (other !== swap ? 211 : 120) + (side ? other ? -17 : 17 : 0);
                return <g key={i} transform={`translate(${x} ${other ? 93 : 88}) rotate(${other ? 8 : -9})`}>
                    <g className={other ? 'six-puppet-b' : 'six-puppet-a'}>
                        <path d="M-14-16L-23-60H-22L-13-16M15-14L19-60H20L16-14" fill="#e4c194"/>
                        <path d="M-8 2L-29 36Q0 46 29 36L8 2" fill={other ? pine : red}/>
                        <path d="M-14 14L-36 8-40 14-15 24M13 13L34 2 38 7 15 23" fill={paper}/>
                        <path d="M-11 39V55H-22v3h16V39M7 39v18h15v-4h-9V39" fill={gold}/>
                        <circle cy="-7" r="20" fill={paper}/>
                        <path d="M-21-11Q-17-35 1-36L23-12" fill={other ? red : pine}/>
                        <circle cx="1" cy="-36" r="4" fill={gold}/>
                        <circle cx="-8" cy="-5" r="2.5" fill={navy}/><circle cx="8" cy="-5" r="2.5" fill={navy}/>
                        <path fill={gilt} d="M-4 0H4L0 5"/>
                    </g>
                </g>;
            })}</>}
        {[-1,1].map(k => <g key={k} transform={`translate(168 0) scale(${k} 1)`}>
            <path d={page ? 'M127 23H21Q40 87 102 98L66 149Q99 156 127 147Z' : 'M127 24H-1V148Q35 141 89 152L127 147Z'} fill={wine}/>
            <path d={page ? 'M119 22H32Q66 86 110 97L77 149Q103 145 119 150Z' : 'M116 21H7V142L35 139 33 50 52 142 73 147 69 43 97 145 113 142Z'} fill={red}/>
            {page > 0 && <path d="M97 91l25-5 3 8-28 5" fill={gold}/>}
            <rect y="13" width="135" height="12" rx="3" fill={gilt}/>
            <path d="M0 23H122Q63 83 0 23" fill={red}/>
            <path d="M0 23H122Q57 90 0 23Q57 76 122 23Z" fill={gold}/>
        </g>)}
        <rect x="38" y="146" width="260" height="12" rx="5" fill={gilt}/><Seal at="translate(168 26) scale(.78)" award/>
        {!page && <Holly at="translate(168 93) scale(1.6)"/>}
    </>;
}

function Lamp({ change }: { change?: Rewrite }) {
    return <g transform="translate(166 85)">
        <circle r="78" fill="#ffdb88" opacity=".19"/><circle r="59" fill="#ffdb88" opacity=".18"/>
        <path d="M-5 0H5V40L37 51H-37L-5 40" fill={gilt}/>
        <circle cy="3" r="15" fill="#fff9dc"/>
        <path d="M-34-54H34L54 2Q0 13-54 2Z" fill={change === 'swap' ? blue : paper}/>
        <path d="M-34-54H-17L-22 5Q-43 5-54 2Z" fill={shade} opacity=".6"/>
        <path d="M28 6h2v26h-2" fill={gold}/><circle cx="29" cy="32" r="4" fill={wine}/>
        <rect x="-38" y="51" width="76" height="11" rx="4" fill={pine}/>
        <circle cx="-23" cy="62" r="6" fill={navy}/><circle cx="23" cy="62" r="6" fill={navy}/>
        {change === 'early' && <><Spark x={-64} y={16}/><Spark x={59} y={21}/></>}
    </g>;
}

export function Portrait({ look }: { look: Look }) {
    const [animal, face, hat, prop] = look;
    const fur = ['#fff0d4', '#e8a458', '#b9d1cc'][animal];
    return <svg viewBox="0 0 134 158" role="img" aria-label={look.map((v,i) => pieces[i][v]).join('，')}>
        <rect width="134" height="158" rx="12" fill={shade}/>
        <rect width="134" height="154" rx="12" fill={paper}/>
        <path d="M10 139V70A57 57 0 1 1 124 70V139Z" fill={animal === 2 ? '#994b48' : '#28525b'}/>
        <Spark x={21} y={69} r={.7}/><Spark x={109} y={50} r={.55}/>
        <g transform="translate(63 83)">
            <path fill={animal === 1 ? red : pine} d="M-36 56Q-27 13 0 16Q32 17 37 56"/>
            <path fill={fur} d={animal === 0 ? 'M-26-14Q-53-72-34-72Q-21-76-11-21M10-20Q39-76 48-62Q57-52 24-10'
                : animal === 1 ? 'M-34-4L-35-43-4-22 34-43 32-2Z' : 'M-35-3L-39-32Q-24-22 0-23Q24-22 39-32L35-3Z'}/>
            {animal !== 2 && <path d={animal ? 'M-27-16L-32-36-15-21M14-19L30-35 26-11' : 'M-22-19Q-48-69-34-66L-16-19M19-21Q40-68 43-57L24-19'} fill="#e58378"/>}
            <ellipse rx="38" ry="30" fill={fur}/>
            {animal===2 && <><circle cx="-15" r="19" fill={paper}/><circle cx="15" r="19" fill={paper}/></>}
            {animal===1 && <path d="M-11-26l8 11-2-12M9-28L3-14 2-27M-36 1L-22 5-36 6M36 0L24 4 35 7" fill="#a45c36"/>}
            {[-1,1].map(k => <g key={k} transform={`translate(${15*k} 0)`}>
                {!face || (face===2 && k===1) ? <path fill={navy} d="M-7 1Q0-12 7 1Q1-2-7 1"/> :
                    <><ellipse rx="4.2" ry="5.8" fill={navy}/><circle cy="-2" cx="1" r="1.4" fill={paper}/></>}
                <ellipse cx={k*7} cy="9" rx="5" ry="2.5" fill="#eb8d75"/>
            </g>)}
            <path d="M-4 6Q0 3 4 6L0 11Z" fill={animal===2 ? gilt : wine}/>
            <path d="M-23 24Q0 31 26 22L31 31Q0 44-28 33Z" fill={gold}/>
            {hat===0 ? <><path d="M-30-20Q-31-53-2-57Q29-57 31-20" fill={red}/><circle cy="-58" r="9" fill={paper}/>
                <rect x="-33" y="-28" width="66" height="10" rx="5" fill={paper}/></> :
                hat===1 ? <><path d="M-20-23L-27-49-10-39 0-58 9-39 27-50 20-23" fill={gold}/>
                    <path d="M-20-23L-20-30H20V-23" fill={gilt}/><circle cy="-35" r="4" fill={wine}/></> :
                    <g transform="rotate(12)"><ellipse cy="-32" rx="35" ry="12" fill={red}/><rect x="-27" y="-31" width="54" height="9" rx="4" fill={wine}/><circle cx="1" cy="-46" r="4" fill={red}/></g>}
            <g transform="translate(35 36) rotate(14)">
                {prop===0 ? <><path d="M-5-20H5V-9L10 0V20H-10V0L-5-9Z" fill={blue}/><rect x="-9" y="2" width="18" height="10" fill={paper}/><circle cx="4" cy="-26" r="3" fill={paper}/><rect x="-5" y="-34" width="4" height="4" fill={gold}/></> :
                    prop===1 ? <><rect x="-2" width="4" height="21" fill={gilt}/><Holly at="translate(0 0) scale(1.1)"/></> :
                    <path fill={gold} d="M-20 1H3L18-12V18L3 7H-20Z"/>}
            </g>
        </g>
    </svg>;
}

export function Paper({ place, page, change, detail, paused, side = 0, lamp }: {
    place: Place; page: number; change?: Rewrite; detail?: Visit['detail']; paused?: boolean; side?: number; lamp?: boolean;
}) {
    return <Backdrop>{lamp ? <Lamp change={change}/> : place === 'shop' ? <Tag page={page} change={change} listed={detail === 'list'}/> :
        place === 'cinema' ? <Film page={page} change={change} paused={paused}/> :
        place === 'awards' ? <Mail page={page} change={change} detail={detail}/> :
        place === 'portrait' ? <g transform="translate(98 18)"><rect x="-3" y="2" width="143" height="143" rx="8" fill={shade}/>
            <rect x="2" width="134" height="140" rx="8" fill={pine}/><path d="M65 0h8v140h-8M2 66h134v8H2Z" fill={red}/><Seal at="translate(69 70) scale(1.4)" award/></g> :
        <Puppet page={page} swap={change==='swap'} side={side}/>}</Backdrop>;
}

// The printer's blocks, unlike the body type, keep their proportions when a
// line wraps. Each occupies its own strip of paper, never the reading area.
function PrinterBlock({ place }: { place: Place }) {
    return <svg viewBox="0 0 74 44" aria-hidden="true" focusable="false">
        {place === 'shop' && <>
            <Train at="translate(30 36) scale(.74)"/>
            <path fill={pine} d="M4 42h66v1H4zM3 38h5v1H3zM63 38h5v1h-5z"/>
        </>}
        {place === 'cinema' && <g fill={navy}>
            {[26,48].map(x => <g key={x} transform={`translate(${x} 13)`}>
                <circle r="11"/><circle r="9" fill="#b0cebf"/>
                {[0,72,144,216,288].map(deg => <circle key={deg} transform={`rotate(${deg})`} cy="-5" r="2.6"/>)}
            </g>)}
            <rect x="16" y="24" width="40" height="15" rx="3"/>
            <path d="M55 29l13-6v17l-13-6M29 38h14l5 5H24Z"/>
            <path d="M4 24h9v2H4ZM9 28h4v2H9ZM2 32h11v2H2Z" fill={red}/>
            <circle cx="24" cy="31" r="3" fill={gold}/>
        </g>}
        {place === 'portrait' && <g transform="translate(37 22)">
            <ellipse rx="18" ry="21" fill="#af7540"/><ellipse rx="16" ry="19" fill="#f3d999"/>
            <ellipse rx="14" ry="17" fill={spruce}/>
            <path d="M-9 10q1-5 5-6Q-12-3-5-8q-1-7 5-7q5 0 4 6q7 3 3 8L10 1 7 2q1 4-5 4l1 2 6 3q-12 7-18-1" fill="#ffebbd"/>
            {[-1,1].map(k=><g key={k} transform={`scale(${k} 1)`} fill="#986231">
                <path d="M17 6Q34 1 28-6Q32 1 17 4M18 3Q17-5 23-7Q23-1 18 3M22 7Q29 3 32 10Q25 12 22 7"/>
                <circle cx="32" cy="-7" r="2"/>
            </g>)}
        </g>}
        {place === 'awards' && <g transform="translate(37 22)">
            {[-1,1].map(k => <g key={k} transform={`scale(${k} 1)`} fill={pine}>
                <path d="M1 17Q29 11 26-12Q31 9 1 19Z"/>
                {[0,22,44,66,88].map(deg => <path key={deg} transform={`rotate(${deg} 3 -7)`} d="M25-11Q20-16 23-20Q28-17 25-11M25-10Q32-11 33-16Q26-16 25-10"/> )}
            </g>)}
            <path d="M-10 6L-16 20-9 17-5 22 1 8 6 22 11 17 16 20 9 5" fill={red}/>
            <Seal at="translate(0 -3) scale(.68)" award/>
        </g>}
        {place === 'theatre' && <g transform="translate(37 22)">
            {[-1,1].map(k => <g key={k} transform={`translate(${k * 13} 0) rotate(${k * 19})`}>
                <path fill={k===1 ? wine : pine} d="M-14-15Q0-9 14-15Q14 15 0 18Q-14 15-14-15"/>
                <path fill="#f8db92" d="M-10-4Q-7-9-2-3Q-6 0-10-4M2-3Q8-9 10-4Q6 0 2-3"/>
                <path fill={paper} d={k===1 ? 'M-6 7Q0-2 6 7Q0 4-6 7' : 'M-7 3Q0 7 7 3Q0 15-7 3'}/>
            </g>)}
        </g>}
    </svg>;
}

function Colophon({ place, page }: { place: Place; page: number }) {
    if (place === 'cinema') return <div className="six-coupon" aria-hidden="true">
        <svg viewBox="0 0 105 20" focusable="false">
            {[0,3,5,9,16,19,25,29,34,36,43,50,52,56,58,64,70,74,79,82,89,95,98,103].map((x,i) =>
                <rect x={x} key={x} width={[2,1,2,4,1,3][i % 6]} height={i%3 ? 16 : 20} fill={navy}/>)}
        </svg>
        <span>{[1,2,3].map(i => <i key={i} data-punched={i <= page}/>)}</span>
    </div>;
    if (place === 'awards') return <svg className="six-postmark" viewBox="0 0 142 48" aria-hidden="true" focusable="false">
        <g transform="translate(18 31) rotate(-5)" fill={pine} opacity=".53">
            {[0,5,10].map(y => <path key={y} transform={`translate(0 ${-y})`} d="M0 0q10-6 20 0t20 0t20 0t20 0v1q-10 6-20 0t-20 0t-20 0t-20 0Z"/>)}
        </g>
        <path fill={wine} d="M82 18L74 44l11-6 5 10 8-20 13 18 5-10 12 2-17-25Z"/>
        <Seal at="translate(97 21) rotate(-10) scale(.98)"/>
        <Holly at="translate(127 30) scale(.6)"/>
    </svg>;
    if (place === 'shop') return <div className="six-prefold" aria-hidden="true">
        {[1,2,3].map(i=><i key={i} data-printed={i===page}/>)}
    </div>;
    return <svg className="six-flourish" viewBox="0 0 228 24" aria-hidden="true" focusable="false">
        {[-1,1].map(k=><g key={k} transform={`translate(114 12) scale(${k} 1)`} fill={place === 'portrait' ? '#a9753e' : wine}>
            <path d="M14 1Q44-11 61-4T99 1Q77 7 58-3T14 1M16 2Q39-4 54 2Q62 6 82 5Q63 9 47 3T16 2"/>
            <path d="M11 2Q23 2 29 7Q16 8 11 2M41-2Q53-4 63-10Q59-1 41-2"/>
            <circle cx="104" r="2"/>
        </g>)}
        <Holly at="translate(114 16) scale(.61)"/>
    </svg>;
}

export function PrintedLeaf({ place, current, page, pages, title, children }: {
    place: Place; current: string; page: number; pages: number; title?: string; children: ReactNode;
}) {
    return <div className="six-press" data-stock={place}>
        <article className="six-leaf">
            <div className="six-imprint">
                <PrinterBlock place={place}/>
                <small>{current}</small>
                {pages > 1 && <span>{page} / {pages}</span>}
            </div>
            {title && <h3>{title}</h3>}
            {children}
            <Colophon place={place} page={page}/>
        </article>
    </div>;
}
