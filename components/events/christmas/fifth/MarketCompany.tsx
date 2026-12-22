import React,{useLayoutEffect,useRef,useState} from 'react';
import type {Night} from '../../../../utils/christmas2026/fifthBook';
import type {Exchange} from '../../../../utils/christmas2026/fifthScript';
import {AsideLine,Portrait,type Pair} from './CompanyScene';
import type {Place} from './catalog';
import {House,Vista,Charm,type Door} from './Town';
import {placeNames,places} from './catalog';
import './market.css';

const rehearsal:Record<Place,Exchange>={
    shop:{whisper:'小满，咱俩商量个事。回去要是再闹别扭，能不能别挑饭点？',
        tease:'怎么，怕摄政王忙不过来？',comeback:'上次我折子都写好了，你按了个杂粮饭。一个半小时。我气都消了，还得等它批。',
        side:'那咱们收买一下内阁。',playAlong:'行。你去把米洗了，我去找两根腊肠。我听说它最近想做煲仔饭。',
        outside:'嘘。刚才那家店里有个电水壶一直在偷听。'},
    portrait:{whisper:'刚才那份报告，你看到第几页开始想揍我的？我要在勘误表里填一下。',
        tease:'从「研究员苏利」这五个字起。',comeback:'这就麻烦了。你还没翻开封面，我的研究经费就停了。',
        side:'下一期换我研究你。',playAlong:'那我要申请生活补贴。每天一张你的证件照就行。那种只拍到耳朵的也行。',
        outside:'取照片了。店员说我的证件照洗了两份，派出所拿走一份。'},
    cinema:{whisper:'片子刚放到一半，我旁边那个观众就偷偷抹眼睛了。',
        tease:'你旁边就一台加湿器。',comeback:'……那它哭得挺均匀。散场都没缓过来。',
        side:'续集我想演那把伞。',playAlong:'行，我演雨。出场三分钟就被你挡在外头，剩下九十分钟，我在伞布上敲门。',
        outside:'我知道东边是哪边了。你看，卖烤栗子那边。不许拿指南针。'},
    awards:{whisper:'本来想给你做一只特别正的奖杯。师傅看了半天图纸，问我是不是也把桌子画歪了。',
        tease:'你是不是偷偷垫了书？',comeback:'没有。那是四本速写本一起参评，获得了最佳支撑奖。',
        side:'把地球也转一下。',playAlong:'等一下，让我先把这杯可可喝完。好，你转吧。慢点，有人端着汤。',
        outside:'别回头，橡皮追上来了。它带了铅笔，想改获奖名单。'},
    theatre:{whisper:'台下有个小孩刚才问，第十七次谢幕以后我们到底睡没睡。',
        tease:'你说，你的「嗯」到底什么意思？',comeback:'……麻烦灯光老师回来一下。第十八场。',
        side:'我去给木偶盖条被子。',playAlong:'好。两只分开盖。上次盖同一条，它们商量谁睡左边，商量到天亮。',
        outside:'那两只纸偶好安静啊。你说它们是不是背着咱俩发消息呢？'},
};
const spare:Record<Place,Exchange>={
    shop:{whisper:'我看这摊主还有个暗柜。里面该不会是退回来的我们俩吧？',
        tease:'肯定是你先被退的。',comeback:'太晚了。包装上写着拆封后跟拆封人走。你刚才拆的。',
        side:'把两件都藏起来。',playAlong:'别动，柜子里还有人在找配套的说明书。咱俩谁带了吗？',
        outside:'摊主说可以打包。你看，连我的袖口上都钉了个价签。'},
    portrait:{whisper:'他们刚才拿尺子量我了。这算研究事故吗？',
        tease:'研究员也得上交样本。',comeback:'我交了一张白纸。他们说，这是迄今为止最准确的一份自我评价。',
        side:'我们一起把记录本偷走。',playAlong:'晚了。它已经被贴上标签收进标本柜了。我把钥匙拿来了。',
        outside:'有个研究员还在门缝里看着咱俩。要不咱们也记他一笔？'},
    cinema:{whisper:'你觉得我适合拍电影吗？刚才有个观众问我，能不能给他签个名。',
        tease:'他手上拿的是退票单。',comeback:'怪不得他让我签在「本人愿意承担全部损失」下面。',
        side:'下一部咱们换个角色。',playAlong:'我要演字幕。散场的时候，挨个给提前走的人点名。',outside:'我把电影票夹好了。要不要偷偷给导演打个半星？'},
    awards:{whisper:'刚才后台有人试图用两块饼干收买评委。',
        tease:'嘴角那一点是什么？',comeback:'证据。我正在销毁。',side:'先把我的那块分出来。',playAlong:'你小点声。评委席底下有个录音机。给你半块，另一半拿去堵它。',
        outside:'恭喜我们，成功从本届颁奖礼全身而退。'},
    theatre:{whisper:'我有个疑问。要是把线剪了，它们会演什么？',
        tease:'演你下班。',comeback:'我下班还得给它们接线。你听，已经有人在喊加演了。',
        side:'趁现在，咱俩演观众。',playAlong:'你负责鼓掌，我负责在人群里喊「退票」。试试能不能一人挣两份钱。',outside:'台后还有一只木偶没下班。它在等人给它松线。'},
};
export function chatter(t:Night,p:Place,demo:boolean){
    return t.chats?.[p] || (demo?rehearsal:spare)[p];
}
const moments=[
    ['听见了吗？烤栗子的锅，每转三圈就有一颗想逃跑。','接住它','我也伸手了。……怎么都接到同一颗了。行，掰开，一人一半。'],
    ['街灯底下飘的雪像不像碎纸？我刚才差点伸手去接店家的小票。','看看你帽子上有什么','雪。还有一张写着「请勿在本摊门口长时间发呆」的纸条。'],
    ['卖围巾的老人问我们要多长的。我比了一下从你到我的距离。','然后呢？','他说这点毛线不卖，给了我两个绒球。喏，挑个颜色。'],
    ['那个卖热可可的好像忘记收钱了。','回去付钱','他刚冲我们摆手。我看清了，招牌写的是「以一个冷笑话抵账」。我一开口他就说算了。'],
    ['刚才有人在雪上画了一条分界线。','站到另一边','那我也站过去。……要不我干脆把线擦了？'],
];
export function Pause({pair}:{pair:Pair}){
    const [at,set]=useState(0);
    const [asked,ask]=useState(false);
    const line=moments[at%moments.length];
    return <div className="fm-idle"><Vista place="portrait"/>
        <svg className="fm-lamp" aria-hidden viewBox="0 0 260 340">
            <defs>
                <radialGradient id="lamp-light"><stop stopColor="#fff7bb"/><stop offset=".2" stopColor="#ffca6e" stopOpacity=".67"/><stop offset="1" stopColor="#ffc877" stopOpacity="0"/></radialGradient>
                <linearGradient id="lamp-glass" x2="0" y2="1"><stop stopColor="#ffa945"/><stop offset=".7" stopColor="#fff9c2"/><stop offset="1" stopColor="#ffbc5a"/></linearGradient>
            </defs>
            <g stroke="#0d1c32" fill="none" strokeLinecap="round">
                <path d="M10 340V49Q10 39 20 39H125Q137 39 134 51" strokeWidth="9"/>
                <path d="M11 121Q16 49 100 41M51 58C39 44 23 61 35 70" strokeWidth="5"/>
                <path d="M10 340V122" strokeWidth="18"/>
                <path d="M6 105V47Q6 35 20 35H119" stroke="#dae4ed" strokeWidth="5"/>
            </g>
            <g className="fm-flame">
                <circle cx="133" cy="113" r="122" fill="url(#lamp-light)"/>
                <g stroke="#302c33" strokeWidth="4" strokeLinejoin="round" fill="#122033">
                    <path d="M134 51V66M92 94L134 61L177 94Z"/>
                    <path d="M97 93H171L161 152H108Z" fill="url(#lamp-glass)"/>
                    <path d="M118 93L124 152M151 93L145 152M134 154V166" fill="none"/>
                    <path d="M96 94L134 62Q152 73 165 85L153 82L136 75L109 94Z" stroke="none" fill="#edf3fc"/>
                </g>
            </g>
            <g fill="#ffeac3">{Array.from({length:20},(_,i)=>
                <circle key={i} className="fm-flake" cx={30+i*79%218} cy={62+i*47%145} r={1+i%3/2} style={{animationDelay:-i*.43+'s'}}/>)}</g>
        </svg>
        <div className="fm-light">✦　路灯下　✦</div>
        <div className="fm-at-lamp">
            <Portrait mood={asked?'happy':at%2?'shy':'normal'}/>
            {asked&&<div className="fm-reply">{line[1]}</div>}
        </div>
        <div className="fm-quiet">
            <div className="fm-dialogue-line">
                <strong>{pair.name}</strong>
                <p key={String(asked)+at} aria-live="polite">{line[asked?2:0]}</p>
            </div>
            <div className="fm-dialogue-answers">
                {!asked&&<button data-act="idle-ask" onClick={()=>ask(true)}>{line[1]}</button>}
                <button data-act="idle-next" onClick={()=>{set(at+1);ask(false);}}>再待一会儿</button>
            </div>
        </div>
    </div>;
}

