import React,{useId} from 'react';
import type {Place} from './catalog';

export type Door=Place|'cafe';
const ivory='#fff6df',snow='#fffaf1',rose='#e85b70',butter='#ffbc61';
const series=(n:number)=>Array.from({length:n},(_,i)=>i);
export function Star({x,y,r=8,color=butter}:{x:number;y:number;r?:number;color?:string}){
    return <path fill={color} transform={`translate(${x} ${y}) scale(${r/10})`} d="M-2-8Q0-13 2-8L4-4L9-3Q13-3 10 0L6 3L7 8Q8 12 4 10L0 7L-5 10Q-9 12-7 7L-6 3L-10 0Q-13-3-9-3L-4-4Z"/>;
}
function Bow({x,y,s=1,color=rose,turn=0}:{x:number;y:number;s?:number;color?:string;turn?:number}){
    return <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${s})`} fill={color}>
        <path d="M-2 0Q-6 7-12 15L-7 14L-5 18Q-2 13 1 1Q5 14 9 17L9 13L15 13Q6 6 4 0Z"/>
        <path d="M1 0C-10-20-23-11-16-4Q-12 1 0 1C22 1 21-16 12-12Q6-10 0 0Z" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round"/>
        <ellipse rx="5.4" ry="4.7"/>
    </g>;
}
function Heart({x,y,r=1,color=rose}:{x:number;y:number;r?:number;color?:string}){
    return <path d="M0 8Q-14-3-7-7Q-2-9 0-4C2-11 17-7 0 8" transform={`translate(${x} ${y}) scale(${r})`} fill={color}/>;
}
// 远处的雪林和店门口的小树都由一笔倾斜的轮廓和两片积雪组成。
function SnowPine({x,y,s,v}:{x:number;y:number;s:number;v:number}){
    const [dark,lit]=[['#64887d','#95b599'],['#867582','#c0959b'],['#406c70','#67948c']][v];
    return <g transform={`translate(${x} ${y}) scale(${s*(v%2?-1:1)} ${s})`}>
        <path d="M-3-35L-5 0H4L3-35" fill="#976554"/>
        <path d="M-4-110L14-69L7-71L28-34L16-38L37-7L-31-14L-15-40L-22-39L-10-68L-14-65Z" fill={dark}/>
        <path d="M-4-110L-14-65L-10-68L-22-39L-15-40L-31-14L-2-26L5-53L-2-48L2-72Z" fill={lit}/>
        <path d="M-4-110L7-85L-2-90L-10-80ZM-16-53L-5-61L-11-49L-22-39ZM12-29L24-25L31-15Z" fill="#f0f2df"/>
    </g>;
}

function Mailbox({x,y,s}:{x:number;y:number;s:number}){
    return <g transform={`translate(${x} ${y}) scale(${s})`}>
        <path d="M-11 0V-43H11V0Z" fill="#db4e58"/>
        <path d="M5-41H11V-1H5Z" fill="#b73f51"/>
        <rect x="-14" y="-5" width="28" height="6" rx="2" fill="#974858"/>
        <path d="M-14-42Q-15-55 0-55Q14-55 14-42L15-39H-15Z" fill="#bd3d4c"/>
        <path d="M-13-47Q-8-60 6-55L13-48L6-49L1-46Q-5-50-13-47" fill={snow}/>
        <rect x="-9" y="-35" width="17" height="4" rx="1.5" fill="#6b3a41"/>
        <rect x="-7" y="-25" width="13" height="10" rx="1" fill={ivory}/>
        <path d="M-5-22H4M-5-19H1" stroke="#bf7952" strokeWidth="1.5"/>
    </g>;
}

// 把一封信的封盖当成一层枝叶。最下方的信封留出一个蜡封位置，给玩家选挂饰。
function PostFir({x,y,s,ornament}:{x:number;y:number;s:number;ornament?:string}){
    return <g transform={`translate(${x} ${y}) scale(${s})`}>
        <path d="M-12-42H12L9 0H-9Z" fill="#90524a"/>
        <path d="M-7-39H0V0H-6Z" fill="#c78760"/>
        <path d="M-72-23L-45-69L0-111L41-78L74-27Z" fill="#377b71"/>
        <path d="M-72-23L0-80L74-27L4-17Z" fill="#539584"/>
        <path d="M-72-23L-41-67L2-47ZM74-27L41-78L2-47Z" fill="#76afa0"/>
        <path d="M-54-76L-26-117L28-123L61-71L2-43Z" fill="#235e60"/>
        <path d="M-61-75L-27-119L28-125L61-77L1-49Z" fill="#70a881"/>
        <path d="M-61-75L0-92L1-49Z" fill="#94bb89"/>
        <path d="M1-49L0-92L61-77Z" fill="#579676"/>
        <path d="M-49-107L0-163L47-108L-3-84Z" fill="#42847b"/>
        <path d="M-49-107L0-163L1-115L-3-84Z" fill="#8fba94"/>
        <path d="M-49-107L1-115L47-108L-3-84Z" fill="#b4ca8c"/>
        <path d="M-61-75L1-49L61-77M-49-107L-3-84L47-108" fill="none" stroke="#fff0c3" strokeWidth="1.8" strokeLinejoin="round"/>
        <path d="M-36-122L0-163L33-124L11-132L5-127L-5-135Z" fill={snow}/>
        <path d="M-42-38L-38-33M34-38L30-33M-10-107L-13-103M16-76L12-73" stroke="#ffe9a9" strokeWidth="3.5" strokeLinecap="round"/>
        <circle cx="-3" cy="-85" r="6.3" fill="#b54d51"/><circle cx="-3" cy="-86" r="4.6" fill="#fb9867"/>
        <g transform="translate(0 -154)">
            <path d="M0-22L7-8L22-6L11 5L14 20L0 13L-14 20L-11 5L-22-6L-7-8Z" fill="#d98136" stroke="#d98136" strokeWidth="1.5" strokeLinejoin="round"/>
            <path d="M0-22L7-8L22-6L11 4L14 18L0 11L-14 18L-11 4L-22-6L-7-8Z" fill="#ffcc52" stroke="#ffcf60" strokeWidth="1.5" strokeLinejoin="round"/>
            <path d="M0-22V1L-7-8ZM-22-6L0 1L-11 4Z" fill="#fff2ab"/>
            <path d="M0 1L22-6L11 4ZM0 1L14 18L0 11ZM0 1L-14 18L-11 4Z" fill="#f5a436"/>
            <path d="M0 1L7-8L22-6ZM0 1V11L-14 18Z" fill="#ffe885"/>
            <path d="M27-18Q28-13 31-13Q28-12 27-8Q26-12 23-13Q26-13 27-18M-26 4L-25 7L-23 8L-25 9L-26 12L-27 9L-29 8L-27 7Z" fill="#ffda76"/>
        </g>
        {[[-38,-81,-11],[36,-91,14],[-45,-50,-8],[46,-44,10]].map(([dx,dy,a],i)=>
            <g key={i} transform={`translate(${dx} ${dy})`}>
                <path d="M0-12V0" stroke="#fff1bc" strokeWidth="1.3"/>
                <g transform={`rotate(${a})`}>
                    <rect x="-10" y="-5" width="20" height="13" rx="1.7" fill={i===0||i===3?'#ffad94':'#fff0bd'}/>
                    <path d="M-9-4L0 3L9-4" fill={snow} stroke="#d16a56" strokeWidth="1.1"/><circle cy="3" r="1.5" fill="#ad3d4a"/>
                </g>
            </g>)}
        <g transform="translate(1 -48)">
            <g key={ornament} className={ornament?'fm-medal':undefined}>
                <circle r={ornament?17:10} fill="#b84650"/>
                <circle cy="-1" r={ornament?14:7.5} fill={ornament?'#fff4d3':'#f08369'}/>
                {!ornament?<path d="M-4-1L4-5L0 4L-1 0Z" fill={ivory}/>:
                    ornament==='爱心'?<Heart x={0} y={0} r={1.05}/>:ornament==='月亮'?<path d="M3-11A10 10 0 1 0 10 4Q-7 5 3-11" fill="#eda046"/>:
                    ornament==='雪花'?series(6).map(i=><path key={i} transform={`rotate(${60*i})`} d="M0 0V-10M-3-8L0-5L3-8" stroke="#579992" fill="none" strokeWidth="2.1" strokeLinecap="round"/>):
                    <Star x={0} y={-1} r={8.6}/>}
            </g>
        </g>
    </g>;
}
function Parcel({x,y,s=1,fill=rose,tape=ivory}:{x:number;y:number;s?:number;fill?:string;tape?:string}){
    return <g transform={`translate(${x} ${y}) scale(${s})`}>
        <rect x="-14" y="-22" width="28" height="23" rx="3" fill={fill}/>
        <rect x="-16" y="-24" width="32" height="7" rx="2" fill={fill}/>
        <path d="M-2-24H3V1H-2Z" fill={tape}/><Bow x={0} y={-24} color={tape} s={.54}/>
    </g>;
}
export function Charm({place:p}:{place:Place}){
    return <svg viewBox="-22 -22 44 44" aria-hidden="true">
        {p==='shop'?<Parcel x={0} y={15} fill="#f36b7b" tape="#fff2b4"/>:
        p==='portrait'?<Bunny x={0} y={5} s={1.25}/>:
        p==='cinema'?<Reel x={0} y={0} fill="#ffc576" holes="#d17b72"/>:
        p==='awards'?<><path d="M-10 0L-14 21L0 14L14 21L10 0" fill={rose}/><Star x={0} y={-5} r={15} color="#ffd05c"/><Star x={0} y={-6} r={8} color="#fff5bb"/></>:
        <Bow x={0} y={-1} color="#fd8aa0" turn={-6}/>}
    </svg>;
}
function Bunny({x,y,s=1}:{x:number;y:number;s?:number}){
    return <g transform={`translate(${x} ${y}) scale(${s})`}>
        <path d="M-10-3C-18-21-6-24-3-6L2-6C2-24 15-22 10-3C21 13-20 15-10-3" fill={snow}/>
        <path d="M-9-14L-7-7M7-14L6-8" stroke="#ffabb7" strokeWidth="3" strokeLinecap="round"/>
        <circle cx="-5" cy="1" r="1.4" fill="#643735"/><circle cx="5" cy="1" r="1.4" fill="#643735"/>
        <ellipse cy="3" rx="1.4" ry="1" fill="#b56759"/><circle cx="8" cy="4" r="2" fill="#ffacb4"/><circle cx="-8" cy="4" r="2" fill="#ffacb4"/>
    </g>
}
function Reel({x,y,fill,holes}:{x:number;y:number;fill:string;holes:string}){
    return <g transform={`translate(${x} ${y})`}>
        <circle r="16" fill={fill}/><circle r="2" fill={holes}/>
        {series(5).map(i=><circle key={i} transform={`rotate(${72*i})`} cy="-9" r="3.7" fill={holes}/>)}
    </g>;
}
function Pane({x,y,w=21,h=22,wood=ivory}:{x:number;y:number;w?:number;h?:number;wood?:string}){
    return <g transform={`translate(${x} ${y})`}>
        <rect x="-2" y="-2" width={w+4} height={h+4} rx="6" fill={wood}/>
        <rect width={w} height={h} rx="4" className="fm-window"/>
        <path d={`M${w/2} 0v${h}M0 ${h*.38}h${w}`} stroke={wood} strokeWidth="2.1"/>
        <rect x="-4" y={h} width={w+8} height="4" rx="2" fill={snow}/>
    </g>;
}
function Doorway({fill,x=88,y=80}:{fill:string;x?:number;y?:number}){
    return <g transform={`translate(${x} ${y})`}>
        <path d="M-11 32V8C-11-6 11-6 11 8V32Z" fill={fill}/><rect x="-7" y="3" width="14" height="13" rx="5" className="fm-window"/>
        <circle cx="6" cy="22" r="1.6" fill="#ffce68"/>
    </g>;
}
function Bazaar(){
    return <>
        <rect x="29" y="44" width="119" height="67" rx="8" fill="#f58a8b"/>
        <rect x="42" y="28" width="91" height="20" rx="5" fill="#f8b6a1"/>
        <path d="M43 36H132M87 29V51" stroke="#fff2cf" strokeWidth="10"/>
        <Bow x={88} y={29} s={1.34} turn={-5} color="#dc4863"/>
        <Pane x={38} y={70} w={35} h={30}/><Pane x={104} y={70} w={34} h={30}/>
        <Parcel x={49} y={100} s={.5} fill="#7aaf91"/><Parcel x={63} y={100} s={.38}/>
        <Parcel x={122} y={100} s={.62} fill="#ffc469" tape="#ed6973"/>
        <Doorway fill="#b4445b"/>
        {series(9).map(i=><path key={i} fill={i%2?ivory:'#da4c62'} d={`M${30+i*13} 46h13L${35+i*15} 64q-6 12-15 0Z`}/>)}
        <path d="M25 46Q27 37 46 41T87 40T132 41Q154 37 152 47Q144 54 137 49Q123 54 103 48Q76 51 67 48Q55 55 46 49Q27 53 25 46" fill={snow}/>
    </>;
}
function Observatory(){
    return <>
        <path d="M31 103V60C30-4 136-10 140 57L145 104Z" fill="#82bea6"/>
        <path d="M45 54Q50 20 80 16Q56 31 62 56M109 54Q109 32 90 17Q120 25 126 54" fill="#649e8c"/>
        <path d="M38 58C50 25 121 25 132 58Z" fill={snow}/>
        <circle cx="84" cy="38" r="22" fill="#496e73"/><circle cx="84" cy="38" r="18" className="fm-window"/>
        <Bunny x={84} y={43} s={1.13}/>
        <g transform="rotate(-24 122 34)"><rect x="101" y="28" width="41" height="12" rx="5" fill="#cd8958"/><rect x="115" y="25" width="33" height="18" rx="5" fill={butter}/><rect x="142" y="23" width="7" height="22" rx="3" fill="#507777"/></g>
        <rect x="28" y="57" width="117" height="54" rx="7" fill="#b6ce9f"/>
        <path d="M26 58Q39 52 59 57T101 56Q127 51 146 57" stroke={snow} strokeWidth="9" strokeLinecap="round" fill="none"/>
        <Pane x={43} y={73} w={24} h={21}/><Pane x={108} y={73} w={24} h={21}/><Doorway fill="#437c75"/>
        <Bow x={88} y={70} s={.39} color="#dc7378"/>
    </>;
}
function Cinema(){
    return <>
        <rect x="29" y="47" width="116" height="64" rx="6" fill="#be7896"/>
        <rect x="39" y="31" width="97" height="32" rx="4" fill="#8d5a82"/>
        <rect x="57" y="22" width="62" height="31" rx="5" fill="#996487"/>
        {[40,55,121,134].map(x=><rect key={x} x={x} y="38" width="3" height="20" rx="1.5" fill="#ffbd97"/>)}
        <g className="fm-projector"><Reel x={76} y={26} fill="#ffc169" holes="#955884"/><Reel x={104} y={24} fill="#ffdb9d" holes="#955884"/></g>
        <path d="M40 81Q61 84 67 105H40ZM134 81Q110 86 108 106H134Z" fill="#944673"/>
        <rect x="25" y="46" width="124" height="35" rx="10" fill="#964468"/>
        <rect x="30" y="53" width="114" height="21" rx="4" fill={ivory}/>
        <path d="M77 52V75M98 52V75" stroke="#f5c9aa" strokeWidth="1.5"/>
        <text x="86" y="69" fill="#a74561" fontSize="16" textAnchor="middle" letterSpacing="2.6" fontWeight="900" fontFamily="Georgia,serif">CINEMA</text>
        {[49,78].map(y=>series(12).map(i=><circle key={y+i} cx={32+10*i} cy={y} r="1.85" className="fm-bulb"/>))}
        <rect x="73" y="83" width="29" height="27" rx="4" fill="#794369"/><Pane x={77} y={85} h={21} w={21} wood="#88466b"/>
        <Star x={50} y={94} r={6} color="#ffd990"/><Star x={124} y={94} r={6} color="#ffd990"/>
    </>;
}
function Awards(){
    return <>
        <path d="M29 110V62H145V110Z" fill="#f6bd74"/>
        <rect x="45" y="48" width="84" height="58" rx="6" fill="#c8795e"/>
        <path d="M57 103V75C57 45 117 45 117 75V103Z" className="fm-window"/>
        <path d="M26 61Q58 36 84 22Q92 19 99 26L151 61Z" fill="#db895b"/>
        <path d="M26 57Q50 37 85 19Q111 30 149 58" fill="none" stroke={snow} strokeWidth="9" strokeLinejoin="round" strokeLinecap="round"/>
        <rect x="23" y="59" width="127" height="8" rx="4" fill="#ac5b56"/>
        {series(10).map(i=><circle key={i} cx={32+12*i} cy="63" r="2" className="fm-bulb"/>)}
        <path d="M75 38L66 57L78 54L85 62L93 38L98 62L105 55L115 57L106 36Z" fill={rose}/>
        <Star x={87} y={30} r={20} color="#ffca54"/><Star x={87} y={30} r={11} color="#fff2bb"/>
        {[34,129].map(x=><rect x={x} key={x} y="67" width="11" height="42" rx="3" fill={ivory}/>)}
        <path d="M56 109V98H76V87H99V101H118V110" fill="#e08759"/><path d="M85 95L88 94V103" fill="none" stroke={ivory} strokeWidth="3"/>
        <rect x="23" y="108" width="128" height="6" rx="3" fill="#c76551"/>
    </>;
}
function Playhouse(){
    return <>
        <path d="M36 66V21L63 32L88 15L115 32L139 18V65Z" fill="#aa3a5f"/>
        {[36,88,139].map((x,i)=><Star key={x} x={x} y={[21,15,18][i]} r={6} color="#ffd67f"/>)}
        <rect x="29" y="46" width="118" height="64" rx="6" fill="#74415d"/>
        <rect x="42" y="49" width="91" height="57" rx="3" className="fm-window"/>
        {[false,true].map((v,i)=><g key={i} transform={v?'translate(176 0) scale(-1 1)':undefined}>
            <path d="M33 45H86Q83 65 49 80Q60 88 58 106H30Z" fill="#e8637b"/>
            <path d="M36 50L43 78Q67 62 66 52Q59 65 50 67Q58 50 50 50Z" fill="#c13e60"/>
            <Bow x={44} y={80} s={.46} color={butter}/>
        </g>)}
        <path d="M24 46Q34 33 51 38T83 38T119 35Q143 32 151 46Q153 58 138 55Q128 63 111 55Q91 62 81 54Q62 61 51 53Q28 60 24 46" fill="#f59099"/>
        <Bow x={87} y={40} s={.92} color="#ffda91"/>
        <path d="M76 58V86M103 57V85" stroke={ivory} strokeWidth="1.3"/>
        <Star x={76} y={86} r={9}/><Heart x={103} y={81} color="#fc8593"/>
        <rect x="23" y="103" width="127" height="9" rx="3" fill="#af3f5e"/>
        {series(10).map(i=><circle key={i} cx={32+12*i} cy="108" r="2.2" className="fm-bulb"/>)}
    </>;
}
function CoffeeHouse(){
    return <>
        <rect x="116" y="21" width="15" height="30" rx="4" fill="#a05854"/>
        <path d="M113 21H132" stroke={ivory} strokeWidth="6" strokeLinecap="round"/>
        <rect x="33" y="54" width="108" height="57" rx="6" fill="#c78262"/>
        <path d="M19 64L42 27H130L155 64Z" fill="#805169"/>
        <path d="M25 54L42 25Q62 21 80 24T132 24L147 45Q138 58 122 49Q114 59 99 51Q91 57 73 47Q60 61 42 51Q29 61 25 54" fill={snow}/>
        <path d="M46 65L77 29Q87 18 98 29L132 65Z" fill="#d97767"/>
        <path d="M42 65L87 21L131 65" fill="none" stroke={snow} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round"/>
        <path d="M93 48Q108 45 99 55H94" stroke={ivory} strokeWidth="3" fill="none"/><path d="M76 46H96Q96 62 86 62T76 46" fill={ivory}/>
        <path d="M83 41Q86 38 83 34M90 42Q93 38 90 35" fill="none" stroke={ivory} strokeWidth="2" strokeLinecap="round"/>
        <Pane x={41} y={74} w={24} h={23}/><Pane x={109} y={74} w={24} h={23}/><Doorway fill="#834e5b"/>
        <Bow x={88} y={72} s={.52} color="#ffb8be"/>
    </>;
}
const shops={shop:Bazaar,portrait:Observatory,cinema:Cinema,awards:Awards,theatre:Playhouse,cafe:CoffeeHouse};
export function House({place}:{place:Door}){
    const Building=shops[place];
    const i=Object.keys(shops).indexOf(place);
    return <svg viewBox="0 0 176 128" className="fv-house" aria-hidden>
        <ellipse cx="88" cy="113" rx="83" ry="11" fill="#e8d7cf"/>
        <ellipse cx="87" cy="111" rx="81" ry="9.5" fill={snow}/>
        <SnowPine x={i%2?147:27} y={110} s={.68} v={i%2?0:2}/>
        <Building/>
        <path d="M28 113Q54 108 68 114T115 113T151 114" fill="none" stroke={snow} strokeWidth="4" strokeLinecap="round"/>
        <SnowPine x={i%2?22:154} y={118} s={.5} v={[0,2,1,0,2,0][i]}/>
        <SnowPine x={i%2?155:16} y={114} s={.32} v={i%2?1:0}/>
        <g className="fm-shine">
            <Star x={17} y={50} r={6} color="#fff6a9"/><Star x={154} y={23} r={8} color="#fff6a9"/>
            <Star x={165} y={48} r={3.6} color={snow}/>
        </g>
    </svg>;
}

export function Tree({ornament}:{ornament:string}){
    return <svg className="fv-tree" viewBox="0 0 300 192" aria-hidden>
        <ellipse cx="150" cy="174" rx="118" ry="14" fill="#e8d5cd"/>
        <SnowPine x={52} y={163} s={.69} v={2}/>
        <SnowPine x={251} y={158} s={.86} v={0}/>
        <Mailbox x={76} y={172} s={1.09}/>
        <PostFir x={151} y={177} s={.97} ornament={ornament}/>
        <Parcel x={48} y={177} s={.68} fill="#c94d61"/><Parcel x={102} y={177} s={1.1} fill="#f9b35c"/>
        <Parcel x={201} y={176} s={1.26} tape="#ffc5ba"/>
        <Bunny x={235} y={164} s={1.5}/>
    </svg>;
}

// 明信片分为远山、村落和前景。保留中间的雪地给立绘落脚。
const ink={
    shop:['#92486c','#ffb198','#bd7081','#834d68','#fbe8ce'],
    portrait:['#194262','#94ded4','#679baa','#3b717a','#d9efdd'],
    cinema:['#222047','#cb7799','#745781','#523763','#f7cfa6'],
    awards:['#764c66','#ffbd87','#b06f6c','#904d5c','#fff0c7'],
    theatre:['#43225b','#ed90aa','#95557c','#643959','#ffd8ca'],
    cafe:['#465385','#f8acaa','#887096','#574567','#ffead5'],
};
export function Vista({place='cafe',cover=false}:{place?:Door;cover?:boolean}){
    const [night,sunset,hill,town,ground]=ink[place];
    const id='fm'+useId().replace(/:/g,'');
    return <svg className="fm-vista" viewBox="0 0 480 330" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs>
            <linearGradient id={id} x2="0" y2="1">
                <stop stopColor={night}/><stop offset=".62" stopColor={sunset}/><stop offset="1" stopColor="#ffde9c"/>
            </linearGradient>
            <radialGradient id={id+'m'}><stop stopColor="#fff4bb" stopOpacity=".8"/><stop offset="1" stopColor="#ffecd1" stopOpacity="0"/></radialGradient>
        </defs>
        <rect width="480" height="330" fill={`url(#${id})`}/>
        <circle cx="359" cy="87" r="85" fill={`url(#${id}m)`}/>
        <circle cx="359" cy="87" r="29" fill={ivory}/>
        <path d="M276 101q8-10 47-11q18-9 43-6q28 1 58 13Z" fill="#fff0ec" opacity=".45"/>
        {series(65).map(j=><circle key={j} cx={j*197%480} cy={j*j*37%164} r={.5+j%3*.41} fill={ivory} opacity=".83"/>)}
        <path d="M0 138L49 101L91 148L150 118L216 186L289 102L355 165L436 114L480 131V265H0" fill={hill}/>
        <path d="M9 131L49 101L89 146L52 115L46 128L42 117ZM118 134L150 118L180 149L147 127L131 139L136 129ZM254 142L289 102L331 142L302 124L299 131L288 118L279 135L276 127ZM401 136L436 114L480 131L439 123L443 131L420 126Z" fill="#ffe8dd" opacity=".72"/>
        <path d="M0 132L61 188L104 148L181 208L310 151L358 198L441 135L480 176V272H0Z" fill={town} opacity=".72"/>
        {series(18).map(i=>{
            const x=i*29-13,h=46+(i*17%35);
            return <g key={i} transform={`translate(${x} ${247-h})`}>
                <path d={`M0 6L14-9L30 6V${h}H0Z`} fill={town}/>
                <path d="M-2 6L14-10L31 6" stroke="#ffe5de" strokeWidth="3" fill="none"/>
                {[0,1,2,3].map(n=><rect key={n} x={6+n%2*10} y={11+14*Math.floor(n/2)} rx="1" width="5" height="8" fill={n===i%4?hill:'#ffcd89'}/>)}
            </g>;
        })}
        <path d="M0 227Q70 203 196 227T480 208V330H0" fill={ground}/>
        <path d="M0 258Q193 216 390 262L480 241V330H0" fill="#fff7e9"/>
        {[[23,270,1.5],[52,256,.93],[90,273,.75],[449,252,1.28],[403,266,.98],[365,244,.53]].map(([x,y,s],i)=>
            <SnowPine key={i} x={x} y={y} s={s} v={i%3===1?0:2}/>)}
        {place==='cinema'&&<path d="M0 263L333 0H450L46 264ZM480 257L151 0H8L427 257Z" fill="#fff7d0" opacity=".18"/>}
        {place==='portrait'&&<path d="M-9 47Q96 135 192 55T386 47T520 8" fill="none" stroke="#adffd8" opacity=".34" strokeWidth="32"/>}
        {place==='theatre'&&[0,1].map(i=><g key={i} transform={i?'translate(480 0) scale(-1 1)':undefined}>
            <path d="M0 0H192Q175 49 72 55Q79 137 30 180Q80 226 59 330H0Z" fill="#a02f53"/>
            <path d="M0 0H131Q114 36 49 43Q65 110 21 175Q20 105 0 65" fill="#c34862"/><Bow x={26} y={182} s={1.4} color={butter}/>
        </g>)}
        {(place==='shop'||place==='awards')&&<>
            <path d="M0 12Q250 118 480 0" stroke={ivory} strokeWidth="2" fill="none"/>
            {series(16).map(i=><Star key={i} x={i*32} y={19+201*i/15*(1-i/15)-i*.8} r={i%2?4:9} color={i%3?'#fff1be':'#ff9e96'}/>)}
        </>}
        {cover&&<>
            <ellipse cx="236" cy="296" rx="143" ry="12" fill="#eadad6"/>
            <PostFir x={233} y={299} s={1.46}/>
            <Mailbox x={111} y={293} s={1.74}/>
            <Parcel x={156} y={298} s={1.22}/><Parcel x={188} y={300} s={.78} fill={butter}/>
            <Parcel x={286} y={298} s={1.25} fill="#ffb1b7" tape="#ce3e55"/>
            <Bunny x={346} y={281} s={2.08}/>
            <g className="fv-fold">
                <path d="M27 105Q132 139 114 76C102 39 70 73 101 81Q153 96 161 51" stroke="#fff1cc" fill="none" strokeWidth="2" strokeDasharray="3 6" strokeLinecap="round"/>
                <path d="M120 40L206 10L158 54Z" fill={snow}/><path d="M158 54L206 10L162 79Z" fill="#f3a595"/>
                <path d="M162 79L206 10L176 60Z" fill="#c06c66"/><path d="M162 52L206 10L191 69Z" fill="#ffdcc2"/>
                <Heart x={184} y={51} r={.65}/>
            </g>
        </>}
    </svg>;
}

