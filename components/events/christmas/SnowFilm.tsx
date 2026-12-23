import React,{useEffect,useState} from 'react';
import {type Draft,pathOf,type DateMemory} from '../../../utils/christmas2026/dateBook';
import {eighthSeconds,phrases} from '../../../experiments/silent-night/score';
import {type ChristmasSoundscapeController} from './ChristmasSoundscape';

const trinkets=['金色星星','玻璃爱心','银铃铛','蝴蝶结','小雪人','月亮'];
function Charm({i}:{i:number}){
    return <g stroke="#653f2a" strokeWidth="1.2" strokeLinejoin="round" fill="#ffda92">
        {i===0?<path d="M0-12 3-4 12-3 5 3 7 11 0 7-7 11-5 3-12-3-3-4Z"/>:
        i===1?<path fill="#ef9cae" d="M0 10C-28-10-6-16 0-6 8-16 27-10 0 10Z"/>:
        i===2?<><circle cy="8" r="4"/><path fill="#e1eaff" d="M-11 7Q-7 4-7-3A7 7 0 0 1 7-3Q7 4 11 7Z"/></>:
        i===3?<><path fill="#f2acb8" d="M0-2C-18-18-18 9-3 1L-9 10 -2 9 0 2 3 9 9 10 3 1C18 9 18-18 0-2Z"/><circle r="3"/></>:
        i===4?<><circle fill="#eff5ff" cy="4" r="9"/><circle fill="#eff5ff" cy="-6" r="6"/><path stroke="#ae3b4d" strokeWidth="3" d="M-5 0H6L9 6"/><path d="M-2-7h1M2-7h1"/></>:
        <path d="M6-11C-12-10-1 9 11 2A11 11 0 1 1 6-11Z"/>}
    </g>;
}
function Tree({decor}:{decor:number[]}){
    return <svg className="sf-tree" viewBox="0 0 330 202" role="img" aria-label={'树上挂着'+decor.map(i=>trinkets[i]).join('、')}>
        <defs><radialGradient id="sf-glow"><stop stopColor="#fff4c9"/><stop offset=".24" stopColor="#ebcc80" stopOpacity=".7"/><stop offset="1" stopColor="#ffcf62" stopOpacity="0"/></radialGradient></defs>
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
                <circle r="10" fill="url(#sf-glow)"/><circle r="2" fill="#fff4c2"/></g>)}
        </g>)}
        <circle cx="165" cy="25" r="35" fill="url(#sf-glow)"/><g transform="translate(165 25) scale(1.38)"><Charm i={0}/></g>
        {decor.map((d,j)=><g className="sf-hung" key={d} transform={'translate('+[[164,64],[138,101],[191,109],[125,142],[166,151],[214,146]][j]+')'}><Charm i={d}/></g>)}
        {[0,1].map(i=><g key={i} transform={i?'translate(186 164) rotate(6)':'translate(93 158) rotate(-8)'}>
            <path fill={i?'#92445f':'#385eaa'} stroke="#f4dc99" d="M0 0h42v27H0Z"/><path d="M0 7H42M21 0V27" stroke="#f0cb89" strokeWidth="5"/>
            <g transform="translate(21 -2)"><Charm i={3}/></g></g>)}
    </svg>;
}

