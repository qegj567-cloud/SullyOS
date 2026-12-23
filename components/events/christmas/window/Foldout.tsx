import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Sheet } from './ink';
import { painting, postcard } from './studio';
import './foldout.css';

const still=()=>typeof window!=='undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const times=(count:number)=>Array.from({length:count},(_,i)=>i);
const star='M0-10Q1-1 7 0Q1 1 0 10Q-1 1-7 0Q-1-1 0-10';
const plane='M0 8 60 0 26 32 21 21 12 25 14 16Z';

function Crystal({x,y,size=1}:{x:number;y:number;size?:number}){
    return <g transform={'translate('+x+' '+y+') scale('+size+')'} stroke="currentColor" fill="none" strokeWidth="1.4" strokeLinecap="round">
        {times(6).map(i=><path key={i} transform={'rotate('+60*i+')'} d="M0 0V-17M-5-14 0-9 5-14M-4-7 0-3 4-7"/>)}
    </g>;
}
function Glider(){
    return <>
        <path d={plane} fill="#ffebac" stroke="#785839" strokeWidth="1.4" strokeLinejoin="round"/>
        <path d="M12 25 14 16 60 0 21 21Z" fill="#ac7147"/>
        <path d="M14 16 60 0 17 18 12 25Z" fill="#dbab66"/>
        <path d="M17 18 60 0 26 32Z" fill="#ffda8a"/>
        <path d="M0 8 60 0 17 18" fill="none" stroke="#fffae1" strokeWidth="1.2"/>
    </>;
}
function Pine({x,y,s=1,c='#162748'}:{x:number;y:number;s?:number;c?:string}){
    return <g transform={'translate('+x+' '+y+') scale('+s+')'}>
        <path d="M-1 0V-20H1V0M0-70Q-2-54-12-43L-5-45Q-9-34-17-30L-9-31Q-13-20-22-16L-11-17-24-6Q-8-6 0-11Q12-6 24-6L11-17 22-16Q13-20 9-31L17-30Q9-34 5-45L12-43Q2-54 0-70" fill={c}/>
        <path d="M0-71-2-54-11-44-5-45-15-31-7-33-21-17-11-18-22-7-6-14-8-12 0-21-11-18-3-29 2-34-7-33 0-43-5-42 1-50 7-46Z" fill="#c1dced"/>
        <path d="M4-15 15-10 8-18M4-25 15-20 8-29M2-43 11-36 6-43" fill="#6885b0"/>
    </g>;
}
function Stamp({blue}:{blue:boolean}){
    return <svg className="fo-post" viewBox="0 0 180 100" aria-hidden="true">
        <g transform="translate(109 5) rotate(5 27 32)">
            <path d="M0 0H55V68H0Z" fill="#fff7db" stroke="#fff7db" strokeWidth="6" strokeDasharray="3 3"/>
            <path d="M3 3H52V65H3Z" fill={blue?'#324b73':'#984450'}/>
            <path d="M6 6H49V62H6Z" fill="none" stroke="#f4ce8c" strokeWidth=".8"/>
            <path d="M7 48Q20 33 48 46V58H7Z" fill="#a4bad1"/>
            <path d="M7 56Q24 39 48 52V61H7Z" fill="#ffedc5"/>
            {blue?<g transform="translate(9 21) rotate(-11) scale(.61)"><Glider/></g>:
                <Pine x={29} y={56} s={.64} c="#24375b"/>}
            <path d={star} transform="translate(13 15) scale(.45)" fill="#ffdd91"/>
            <path d={star} transform="translate(41 27) scale(.48)" fill="#ffdd91"/>
        </g>
        <g transform="translate(86 61) rotate(-16)" opacity=".78" fill="none" stroke={blue?'#9b3e45':'#233e62'}>
            <circle r="29" strokeWidth="1.7"/><circle r="26" strokeWidth=".65"/><circle r="21" strokeDasharray="1 2"/>
            <path d="M-20-7H20M-20 7H20"/>
            {times(4).map(i=><path key={i} transform={'translate(0 '+(i*6-10)+')'} d="M-76-13Q-66-13-54-5T-26 1" strokeWidth="1.25"/>)}
            <text x="0" y="4" strokeWidth=".4" fontSize="12" letterSpacing=".4" fontWeight="bold" textAnchor="middle" fill="currentColor">12.25</text>
            <g color="#715354"><Crystal x={0} y={-14} size={.28}/><Crystal x={0} y={14} size={.28}/></g>
        </g>
    </svg>;
}

