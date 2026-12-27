import React, {useId} from 'react';
import type {SceneCue} from './dreamLayout';
import './dream-scenes.css';

// 只画光、影和散落的字。所有场景共用四种墨色，配色和梦型各自轮换。
const dark = 'var(--ds-dark)', light = 'var(--ds-light)', spark = 'var(--ds-spark)', tone = 'var(--ds-tone)';
const range = (n:number) => Array.from({length:n},(_,i)=>i);
const url = (id:string) => 'url(#'+id+')';
type Art = {id:string; memory:string; seed:number};

function Exposure({id}: {id:string}) {
    return <defs>
        <radialGradient id={id+'warm'}>
            <stop stopColor="#ffffff"/><stop offset=".1" stopColor="#fffef5"/>
            <stop offset=".22" stopColor="var(--ds-hot,#ffe8b4)" stopOpacity=".85"/>
            <stop offset=".45" stopColor="var(--ds-halo,#ffba71)" stopOpacity=".31"/>
            <stop offset="1" stopColor="var(--ds-halo,#f08b57)" stopOpacity="0"/>
        </radialGradient>
        <linearGradient id={id+'shaft'} x2="0" y2="1">
            <stop stopColor={light} stopOpacity="0"/>
            <stop offset=".5" stopColor={light} stopOpacity=".66"/>
            <stop offset=".82" stopColor="#fffbed"/>
            <stop offset="1" stopColor="#fff8cf"/>
        </linearGradient>
        <radialGradient id={id+'halo'}>
            <stop stopColor={light} stopOpacity=".92"/>
            <stop offset=".26" stopColor={light} stopOpacity=".35"/>
            <stop offset="1" stopColor={light} stopOpacity="0"/>
        </radialGradient>
        <linearGradient id={id+'fog'} x2="0" y2="1">
            <stop stopColor={light} stopOpacity=".74"/>
            <stop offset=".4" stopColor={tone} stopOpacity=".44"/>
            <stop offset="1" stopColor={tone} stopOpacity="0"/>
        </linearGradient>
        <linearGradient id={id+'depth'} x2=".18" y2="1">
            <stop stopColor={tone}/><stop offset=".61" stopColor={dark}/><stop offset="1" stopColor={tone}/>
        </linearGradient>
        <g id={id+'flare'}>
            <circle r="28" fill={url(id+'halo')}/>
            <path d="M-16 0Q0-1 0-9Q0-1 16 0Q0 1 0 9Q0 1-16 0" fill={light}/>
        </g>
    </defs>;
}

function Lamp({id,x,y,s=1}: {id:string;x:number;y:number;s?:number}) {
    return <use href={'#'+id+'flare'} transform={`translate(${x} ${y}) scale(${s})`}/>;
}

function Wind({seed, rising=false}: Pick<Art,'seed'> & {rising?:boolean}) {
    return <g className={rising?'ds-up':'ds-wind'}>
        {range(32).map(i=><path key={i}
            transform={`translate(${(seed+i*97)%442-18} ${(seed+i*i*13+i*57)%794}) rotate(${(seed+i*47)%180}) scale(${.28+i%5*.19})`}
            d="M-2 1L-1-6 2-4 1 5Z" opacity={.4+i%4*.15} fill={i%4 ? spark : light}/>)}
    </g>;
}