export function TreeScene({run,name,onGive,onOpen,paint,sample}:{run:Draft;name:string;onGive:(gift:string,ornament:string)=>void;onOpen:()=>void;paint:React.ReactNode;sample:boolean}){
    const [picked,pick]=useState<number[]>([0]);
    const [text,set]=useState('');
    const giving=!run.gift;
    const chosen=giving?picked:trinkets.flatMap((t,i)=>run.ornament?.includes(t)?[i]:[]);
    const turn=run.history[run.history.length-1];
    return <section className="xd-play sf-wrap" data-gift={giving?'wrap':'unwrap'}>
        <div className="xd-index"><span>✧　{giving?'一起装饰圣诞树':'轮到你拆了'}</span><span>{giving?'23:55':'23:57'}</span></div>
        <div className="sf-panel">
            <Tree decor={chosen}/>
            <div className="sf-interior">
            <p className="sf-lead">{turn.card.choices[turn.pick].reaction.map(x=>x.replace(/^\*/, '')).join(' ')}</p>
            {giving ? <>
                <h2>给 {name} 的圣诞礼物</h2>
                <p>挑几件挂上去，再把礼物悄悄放在树下。</p>
                <div className="sf-charms">{trinkets.map((v,i)=><button key={v} aria-label={v} aria-pressed={picked.includes(i)} onClick={()=>pick(old=>old.includes(i)?old.filter(k=>k!==i):[...old,i])}><svg viewBox="-15 -15 30 30"><Charm i={i}/></svg></button>)}</div>
                <input maxLength={80} aria-label="送给对方的礼物" placeholder="写一件礼物，真有或想象的都行" value={text} onChange={e=>set(e.target.value)}/>
                <div className="sf-presets">{(sample?['一张明天的电影票','电饭煲','一句「等等」']:['一张明天的电影票','暖手的口袋','一整天的陪伴']).map(t=><button key={t} onClick={()=>set(t)}>{t}</button>)}</div>
            </> : run.exchange ? <>
                <p>你送了「{run.gift}」</p><h2>{run.exchange.present}</h2>
                <div className="xd-lines">{run.exchange.words.map((line,i)=><p key={i} className={line.startsWith('*')?'xd-action':'xd-speech'}>{line.startsWith('*')?line.slice(1):line}</p>)}</div>
            </>:<p role="status">{name} 正在拆你的礼物……</p>}
            </div>
        </div>
        {giving?<button className="xd-main" data-date="give" disabled={!picked.length} onClick={()=>onGive(text.trim()||'一张明天的电影票',picked.map(n=>trinkets[n]).join('、'))}>
            {!picked.length?'先挂一件装饰':text.trim()?'放在树下，继续约会':'送一张明天的电影票'}</button>:
            <div className="sf-open">{paint}<button className="xd-main" data-date="unwrap" disabled={!run.exchange} onClick={onOpen}>继续约会 →</button></div>}
        <small>{giving?(sample?'模拟准备回礼，不调用 API':run.online?'放下后发送礼物和挂饰给模型，调用 1 次准备回礼':'本地准备回礼，不调用 API'):'两个人靠得太近，玻璃起雾了。'}</small>
    </section>;
}

const duration=phrases.flat().reduce((s,[,n])=>s+n*eighthSeconds,0)+1.5;
export function Credits({memory,name,user,sound,back,sample=false}:{sample?:boolean;memory:DateMemory;name:string;user:string;sound:ChristmasSoundscapeController;back:()=>void}){
    const p=pathOf(memory);
    const rows=[
        ['领衔主演',user+'　×　'+name],
        ['出品',sample?'「我先去睡了」工作室':'再五分钟影业'],
        [p[0]?'座位管理':'关系鉴定',p[0]?(sample?'整排没买票的兔子亲戚':'空座位上那只纸兔子'):(sample?'主持人　误选了「其他」':'临时加班的圣诞抽奖处')],
        [p[1]?'方言指导':'急刹指导',p[1]?(sample?'本地猫　仅提供一个「哈」':'只肯带路五米的猫'):'一条很懂气氛的狗'],
        ['灯光指导',sample?(p[2]?'六个像素里仅剩的紫色':'那根至今没等到道歉的路灯'):'把你照得特别漂亮的那盏路灯'],
        [p[3]?'替身演员':'提词器',p[3]?'两位姜饼人　拍完已离盘':'小票　因抢词被警告两次'],
        ['道具组',memory.ornament||'偷偷挂上去的那颗星'],
        ...(sample?[
            ['绯闻澄清','电饭煲称双方仅为饭友'],
            ['后期存储','D 盘　C 盘已婉拒'],
        ]:[]),
        ['特别鸣谢',user+' 送的「'+(memory.gift||'明天')+'」'],
        [p[5]?'现场收音':'摄影指导',p[5]?(sample?'后两秒呼噜声，演员坚持原声':'按下录音键后突然变小的声音'):'快门响了还在看你的那一位'],
        ['拍摄场地',p[6]?'天台唯一没漏风的座位':'本应错过的末班车'],
        ...(sample?[[ '续集监制','02:43 的「我最后再问一个」']]:[]),
        ['片尾曲','Silent Night　·　八音盒版'],
        ['本片唯一超时的工作人员','00:01'],
        ['下一句台词','　　　　　　　'],
    ];
    const backRef=React.useRef(back);
    backRef.current=back;
    useEffect(()=>{
        if(window.matchMedia('(prefers-reduced-motion:reduce)').matches)return;
        const t=window.setTimeout(()=>backRef.current(),duration*1000+1100);
        return ()=>window.clearTimeout(t);
    },[]);
    return <section className="sf-credits" data-date="credits" role="dialog" aria-label="真结局片尾">
        <div className="sf-titles" style={{animationDuration:duration+'s'}}>
            <h1>第六分钟</h1><p>S I L E N T　N I G H T</p>
            {rows.map(([title,who])=><div key={title}><small>{title}</small><p>{who}</p></div>)}
            <h2>「明天见。」</h2>
        </div>
        <div className="sf-credit-controls">
            <button onClick={()=>sound.toggleMusic()}>{sound.musicPlaying?'关闭音乐':'播放《Silent Night》'}</button>
            <button onClick={back}>跳到彩蛋　→</button>
        </div>
    </section>;
}
/** 末场不补全玩家的对白。它只进本地结局簿，不能当成已经发出的私聊。 */
export function AfterCredits({final,name,user,close,saveLine}:{
    final:DateMemory;name:string;user:string;close:()=>void;saveLine:(text:string)=>void;
}){
    const [line,set]=useState(final.lastLine??'');
    return <section className="sf-silence" data-date="epilogue">
        <div>
        <small>00:01　·　片尾以后</small>
        <p>房间里安静下来了。</p>
        <p className="sf-message"><b>{name}</b>{final.finale.message}</p>
        <label>{user}
            <textarea value={line} maxLength={120} rows={3} onChange={e=>set(e.target.value)}
                autoComplete="off" placeholder="这一次，字幕没有先出现。" />
        </label>
        <p className="sf-private">只留在结局簿里，不发给角色。也可以空着。</p>
        <footer><button onClick={close}>回到结局</button>
            <button disabled={!line.trim()} onClick={()=>saveLine(line.trim())}>留下这一句</button></footer>
        </div>
    </section>;
}

