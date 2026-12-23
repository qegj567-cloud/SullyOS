import type { CharacterProfile, SpecialMomentRecord, UserProfile } from '../../types';
import { places, parseShop, type Place, type StoreText } from '../../components/events/christmas/fifth/catalog';
import { isDrawing, type Drawing } from '../../components/events/christmas/fifth/marks';
import {validFaces,type Faces} from './fifthFaces';
import {validIssue,type FifthIssue} from './fifthIssue';
import { exchangeOf, letterPickLimit, yearLetterLimit, readLetter, readMidnight, replies, sceneText, sections, type Exchange, type Letter, type Midnight, type Picks, type Retort } from './fifthScript';

const stages = ['ticket','street','cafe','unwrap','letter','draw','count','black','return','fireworks','album'] as const;
export type Stage = typeof stages[number];
export type Night = {
    id: string; lane: string; stage: Stage;
    online:boolean; memory:boolean; stopped:boolean; attempted:number[]; failed:number[];
    issues?:Partial<Record<number,FifthIssue>>;
    modelOnly?:true; schedule?:4; retryCount?:number;
    // 旧票沿用开票时的记忆范围。新票只记取数方式，不保存上下文或检索结果。
    sharedContext?:true;
    lamp?:Exchange; cafe?:Exchange;
    plan?: Picks;
    opening?:string; greeting?:string; exchanged?:boolean; giftReply?:string; banter?:string[];
    chats?:Partial<Record<Place,Exchange>>;
    jokes?:Partial<Record<Place,Retort>>;
    faces?:Faces;
    visited: Place[]; items: Partial<Record<Place,string>>; shops: Partial<Record<Place,StoreText>>;
    gift:string; ornament:string; parcel?:Letter; midnight?:Midnight; drawing:Drawing;
    sent?:boolean; completedAt?:number;
};
export type Album = { version:1; active?:Night; past:Night[] };

// 只按实际收下的纪念品开门。旧票可能乱序，已逛过的店仍能回去。
export function nextStop(visited: readonly Place[]): Place|'cafe' {
    return places.find(p=>!visited.includes(p)) ?? 'cafe';
}

export function canVisit(visited: readonly Place[], place: Place|'cafe'): boolean {
    return place===nextStop(visited) || (place!=='cafe' && visited.includes(place));
}

// 旧版可以直接去咖啡馆。继续时只改入口，保留那封信、礼物和调用进度。
// 已经在画窗或看结局的旧进度继续播放，收藏回看不受路线影响。
export function resumeNightRoute(n:Night):Night {
    if(!['cafe','unwrap','letter'].includes(n.stage) || nextStop(n.visited)==='cafe')return n;
    return {...n, stage:'street', exchanged:n.exchanged || n.stage!=='cafe'};
}

// 记录本身已经按用户空间、角色分开。迁入独立用户时角色 id 会变，不能将它混入身份键。
// 按 UTF-16 码元逐个处理，玩家昵称只差一个 emoji 的后半个码元也能分开。
export function fifthLaneOf(char: CharacterProfile, user: UserProfile): string {
    const persona = char.userPersona;
    const identity = JSON.stringify([user.name, persona?.name, persona?.appearance, persona?.supplement]);
    let a = 773, b = 851;
    for (let i = 0; i < identity.length; ++i) {
        const unit = identity.charCodeAt(i);
        a = Math.imul(a ^ unit, 16777619);
        b = Math.imul(b ^ unit, 65599);
    }
    return 'f' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}

// Draw the seal once per ticket. Reading an existing night always keeps its seal.
const seals = ['星星','雪花','爱心','月亮'];
export const makeNight = (lane:string,online:boolean,memory:boolean):Night => ({
    id:globalThis.crypto?.randomUUID?.() || 'f'+Date.now()+Math.random().toString(36).slice(2),
    lane,stage:'ticket',online,modelOnly:online || undefined,schedule:online?4:undefined,memory:online && memory,stopped:false,attempted:[],failed:[],
    visited:[],items:{},shops:{},gift:'',ornament:seals[Math.floor(Math.random()*seals.length)],drawing:[],
});
export const openMarketNight = (lane:string):Night => ({...makeNight(lane,true,true),sharedContext:true});
const text = (s:unknown,len:number) => typeof s==='string' && s.length<=len;
const slots = (a:unknown,limit:number) => Array.isArray(a) && a.length<=limit && new Set(a).size===a.length &&
    a.every(n=>Number.isInteger(n) && n>=1 && n<=limit);
