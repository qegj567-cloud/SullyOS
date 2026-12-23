import React,{useEffect,useId,useState} from 'react';
import './sill.css';
import {midnightLine} from './nightMoments';
import type {Trip} from './trip';
const captions=[
    '我拿纸袋接住一片从窗框上掉下来的雪。它很快就不见了。我把纸袋翻过来检查了一下。',
    '「我还以为钟不走了会很安静。结果隔壁那只勺子一直在跟杯子打架。」',
    '另一把椅子向这边挪了小半寸。过了一会儿，又挪回来一点。现在刚刚好。',
    '「对面那户人家在窗上也画了一笔。要不要假装没看见，免得他们不好意思？」'
];
// Two small props share the sill. Their controls never advance the story.
function Cocoa({level}:{level:number}){
    const id=useId();
    return <svg aria-hidden="true" viewBox="0 0 108 96">
        <defs>
            <linearGradient id={id+'cup'}>
                <stop stopColor="#702733"/><stop offset=".24" stopColor="#d24d4b"/><stop offset=".62" stopColor="#b03940"/><stop offset="1" stopColor="#591e32"/>
            </linearGradient>
            <linearGradient id={id+'plate'} x2=".2" y2="1">
                <stop stopColor="#fff5cf"/><stop offset="1" stopColor="#869ebf"/>
            </linearGradient>
            <clipPath id={id+'rim'}><ellipse cx="48" cy="34" rx="28" ry="6.2"/></clipPath>
        </defs>
        <ellipse cx="54" cy="83" rx="47" ry="7" fill="#030c22" opacity=".58"/>
        <path d="M7 76C13 94 94 94 98 76" fill="#758eac"/>
        <ellipse cx="52.5" cy="75" rx="46" ry="9.5" fill={'url(#'+id+'plate)'} stroke="#ffe2ab" strokeWidth="1.4"/>
        <ellipse cx="52" cy="75" rx="33" ry="6" fill="#26395c" opacity=".5"/>
        <path d="M76 44C101 33 101 65 72 66" stroke="#b3413e" strokeWidth="8" fill="none"/>
        <path d="M77 41C97 33 105 59 76 64" stroke="#ffd795" strokeWidth="2" fill="none"/>
        <path d="M18 34Q18 68 28 75C38 80 58 81 69 75Q78 68 78 34" fill={'url(#'+id+'cup)'} stroke="#872a34"/>
        <path d="M21 47Q40 57 75 47M25 68Q44 77 71 68" fill="none" stroke="#e4ac73" strokeWidth="1.4"/>
        <g stroke="#ffe4af" strokeWidth="1.8" strokeLinecap="round">
            {[0,60,120].map(a=><path key={a} transform={'rotate('+a+' 48 61)'} d="M48 52V70M45 54L48 57L51 54M45 68L48 65L51 68" fill="none"/>)}
        </g>
        <path d="M32 55L34 59L32 63L30 59ZM64 55L66 59L64 63L62 59Z" fill="#ffdfa5"/>
        <path d="M24 44L27 64" stroke="#ffd3a4" strokeWidth="3" opacity=".32" strokeLinecap="round"/>
        <ellipse cx="48" cy="34" rx="30" ry="8" fill="#f9e6cf" stroke="#fccc86" strokeWidth="2"/>
        <g clipPath={'url(#'+id+'rim)'}>
            <ellipse cx="48" cy="33" rx="28" ry="7.5" fill="#b4917c"/>
            {level<2&&<g transform={'translate(0 '+(level*6)+')'}>
                <ellipse cx="48" cy="35" rx="28" ry="6" fill="#5a2a26" stroke="#cb8553"/>
                <path d="M31 36Q37 32 49 33T65 36" stroke="#efc99e" strokeWidth="2" fill="none"/>
                <rect x="36" y="30" width="10" height="7" rx="2" fill="#fff2ce" transform="rotate(-16 41 34)"/>
                <rect x="49" y="32" width="9" height="6" rx="2" fill="#ffe1cd" transform="rotate(16 53 35)"/>
            </g>}
        </g>
        {level<2&&<g fill="none" stroke="#ffedcf" strokeWidth="2.3" strokeLinecap="round">
            <path className="qs-steam" d="M42 24C48 17 33 14 41 3"/>
            <path className="qs-steam" d="M56 24C63 16 51 15 56 8"/>
        </g>}
    </svg>
}