// 回环。车窗里的上一句和车体一同驶出，再从另一头回来。
function Carriage({id,seed,memory}: Art) {
    return <>
        <ellipse cx="130" cy="208" rx="309" ry="190" fill={url(id+'halo')}/>
        <g transform={`rotate(${seed%2 ? -7 : 5} 200 380)`}>
            <path d="M-120 166H520V588H-120Z" fill={url(id+'depth')} opacity=".66"/>
            <g className="ds-windows">
                <g id={id+'coach'}>
                    <path d="M0 189H372V560H0Z" fill={dark} opacity=".74"/>
                    <path d="M0 187H372M0 215H372M0 524H372" stroke={tone} strokeWidth="3"/>
                    <path d="M0 505H372" stroke={spark} strokeWidth="11"/>
                    {[0,1].map(n=><g key={n} transform={`translate(${19+n*171} 242)`}>
                        <rect width="146" height="224" rx="41" stroke={tone} strokeWidth="7" fill={url(id+'fog')}/>
                        <path d="M6 67H141M43 4H105Q142 4 142 45V191" stroke={light} opacity=".76" strokeWidth="2" fill="none"/>
                        <path d="M8 183L109 76H138L8 211ZM32 213L138 101V110Z" fill={tone} opacity=".2"/>
                        <ellipse cx={n?96:34} cy="34" rx="94" ry="67" fill={url(id+'halo')} opacity=".56"/>
                        <text x="72" y="43" fontSize="12" letterSpacing="3" textAnchor="middle" fill={light}>{n===0 ? memory : null}</text>
                    </g>)}
                    <path d="M357 184H372V561H357Z" fill={dark}/>
                    <path d="M0 547H371" stroke={light} opacity=".48"/>
                </g>
                {[-2,-1,1,2].map(i=><use key={i} href={'#'+id+'coach'} x={i*372}/>)}
            </g>
            <path d="M-102 560H522V602H-102Z" fill={dark}/>
            {range(3).map(i=><path key={i} d={`M-100 ${574+i*17}H510`} stroke={tone} opacity=".48"/>)}
        </g>
        <path d="M0 0H400V378L157 157L8 326Z" fill={url(id+'fog')} opacity=".46"/>
        <Wind seed={seed}/>
    </>;
}

function Orbit({id,seed,memory}:Art) {
    return <g transform="rotate(-24 200 400)">
        <g fill="none" stroke={tone}>
            {[0,1,2].map(i=><ellipse key={i} rx={253+i*19} ry={156+i*15} cx="200" cy="400" strokeWidth={i===0?2:.65}/>)}
            <ellipse className="ds-trace" rx="260" ry="162" cx="200" cy="400" pathLength="500" stroke={light} strokeWidth="6" strokeDasharray="2 3 2 3 2 4 2 3 2 3 2 3 2 3 2 467"/>
        </g>
        <path d="M21 289L13 272M357 521L361 531" stroke={light}/>
        <Lamp id={id} x={51} y={274}/>
        <path id={id+'track'} fill="none" d="M-42 399A242 145 0 0 1 442 399"/>
        <text fill={light} fontSize="14" letterSpacing="8" textAnchor="middle"><textPath href={'#'+id+'track'} startOffset="50%">{memory}</textPath></text>
        <g transform="rotate(24 200 400)"><Wind seed={seed}/></g>
    </g>;
}

// 镜像。岸边只剩一盏悬灯。水里的亮面顺着风，和上面的灯不对称。
function Pools({id,memory}:Art) {
    return <>
        <ellipse cx="96" cy="320" rx="297" ry="226" fill={url(id+'halo')} opacity=".37"/>
        <path d="M0 443Q47 407 113 454T215 467Q273 467 306 439T409 408V502H0Z" fill={tone} opacity=".4"/>
        <path d="M0 417Q52 433 82 462L114 456L139 464L187 487L240 494L315 481Q367 442 418 452V503H0Z"
            fill={dark} opacity=".89"/>
        <path d="M-10 499H410V732H-10Z" fill={url(id+'depth')} opacity=".67"/>
        <path d="M238 496L415 482L315 497Z" fill={light}/>
        <ellipse cx="106" cy="586" rx="77" ry="150" fill={url(id+'halo')} opacity=".6"/>
        <g className="ds-shimmer">
            <path d="M-16 795Q97 781 141 710Q72 748-16 721Z" fill={dark} opacity=".37"/>
            <text x="211" y="505" transform="translate(0 1025) scale(1 -1)" fontSize="16" fill={light} letterSpacing="8">{memory}</text>
        </g>
        <g fill={dark}>
            <path d="M-40 249Q44 132 114 153L149 165L141 176Q84 149 35 202L-30 285Z"/>
            <path d="M-32 310Q40 186 69 191Q94 188 89 211Q79 234 65 207C67 222 88 213 81 202Q56 185-27 340Z"/>
            <path d="M-44 120Q43 186 126 77Q71 174-44 139Z"/>
            <path d="M98 163H111L108 175H101L101 228H108V175H104V230H97Z"/>
            <path d="M103 215Q100 241 66 249L71 257H135L142 249Q107 236 103 215ZM80 312H127L108 328L104 343L99 327Z"/>
        </g>
        <path d="M73 256L82 310H125L134 256Z" fill="#ec984e"/>
    </>;
}