export function Village(){
    return <div className="fv-view" aria-hidden>
        <div className="fv-flakes">{series(38).map(i=>
            <i key={i} style={{left:(i*17.43)%102-2+'%',width:1.5+i%4,height:1.5+i%4,animationDuration:8+i%9+'s',animationDelay:-i*.93+'s'}}/> )}</div>
    </div>;
}
export function Plane(){
    return <div className="fv-plane"><Vista cover/><span className="fm-postmark">SULLY<br/>12.24</span></div>;
}
export function Trim(){
    return <svg className="fm-trim" viewBox="0 0 420 65" aria-hidden>
        <path d="M-6 2Q119 65 210 15Q320 66 426 1" fill="none" stroke="#b9b98d" strokeWidth="2.5"/>
        {series(2).map(a=><g key={a} transform={a?'translate(420 0) scale(-1 1)':undefined}>
            {series(8).map(i=><circle key={i} cx={14+i*24} cy={10+i*13-i*i*1.55} r={i%2?4:5} fill={[rose,butter,'#9fb397','#feadb6'][i%4]}/>)}
            <Bow x={63} y={29} s={.84} color="#f491a3" turn={12}/><Star x={150} y={38} r={9}/>
        </g>)}
        <Bow x={210} y={18} s={1.01}/>
    </svg>;
}
