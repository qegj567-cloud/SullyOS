import React,{useEffect,useRef,useState} from 'react';
import type {Trip} from './trip';
import './paper.css';

const indexes=[0,1,2];
export function Imprint({n}:{n:number}){
    return <svg className="nt-imprint" viewBox="-36 -36 72 72" aria-hidden="true">
        <circle r="30" fill="none" stroke="currentColor" strokeWidth="2.2" strokeDasharray="94 1 40 2 51"/>
        <circle r="26.5" fill="none" stroke="currentColor" strokeWidth=".9"/>
        {Array.from({length:12},(_,k)=><circle key={k} r={k%3?.7:1.4} cy="-23" fill="currentColor" transform={'rotate('+(k*30)+')'}/>)}
        <g fill="currentColor">
            {n===1?<path fillRule="evenodd" d="M-20-6 20-17 9 17 -1 8 -8 15 -9 0Z M-13-5 -8-2 12-12Z M-5 7 -2 3 11-9 -6 1Z M2 4 8 11 15-9Z"/>:
              n===2?<path fillRule="evenodd" d="M-17-6L0-17 17-6V14H-17ZM-12-3V3H-2V-3ZM2-3V3H12V-3ZM-12 6V10H-2V6ZM2 6V10H12V6Z"/>:
              <path d="M0-21 4-8 14-12 9-2 20 2 7 5 10 16 0 10 -10 16 -7 5 -20 2 -9-2 -14-12 -4-8Z"/>}
        </g>
    </svg>
}
// This is the same ticket that comes back at the sound of the bell.
export function Passport({round,compact=false}:{round:number;compact?:boolean}){
    return <div className={'nt-stub'+(compact?' compact':'')} aria-label={'夜游票 · 盖章 '+round+' / 3'}>
        <span>平安夜<br/>双人票</span>
        {indexes.map(i=><span key={i} className="nt-station">{i<round?<Imprint n={i+1}/>:['Ⅰ','Ⅱ','Ⅲ'][i]}</span>)}
    </div>;
}

function Counter(){
    return <svg className="nt-desk" viewBox="0 0 400 142" aria-hidden="true">
        <defs>
            <linearGradient id="nt-gilt" x1="0" x2="0.8" y1="0" y2="1">
                {['#975024','#ffe6a7','#b47b3c','#ffdea1','#97502b'].map((v,i)=><stop key={i} offset={i/4} stopColor={v}/>)}
            </linearGradient>
            <radialGradient id="nt-lamp"><stop stopColor="#ffc87b" stopOpacity=".86"/><stop offset="1" stopColor="#ffab5b" stopOpacity="0"/></radialGradient>
            <linearGradient id="nt-metal" x2="0" y2="1"><stop stopColor="#38716e"/><stop offset=".2" stopColor="#24454b"/><stop offset="1" stopColor="#0e2330"/></linearGradient>
        </defs>
        <path fill="#0b1722" d="M24 143V116Q24 100 41 95V51Q41 19 74 19H326Q359 19 359 52V95Q379 100 379 116V143Z"/>
        <path fill="url(#nt-metal)" stroke="url(#nt-gilt)" strokeWidth="3" d="M44 95V52Q44 23 74 23H326Q356 23 356 52V95Z"/>
        <path fill="#162e3a" stroke="#d9bb7b" d="M72 80V49L91 31H309L328 49V80L306 88H94Z"/>
        <g fill="#edcb87" textAnchor="middle">
            <text x="203" y="65" fontSize="23" letterSpacing="4" fontWeight="600">平安夜登记处</text>
            <path d="M133 74H267L238 75H162Z" />
            <path d="M173 26H227L207 24L201 18L194 24Z"/>
        </g>
        {[0,1].map(i=><g key={i} transform={i?'translate(400)scale(-1 1)':''}>
            <path d="M95 38Q73 49 85 73L91 57L106 56Z" fill="#b5844e"/>
            <path d="M96 45Q98 55 105 57Q98 60 96 71Q94 59 86 57Q94 55 96 45Z" fill="#ffeebe"/>
            <path d="M31 97V89L38 87V68L28 41H59L50 68V88L56 91V97Z" fill="url(#nt-gilt)"/>
            <path d="M23 41L41 22V14H46V21L64 41Z" fill="#18364a"/>
            <path d="M24 40L40 20L56 31L43 27Z" fill="#f3edd9"/>
            <path d="M35 44L40 64H47L54 44Z" fill="#fff6c0"/>
            <circle cx="44" cy="55" r="50" fill="url(#nt-lamp)"/><circle cx="44" cy="54" r="7" fill="#fff7c1"/>
            {Array.from({length:13},(_,n)=><g key={n} transform={'translate('+(21+n*9)+' '+(85-4*Math.cos(n))+') rotate('+(n*35)+')'}>
                <path fill={n%2?'#41725c':'#255042'} d="M0 0L-9-3L-5-6L-13-12L-9-14L-15-22L-3-17L-2-20L3-12L5-15Z"/>
                {n%3===0&&<><circle r="5" fill="#982b38"/><circle cx="-1" cy="-2" r="1.5" fill="#ff9b75"/></>}
            </g>)}
        </g>)}
        <rect x="13" y="94" width="374" height="40" rx="8" fill="url(#nt-metal)" stroke="#bf9257" strokeWidth="1.1"/>
        <rect x="8" y="93" width="384" height="9" rx="4.5" fill="url(#nt-gilt)"/>
        <rect x="34" y="112" width="332" height="18" rx="8" fill="#07111b" stroke="url(#nt-gilt)" strokeWidth="3"/>
        {[23,377].map(x=><g key={x}><circle cx={x} cy="117" r="4.3" fill="url(#nt-gilt)"/><path d={'M'+(x-2)+' 115l4 4'} stroke="#794326" strokeWidth="1.4"/></g>)}
    </svg>;
}