function Mail({sheet,from,to,blue,turned,flip}:{sheet:Sheet;from:string;to:string;blue:boolean;turned:boolean;flip:()=>void}){
    const face=useRef<HTMLCanvasElement>(null);
    useLayoutEffect(()=>{
        const ctx=face.current?.getContext('2d');
        if(!ctx) return;
        ctx.drawImage(postcard(painting(sheet)),0,0,540,540);
    },[sheet]);
    return <button type="button" data-paper={blue?'mine':'theirs'} className="fo-mail" onClick={flip}
        aria-label={from+' 的明信片，'+(turned?'翻回邮戳面':'看看画面')} aria-pressed={turned}>
        <span className="fo-hinge">
            <span className="fo-side fo-drawing" aria-hidden={!turned}>
                <canvas ref={face} width={540} height={540} role="img" aria-label={from+' 画的明信片'}/>
                <span className="fo-signed"><bdi>{from}</bdi></span>
            </span>
            <span className="fo-side fo-address" aria-hidden={turned}>
                <Stamp blue={blue}/>
                <svg viewBox="0 0 160 50" aria-hidden="true">
                    <path d="M1 10H159M1 29H159" fill="none" stroke="#856e5b" strokeWidth=".85"/>
                    {times(6).map(i=><rect key={i} x={83+i*13} y="37" width="10" height="10" fill="none" stroke="#a24c51"/>)}
                </svg>
                <span className="fo-to"><bdi>{to}</bdi> 收</span>
            </span>
        </span>
    </button>;
}

export function ExchangeCards({mine,theirs,user,name}:{mine:Sheet;theirs:Sheet;user:string;name:string}){
    const [turned,turn]=useState(()=>[still(),still()]);
    const timer=useRef<number>();
    useEffect(()=>{
        if(still()) return;
        timer.current=window.setTimeout(()=>{ timer.current=undefined; turn([true,true]); },920);
        return ()=>window.clearTimeout(timer.current);
    },[]);
    function flip(index:number){
        if(timer.current!==undefined) {
            window.clearTimeout(timer.current);
            timer.current=undefined;
            turn([true,true]);
        } else turn(old=>old.map((v,i)=>i===index ? !v : v));
    }
    return <div className="fo-pair">
        <Mail sheet={mine} from={user} to={name} blue turned={turned[0]} flip={()=>flip(0)}/>
        <Mail sheet={theirs} from={name} to={user} blue={false} turned={turned[1]} flip={()=>flip(1)}/>
    </div>;
}