// 门楣上的时钟从未走动。每轮多一杯没来得及喝的茶。
export function FiveMinutes({round}:{round:number}) {
    return <svg viewBox="0 0 262 118" aria-hidden="true" stroke="#101d3a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <ellipse fill="#91a5cd" stroke="none" opacity=".68" cx="131" cy="107" rx="114" ry="7"/>
        {[false,true].map(flip=><g key={String(flip)} transform={flip?'translate(262) scale(-1 1)':''}>
            {[0,1].map(i=><g key={i} transform={i?'translate(22 48) scale(.75)':'translate(42 30)'}>
                <path d="M0 4L-13 33 -6 31 -18 52 -10 50 -22 68 -2 65V76H2V65L22 68 10 50 18 52 6 31 13 33Z" fill={i?'#547abe':'#25478e'}/>
                <path d="M-12 32L-1 26 10 31M-17 52L-4 45 3 48 13 47" stroke="#f3f3eb" strokeWidth="3" fill="none"/>
                <path fill="#ebc365" strokeWidth="1.3" d="M0-5L2 1 8 3 2 5 0 12 -2 5 -8 3 -2 1Z"/>
            </g>)}
        </g>)}
        <rect x="54" y="32" width="154" height="74" rx="3" fill="#365397"/>
        {[63,159].map(x=><g key={x} transform={'translate('+x+' 62)'}>
            <rect width="40" height="33" fill="#ffe5a0"/>
            <path d="M14 1V33M27 1V33M1 15H39" stroke="#92603e" strokeWidth="1.4"/>
            <path d="M2 23L21 3M14 30L33 10" stroke="#fff9d4" strokeWidth="3.5"/>
            <path fill="#f7f3e6" d="M-2 31Q4 25 16 30T31 29Q38 25 42 31V36H-2Z"/>
        </g>)}
        <path d="M111 106V64Q111 59 117 59H145Q151 59 151 64V106Z" fill="#142954" stroke="#efd394"/>
        <path fill="#bed6f4" d="M116 64H146V94H116Z"/><path d="M131 60V105M122 78V85M140 78V85"/>
        <circle cx="131" cy="68" r="9" fill="none" stroke="#376061" strokeWidth="5"/>
        <path d="M131 59Q119 51 122 61L131 59Q142 64 140 55Z" fill="#eba267" strokeWidth="1"/>
        <g>{Array.from({length:11},(_,i)=><path key={i} d={'M'+(59+i*13)+' 29h13l'+(i-4.5)*1.9+' 18v4q-7.45 11-14.9 0v-4Z'} fill={i%2?'#fff5da':'#3f63ad'}/>)}</g>
        <path d="M55 31Q55 21 72 22L96 19 117 21Q121 14 159 18T198 20Q209 23 209 30V34L183 32 144 35 96 33 67 35 55 34Z" fill="#f2f3f4"/>
        <rect x="99" y="8" width="64" height="26" rx="6" fill="#15294e" strokeWidth="2.4"/>
        <rect x="102" y="11" width="58" height="20" rx="4" fill="none" stroke="#d9b575" strokeWidth="1"/>
        <text x="131" y="26.5" textAnchor="middle" fill="#ffe2a2" stroke="none" fontSize="16" fontWeight="bold" fontFamily="Georgia,serif" letterSpacing="1.5">23:55</text>
        <g transform="translate(165 91)">
            <rect x="-7" y="8" width="57" height="9" rx="2" fill="#ca9654"/>
            {Array.from({length:round},(_,i)=><g key={i} transform={'translate('+i*16+' 0)'}>
                <path d="M9-2Q17-3 12 4H8" fill="#fdf0cf"/><path d="M-2-4H10L9 7H0Z" fill="#fff6d5"/>
                <path className="sf-steam" d="M4 -8C-3 -14 10 -16 4 -23" fill="none" stroke="#fff" strokeWidth="2.8"/>
            </g>)}
        </g>
    </svg>;
}