const doors:Door[]=[...places,'cafe'];
const labels:Record<Place,string>={shop:'礼盒',portrait:'白兔',cinema:'胶卷',awards:'金星',theatre:'蝴蝶结'};
type Lights={place:Place;fresh:boolean;all:boolean};
export type SouvenirLight=Lights;
export function LightNotice({glow}:{glow:Lights}){
    return <small className="fm-announce" role="status">{glow.all?'五盏灯都亮了！':glow.fresh?labels[glow.place]+'灯亮了':labels[glow.place]+'灯还在'}</small>;
}

export function Garland({visited,glow}:{visited:Place[];glow?:Lights}){
    return <div className="fm-wire" aria-label={'夜市灯串，已点亮'+visited.length+'盏'}>
        <svg viewBox="0 0 400 48" aria-hidden preserveAspectRatio="none">
            <path d="M-3 0Q200 44 403 0" fill="none" stroke="#f3cf9e" strokeWidth="2"/>
            {Array.from({length:16},(_,i)=><circle key={i} cx={12.5+i*25} cy={2+21*Math.sin(Math.PI*(i+.5)/16)} r="2.3" fill={visited.length===5?'#fff5a5':'#ffd8cc'}/>)}
        </svg>
        {places.map((p,i)=><span key={p} role="img" data-bulb={p} data-on={visited.includes(p)} aria-label={labels[p]+'灯'+(visited.includes(p)?'已亮':'未亮')}
            className={glow?.place===p&&glow.fresh?'fm-lit-up':''} style={{top:[4,14,18,14,4][i]}}>
            <Charm place={p}/>
        </span>)}
    </div>;
}