// A gilt dial of six filigree flowers alternates with six etched snow crystals.
function Foil(){
    const id='gold'+useId().replace(/[^\w-]/g,'');
    const metal='url(#'+id+')';
    return <svg className="fo-dial" viewBox="0 0 340 286" aria-hidden="true">
        <defs>
            <linearGradient id={id} x1="0" x2=".92" y1=".2" y2=".67">
                <stop stopColor="#bc864a"/><stop offset=".23" stopColor="#ffedb0"/>
                <stop offset=".46" stopColor="#b8844c"/><stop offset=".73" stopColor="#f8d78a"/>
                <stop offset=".88" stopColor="#ffefbf"/><stop offset="1" stopColor="#c78849"/>
            </linearGradient>
            <radialGradient id={id+'ink'} cx=".7" cy=".8" r=".8">
                <stop stopColor="#9fbacf"/><stop offset=".46" stopColor="#3a608e"/><stop offset="1" stopColor="#18294c"/>
            </radialGradient>
            <clipPath id={id+'night'}><circle r="94"/></clipPath>
        </defs>
        <g transform="translate(170 143)">
            <g fill="none" stroke={metal}>
                <circle r="113"/><circle r="110" strokeWidth=".65"/>
                <circle r="103" strokeWidth="3.5" strokeDasharray="1 2"/>
                <circle r="97" strokeWidth="1.7"/>
                {times(12).map(i=><g key={i} transform={'rotate('+i*30+')'}>
                    <path d="M-31-109Q-8-115 0-134Q8-115 31-109M-19-113Q-4-113 0-121Q4-113 19-113" strokeWidth=".9"/>
                    <path d="M0-118Q-5-110-14-116Q-17-120-13-122Q-7-124-7-119M0-118Q5-110 14-116Q17-120 13-122Q7-124 7-119" strokeWidth=".85"/>
                    <path d="M0-134-3-128 0-123 3-128Z" fill={metal}/>
                    <path d="M0-111-2-105 0-98 2-105Z" fill="#ffe1a1"/>
                    <circle cy="-136" r="1.6" fill="#ffd691"/>
                    <g transform="rotate(15)">
                        {i%2?<Crystal x={0} y={-120} size={.38}/>:<path d={star} transform="translate(0 -119) scale(.68)" fill={metal}/>}
                    </g>
                </g>)}
            </g>
            <g clipPath={'url(#'+id+'night)'}>
                <circle r="94" fill={'url(#'+id+'ink)'}/>
                <g stroke="#fff3c6" strokeWidth=".64" opacity=".55" fill="none">
                    <ellipse rx="132" ry="56" transform="rotate(-28)"/>
                    <ellipse rx="153" ry="56" transform="rotate(17)"/>
                    <path d="M-99-16Q-15-78 68-31T150-20"/>
                </g>
                {times(54).map(i=><circle key={i} cx={(i*53)%192-95} cy={(i*i*17+13*i)%148-94} r={i%4===0?1.25:.62} fill="#ffefb5"/>)}
                <path d="M-14-70A28 28 0 1 0 17-31A25 25 0 0 1-14-70" fill={metal}/>
                <path d={star} transform="translate(7 -55)" fill="#ffefd1"/>
                <path d={star} transform="translate(-55 -34) scale(.67)" fill="#f3bc74"/>
                <path d="M-95 16-60 43-28 27-1 52 35 15 61 38 95 10V100H-95Z" fill="#9ab9d5"/>
                <path d="M-99 29-52 58-26 39-8 55 10 40 31 54 64 29 94 18V96H-99Z" fill="#506e9a"/>
                <path d="M-96 17-60 43-28 27-1 52 35 15 61 38 95 10" fill="none" stroke="#f8e8c6" strokeWidth="2"/>
                <Pine x={-59} y={76} s={1.03}/><Pine x={-33} y={80} s={.69}/><Pine x={67} y={69} s={.83}/>
                <Pine x={54} y={75} s={.56}/><Pine x={31} y={90} s={.65}/>
                <path d="M-96 67Q-48 53 12 75T92 60V99H-96Z" fill="#1b2a4a" stroke={metal} strokeWidth="2"/>
                <path d="M-92 3C-58 57 21 1-18-3C-46-7-26 48 27-7" fill="none" stroke="#ffda96" strokeWidth="1.7" strokeDasharray="3 3"/>
                <g transform="translate(8 -12) rotate(-23) scale(1.16)"><Glider/></g>
            </g>
        </g>
    </svg>;
}

function Leaves(){
    return <svg className="fo-leaves" viewBox="0 0 108 108" aria-hidden="true">
        {['','matrix(0 1 1 0 0 0)'].map(transform=><g key={transform} transform={transform}>
            <path d="M3 103V19Q3 3 20 3H103M8 73Q20 35 55 31Q72 29 75 17Q75 9 65 11Q63 15 68 18M19 19Q51 8 54 20Q51 27 47 20" fill="none" stroke="#e9bd74" strokeWidth="1.2"/>
            <path d="M16 49Q28 16 44 19Q42 33 16 49M11 59Q6 40 16 29Q22 40 11 59M52 32Q58 13 64 19Q66 23 52 32M80 8 102 3 80 15 73 14Z" fill="#e2b876"/>
            <path d="M15 20Q22 12 36 10M20 42 38 23" fill="none" stroke="#835d44"/>
            {times(6).map(i=><circle key={i} cx={28+i*6} cy={7} r="1.4" fill="#fbe3a5"/>)}
        </g>)}
        <circle cx="20" cy="20" r="9" fill="#14305c" stroke="#ffdd94"/>
        <path transform="translate(20 20) scale(.74)" d={star} fill="#ffebb2"/>
    </svg>;
}