function Shards({id,memory,seed}:Art) {
    return <g transform={`rotate(${seed%19-9} 200 400)`}>
        <path d="M-9 234L270 94L174 489L38 617Z" fill={url(id+'depth')} opacity=".76"/>
        <path d="M396 252L416 619L92 690L182 486Z" fill={url(id+'fog')}/>
        <g className="ds-glass">
            <path d="M270 94L181 476L345 271Z" fill={light} opacity=".29"/>
            <path d="M30 642L165 520L67 777Z" fill={tone} opacity=".47"/>
            <text transform="translate(225 280) scale(-1 1) rotate(27)" fontSize="33" fill={light} opacity=".65">{memory}</text>
        </g>
    </g>;
}

// 倒带。画面露出最后一格，只有片孔在逆行。
function Film({id,memory}:Art) {
    return <g transform="rotate(-12 200 400)">
        <path d="M-75 82H444V706H-75Z" fill={url(id+'depth')}/>
        <path d="M4 136Q19 141 94 139H360V598L304 606L290 589L279 600L252 589L226 607L168 596L122 604L0 576Z" fill={url(id+'fog')}/>
        <ellipse cx="293" cy="246" rx="211" ry="164" fill={url(id+'halo')}/>
        <path d="M-12 470L55 442L89 458L119 445L220 496L362 425V595L10 577Z" fill={dark} opacity=".74"/>
        <path d="M-5 568L132 510L258 502L359 475L364 622H0Z" fill={dark}/>
        <path d="M-20 567Q120 502 214 525L304 510" stroke={spark} strokeWidth="3" fill="none"/>
        <g className="ds-film" fill={tone}>
            <path d={range(24).map(i=>`M-29 ${i*37-39}h18v19h-18ZM375 ${i*37-39}h19v19H375Z`).join('')}/>
        </g>
        <text x="330" y="563" textAnchor="end" fill={light} fontSize="14" letterSpacing="5">{memory}</text>
        <path d="M27 82L25 744M303 140L307 602M66 560L68 624" stroke={light} opacity=".5" strokeWidth=".85"/>
    </g>;
}

function Rain({id,seed,memory}: Art) {
    return <>
        <path d="M-4 621Q200 576 404 607V800H0Z" fill={url(id+'fog')}/>
        <g className="ds-up">
            {range(61).map(i=><g key={i} transform={`translate(${(i*73+seed)%428-10} ${(i*131+seed)%739+38}) rotate(12)`}>
                <path d={`M0 0L1 ${22+13*(i%8)}L${1.1+i%3*.37} 0Z`} fill={i%6?light:spark} opacity={.24+i%4*.16}/>
                {i%9===0 && <Lamp id={id} x={1} y={1} s={.45}/>}
            </g>)}
            {Array.from(memory).map((t,i)=><text key={i} x={26+i*42} y={646-i*37%108} fontSize="17" fill={light}>{t}</text>)}
        </g>
        {[0,1,2,3].map(i=><ellipse className="ds-ripple" key={i} cx={i*97+52} cy={637+i%2*49} rx="49" ry="7" fill="none" stroke={light} style={{animationDelay:-i+'s'}}/>)}
    </>;
}