export function Market({pair,t,last,glow,visit,rest,ticket}:{pair:Pair;t:Night;last?:Place;glow?:Lights;visit:(p:Door)=>void;rest:()=>void;ticket:()=>void}){
    const frame=useRef<HTMLElement>(null);
    const flying=useRef<HTMLDivElement>(null);
    useLayoutEffect(()=>{
        const el=frame.current;
        if(!el||!glow)return;
        const source=el.querySelector('[data-act="visit-'+glow.place+'"] .fv-house')?.getBoundingClientRect();
        const dest=el.querySelector('[data-bulb="'+glow.place+'"]')?.getBoundingClientRect();
        if(!source||!dest||!flying.current)return;
        const fly=flying.current,root=el.getBoundingClientRect();
        fly.style.left=(dest.left+dest.width/2-root.left)+'px';
        fly.style.top=(dest.top+dest.height/2-root.top)+'px';
        fly.style.setProperty('--from-x',(source.left+source.width/2-dest.left-dest.width/2)+'px');
        fly.style.setProperty('--from-y',(source.top+source.height*.38-dest.top-dest.height/2)+'px');
    },[glow]);
    const quote=last?chatter(t,last,pair.demo).outside:t.greeting||
        (pair.demo?'小满，看见那个红棚子没？刚才有个穿龙袍的追出来，非说我是来取货的。':'我们在这儿站一会儿吧。你闻到烤栗子的味道没有？');
    return <section ref={frame} className="fm-market" data-complete={t.visited.length===5} data-festival={glow?.all||false}>
        <div className="fm-city"><Vista place="cafe"/></div>
        <header><h2>怪奇圣诞夜市</h2></header>
        <Garland visited={t.visited} glow={glow}/>
        <div className="fm-remark"><AsideLine pair={pair} line={last?`${last}.outside`:'greeting'} mood={last?'happy':'normal'}>{quote}</AsideLine></div>
        <div className="fm-alley">
            <svg className="fm-trail" aria-hidden viewBox="0 0 100 600" preserveAspectRatio="none">
                <path d="M38 608C91 520 11 464 47 411S80 309 42 246S38 128 48 114Q72 69 50-4" strokeLinecap="round" fill="none" stroke="#f4dfd7" strokeWidth="33"/>
                {Array.from({length:31},(_,i)=>{
                    const y=i*19+12,x=48+12*Math.sin(.019*y)+ (i%2?5:-5);
                    return <ellipse key={i} cx={x} cy={y} rx="2.4" ry="5.2" transform={`rotate(${(i%2?12:-12)+Math.sin(i)*26} ${x} ${y})`} fill="#c39085" opacity=".51"/>;
                })}
            </svg>
            {doors.map(p=>{
                const coffee=p==='cafe',seen=!coffee&&t.visited.includes(p);
                return <button key={p} data-act={coffee?'cafe':'visit-'+p} onClick={()=>visit(p)}
                    className={glow?.place===p?'fm-depart':''} data-visited={seen} data-coffee={coffee}>
                    <House place={p}/>
                    <b>{coffee?'街角咖啡馆':placeNames[p]}</b>
                    {seen&&<span className="fm-pin" aria-label="纪念品已收藏"><Charm place={p}/></span>}
                </button>;
            })}
        </div>
        <div className="fm-bench"><button type="button" data-act="take-seat" onClick={rest}>在路灯下站一会儿</button>
            <button data-act="ticket" onClick={ticket}>再读一遍票背的字</button></div>
        {glow&&<div ref={flying} className="fm-flying" aria-hidden><Charm place={glow.place}/></div>}
    </section>;
}