function Cottage({x,y,scale=1,red=false}:{x:number;y:number;scale?:number;red?:boolean}){
    return <g transform={'translate('+x+' '+y+') scale('+scale+')'}>
        <path d="M1 0V-32L22-51 44-32V0Z" fill={red?'#9b4755':'#42608a'}/>
        <path d="M43-32H69V0H43Z" fill="#202f54"/>
        <path d="M20-51H52L75-30H41Z" fill="#8aa7c3"/>
        <path d="M47-42V-55H55V-36Z" fill="#243559"/>
        <path d="M-5-31 21-56H56L75-30H69L52-51H28L48-30H39L21-46 2-28Z" fill="#fff5da"/>
        <path d="M8-14V-24H16V-14ZM27-14V-24H35V-14ZM17-31V-37H25V-31ZM48-13V-23H54V-13ZM60-13V-23H66V-13Z" fill="#ffcd75"/>
        <path d="M12-25V-13M31-25V-13M7-19H36" stroke="#69434f" fill="none" strokeWidth=".95"/>
    </g>;
}
function BellTower(){
    return <g transform="translate(177 0)">
        <path d="M-24 151V62H24V151Z" fill="#364c77"/>
        <path d="M-19 151V62H-5V151M-24 70H24V76H-24" fill="#7292b3"/>
        <path d="M-31 69Q-5 46 0 13Q8 48 31 69Z" fill="#1a2d55"/>
        <path d="M-29 69Q-6 46 0 13L-5 46-13 66Z" fill="#f3e7c9"/>
        <path d="M-30 69H30" stroke="#ffda91" strokeWidth="3"/>
        <path d={star} transform="translate(0 13) scale(.86)" fill="#ffdd8e"/>
        <circle cy="93" r="15" fill="#ffe9b2" stroke="#1b2d54" strokeWidth="3"/>
        {times(12).map(i=><path key={i} transform={'translate(0 93) rotate('+i*30+')'} d="M0-10V-12" stroke="#68464b" strokeWidth="1.4"/>)}
        <path d="M0 84V93L-2 87" stroke="#2b2848" strokeWidth="1.8" fill="none"/>
        <path d="M-15 134V117Q-11 109-7 117V134M-4 134V117Q0 109 4 117V134M7 134V117Q11 109 15 117V134" fill="#ffcc7e"/>
    </g>;
}