// 梦中梦。站厅的玻璃穹顶只留一个切面，月光从侧面落到石阶上。
function Hall({id,seed,memory}: Art) {
    return <>
        <ellipse cx="300" cy="182" rx="321" ry="314" fill={url(id+'halo')}/>
        <path d="M-30 0H460V62C185 72 43 169 36 356V613H-38Z" fill={dark}/>
        <path d="M30 611V315Q41 106 411 45M49 607V332Q64 118 412 60M37 343Q98 210 404 198"
            stroke={tone} strokeWidth="6" fill="none"/>
        <path d="M102 132Q231 173 274 227M236 83L329 215M44 233L136 239" stroke={dark} strokeWidth="11"/>
        <path d="M43 292Q65 181 289 216Q61 235 43 292M-50 634L441 562V791H-53Z" fill={dark}/>
        <path d="M0 643L433 578M0 669L451 598M0 712L461 634" stroke={tone} strokeWidth="3"/>
        <g className="ds-hall">
            <path d="M396 95L1 679L155 637L361 188ZM313 187L13 610L307 170Z" fill={url(id+'shaft')} opacity=".67"/>
            <ellipse cx="129" cy="634" rx="183" ry="26" fill={url(id+'halo')}/>
        </g>
        <text x="90" y="619" transform="rotate(-8 90 619)" fontSize="16" fill={light} letterSpacing="7">{memory}</text>
        <Wind seed={seed}/>
    </>;
}

// 只看见空站台尽头的缝隙，实体藏在雾的另一边。
function Passage({id,seed,memory}:Art) {
    const x = 160 + seed%83;
    return <>
        <ellipse cx={x} cy="472" rx="264" ry="282" fill={url(id+'halo')} opacity=".48"/>
        <g>
            <path d={`M${x-10} 116H${x+3}L${x+20} 494H${x-11}Z`} fill={url(id+'shaft')}/>
            <path d={`M${x-11} 492h31L332 785H14Z`} fill={url(id+'fog')}/>
            <ellipse cx={x} cy="486" rx="114" ry="59" fill={url(id+'halo')}/>
            <ellipse cx={x} cy="492" rx="370" ry="12" fill={url(id+'halo')}/>
            <ellipse cx={x} cy="383" rx="60" ry="193" fill={url(id+'halo')}/>
            <path d={range(51).map(i=>{
                const w=6+(i*13)%29+i*.82;
                return `M${x-w/2+Math.sin(i*1.6)*i} ${497+i*i*.103}h${w}v${.84+i%4*.39}h-${w}Z`;
            }).join('')} fill={light} opacity=".65"/>
            <text x={x} y="536" textAnchor="middle" fontSize="14" letterSpacing="6" fill={light}>{memory}</text>
        </g>
    </>;
}

// 串频。旧站的架空线和偏移的两段波形，偶尔串进前一句。
function Relay({id,seed,memory}:Art) {
    return <>
        <ellipse cx="95" cy="287" rx="288" ry="229" fill={url(id+'halo')}/>
        <g className="ds-poles" fill={dark}>
            <path d="M56 701L77 152L85 152L78 698ZM3 168H150V177H3ZM15 215H117V222H15Z"/>
            <path d="M16 171V145M52 172V160M112 170V145M136 170V149M106 215V192" stroke={dark} strokeWidth="6"/>
            <path d="M20 173L78 212L132 176" stroke={dark} strokeWidth="5" fill="none"/>
            <g stroke={dark} strokeWidth="1.8" fill="none">
                <path id={id+'wire'} d="M-34 110L106 194Q293 316 460 310"/>
                <path d="M-12 139L18 148Q249 303 415 266M-12 145L135 149Q318 216 448 138M80 165L210 677M34 215Q130 417 454 582"/>
            </g>
            <text fill={light} fontSize="15" letterSpacing="6"><textPath href={'#'+id+'wire'} startOffset="39%">{memory}</textPath></text>
            <path d="M-31 644Q201 546 439 467V800H-29Z" opacity=".89"/>
            <path d="M-31 644Q201 546 439 467" stroke={light} fill="none" opacity=".5"/>
        </g>
        <Wind seed={seed}/>
    </>;
}

