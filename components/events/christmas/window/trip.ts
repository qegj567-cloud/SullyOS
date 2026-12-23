import type { TalkState } from './Conversation';
import type { CharacterProfile, SpecialMomentRecord, UserProfile } from '../../../../types';
import type { Job, Brief, Script } from '../../../../utils/christmas2026/windowWriter';
import { blank, seed, isSheet, type Sheet } from './ink';
import { firstReview, secondPageFix, places, isPair, type Visit, type Place, type Voice } from './stalls';

export type Opening='erase'|'add'|'open'|'miss';
export type Ending='again'|'minute'|'tomorrow'|'exchange';
export const destinations:Record<Ending,[string,string]>={
    again:['再逛一遍那家店','再来一次'], minute:['把这笔画完','第六分钟'],
    tomorrow:['一起走到路口','明天见'],exchange:['各画一张再交换','两张明信片']
};
export const stages=['fog','sample','street','door','shop','loot','tree','draw','gifts','turn','return','shortcut','solo','together','prediction','talk','stay','zero','exchange','reveal','call','end','blessing','credits','letter','album','done'] as const;
export type Stage=typeof stages[number];
export type Humor=Brief['humor'];
export type Shell='first'|'last'|'both'|'none';
export type Surface='exact'|'partial'|'fresh'|'empty'|'closed';
export const voiceNames:Record<Voice,string>={sully:'萨利',quiet:'阿砚',grand:'礼宾官',friend:'小岚'};
export type Prediction={place:Place;guess:string;answer:string;hit?:boolean;retort?:string};
export type ForecastCard={place:Place;challenge:string;options:string[];intent:number;answer:string;guess?:string;hit?:boolean;draft?:string;retort?:string};
export type Trip={
    reading?:{place:Place;fraction:number};predictions?:Prediction[];forecastCard?:ForecastCard;talk?:TalkState;alone?:Sheet;
    id:string;lane:string;revision:number;voice:Voice;humor:Humor;round:1|2|3;stage:Stage;
    online:boolean;stopped:boolean;memory:boolean;attempted:Job[];failed:Job[];scripts:Partial<Record<Job,Script>>;
    place?:Place;draft?:unknown;visits:Visit[];revisit?:Visit;extra?:Visit;blocked:Place[];shopScript?:Script;
    opening?:Opening;slip?:string;response?:string;answer?:string;folded?:boolean;turnBack?:boolean;
    gift:string;offered:boolean;decor:number[];unwrapped:boolean;returnGift?:string;giftText?:string;
    first:Sheet;second:Sheet;last:Sheet;frost:Sheet;mine:Sheet;theirs:Sheet;action?:string;
    windowState?:Surface;arrival?:string;together?:'keep'|'beside'|'pass'|'close';erased?:boolean;
    preview?:Ending;ending?:Ending;final?:string;note?:string;blessing?:string[];line:string;finished?:number;kept?:Shell;sent?:boolean;
    plan?:Script;intro?:string;surprise?:string;recall?:string;forecast?:string;
};
export type Book={version:1;active?:Trip;past:Trip[];humor?:Humor};
export function laneOf(c:CharacterProfile,u:UserProfile){
    // The account is already isolated by the current space's character store.
    const str=JSON.stringify([c.id,u.name,c.userPersona?.name,c.userPersona?.appearance,c.userPersona?.supplement]);
    let a=773,b=851; for(const x of str){a=Math.imul(a^x.charCodeAt(0),16777619);b=Math.imul(b^x.charCodeAt(0),65599)}
    return 'f'+(a>>>0).toString(36)+'-'+(b>>>0).toString(36);
}
export function initial(lane:string,voice:Voice='friend',humor:Humor='gentle',memory=false,online=false):Trip{
    return {id:globalThis.crypto?.randomUUID?.()||'w'+Date.now()+Math.random().toString(36).slice(2),lane,revision:0,
        voice,humor,round:1,stage:'fog',online,memory,stopped:false,attempted:[],failed:[],scripts:{},
        visits:[],blocked:[],gift:'',offered:false,decor:[],unwrapped:false,first:blank(),second:blank(),last:blank(),
        frost:seed(),mine:blank(),theirs:blank(),line:''};
}
const okVisit=(v:Visit)=>v&&places.includes(v.place)&&['play','correct','drop'].includes(v.choice)&&
    [v.result,v.lead,v.event,v.prop].every(s=>typeof s==='string')&&
    [v.line,v.correction].every(s=>s==null||typeof s==='string')&&
    (!v.pair||isPair(v.pair));