function Standees(){
    return <div className="fo-theatre" aria-hidden="true">
        <svg className="fo-range" viewBox="0 0 360 186">
            <path d="M3 170V95Q27 89 34 109L90 58 108 69 142 35 168 63 192 45 208 66 248 40 291 83 314 68 357 121V170Z" fill="#acc8e3"/>
            <path d="M34 110 91 56 109 67 142 32 174 63 194 43 208 66 248 36 290 80 314 67 354 111 311 79 300 95 276 86 242 52 250 74 238 68 207 93 193 62 181 80 146 49 153 70 130 55 107 81 99 72 76 93 88 71Z" fill="#fff8de"/>
            <path d="M4 122 54 88 72 104 120 69 151 98 194 76 218 94 246 69 288 99 321 87 356 119V172H4Z" fill="#6d8fb6"/>
            {times(21).map(i=><Pine key={i} x={17+16*i} y={128+i%3*6} s={.27+(i*17%13)*.025} c="#334b78"/>)}
        </svg>
        <svg className="fo-roofs" viewBox="0 0 360 186">
            <BellTower/>
            <Cottage x={68} y={139} scale={.88}/><Cottage x={112} y={151} scale={.75} red/>
            <Cottage x={202} y={154} scale={1.13} red/><Cottage x={273} y={153} scale={.83}/>
            <path d="M2 148Q43 110 105 136Q154 149 189 139T262 133T358 130V173H2Z" fill="#d4e4ec"/>
            <path d="M179 139Q232 140 196 150T164 165L194 173H115Q86 158 152 152T179 139" fill="#638ab9"/>
            <path d="M151 157H179M169 162H212M111 166H135M177 145H198" stroke="#fff2c8" fill="none"/>
        </svg>
        <svg className="fo-scape" viewBox="0 0 360 186">
            <Cottage x={46} y={164} scale={1.14} red/>
            <Pine x={321} y={154} s={1.4}/><Pine x={293} y={161} s={1.04}/><Pine x={268} y={163} s={.85}/>
            <Pine x={34} y={166} s={1.46}/><Pine x={112} y={164} s={.7}/>
            <path d="M108 173V150Q166 131 237 150V173H224C224 144 120 144 120 173Z" fill="#283960" stroke="#f2d597" strokeWidth="2"/>
            <path d="M107 150Q166 131 237 150" stroke="#f8f8ea" strokeWidth="6" fill="none"/>
            <path d="M0 139Q92 162 178 174Q305 138 360 145V186H0Z" fill="#fff3d9"/>
            <path d="M0 155Q81 160 178 174Q260 153 360 152V186H0Z" fill="#e4cfaa"/>
            <path d="M0 158Q84 162 178 175Q251 156 360 156V186H0Z" fill="#f8ebd1"/>
        </svg>
        <svg className="fo-flight" viewBox="0 0 360 186">
            <path d="M24 48Q34 18 63 36C111 67 134 23 103 19S84 65 135 38" fill="none" stroke="#ecce94" strokeWidth="1.3" strokeDasharray="3 3"/>
            <g transform="translate(112 34) rotate(-19) scale(.73)"><Glider/></g>
            <Crystal x={280} y={35} size={.62}/><Crystal x={56} y={63} size={.43}/>
        </svg>
    </div>;
}

type GreetingProps={text:string;title:string;name:string;children?:React.ReactNode};
export function Greeting({text,title,name,children}:GreetingProps){
    const [open,unfold]=useState(still);
    const cover=useRef<HTMLButtonElement>(null);
    const heading=useRef<HTMLHeadingElement>(null);
    const started=useRef(false);
    const id=useId();
    useLayoutEffect(()=>{
        if(!started.current) return;
        const focus=open?heading.current:cover.current;
        focus?.focus({preventScroll:true});
        focus?.parentElement?.scrollIntoView({block:'start',behavior:'auto'});
    },[open]);
    function toggle(){
        started.current=true;
        unfold(v=>!v);
    }
    return <div className="fo-book" data-unfold={open}>
        <button type="button" className="fo-cover" ref={cover} data-paper="open" aria-expanded={open}
            aria-label={'打开贺卡，'+title} aria-controls={id} disabled={open} aria-hidden={open} onClick={toggle}>
            <Leaves/><Leaves/><Leaves/><Leaves/>
            <Foil/>
            <strong>{title}</strong>
            <span className="fo-lift">打开贺卡 <span aria-hidden="true">›</span></span>
        </button>
        <article className="fo-folio" id={id} hidden={!open}>
            {open&&<>
                <Standees/>
                <h2 ref={heading} tabIndex={-1}>{title}</h2>
                <div className="fo-reading">
                    {text.split(/\r?\n+/).filter(p=>p.trim()).map((p,i)=><p key={i}>{p}</p>)}
                </div>
                <button type="button" className="fo-colophon" data-paper="close" onClick={toggle} aria-label="合上贺卡">
                    <svg viewBox="0 0 90 36" aria-hidden="true">
                        <path d="M1 27Q25 7 31 17T9 21Q14 35 51 20" fill="none" stroke="#94673c" strokeDasharray="2 3"/>
                        <g transform="translate(40 13) rotate(-13) scale(.73)"><Glider/></g>
                    </svg>
                    <span>同行　<bdi>{name}</bdi></span>
                </button>
            </>}
        </article>
        {open && children}
    </div>;
}