function Signal({id,seed,memory}:Art) {
    return <g transform={`rotate(${seed%24-12} 200 400)`}>
        {[-1,1].map(k=><g key={k} transform={`translate(200 ${400+k*134}) scale(${k} 1)`}>
            <g className="ds-wave">
                {range(3).map(j=><path key={j} fill="none" stroke={j===1 ? spark:light} strokeWidth={j===1?1.4:.8}
                    d={range(131).map(i=>{
                        const a=(seed%46+i)*.2;
                        return `${i?'L':'M'}${i*4-260} ${Math.sin(a*2+j*.4)*Math.cos(a*.47)*Math.sin(a*.13)*64}`;
                    }).join('')}/>)}
                <path d={range(85).map(i=>`M${i*6-246} 0v${-6-(i%5===0?15:0)}`).join('')} stroke={tone} opacity=".66"/>
            </g>
            <text x="0" y="57" textAnchor="middle" fill={light} letterSpacing="10">{memory}</text>
            <g className="ds-pointer">
                <path d="M-74-92V82" stroke={spark} strokeWidth="2"/>
                <Lamp id={id} x={-74} y={0} s={1.8}/>
            </g>
        </g>)}
    </g>;
}

// 消隐。一张失去字迹的旧票折成了船。纸边沿着红线慢慢飞散。
function PaperBoat({id,memory}:Art) {
    return <>
        <defs>
            <linearGradient id={id+'fold'} x2=".83" y2="1">
                <stop stopColor="#fffee1"/><stop offset=".58" stopColor="#ffe6ad"/><stop offset="1" stopColor={tone}/>
            </linearGradient>
        </defs>
        <ellipse cx="278" cy="539" rx="177" ry="170" fill={url(id+'halo')} opacity=".5"/>
        <path d="M-160 516Q72 563 250 551T600 540V980H-160Z" fill={url(id+'depth')} opacity=".89"/>
        <path d="M115 565Q218 552 343 568L367 580Z" fill={tone} opacity=".4"/>
        <g>
            <path fill={dark} d="M179 497L323 505L221 549Z"/>
            <path fill={url(id+'fold')} d="M231 528L280 456L296 539Z"/>
            <path fill={tone} d="M280 456L284 521L245 525Z"/>
            <path fill={url(id+'fold')} d="M163 486L281 537L378 481L320 555L213 547Z"/>
            <path fill={tone} d="M163 486L282 537L212 548Z"/>
            <path fill={light} d="M280 535L378 481L320 555Z"/>
            <text x="256" y="536" textAnchor="end" transform="rotate(20 256 536)" fontSize="8" fill={dark}>{memory}</text>
        </g>
        <g className="ds-shimmer" opacity=".52">
            <path d="M195 568L318 575L359 628L283 584L252 643L255 583L165 615Z" fill={url(id+'fog')}/>
        </g>
    </>;
}

function Erase({id,memory,seed}:Art) {
    return <>
        <clipPath id={id+'cuts'}>
            <path d={range(63).map(i=>`M0 ${121+i*9}h${400-i*9%246}v${8-i%5}H0Z`).join('')}/>
        </clipPath>
        <g clipPath={url(id+'cuts')} opacity=".62">
            <g className="ds-lost">
                <text x="23" y="315" fill={light} fontSize="143">{Array.from(memory).slice(0,3).join('')}</text>
                <text x="41" y="603" fill={tone} fontSize="129">{Array.from(memory).slice(-3).join('')}</text>
                <path d="M28 162H362V640H28Z" fill="none" stroke={light} strokeWidth="4"/>
                <path d="M26 621H358M26 187H358M87 160V640" fill="none" stroke={light}/>
            </g>
        </g>
        <g className="ds-eraser">
            {range(83).map(i=><rect key={i} x={228+(seed+i*113)%179} y={133+i*79%518}
                width={1+i%5} height={1+i%3} fill={i%4?tone:spark}/>)}
        </g>
    </>;
}

// 日食。悬钟和投在地上的光斑与上方的日轮同相位。
function Pendulum({id,memory}:Art) {
    return <g>
        <ellipse cx="75" cy="212" rx="195" ry="310" fill={url(id+'halo')} opacity=".45"/>
        <g transform="translate(77 -30)"><g className="ds-bob">
            <path d="M0 0V573" stroke={light} strokeWidth="3"/>
            <ellipse cy="561" rx="11" ry="14" stroke={tone} fill="none" strokeWidth="5"/>
            <circle cy="640" r="71" fill={dark} stroke={tone} strokeWidth="6"/>
            <path d="M-64 646A64 64 0 0 0 61 656A76 76 0 0 1-64 646" fill="#fffdd5"/>
            <path d="M-55 614Q-27 565 30 585" fill="none" stroke={light} strokeWidth="3"/>
            <text x="0" y="652" textAnchor="middle" fontSize="10" fill={tone}>{memory}</text>
        </g></g>
        <path d="M-80 120A391 391 0 0 1 332 691" fill="none" stroke={tone} strokeWidth="21" strokeDasharray="1 17"/>
    </g>;
}