function validExtra(t:Trip){
    if(t.blessing&&(!Array.isArray(t.blessing)||t.blessing.length!==3||t.blessing.some(s=>typeof s!=='string'||s.length>140)))return false;
    if(t.reading&&(!places.includes(t.reading.place)||!Number.isFinite(t.reading.fraction)||t.reading.fraction<0||t.reading.fraction>1))return false;
    const card=t.forecastCard;
    if(t.stage==='prediction'&&!card)return false;
    if(card&&(!places.includes(card.place)||typeof card.challenge!=='string'||typeof card.answer!=='string'||
        !Array.isArray(card.options)||card.options.length!==4||card.options.some(o=>typeof o!=='string')||
        !Number.isInteger(card.intent)||card.intent<0||card.intent>3||[card.guess,card.draft,card.retort].some(v=>v!=null&&typeof v!=='string')))return false;
    if(t.talk&&(!['window','show','replay','meaning','future','thought','ask','reply','pause','snack'].includes(t.talk.step)||
        Object.values(t.talk).some(x=>x!=null&&!['string','boolean','number'].includes(typeof x))))return false;
    if(t.predictions&&(!Array.isArray(t.predictions)||t.predictions.length>2||t.predictions.some(p=>!p||!places.includes(p.place)||typeof p.guess!=='string'||typeof p.answer!=='string')))return false;
    return !t.alone||isSheet(t.alone);
}
function valid(t:Trip,lane:string){
    return !!t&&t.lane===lane&&typeof t.id==='string'&&stages.includes(t.stage)&&
        validExtra(t)&&[1,2,3].includes(t.round)&&
        Object.prototype.hasOwnProperty.call(voiceNames,t.voice)&&(!t.ending||Object.prototype.hasOwnProperty.call(destinations,t.ending))&&
        (!t.preview||Object.prototype.hasOwnProperty.call(destinations,t.preview))&&
        [t.shopScript,t.plan].every(o=>o==null||typeof o==='object'&&Object.values(o).every(x=>typeof x==='string'))&&
        Array.isArray(t.visits)&&t.visits.length<=2&&t.visits.every(okVisit)&&(!t.extra||okVisit(t.extra))&&(!t.revisit||okVisit(t.revisit))&&
        Array.isArray(t.attempted)&&t.attempted.length<=7&&t.attempted.every(k=>Number.isInteger(k)&&k>=1&&k<=7)&&
        new Set(t.attempted).size===t.attempted.length&&['gentle','playful','stage'].includes(t.humor)&&
        typeof t.gift==='string'&&typeof t.line==='string'&&!!t.scripts&&typeof t.scripts==='object'&&
        Object.values(t.scripts).every(script=>!!script&&typeof script==='object'&&Object.values(script).every(s=>typeof s==='string'))&&
        [t.response,t.slip,t.answer,t.final,t.note,t.giftText,t.arrival,t.intro,t.returnGift].every(s=>s==null||typeof s==='string')&&
        (stages.indexOf(t.stage)<stages.indexOf('exchange')||!!t.ending)&&
        Array.isArray(t.blocked)&&Array.isArray(t.decor)&&t.decor.length<=6&&t.decor.every(i=>Number.isInteger(i)&&i>=0&&i<6)&&Array.isArray(t.failed)&&
        (!['door','shop','loot'].includes(t.stage)||!!t.place&&places.includes(t.place))&&
        [t.frost,t.first,t.second,t.last,t.mine,t.theirs].every(isSheet);
}
export function readBook(record:SpecialMomentRecord|undefined,lane:string):Book{
    const book=record?.customData?.windowV1?.[lane] as Book|undefined;
    if(!book||book.version!==1)return {version:1,past:[]};
    return {version:1,active:book.active&&valid(book.active,lane)?book.active:undefined,
        past:Array.isArray(book.past)?book.past.filter(t=>valid(t,lane)&&t.stage==='done').slice(0,4):[],humor:book.humor};
}
export function saveBook(record:SpecialMomentRecord|undefined,lane:string,book:Book):SpecialMomentRecord{
    const old=record??{content:'',timestamp:Date.now(),customData:{completed:false}};
    const windowV1={...old.customData?.windowV1};
    if(!book.active&&!book.past.length)delete windowV1[lane];else windowV1[lane]=book;
    return {...old,customData:{...old.customData,windowV1}};
}
export const effective=(t:Trip)=>[...t.visits.map(v=>v.place===t.revisit?.place?t.revisit:v),...(t.extra?[t.extra]:[])];
export const souvenirs=(t:Trip)=>effective(t).filter(v=>v.choice!=='drop'&&!t.blocked.includes(v.place));
export const propOf=(t:Trip)=>souvenirs(t).at(-1)?.prop||'咖啡馆的纸杯垫';
export function available(t:Trip):Place[]{
    if(t.round===3)return [];
    if(t.round===1)return t.visits.length===2?[]:places.filter(p=>!t.visits.some(v=>v.place===p));
    if(!t.revisit)return t.visits.map(v=>v.place);
    return t.extra?[]:places.filter(p=>!t.visits.some(v=>v.place===p));
}
export function canLeave(t:Trip){return t.round===1?t.visits.length>0:!!t.revisit}
export function choose(t:Trip,place:Place):Trip{
    if(t.stage!=='street'||!available(t).includes(place))return t;
    return {...t,stage:'door',place,draft:undefined,shopScript:undefined};
}
export function receive(t:Trip,v:Visit):Trip{
    if(t.stage!=='shop'||t.place!==v.place||!available(t).includes(v.place))return t;
    const updated={...t,stage:'loot' as const,reading:undefined,draft:undefined,shopScript:undefined};
    if(t.round===1)return {...updated,visits:[...t.visits,v]};
    return t.revisit?{...updated,extra:v}:{...updated,revisit:v};
}
export function backToWindow(t:Trip):Trip{
    if(!['street','loot'].includes(t.stage)||!canLeave(t))return t;
    return {...t,stage:t.round===1?'tree':'draw',place:undefined,action:undefined};
}
export function chime(t:Trip):Trip{
    if(t.stage!=='turn'||t.round===3)return t;
    return {...t,stage:'return',round:t.round===1?2:3,place:undefined,action:undefined};
}
export function closeNight(t:Trip,ending:Ending):Trip{
    if(t.stage!=='zero'||t.ending||!Object.prototype.hasOwnProperty.call(destinations,ending))return t;
    return {...t,stage:ending==='exchange'?'exchange':'call',ending,blessing:undefined};
}
export function finalize(t:Trip,keep:Shell):Trip{
    return {...t,alone:undefined,forecastCard:undefined,
        talk:t.talk?{...t.talk,answer:undefined,ask:undefined}:undefined,stage:'done',finished:t.finished||Date.now(),kept:keep,first:['first','both'].includes(keep)?t.first:blank(),
        last:['last','both'].includes(keep)?t.last:blank(),second:keep==='both'?t.second:blank(),frost:blank(),
        mine:keep==='none'?blank():t.mine,theirs:keep==='none'?blank():t.theirs,
        scripts:{},plan:undefined,shopScript:undefined,draft:undefined};
}
export function clock(t:Trip){
    if(t.ending&&['end','blessing','credits','letter','album','done'].includes(t.stage))return t.ending==='minute'?'00:01':'00:00';
    if(t.stage==='prediction'){
        const finished=!!t.forecastCard?.guess&&((t.predictions?.length||0)+1>=Math.max(1,souvenirs(t).length));
        return finished?'23:59':t.predictions?.length?'23:58':'23:56';
    }
    if(t.stage==='stay')return '00:00';
    if(t.stage==='zero'||t.ending)return '00:00';
    if(['fog','sample','return','shortcut'].includes(t.stage))return '23:55';
    if(['street','door','shop','loot'].includes(t.stage)){
        if(t.stage==='loot')return (t.round===1?t.visits.length===2:!!t.extra)?'23:58':'23:57';
        return (t.round===1?t.visits.length:!!t.revisit)?'23:58':'23:56';
    }
    return '23:59';
}
export function revoke(t:Trip,place?:Place):Trip{
    // Invalidate all cached text based on hidden observations, including planned callbacks.
    return {...t,revision:t.revision+1,memory:false,scripts:{},shopScript:undefined,plan:undefined,
        blocked:place?[...new Set([...t.blocked,place])]:t.blocked,slip:undefined,answer:undefined,response:undefined,
        intro:undefined,surprise:undefined,forecast:undefined,giftText:undefined,returnGift:undefined,recall:undefined};
}
export const besideMotif='雪花';
export const exchangeMotif=(t:Trip)=>t.decor.includes(4)?'雪人':t.revisit?.place==='cinema'?'月亮':'纸飞机';