function PaperBag(){
    const id=useId();
    return <svg aria-hidden="true" viewBox="0 0 102 96">
        <defs>
            <linearGradient id={id+'paper'} x1="0" y1=".2" x2=".8" y2="1">
                <stop stopColor="#ffedc3"/><stop offset=".6" stopColor="#edc084"/><stop offset="1" stopColor="#bb7547"/>
            </linearGradient>
        </defs>
        <ellipse cx="51" cy="86" rx="45" ry="5" fill="#000d27" opacity=".63"/>
        <path d="M13 32L32 24L85 27L87 81L68 88L15 83Z" fill="#a35c3a"/>
        <path d="M68 88L77 33L87 81" fill="#7d412f"/>
        <path d="M13 32L32 24L85 27L69 36Z" fill="#62372a"/>
        <path d="M37 30C34 1 70 1 64 31" stroke="#be843c" strokeWidth="3" fill="none"/>
        <g transform="rotate(-13 38 28)">
            <rect x="19" y="16" width="43" height="27" fill="#fff1cd"/>
            <path d="M19 16L40 32L62 16" fill="#f7dca7" stroke="#c69467"/>
            <circle cx="40" cy="31" r="4" fill="#ae3637"/>
        </g>
        <path d="M12 30L69 34L68 88L15 83Z" fill={'url(#'+id+'paper)'} stroke="#ffd59c"/>
        <path d="M16 37L65 40L64 83L19 79Z" fill="none" stroke="#a97740" strokeDasharray="2 2"/>
        <path d="M28 41C26 4 57 7 55 43" fill="none" stroke="#8a5222" strokeWidth="4" strokeLinecap="round"/>
        <path d="M27 40C26 4 57 7 55 42" fill="none" stroke="#f7d999" strokeWidth="2"/>
        <path d="M42 46L30 58H35L26 66H33L22 73L57 76L49 68L55 69L47 60H51Z" fill="#225353"/>
        <path d="M28 62Q42 68 49 63M31 72Q43 76 53 70" fill="none" stroke="#d5b469" strokeWidth="1.8"/>
        <path d="M42 42L44 47L50 48L45 51L46 57L41 53L36 55L38 50L34 46L40 47Z" fill="#b33c34"/>
        <g transform="translate(7 2) rotate(12 60 25)">
            <path d="M58 35L78 2M65 23L66 8M68 19L85 12M61 31L80 23M61 29L59 14" fill="none" stroke="#49745b" strokeWidth="5" strokeLinecap="round"/>
            <path d="M57 35L79 2M66 20L66 6M71 16L86 11" fill="none" stroke="#a6bb8b" strokeWidth="1.6"/>
            <path d="M57 29L54 61L63 54L62 32L76 56L77 45L64 28" fill="#b03436"/>
            <path d="M61 29Q42 9 42 23T61 29Q81 16 84 29T61 29" fill="#952632" stroke="#e35b46" strokeWidth="3"/>
            <circle cx="61" cy="29" r="5" fill="#f6c765"/>
        </g>
    </svg>
}

export function QuietWindow({t,paused,more,leave,children,strike=false}:{t:Trip;strike?:boolean;paused:boolean;more:()=>void;leave:()=>void;children:React.ReactNode}){
    const [index,show]=useState(-1);
    const [sips,sip]=useState(0);
    useEffect(()=>{
        if(paused||index>=3)return;
        const timer=setTimeout(()=>show(n=>Math.min(n+1,3)),index===-1?23000:47000);
        return ()=>clearTimeout(timer);
    },[index,paused,t.last]);
    const line=index<0?(strike?midnightLine(t):'「我还不想收桌子。等你想走了，再叫我。」'):t.scripts[5]?.['idle'+(index+1)]||captions[index];
    const caption=sips===1?'可可只剩一点余温。有人把杯底那点没化的巧克力搅了起来。':
        sips===2?'两只空杯子碰了一下。「干杯。下回记得趁热。」':line;
    return <>
        <div className="ng-flakes" aria-hidden>{Array.from({length:23},(_,i)=><i key={i} style={{left:(i*41%101)+'%',animationDelay:'-'+(i*7%17)+'s',animationDuration:(9+i%9)+'s'}}/>)}</div>
        <button type="button" className="wn-caption qs-whisper" data-act="listen" data-strike={strike&&index<0&&!sips} aria-label={caption+' 听一句'}
            onClick={e=>{e.currentTarget.scrollTop=0;sip(0);show(n=>(n+1)%4)}}>
            <span aria-live="polite" aria-atomic="true">{caption}</span>
        </button>
        {children}
        <div className="qs-sill">
            <button type="button" data-act="sip" aria-label={sips===2?'放下杯子':'喝可可'}
                onClick={()=>sip(n=>n===2?0:n+1)}><Cocoa level={sips}/></button>
            <button type="button" data-act="souvenirs" aria-label="翻纸袋" aria-haspopup="dialog" onClick={more}><PaperBag/></button>
            <button type="button" data-act="depart" onClick={leave}>结束约会
                <svg width="27" height="14" viewBox="0 0 27 14" aria-hidden="true">
                    <path d="M1 7H25L18 2M25 7L18 12" stroke="currentColor" fill="none" strokeWidth="1.4"/>
                </svg>
            </button>
        </div>
    </>
}