function Shadow({id}:Art) {
    return <>
        <ellipse cx="333" cy="605" rx="387" ry="249" fill={url(id+'halo')}/>
        <g className="ds-pinholes">
            <circle cx="267" cy="918" r="384" fill={dark}/>
            <path d="M-90 784A384 384 0 0 1 515 624A408 408 0 0 0-90 784" fill={light}/>
        </g>
        <path d="M-92 334L485 40V123Z" fill={tone} opacity=".33"/>
    </>;
}

const scenery = {
    carriage:Carriage, orbit:Orbit, pools:Pools, shards:Shards, film:Film, rain:Rain,
    hall:Hall, gates:Passage, relay:Relay, signal:Signal, feathers:PaperBoat, rubber:Erase,
    pendulum:Pendulum, shadow:Shadow,
};

// 最里面的高光不与远景一起降低透明度。短距离是暖白，外围才带上雾的颜色。
function Bloom({id,x,y,r=45}: {id:string;x:number;y:number;r?:number}) {
    return <g transform={`translate(${x} ${y}) scale(${r/60})`}>
        <ellipse rx="116" ry="119" fill={url(id+'warm')} opacity=".61"/>
        <circle r="60" fill={url(id+'warm')}/>
        <ellipse rx="65" ry="2.25" fill={url(id+'warm')}/>
        <ellipse rx="4" ry="17" fill={url(id+'warm')}/>
        <circle r="4.2" fill="white"/>
    </g>;
}

function Gleam({x,y,w=1}: {x:number;y:number;w?:number}) {
    return <g transform={`translate(${x} ${y}) scale(${w} 1)`} className="ds-wet">
        {range(38).map(i=><path key={i}
            d={`M${Math.sin(i*1.8)*(.34*i+2)-5} ${i*i*.105}l${5+(i*13)%16} -.7 -5 1.4Z`}
            fill={i%4?'#fffce5':'#ffa550'} opacity={1-i*.022}/>)}
    </g>;
}