export function brief(t:Trip,scope:string):Brief{
    // Freeze only visible scene fragments. A rewritten stop supersedes the old scene.
    const plan:Script={...t.plan,'ui.besideMotif':besideMotif};
    if(!t.blocked.includes('shop')){
        plan['ui.shopEarly']=firstReview;
        plan['ui.shopCorrection']=secondPageFix;
    }
    if(t.talk?.thought)plan['ui.thought']=t.talk.thought;
    if(t.talk?.invitation)plan['ui.invitation']=t.talk.invitation;
    if(t.ending==='exchange' && t.stage==='call'){
        const sent=t.theirs.find(e=>e.by==='partner'&&e.kind==='asset');
        if(sent?.motif)plan['ui.exchangeMotif']=sent.motif;
    }
    const played=souvenirs(t);
    if(t.ending==='again' && played.length)plan['ui.focusPlace']=(played.find(v=>v.place===t.revisit?.place)??played[0]).place;
    if(!t.revision) for(const v of played){
        if(v.choice!=='play')continue;
        plan[v.place+'.lead']=v.lead;
        plan[v.place+'.result']=v.result;
    }
    return {runId:t.id,scope,version:t.revision,memory:t.memory,humor:t.humor,place:t.place,
        visited:souvenirs(t).map(({place,prop,event,correction})=>({place,prop,event,correction})),
        blocked:t.blocked,opening:t.opening,gift:t.offered?t.gift:undefined,ornament:t.offered?t.decor.map(i=>ornaments[i]).join('、'):undefined,
        ending:t.ending,windowState:t.windowState,plan:t.stage==='door'&&t.place&&!t.blocked.includes(t.place)?{...plan,
            ['hook.'+t.place]:t.scripts[1]?.['hook.'+t.place]||'',[t.place+'.title']:t.scripts[2]?.[t.place+'.title']||''}:plan,
        facts:[t.opening&&'已经在咖啡馆开窗',t.offered&&(t.gift?'放下了礼物':'空手赴约'),t.unwrapped&&'已拆开回礼',t.unwrapped&&t.returnGift&&'回礼是'+t.returnGift,
            t.revisit&&'已经在第二轮重访',t.action==='all'&&'主动重放整张画',t.together&&'柜台回来后的选择 '+t.together,
            t.ending==='exchange'&&t.stage==='call'&&'完成各自的明信片'].filter(Boolean) as string[]};
}
export const ornaments=['金色星星','玻璃爱心','银铃铛','蝴蝶结','小雪人','月亮'];
export function sceneText(t:Trip,place:Place):Script {
    if(t.blocked.includes(place))return {};
    const active=t.round===2&&!t.revisit?4:t.round===1&&t.visits.length?3:2;
    const out:Script={};
    for(const id of [2,active]){
        for(const [k,v] of Object.entries(t.scripts[id as Job]||{})){
            if(k.startsWith(place+'.'))out[k.slice(place.length+1)]=v;
            if(['guess','match','miss'].includes(k)&&id===4)out[k]=v;
        }
    }
    if(!out.scene&&t.scripts[1]?.['fallback.'+place])out.scene=t.scripts[1]['fallback.'+place];
    return out;
}
