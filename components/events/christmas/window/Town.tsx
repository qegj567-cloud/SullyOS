import React from 'react';
import {windowLightSvg} from './WindowLight';
import {placeNames,type Place} from './stalls';
import {teasers} from './WinterWords';
import {available,type Trip} from './trip';

const trinkets=['金色星星','玻璃爱心','银铃铛','蝴蝶结','小雪人','月亮'];
export function Charm({i}:{i:number}){
    return <g stroke="#653f2a" strokeWidth="1.2" strokeLinejoin="round" fill="#ffda92">
        {i===0?<path d="M0-12 3-4 12-3 5 3 7 11 0 7-7 11-5 3-12-3-3-4Z"/>:
        i===1?<path fill="#ef9cae" d="M0 10C-28-10-6-16 0-6 8-16 27-10 0 10Z"/>:
        i===2?<><circle cy="8" r="4"/><path fill="#e1eaff" d="M-11 7Q-7 4-7-3A7 7 0 0 1 7-3Q7 4 11 7Z"/></>:
        i===3?<><path fill="#f2acb8" d="M0-2C-18-18-18 9-3 1L-9 10 -2 9 0 2 3 9 9 10 3 1C18 9 18-18 0-2Z"/><circle r="3"/></>:
        i===4?<><circle fill="#eff5ff" cy="4" r="9"/><circle fill="#eff5ff" cy="-6" r="6"/><path stroke="#ae3b4d" strokeWidth="3" d="M-5 0H6L9 6"/><path d="M-2-7h1M2-7h1"/></>:
        <path d="M6-11C-12-10-1 9 11 2A11 11 0 1 1 6-11Z"/>}
    </g>;
}
export function Tree({decor}:{decor:number[]}){
    return <svg className="wn-tree" viewBox="0 0 330 202" role="img" aria-label={'树上挂着'+decor.map(i=>trinkets[i]).join('、')}>
        <defs><radialGradient id="wn-glow"><stop stopColor="#fff4c9"/><stop offset=".24" stopColor="#ebcc80" stopOpacity=".7"/><stop offset="1" stopColor="#ffcf62" stopOpacity="0"/></radialGradient></defs>
        <path d="M35 190Q80 162 165 179T295 189Q135 210 35 190" fill="#a3bbeb" opacity=".42"/>
        {[0,1].map(i=><g key={i} transform={'translate('+(i?330:0)+' 0) scale('+(i?-1:1)+' 1)'} opacity=".88">
            <path fill="#1c3164" stroke="#9bb0df" d="M88 138V100L110 73 132 100V138M48 172V138L68 119 88 138V181"/>
            <path d="M46 139L68 116 88 137 M83 104L110 71 131 97" stroke="#d3dffa" strokeWidth="4" fill="none"/>
            <path d="M59 145v9m7-9v9m10 2v8m19-55v10m6-10v10" stroke="#f7cf87" strokeWidth="4"/>
        </g>)}
        <path d="M165 143V187" stroke="#aa7753" strokeWidth="15"/>
        {[2,1,0].map(i=><g key={i} transform={'translate(165 '+(i*34+21)+') scale('+(1+i*.24)+' 1)'}>
            <path d="M0 0Q-12 33-62 80Q-47 81-36 75L-42 85Q-12 80 0 87Q12 80 42 85L36 75Q47 81 62 80Q12 33 0 0" stroke="#132343" fill={['#2d6380','#254d70','#1a385b'][i]}/>
            <path d="M-57 76Q-53 76-36 71L-39 81Q-15 75 0 82Q15 75 39 81L36 71Q53 76 57 76" stroke="#c3d8f0" fill="none" strokeWidth="3"/>
        </g>)}
        {[0,1,2].map(i=><g key={i} transform={'translate(165 '+(70+i*35)+')'}>
            <path d={'M-'+(24+i*20)+' 0 Q0 25 '+(24+i*20)+' 0'} stroke="#e9c778" fill="none"/>
            {[-1,-.5,0,.5,1].map(t=><g key={t} transform={'translate('+t*(24+i*20)+' '+13*(1-t*t)+')'}>
                <circle r="10" fill="url(#wn-glow)"/><circle r="2" fill="#fff4c2"/></g>)}
        </g>)}
        <circle cx="165" cy="25" r="35" fill="url(#wn-glow)"/><g transform="translate(165 25) scale(1.38)"><Charm i={0}/></g>
        {decor.map((d,j)=><g className="wn-hung" key={d} transform={'translate('+[[164,64],[138,101],[191,109],[125,142],[166,151],[214,146]][j]+')'}><Charm i={d}/></g>)}
        {[0,1].map(i=><g key={i} transform={i?'translate(186 164) rotate(6)':'translate(93 158) rotate(-8)'}>
            <path fill={i?'#92445f':'#385eaa'} stroke="#f4dc99" d="M0 0h42v27H0Z"/><path d="M0 7H42M21 0V27" stroke="#f0cb89" strokeWidth="5"/>
            <g transform="translate(21 -2)"><Charm i={3}/></g></g>)}
    </svg>;
}