// 前景里对焦的是水面碎光和玻璃反射，远处的建筑、车体始终留在焦外。
function Reflections({scene,id,seed}: Art & {scene:SceneCue['scene']}) {
    if(scene==='hall') return <>
        <Bloom id={id} x={302} y={169} r={78}/>
        <path d="M305 161L134 595L95 603Z" fill={url(id+'fog')} opacity=".49"/>
        <path d="M307 167L68 606L106 577Z" fill={light} opacity=".21"/>
        <path d="M27 636L231 608L112 628ZM107 652L194 637L167 644Z" fill={light}/>
        <g className="ds-haze" fill={light}>
            {range(71).map(i=><circle key={i} cx={311-i*3+Math.sin(i*7)*49}
                cy={156+i*6+Math.cos(i*41)*88} r={.4+i%9*.18} opacity={.3+i%7*.1}/>)}
        </g>
    </>;
    if (scene==='gates') {
        const x = 160+seed%83;
        const y = 492;
        return <g transform={`translate(${x} ${y})`}>
            <ellipse cy="-46" rx="104" ry="191" fill={url(id+'halo')} opacity=".7"/>
            <ellipse rx="174" ry="18" fill={url(id+'halo')}/>
            <path d="M-87 1L-9-1L99 1L-16 2Z" fill="#fff9d6" opacity=".84"/>
            <Bloom id={id} x={0} y={-5} r={43}/>
            <g className="ds-flame">
                <path d="M-9 0L-4-225L4-135L9 0Z" fill={url(id+'shaft')}/>
                <ellipse cy="-72" rx="35" ry="143" fill={url(id+'halo')}/>
                <path d="M-4 0L0-154L3 0Z" fill="#fffef8"/>
                <ellipse rx="14" ry="63" fill={url(id+'halo')}/>
            </g>
            <g className="ds-wet">
                {range(60).map(i=><ellipse key={i} cx={Math.sin(seed+i*52)*(.6*i+5)}
                    cy={5+i*i*.048} rx={1+(i*17+seed)%21} ry={.34+(i%7)*.11}
                    fill={i%5 ? light:spark} opacity={.85-i*.012}/>)}
            </g>
            <g fill={light} className="ds-haze">
                {range(62).map(i=><circle key={i} cx={Math.sin(i*1.7)*(15+i*2.2)}
                    cy={-i*i%228} r={.4+i%7*.14} opacity={.42+i%5*.13}/>)}
            </g>
        </g>;
    }
    if (scene==='pools') return <>
        <path d="M104 168V230M72 255L82 311H125L134 255Z" stroke="#2a1a21" strokeWidth="3" fill="none"/>
        <path d="M77 257H130L122 308H84Z" fill="#ffde8a"/>
        <Bloom id={id} x={103} y={282} r={73}/>
        <path d="M94 259H118L114 306H95Z" fill="#fffff4"/>
        <path d="M67 251H140M88 256L92 311M124 256L119 310" stroke="#d88c4d" fill="none" strokeWidth="1.4"/>
        <path d="M74 249Q96 242 103 227L109 240M84 313H120" stroke="#ffdc93" fill="none"/>
        <Gleam x={105} y={503} w={1.54}/>
        <Bloom id={id} x={98} y={605} r={23}/>
        <ellipse rx="115" ry="4" cx="318" cy="498" fill={url(id+'halo')}/>
        <g fill="#ffe4ac">
            <circle cx="324" cy="486" r="1.4"/><circle cx="338" cy="482" r=".9"/><circle cx="366" cy="480" r="1.3"/>
        </g>
    </>;
    if (scene==='feathers') return <>
        <path d="M275 482C237 398 124 557 74 482S131 370 100 316C79 279 48 297-26 207" stroke="#ee5545" fill="none" strokeWidth="1.7"/>
        <path d="M166 487L280 535 378 482L320 555L211 547Z" stroke="#ffe89a" fill="none"/>
        <path d="M233 525L280 456L287 501" fill="none" stroke="#fffedb"/>
        <Bloom id={id} x={278} y={508} r={66}/>
        <Gleam x={285} y={562} w={1.7}/>
        <g className="ds-haze">
            {range(39).map(i=><path key={i} fill={i%7 ? '#fff8cd':'#ff886a'}
                transform={`translate(${278-i*5.5+Math.cos(i*2.4)*i} ${467-i*4.7+Math.sin(i*7)*i*1.25}) rotate(${i*17}) scale(${.85-i*.019})`}
                d="M-2-4L5-6L4 3L-3 1Z"/>)}
        </g>
    </>;
    if (scene==='rain') {
        return <>
            <Bloom id={id} x={299} y={597} r={49}/><Gleam x={299} y={602} w={2.2}/>
            <g className="ds-up" fill={light}>
                {range(19).map(i=><path key={i} d={`M${(seed+i*63)%396} ${(i*43+seed)%600+132}l-10 54 9-54`}/>)}
            </g>
        </>;
    }
    if (scene==='shards') return <>
        <path d="M73 634L174 489L321 291M182 463L270 94L59 198" fill="none" stroke={light} strokeWidth=".8"/>
        <path d="M259 141L274 83L245 201L267 101Z" fill="#fff"/>
        <Bloom id={id} x={263} y={124} r={40}/>
    </>;
    if (scene==='rubber') return <g stroke={tone} fill="none" opacity=".66">
        {range(10).map(i=><path key={i} d={`M${30+i*17} ${288+i*19}l${39+(i*133)%147} -10`}/>)}
        <path d="M61 458L231 418L272 434L78 455Z" stroke="none" fill={light}/>
    </g>;
    if (scene==='film') return <g transform="rotate(-12 200 400)">
        <Bloom id={id} x={301} y={246} r={117}/>
        <circle cx="301" cy="246" r="40" fill="#ffffe6"/>
        <path d="M128 267L361 242L349 247Z" fill={tone} opacity=".76"/>
        <path d="M82 126L88 568M95 240L95 283M284 404V500" stroke={light} opacity=".54" strokeWidth=".6"/>
    </g>;
    if (scene==='shadow') return <>
        <path d="M23 627Q169 501 392 552Q184 511 23 627" fill={light}/>
        <Bloom id={id} x={178} y={542} r={65}/>
    </>;
    if (scene==='signal') return <g className="ds-pointer">
        <path d="M123 537V582" stroke="#fff" strokeWidth="1.5"/>
        <Bloom id={id} x={122} y={550} r={32}/>
    </g>;
    if (scene==='pendulum') return <g transform="translate(77 -30)"><g className="ds-bob">
        <path d="M0 48V548M-58 610Q-28 562 33 584" stroke={light} fill="none" strokeWidth="1.5"/>
        <Bloom id={id} x={19} y={576} r={41}/>
    </g></g>;
    if (scene==='carriage' || scene==='relay') {
        return <>
            <Bloom id={id} x={scene==='carriage'?328:67} y={182} r={scene==='relay'?65:37}/>
            <g className="ds-glints" transform={scene==='relay'?'translate(20 678) rotate(-20)':'translate(0 566)'}>
                {range(scene==='relay'?5:12).map(i=><g key={i} transform={`translate(${(seed+i*89)%429} ${Math.sin(i*2+seed)*37})`}>
                    <circle r={9+i%3*8} fill={url(id+'halo')} opacity=".74"/>
                    <circle r={1.7+i%4} fill={i%3 ? spark:light} opacity=".83"/>
                </g>)}
            </g>
            <g className="ds-haze" fill={spark}>
                {range(28).map(i=><path key={i} opacity={.68+i%4*.1}
                    transform={`translate(${(i*71+seed)%397} ${263+i*97%423}) scale(${.24+(i%6)*.1}) rotate(${i*58})`}
                    d="M0 0Q-5-5 2-13Q4-4 0 0"/>)}
            </g>
        </>;
    }
    return <g className="ds-haze">
        {range(25).map(i=><circle key={i} cx={(71*i+seed)%400} cy={130+(i*97+seed)%541}
            r={1+i%5*.54} opacity={.31+i%4*.17} fill={i%3 ? light:spark}/>)}
    </g>;
}