function Handle(){
    return <svg viewBox="0 0 80 91" aria-hidden="true" className="nt-handle">
        <defs><linearGradient id="nt-cherry">{['#431525','#903a32','#d68a62','#943834','#581e28','#360f19'].map((v,i)=>
            <stop key={i} offset={i/5} stopColor={v}/>)}</linearGradient></defs>
        <ellipse cx="40" cy="81" fill="#663f3480" rx="37" ry="8"/>
        <path fill="url(#nt-cherry)" d="M22 56C53 39 17 35 21 17C24-2 56-2 59 17C64 36 27 39 58 56Z"/>
        <ellipse cx="34" cy="10" rx="8" ry="3" fill="#ffc793a1"/>
        <path fill="url(#nt-gilt)" d="M28 33H52V38H28ZM19 53H61V62H19Z"/>
        <path fill="#4a1921" d="M4 65H76V79Q40 88 4 79Z"/>
        <path fill="url(#nt-cherry)" d="M6 59Q40 54 74 59L77 74Q40 81 3 74Z"/>
        <path fill="#e6b479" d="M5 68Q40 75 75 68V70Q40 77 5 70Z"/>
    </svg>;
}

export function Registration({t,name,user,pull,object,go,ring}:{t:Trip;name:string;user:string;pull:()=>void;object:()=>void;go:()=>void;ring:()=>void}){
    const from=useRef<number|undefined>(undefined);
    const [punch,press]=useState(false);
    const done=useRef(go);done.current=go;
    useEffect(()=>{
        if(!punch)return;
        const timer=window.setTimeout(()=>done.current(),matchMedia('(prefers-reduced-motion: reduce)').matches?80:570);
        return()=>clearTimeout(timer);
    },[punch]);
    const pullDown=()=>{if(!t.folded){ring();pull()}};
    return <section className={'nt-counter'+(t.folded?' out':'')+(punch?' punched':'')}>
        <Counter/>
        <div className="nt-copy">
            <div className="nt-permit">
                <div className="nt-line"><b>临窗咖啡馆</b><span>№ 1224</span></div>
                <div className="nt-guests">{user}　×　{name}</div>
                <div className="nt-memo">{t.slip}</div>
                {t.folded&&<p className="ng-ticket-promise">今晚逛一两家店，看看 {name} 眼中的你。</p>}
                {t.folded&&<div className="nt-signed">签发　<i>{name}</i></div>}
            </div>
            {t.folded?<Passport round={punch?1:0}/>:<button type="button" className="nt-tug" data-act="pull" onClick={pullDown}
                onPointerDown={e=>{from.current=e.clientY;e.currentTarget.setPointerCapture?.(e.pointerId)}}
                onPointerMove={e=>{if(from.current!==undefined)e.currentTarget.style.setProperty('--drag',Math.max(0,Math.min(35,e.clientY-from.current))+'px')}}
                onPointerCancel={e=>{from.current=undefined;e.currentTarget.style.removeProperty('--drag')}}
                onPointerUp={e=>{if(from.current!==undefined&&e.clientY-from.current>19)pullDown();from.current=undefined;e.currentTarget.style.removeProperty('--drag')}}>
                抽出双人票　↓</button>}
        </div>
        {t.folded&&<div className="nt-bench">
            <button type="button" data-act="street" className="nt-press" onClick={()=>{if(!punch){press(true);ring()}}} disabled={punch}>
                <Handle/><b>{punch?'第一枚印章':'盖章，选第一站'}</b>
            </button>
            {!t.answer&&<button type="button" className="nt-question" data-act="object" onClick={object} disabled={punch}>这谁写的？我要抗议</button>}
        </div>}
    </section>;
}

