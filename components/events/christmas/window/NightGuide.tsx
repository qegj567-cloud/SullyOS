import React from 'react';
import {souvenirs,type Trip} from './trip';
import {placeNames} from './stalls';
import {single} from './ink';
import {afterGuess} from './nightMoments';
import {quietAfter} from './windowDialogue';
import './nightGuide.css';

const itinerary=[
    ['序章','开窗领票','擦开雾，去咖啡馆领双人票。'],
    ['第一幕','你眼中的我','看同伴怎么写你。最多逛两家店。'],
    ['树下','圣诞礼物','在树下放礼物，合画一扇窗。'],
    ['第二幕','我心中的你','换你猜同伴，拆开早已写好的回答。'],
    ['第三幕','一个人的两个人','独自回到窗边，试着重现那幅画。'],
    ['第四幕','如果今晚永远不会结束','坐下来，聊聊只有你自己知道的事。'],
    ['第六分钟','多坐一会儿','钟停在这里。没有要完成的事了。'],
    ['尾声','想怎样告别','选一张票根，看结局，为这一晚留念。']
];

export function chapter(t:Trip){
    if(t.ending||t.stage==='zero')return 7;
    if(t.stage==='stay')return 6;
    if(t.stage==='talk')return 5;
    if(t.round===3)return 4;
    if(t.round===2)return 3;
    if(['tree','draw','gifts','turn'].includes(t.stage))return 2;
    if(t.stage==='fog'||t.stage==='sample')return 0;
    return 1;
}
export function instruction(t:Trip){
    switch(t.stage){
        case 'fog':return t.frost.some(v=>v.by==='me')?'点下方「开窗」，去领双人票':'在窗上划一下，或直接点右边的把手';
        case 'sample':return t.turnBack||!t.slip?'去逛圣诞街，选第一站':t.folded?'点印章，出发逛街':'点票根，抽出双人票';
        case 'street':return t.round===2?'点去过的店，回到故事里':t.visits.length?'再选一家，或直接回咖啡馆':'点一家店，看看对方眼里的你';
        case 'door':return '等故事备好，或直接进店';
        case 'shop':{
            const draft=t.draft as {editing?:boolean;finished?:unknown}|undefined;
            if(draft?.editing)return '写下修改，点「换这版」确认';
            if(t.round!==1)return '选一种玩法，看看这回有什么不同';
            if(draft?.finished)return t.visits.length?'收好纪念品，回咖啡馆':'收好纪念品，再选下一站';
            return (t.visits.length?'第二站':'第一站')+' · '+(t.place?placeNames[t.place]:'')+'，下滑阅读，收好纪念品';
        }
        case 'loot':return t.round===1?'再逛一家，或回咖啡馆放礼物':'回窗边，听第二次钟声';
        case 'tree':return '挂饰、礼物都可选，往下就能去画窗';
        case 'draw':
            if(t.round===2)return '试试重放，然后听钟声';
            if(single(t.first,'partner'))return single(t.first,'me')?'画好了就去拆回礼':'想添几笔都行，画好就去拆礼物';
            return single(t.first,'me')?'让同伴接上你刚才的那一笔':'在雾上画一笔，轮到谁都可以';
        case 'gifts':return !t.unwrapped?'点蝴蝶结，拆开纸袋':'读完回礼，听窗外的钟声';
        case 'return':return t.round===2?'时间倒回去了，这次换你猜':'再回窗边一次，这回你先到';
        case 'prediction':return t.forecastCard?.guess?((t.predictions?.length||0)+1<souvenirs(t).length?'读完回信，再猜下一封':'收好回信，听下一次钟声'):'猜同伴会怎么做，选一项或自己写';
        case 'solo':return t.last.length?'画好就叫同伴回来':single(t.first,'me')||single(t.first,'partner')?'点「重放整张」，独自重现窗画':'点「重放整张」，让纸飞机回来';
        case 'together':return '把椅子挪近一点，坐下来聊聊';
        case 'talk':{
            switch(t.talk?.step){
                case 'replay':return '一起看完窗画，再听对方说';
                case 'ask':return '想怎么回答都行，也可以先不说';
                case 'reply':return '听听回答，和对方再坐一会儿';
                case 'snack':return quietAfter(t.talk)||t.talk.snack?'回到窗边，再坐一会儿':'接一句玩笑，或回到窗边';
                case 'thought':return t.talk?.thought==='holiday'?'把问题留到以后，接着过圣诞节':'继续听，就到你回答了';
                case 'show':return '由你决定要不要给对方看';
                case 'pause':return '想好了再继续，没有倒计时';
                default:return '读完这段话，选你想说的那一句';
            }
        }
        case 'stay':return '随意坐坐，想走时点「结束约会」';
        case 'zero':return t.preview?'确认票根进入尾声，也能换一张':'选一张票根，确认前可以改';
        case 'exchange':return '画好后点「一起翻面」';
        case 'reveal':return '点明信片翻看，读尾声';
        case 'call':return '等尾声备好，或读本地结局';
        case 'end':return '点一下封面，读这封信';
        case 'blessing':return '一起再看一眼今晚的画';
        case 'credits':return '看完谢幕，或跳到留念';
        case 'letter':case 'album':return '选要留的画，确认后完成约会';
        case 'done':return '约会已结束，可以回看或回到首页';
        default:return '回到窗边';
    }
}
export function Guide({t,open}:{t:Trip;open:()=>void}){
    const i=chapter(t);
    return <button type="button" data-act="guide" onClick={open} className="ng-guide" aria-label={'查看行程，'+itinerary[i][0]+'，'+instruction(t)}>
        <span>{itinerary[i][0]}</span><b aria-live="polite">{instruction(t)}</b><span aria-hidden>⌄</span>
        <i aria-hidden>{itinerary.map(([k],n)=><em key={k} data-mark={n<i?'done':n===i?'here':''}/>)}</i>
    </button>
}
export function Route({t}:{t:Trip}){
    const active=chapter(t);
    return <ol className="ng-route" aria-label="今晚的行程">{itinerary.map(([k,title,action],i)=>
        <li key={k} aria-current={i===active?'step':undefined} data-complete={i<active}>
            <small>{i<active?'✓ ':''}{k}</small><div>{title}{active===i&&<p>{action}<br/>{instruction(t)}</p>}</div>
        </li>)}</ol>
}
export function chapterName(t:Trip){return itinerary[chapter(t)][1]}
export function ActTicket({t,name}:{t:Trip;name:string}){
    const second=t.round===2;
    const letters=souvenirs(t);
    const together=single(t.first,'partner')&&single(t.first,'me');
    const original=single(t.first,'partner')||single(t.first,'me');
    const reflection=afterGuess(t,name);
    return <section className="ng-ticket" key={t.round}>
        <small>{second?'第二幕':'第三幕'}　✦　双人票背面</small>
        <h2>{chapterName(t)}</h2>
        {second?<><p>钟倒退了四分钟。糖罐又站回柜台边上，双人票上的章却还在。</p>
            <p>「刚才吓我一跳。我以为连你也要从头认识我。」</p>
            <p>「不公平啊。刚才全是我在说你是什么样的人。这回换你。」</p>
            <p>{letters.length?letters.map(v=>placeNames[v.place]).join('和')+'又有新消息。':'咖啡馆出了件怪事。'}{name} 把自己的回答封进了信里。</p>
            <strong>「你觉得我接下来会做什么？」</strong></>:
            <><p>{reflection}</p>
            <p>{name} 去柜台取纸袋。又是同一扇窗，这次身边的椅子是空的。</p>
            <strong>{together?'连两个人一起画的那幅画，你一个人也能重现吗？':original?'趁同伴还没回来，试试把刚才的画重放在窗上。':'还记得开窗时那架纸飞机吗？你一个人也能让它飞回来。'}</strong></>}
    </section>
}