// 屏幕上只有当下的一层和正在淡出的上一层。离场不会让整首诗重新挂载。
const Picture = React.memo(function Picture({cue, seed}: {cue:SceneCue;seed:number}) {
    const id = 'glimpse'+useId().replace(/\W/g,'');
    const Draw = scenery[cue.scene];
    return <>
        <svg className="ds-distance" viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice">
            <Exposure id={id}/>
            <Draw id={id} seed={seed} memory={cue.memory}/>
        </svg>
        <svg className="ds-near" viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice">
            <Reflections scene={cue.scene} id={id} seed={seed} memory={cue.memory}/>
        </svg>
    </>;
});

export function DreamScenes({cues, revealed, seed}: {cues:SceneCue[];revealed:number;seed:number}) {
    const at = cues.findIndex(c=>revealed<=c.end);
    if (at < 0) return null;
    return <div className="ds-layers" aria-hidden="true">
        {cues.slice(Math.max(0,at-1),at+1).map(c=>{
            const travel=(Math.min(c.end,revealed)-c.start-1)/Math.max(1,c.end-c.start-1);
            const variant = seed + c.turn*743;
            return <div key={c.start} className="ds-frame" data-scene={c.scene}
                data-current={c.turn===at} data-close={c.closing} style={{
                    '--advance':travel, '--flip':(variant%2 ? -1 : 1),
                    '--pace':(77+variant%46)/100,
                } as React.CSSProperties}>
                <div className="ds-camera"><Picture cue={c} seed={variant}/></div>
            </div>;
        })}
    </div>;
}