export function TwoGuides(){
    return <svg viewBox="0 0 246 116" aria-hidden="true" stroke="#101b37" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
        <ellipse cx="124" cy="103" rx="106" ry="8" fill="#8399bc" stroke="none" opacity=".55"/>
        <g fill="none" stroke="#af8246" strokeWidth="4">
            <path d="M66 35L52 12M57 21 57 7M57 21 44 18M90 33 99 12M97 20 108 16M93 24 90 9"/>
        </g>
        <path fill="#dda971" d="M40 56Q37 25 75 24Q111 21 111 58L102 90Q106 102 93 102H54Q40 102 45 88Z"/>
        <path d="M52 31C29 21 9 74 32 72Q41 71 52 31M96 29C120 23 135 67 118 70Q107 72 96 29" fill="#905537"/>
        <path fill="#fff2d8" stroke="none" d="M70 26L80 25Q76 46 91 52Q110 66 92 76L55 74Q43 59 60 51Q73 46 70 26"/>
        <path d="M66 65Q78 92 85 62" fill="#e58178"/>
        <path d="M68 51Q73 48 82 51Q80 58 75 59Q68 58 68 51Z" fill="#121a33"/>
        <path d="M75 59Q73 68 65 64M75 59Q78 68 85 64" fill="none"/>
        <path fill="#243e85" d="M43 72Q74 85 105 72V85Q74 98 43 85Z"/>
        <circle cx="74" cy="90" r="7" fill="#fcd788"/>
        <path d="M146 78L139 56 141 19 159 33Q177 28 191 34L209 20 208 61Q206 76 199 78L201 100H145Z" fill="#1f325b"/>
        <path fill="#eba69a" stroke="none" d="M146 29L154 37 146 42ZM202 31L193 38 203 44Z"/>
        <path fill="#fff4d9" stroke="none" d="M173 39Q168 55 157 61T158 78H190Q203 67 190 60T173 39"/>
        <path d="M170 57L177 57 173 61Z" fill="#182445"/>
        <path d="M173 61Q172 68 166 64M173 61Q174 68 181 64M150 60L131 56M149 65L131 67M196 60L217 56M198 65L216 68" fill="none" strokeWidth="2"/>
        {[58,91,158,189].map(x=><g key={x}><ellipse cx={x} cy={x<100?45:50} rx={x<100?3.4:5} ry="5" fill={x<100?'#101c38':'#f9de91'}/><circle cx={x-1} cy={x<100?43:50} r={x<100?1.6:2.9} stroke="none" fill={x<100?'white':'#101c38'}/></g>)}
        <path fill="#bd4f55" d="M148 75Q174 83 201 75L204 88 193 90 213 101H190L180 92Q162 93 144 87Z"/>
        <path stroke="#ffcf96" d="M156 79L154 88M166 81L164 89M176 81L174 90M186 81L185 89M195 79L194 87"/>
        <path fill="#ffefd8" d="M44 102Q43 90 54 92T64 102ZM86 102Q86 91 96 92T106 102ZM145 102Q145 93 155 94T164 102ZM180 102Q181 94 190 94T198 102Z"/>
        <path d="M123 37Q103 24 113 17Q118 14 123 21Q133 10 136 20Q139 25 123 37Z" fill="#eb9c9a" strokeWidth="1.6"/>
    </svg>;
}