export function Parcel({name,local,onUnwrap}:{name:string;local:boolean;onUnwrap:()=>void}){
    const [open,lift]=useState(false);
    const take=useRef(onUnwrap);take.current=onUnwrap;
    useEffect(()=>{
        if(!open)return;
        const timer=setTimeout(()=>take.current(),matchMedia('(prefers-reduced-motion:reduce)').matches?60:540);
        return()=>clearTimeout(timer);
    },[open]);
    return <button type="button" className={'nt-parcel'+(open?' lifted':'')} disabled={open} data-act="unwrap" onClick={()=>lift(true)}>
        <svg viewBox="0 0 320 245" aria-hidden="true">
            <defs>
              <linearGradient id="nt-bag" x2="0.94" y2=".24"><stop stopColor="#efd6a4"/><stop offset=".64" stopColor="#fff0c8"/><stop offset="1" stopColor="#caaa74"/></linearGradient>
              <linearGradient id="nt-silk" x2=".91" y2=".16"><stop stopColor="#812432"/><stop offset=".44" stopColor="#dd6350"/><stop offset="1" stopColor="#8f2334"/></linearGradient>
            </defs>
            <ellipse cx="161" cy="216" rx="113" ry="18" fill="#050d22" opacity=".48"/>
            <path fill="#8d6643" d="M59 204L75 70 121 51 254 66 266 201 214 221Z"/>
            <path fill="url(#nt-bag)" d="M59 204L75 70 214 83 215 221Z"/>
            <path fill="#b7945e" d="M213 81L254 66 265 200 215 221Z"/>
            <path fill="#614636" d="M75 70L121 51 254 66 214 83Z"/>
            <path fill="#9f7145" d="M245 205L232 80 251 64Z"/>
            <path d="M59 194L215 211M61 189L215 206M69 106L215 118" stroke="#8f6845" fill="none"/>
            <g transform="translate(141 155) rotate(6)">
                <circle r="41" stroke="#b99360" fill="none" strokeWidth="1.4"/>
                <path fill="#275353" d="M0-36L-16-10H-10L-25 10H-18L-30 26H-5V33H4V26H28L16 8H23L10-11H16Z"/>
                {indexes.map(i=><circle key={i} r="3.5" cx={-11+i*9} cy={12-i*11} fill="#df994b"/>)}
            </g>
            <g className="nt-bow">
                <path fill="url(#nt-bag)" d="M70 66L124 47 256 62 217 80 220 114 64 101Z"/>
                <path fill="url(#nt-silk)" d="M140 77Q106 99 104 148L89 136L74 143Q71 123 140 71Q198 98 211 141L190 134L181 148Q182 116 140 77Z"/>
                <path fill="url(#nt-silk)" fillRule="evenodd" d="M143 79C5 76 93 -49 143 65C224-33 267 101 143 79M132 65Q77 7 92 54Q97 68 132 65M154 64Q214 11 202 61Q181 72 154 64"/>
                <rect x="130" y="60" rx="9" width="27" height="26" fill="url(#nt-silk)"/>
                <path d="M166 119Q167 79 142 74" stroke="#e6bf84" strokeWidth="2.6" fill="none"/>
                <g transform="translate(169 114) rotate(-14)">
                    <path d="M-13 8L0-4 13 8V48H-13Z" fill="#fff6e2"/>
                    <circle cy="7" r="3" fill="#ad7c4e"/>
                    <path fill="#a63d44" d="M0 37C-23 15-3 17 0 23C8 10 17 23 0 37"/>
                </g>
            </g>
        </svg>
        <span>{local?'现在拆开 · 使用本地回礼':'解开'+name+'系的蝴蝶结'}</span>
    </button>;
}

export function FinalTicket({kind,marked,children}:{kind:NonNullable<Trip['ending']>;marked:boolean;children:React.ReactNode}){
    return <>
        <svg className="nt-etch" viewBox="0 0 60 46" aria-hidden="true">
            <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                {kind==='again'?<>
                    <path d="M10 19L12 10H48L50 19Q47 25 42 20Q38 25 34 20Q30 25 26 20Q22 25 18 20Q13 25 10 19ZM13 23V39H47V23M26 38V26H35V38M19 9V5H41V9M18 20L20 11M26 20L27 11M34 20L33 11M42 20L40 11"/>
                    <path fill="currentColor" d="M17 27H21V32H17ZM40 27H44V32H40Z"/>
                </>:kind==='minute'?<>
                    <circle cx="30" cy="23" r="19"/><circle cx="30" cy="23" r="15.4" strokeDasharray="1 3"/>
                    <path d="M30 12V23L38 30M8 18H3M57 18H52M10 10L7 7M50 10L53 7"/>
                    <circle cx="30" cy="23" r="2" fill="currentColor"/>
                </>:kind==='tomorrow'?<>
                    <path d="M12 39H45M23 37V20M17 10L23 4L29 10ZM18 11L20 20H26L28 11M20 24H26M46 33L39 39L32 33C27 26 35 23 39 28C44 22 50 27 46 33Z"/>
                    <path d="M43 4A9 9 0 1 0 51 16Q39 17 43 4Z" fill="currentColor"/>
                </>:<>
                    <path d="M9 10H51V37H9ZM10 11L30 26L50 11M10 36L23 21M49 36L37 21"/>
                    <path fill="currentColor" d="M30 31C12 21 27 16 30 21C35 15 46 21 30 31"/>
                </>}
            </g>
        </svg>
        <span>{children}</span>
        {marked&&<i className="nt-chosen" aria-hidden="true">选定</i>}
    </>;
}