function validNight(t:Night,lane:string):boolean {
    if (!t || t.lane !== lane || !t.id || !text(t.id,80)) return false;
    const stage = stages.indexOf(t.stage);
    // 拆礼物、落笔时允许后台仍在写信或准备午夜旁白。进入下一幕后这两份成稿必须已就绪。
    return stage >= 0
        && (stage < stages.indexOf('letter') && t.parcel == null || !!readLetter(t.parcel))
        && (stage < stages.indexOf('count') && t.midnight == null || !!readMidnight(t.midnight))
        && [t.online,t.memory,t.stopped].every(x=>typeof x==='boolean') && (!t.memory||t.online)
        && (t.modelOnly===undefined || t.modelOnly===true && t.online)
        && (t.schedule===undefined || t.schedule===4 && t.modelOnly===true)
        && (t.sharedContext===undefined || t.sharedContext===true && t.memory && t.schedule===4)
        && (t.retryCount===undefined || Number.isSafeInteger(t.retryCount)&&t.retryCount>=0)
        && [t.lamp,t.cafe].every(x=>x===undefined||!!exchangeOf(x))
        && (!t.parcel || text(t.parcel.present,72)&&text(t.parcel.reaction,600))
        && (t.sent === undefined || typeof t.sent === 'boolean')
        && (t.exchanged === undefined || typeof t.exchanged === 'boolean') && validFaces(t.faces)
        && [t.opening,t.greeting,t.giftReply].every(x=>x===undefined||text(x,400))
        && (t.banter===undefined || Array.isArray(t.banter)&&t.banter.length<=5&&t.banter.every(x=>text(x,90)))
        && (t.chats===undefined || !!t.chats && typeof t.chats==='object' && !Array.isArray(t.chats)
            && Object.entries(t.chats).every(([k,v])=>places.includes(k as Place)&&exchangeOf(v)))
        && (t.jokes===undefined || !!t.jokes && typeof t.jokes==='object' && !Array.isArray(t.jokes)
            && Object.entries(t.jokes).every(([k,v])=>places.includes(k as Place)&&replies.includes(v)))
        && slots(t.attempted,t.schedule??6) && slots(t.failed,t.schedule??6) && t.failed.every(n=>t.attempted.includes(n))
        && (t.plan?.year===undefined || t.memory && Array.isArray(t.plan.year) && t.plan.year.length<=yearLetterLimit
            && t.plan.year.every(x=>text(x,30) && /^[0-9a-z]+$/.test(x)))
        && (t.plan == null || sections.every(k=> Array.isArray(t.plan![k]) && t.plan![k].length<=(k==='letter'?letterPickLimit:6) &&
            t.plan![k].every(x=>text(x,30) && /^[0-9a-z]+$/.test(x))))
        && (t.plan?.ideas===undefined || t.memory && !!t.plan.ideas && typeof t.plan.ideas==='object' && !Array.isArray(t.plan.ideas)
            && Object.entries(t.plan.ideas).every(([k,v])=>places.includes(k as Place)&&!!v&&sceneText(v)===v))
        && Array.isArray(t.visited) && t.visited.length<=5 && new Set(t.visited).size===t.visited.length
        && !!t.shops && typeof t.shops==='object' && !Array.isArray(t.shops)
        && !!t.items && typeof t.items==='object' && !Array.isArray(t.items)
        && t.visited.every(p=>places.includes(p) && !!t.shops[p] && text(t.items[p],240))
        && Object.keys(t.items).every(k=>t.visited.includes(k as Place))
        && Object.keys(t.shops).every(k=>places.includes(k as Place) && !!parseShop(k as Place,t.shops[k as Place]))
        && text(t.gift,90) && text(t.ornament,20) && isDrawing(t.drawing);
}

// 私聊卡只携带场次编号。不能借卡读另一身份的信，也不加载正在进行的那一场。
export function readSavedNight(record:SpecialMomentRecord|undefined,lane:string,id:string):Night|undefined {
    const a = record?.customData?.fifth?.[lane] as Album|undefined;
    if(!id || a?.version!==1 || !Array.isArray(a.past))return;
    return a.past.find(t=>t?.id===id && t.stage==='album' && validNight(t,lane));
}
export function readAlbum(record:SpecialMomentRecord|undefined,lane:string):Album {
    const a = record?.customData?.fifth?.[lane] as Album|undefined;
    if(a?.version!==1)return {version:1,past:[]};
    let active=a.active && a.active.stage!=='album' && validNight(a.active,lane)?a.active:undefined;
    // 诊断是可选的。导入或跨版本恢复时，丢掉无法识别的诊断，保留通过校验的进度。
    if(active && active.issues!==undefined){
        const issues:Night['issues']={};
        for(const slot of active.failed){
            const value=active.issues?.[slot];
            if(validIssue(value))issues[slot]=value;
        }
        active={...active,issues:Object.keys(issues).length?issues:undefined};
    }
    return {version:1,active,
        past:Array.isArray(a.past)?a.past.filter(t=>validNight(t,lane)&&t.stage==='album'):[]};
}
export function saveAlbum(record:SpecialMomentRecord|undefined,lane:string,book:Album):SpecialMomentRecord {
    const original=record??{content:'',timestamp:Date.now(),customData:{completed:false}};
    const fifth={...original.customData?.fifth};
    if(!book.active && !book.past.length) delete fifth[lane];
    else fifth[lane]=book;
    return {...original,customData:{...original.customData,fifth}};
}
export function finishNight(a:Album,t:Night):Album {
    const done:Night={...t,stage:'album',plan:undefined,issues:undefined,completedAt:t.completedAt??Date.now()};
    return {version:1,past:[done,...a.past.filter(p=>p.id!==t.id)]};
}