function Fir({x,y,s=1}:{x:number;y:number;s?:number}){
    return <g transform={'translate('+x+' '+y+') scale('+s+')'}>
        <path fill="#132933" d="M-4-20h8V2h-8Z"/>
        {[0,1,2,3].map(n=><g key={n} transform={'translate(0 '+(-16-19*n)+') scale('+(1-n*.145)+')'}>
            <path fill={n%2?'#20464c':'#16393e'} d="M0-54Q-11-19-32 1L-13-3-16 5 0-2 17 5 11-3 34 2Q14-18 0-54"/>
            <path fill="#a3c5d2" d="M0-54Q-14-18-32 1L-16-8-15-4 -6-11 4-10 12-13 27-6Q10-29 0-54"/>
            <path fill="#d9e2e1" d="M0-54L-22-12-6-22-8-16 3-23 14-21Z"/>
            {[0,1,2].map(i=><circle key={i} cx={-13+i*12} cy={i%2?-1:-6} r={1.4+i*.35} fill={i===1?'#de8162':'#ffd08c'}/>)}
        </g>)}
    </g>;
}
const inks=['#783d38','#305555','#92453b','#506078','#4f383f','#274250'];
function House({i=0,x=0,y=0,s=1}:{i?:number;x?:number;y?:number;s?:number}){
    const c=inks[i%6],r=i%2;
    return <g transform={'translate('+x+' '+y+') scale('+s+')'}>
        <path fill="#162b42" d="M-50 1V-72L-2-113 51-72V1Z"/>
        <rect x="19" y="-111" width="11" height="31" fill={c}/><rect x="16" y="-114" width="17" height="6" rx="2" fill="#dee8e5"/>
        <path fill={c} d="M-44 0V-71L0-109 44-71V0Z"/>
        <path d="M-55-66L-2-119Q1-122 5-118L56-67 49-64 1-106-48-63Z" fill="#d6e4ea"/>
        <path d="M-46-67L-2-108 48-66 43-63 0-99-45-61Z" fill="#728590"/>
        <path fill="#14252d" opacity=".21" d="M5-96L44-60V0H25L25-64Z"/>
        <circle r="11" cy="-80" fill="#122a38"/><circle r="8" cy="-80" fill="#ffdb9e"/>
        <path d="M0-88v16M-8-80H8" fill="none" stroke={c} strokeWidth="2"/>
        {[-27,0,27].map((d,n)=><g key={d} transform={'translate('+d+' -50)'}>
            <rect x="-9" y="-12" width="18" height="21" fill="#132b3e"/>
            <rect x="-7" y="-10" width="14" height="17" fill={n===1&&r?'#596573':'#ffc577'}/>
            <path d="M-6-10L-6 6 6-9Z" fill="#ffdfaa" opacity=".54"/>
            <path d="M0-10V8M-8-4H8" fill="none" stroke={c} strokeWidth="1.8"/>
            <rect x="-11" y="8" width="22" height="3" rx="1" fill="#b9ced4"/>
        </g>)}
        <path fill="#102836" d="M-41-32H41V0H-41Z"/>
        <rect x="-35" y="-25" width="70" height="20" fill="#ffd694"/>
        {[-28,-12,12,28].map(j=><rect key={j} x={j} y="-29" width="2" height="26" fill="#aa613d"/>)}
        <path fill={r?'#163d41':'#902e28'} d="M-10-28H10V0H-10Z"/><rect x="-7" y="-22" width="14" height="13" rx="4" fill="#f6ae62"/>
        <circle r="1.5" cx="7" cy="-6" fill="#ffcc60"/>
        {Array.from({length:9},(_,j)=><path key={j} transform={'translate('+(-45+j*10)+' -36)'} fill={j%2?'#ecdbb3':r?'#357467':'#b4443e'} d="M1 0h9l1 11q-5 7-11 0Z"/>)}
        <rect x="-48" y="-38" height="5" width="96" rx="2" fill="#e1eaef"/>
        <path d="M-47 0Q-50-7-26-3T0-2Q29-5 53-2V2H-47Z" fill="#ccdae2"/>
    </g>;
}
export function Night({wide=false}:{wide?:boolean}){
    return <svg viewBox="0 0 420 420" className="wn-night" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
            <linearGradient id="wn-sky" x2="0" y2="1"><stop stopColor="#0b1f39"/><stop offset=".51" stopColor="#4a627d"/><stop offset="1" stopColor="#c89873"/></linearGradient>
            <linearGradient id="wn-ice" x2="0" y2="1"><stop stopColor="#96aebc"/><stop offset="1" stopColor="#2a4255"/></linearGradient>
            <radialGradient id="wn-lantern"><stop stopColor="#ffdf95" stopOpacity=".97"/><stop offset="1" stopColor="#ffac46" stopOpacity="0"/></radialGradient>
        </defs>
        <path d="M0 0H420V420H0Z" fill="url(#wn-sky)"/>
        <path d="M0 136L55 109 107 138 176 87 253 134 270 126 350 156 420 103V288H0Z" fill="#475878"/>
        <g opacity=".56">{[0,1,2,3,4,5,6,7,8].map(i=><House i={i} x={i*56-6} y={212-(i%3)*12} s={.65+(i%3)*.1} key={i}/>)}</g>
        <g transform="translate(222 168)"><path fill="#afb9bf" d="M-13-40H13V35H-13Z"/><path d="M-16-40L0-89 16-40" fill="#24344a"/><circle cy="-28" r="9" fill="#f9d286"/><path d="M-3-32L0-28 0-36" fill="none" stroke="#895740" strokeWidth="1.4"/></g>
        <path d="M0 217Q160 197 329 214T420 210V420H0Z" fill="url(#wn-ice)"/>
        <path d="M199 215C291 277 94 263 164 421L345 421C222 304 353 284 223 215Z" fill="#afc0ce" opacity=".45"/>
        {[0,1,2,3,4].map((i)=><House key={i} i={i} x={[12,105,174,300,397][i]} y={[257,241,226,236,259][i]} s={[1.3,.92,.63,.78,1.24][i]}/>)}
        {[0,1,2,3,4,5,6,7].map(i=><Fir key={i} x={[42,6,95,157,330,362,395,420][i]} y={[278,307,261,242,256,277,318,334][i]} s={[1.4,1.78,.7,.45,1,1.35,1.6,2.1][i]}/>)}
        {[[122,283,1.1],[299,268,.78],[210,233,.46]].map(([x,y,s])=><g key={x} transform={'translate('+x+' '+y+') scale('+s+')'}>
            <ellipse rx="25" ry="5" fill="#455369" opacity=".6"/>
            <path d="M-6 0L-2-16V-64L-8-66-11-88H11L8-66 2-64V-16L6 0Z" fill="#102736"/>
            <circle cy="-77" r="54" fill="url(#wn-lantern)"/><path d="M-7-84H7L5-69H-5Z" fill="#ffebaf"/>
            <path d="M-15-88L0-99 15-88Z" fill="#e0e8ed"/>
        </g>)}
        {!wide&&<g opacity=".75"><path d="M-12 368Q130 345 299 383T425 357V420H0Z" fill="#90afc3"/><path fill="#ced7dd" d="M0 391Q137 345 370 399L420 403V420H0Z"/></g>}
        {Array.from({length:106},(_,i)=><circle className="wn-snow" key={i} cx={(i*193+7)%421} cy={(i*i*89+i*67)%426-23} r={.7+(i%5)*.43} fill="#fff6df" style={{animationDelay:(-i*.713)+'s',animationDuration:(3+i%7)+'s'}} opacity={.3+i%6*.1}/>)}
    </svg>
}
export function Frame({children,inside=true}:{children:React.ReactNode;inside?:boolean}){
    return <div className={'wn-frame'+(inside?'':' wn-outside')}>
        <div className="wn-scene" aria-hidden="true">
            <img width="1080" height="1080" alt="" draggable={false} src={windowLightSvg()}/>
            <div className="wn-flurry">{Array.from({length:23},(_,i)=><i key={i} style={{left:(i*43%97+1)+'%',top:(i*i*23%89+1)+'%',animationDelay:(-i*.78)+'s',animationDuration:(5+i%5)+'s'}}/>)}</div>
        </div>
        <svg viewBox="0 0 400 400" className="wn-trim" aria-hidden="true">
                {[0,1,2,3].map(i=><g key={i} transform={['','translate(400)scale(-1 1)','translate(0 400)scale(1 -1)','translate(400 400)scale(-1)'][i]}>
                    <path fill="#132344" d="M-7-7H84C26-6 0 31 0 80H-7Z"/>
                    <path fill="none" stroke="#ffe7bd" strokeWidth="1.3" d="M-4 92Q-7 14 61 0Q72-3 94-4"/>
                    <path fill="#f3d298" d="M-4-4H43Q8 4-4 43ZM13 15Q16 5 24 5Q22 12 13 15M5 23Q1 15 7 8Q11 13 5 23M27 7Q26-1 39 0Q35 6 27 7"/>
                    <path fill="#fff1cc" d="M21 8Q22 21 31 22Q22 23 21 36Q20 23 11 22Q20 21 21 8"/>
                    <circle cx="5" cy="59" r="1.6" fill="#ffdfa7"/><circle cx="58" cy="5" r="1.6" fill="#ffdfa7"/>
                </g>)}
        </svg>
        {children}
    </div>
}
// Five shopfronts fold out of the same snowy pavement.
function Storefront({place}:{place:Place}){
    const bulbs=(n:number,y:number,span:number)=>Array.from({length:n},(_,i)=>
        <circle key={i} cx={span*(i/(n-1)-.5)} cy={y} r={1.6} fill={i%2?'#ffd280':'#fff9ce'}/>);
    const stage=place==='theatre';
    return <svg viewBox="-80 -135 160 146" aria-hidden="true">
        <ellipse cy="2" rx="77" ry="8" fill="#a3c1cd" opacity=".65"/>
        <ellipse cy="3" rx="57" ry="5" fill="#264656"/>
        {place==='shop'?<>
            <House i={0}/>
            <rect x="-7" y="-101" width="14" height="102" fill="#a3273b"/>
            <path fill="#d33e45" d="M0-103C-36-149-52-91 0-103C43-82 47-142 0-103"/>
            <path fill="#811e30" d="M-3-104Q-40-116-26-104L-3-101M3-104Q39-116 27-104L4-101"/>
            <rect x="-6" y="-109" width="12" height="11" rx="3" fill="#ffcd7a"/>
            {[-32,32].map(x=><g key={x} transform={'translate('+x+' -13)'}><rect x="-11" y="-7" width="22" height="19" fill="#cb3539"/><path d="M-13-8H13V-4H-13ZM-2-9H2V12H-2Z" fill="#f5c47d"/></g>)}
        </>:place==='portrait'?<>
            <path d="M-50 0V-52A50 50 0 0 1 50-52V0Z" fill="#235451"/>
            <path d="M-57-48C-59-124 59-124 57-48Q47-61 40-57C35-111-40-100-41-55Z" fill="#cfe5ea"/>
            <path d="M-34 0V-52A34 34 0 0 1 34-52V0Z" fill="#0f222e"/>
            <path d="M-28-4V-49H28V-4Z" fill="#ffcf83"/>
            {[-1,1].map(x=><g key={x} transform={'scale('+x+' 1)'}><path d="M0-55Q-3-25-32-21L-36-62ZM-32-21Q-7-18-7 0H-32" fill="#ac3431"/><path d="M-33-24H-20V-20H-33Z" fill="#fcc170"/></g>)}
            <rect x="-30" y="-88" width="60" height="37" rx="6" fill="#132431"/>
            <path d="M-18-85L-11-97H12L18-85M-30-79H30V-65H-30Z" fill="#dfaa63"/>
            {[17,13,9].map((r,i)=><circle key={r} r={r} cy="-70" fill={['#f6da98','#10232c','#457485'][i]}/>)}
            <circle cx="-4" cy="-75" r="3.5" fill="#fff6dc"/>
        </>:place==='cinema'?<>
            <path d="M-61 0V-79H-34V-96H-15V-107H15V-96H34V-79H61V0Z" fill="#234961"/>
            <rect x="-49" y="-39" width="98" height="39" fill="#edaa57"/>
            {[-35,-16,0,16,35].map(x=><rect key={x} x={x-2} y="-39" width="5" height="39" fill="#8c3731"/>)}
            <path d="M-70-72L0-60L70-72V-40L0-31L-70-40Z" fill="#ae3933"/>
            <path d="M-70-72L0-60L70-72L61-78H-61Z" fill="#e2eff2"/>
            <rect x="-48" y="-61" width="96" height="19" fill="#ffe3a2"/>
            <text y="-47" textAnchor="middle" fontFamily="Georgia" fontWeight="bold" fontSize="12" letterSpacing="3" fill="#912623">CINEMA</text>
            {bulbs(17,-38,116)}
            <circle cy="-97" r="26" fill="#c18242"/><circle cy="-98" r="24" fill="#ffda8f"/>
            {Array.from({length:5},(_,i)=><g key={i} transform={'translate(0 -98) rotate('+72*i+')'}><circle cy="-13" r="6" fill="#183446"/></g>)}
            <circle cy="-98" r="3" fill="#152735"/>
        </>:<>
            <path d="M-54 0V-75H54V0Z" fill={stage?'#9e3134':'#18453f'}/>
            <rect x="-41" y="-71" width="82" height="65" fill="#ffd388"/>
            <path d="M-46-79H46V-25Q4-29 0-68Q-1-28-46-27Z" fill={stage?'#bd4145':'#287264'}/>
            <path d="M-66-77L0-117 66-77Z" fill={stage?'#cb4741':'#d18a40'}/>
            {[-1,1].map(x=><g key={x} transform={'scale('+x+' 1)'}><path d="M-44-77L0-117-19-77Z" fill="#f7d59f"/><path d="M-64-77L0-119V-112L-54-77Z" fill="#dbe2df"/><rect x="-53" y="-69" width="6" height="64" fill="#ddb05b"/></g>)}
            <path d="M0-113V-133L26-127 0-121Z" fill="#c44236"/>
            <rect x="-65" y="-79" width="130" height="11" fill="#702a33"/>{bulbs(19,-74,121)}
            {stage?[-1,1].map(x=><g key={x} transform={'translate('+x*16+' -25) rotate('+x*14+')'}>
                <path d="M0 0V-29M-1 0V16" stroke="#532a2b" strokeWidth="2"/>
                <path d="M-13 10L-6-6H6L13 10Z" fill={x<0?'#175150':'#af3621'}/>
                <circle r="10" cy="-8" fill="#783522"/><path d="M-9-15L-7-23 0-17 8-23 9-15Z" fill="#783522"/>
                <circle r="1.8" cy="-9" cx={-4*x} fill="#fff4d5"/>
            </g>):<>
                <path d="M-18-47H18C17-18 6-24 4-18V-14H14V-9H-14V-14H-4V-18C-6-24-17-18-18-47Z" fill="#ad5823"/>
                <path d="M-15-45H12Q12-23 2-23Q-10-22-15-45" fill="#f0ac35"/>
                <g transform="translate(0 -36) scale(.63)"><Charm i={0}/></g></>}
            <path d="M-65 2V-4H-58V-9H58V-4H65V2" fill="#a6663e"/>
        </>}
        <path d="M-75 2Q-52-6-30 0Q-12 4 8 1Q35-4 51 0Q61-5 74 3Q28 9-75 2" fill="#e6eceb"/>
    </svg>
}
export function Street({run,onShop}:{run:Trip;onShop:(p:Place)=>void}){
    const can=available(run);
    return <div className="wn-street">
        <svg className="wn-chart" viewBox="0 0 330 500" preserveAspectRatio="none" aria-hidden="true">
            {can.length>=4&&<path d="M70 77C99 32 235 18 264 85 C282 111 183 117 165 167 S72 179 72 242 C72 321 261 168 254 237 Q260 342 168 359"
                stroke="#fbdd9f70" strokeWidth="1.6" strokeDasharray="3 6" strokeLinecap="round" fill="none"/>}
            {[0,1,2,3].map(i=><g key={i} transform={['','translate(330)scale(-1 1)','translate(0 500)scale(1 -1)','translate(330 500)scale(-1)'][i]}>
                <path fill="none" stroke="#e6c68d" strokeWidth="1" d="M4 62V24Q4 4 32 4H60M7 24Q23 24 24 7"/>
                <path fill="#e1c58f" d="M13 2Q14 14 24 14Q14 15 13 26Q12 15 3 14Q12 12 13 2"/>
                {[0,1,2,3].map(k=><g key={k} transform={'translate('+(8+k*12)+' '+(470-k*15)+') scale('+(.65+k*.16)+')'}>
                    <path fill="#e4e4da26" d="M0-26L-8-9H-5L-14 5H-7L-18 20H18L7 5H14L5-9H8Z"/>
                </g>)}
            </g>)}
        </svg>
        <div className="wn-lane">{can.map(p=>{
            const seen=run.visits.some(v=>v.place===p)||run.extra?.place===p;
            return <button type="button" key={p} data-shop={p} onClick={()=>onShop(p)}>
                <Storefront place={p}/>
                <b>{placeNames[p]}</b><span>{seen?'回到刚才那一刻':run.scripts[1]?.['hook.'+p]||teasers[p]}</span>
            </button>;
        })}</div>
    </div>;
}
