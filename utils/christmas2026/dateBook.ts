import { endingKeys, type DateCard, type DateEnding, type DateFinal, type GiftReply, type GlassReply, type DateTurn, type Side } from './dateGame';
import type { SpecialMomentRecord } from '../../types';

export type Source = 'online'|'local';
export type Episode = { source:Source; cards:DateCard[] };
export type ReelProps = { gift?:string; ornament?:string; exchange?:GiftReply; glassReply?:GlassReply; giftSource?:Source };
export type Draft = ReelProps & {
    version: 3; id: string;
    /** 只在当局预生成时传递，不保存 API 配置、原始聊天或未过滤的响应。 */
    plan: string;
    episodes: Episode[];
    history: DateTurn[];
    opened?:boolean;
    giftPending?:boolean;
    online: boolean;
    attempted: number[];
    pending?: number;
    failed?: number;
};
export type DateMemory = ReelProps & {
    id:string; ending:DateEnding; finale:DateFinal; lastLine?:string;
    history:DateTurn[];
    sources:Source[]; completedAt:number;
};
export type GlassDrawing = { reply?:GlassReply; userPrayerText:string; userStrokes:{x:number;y:number}[][] };
export type DateBook = {
    glass?:GlassDrawing;
    draft?:Draft;
    routes: Partial<Record<DateEnding,DateMemory>>;
};
export const pathOf=(r: Pick<Draft,'history'>):Side[] => r.history.map(t=>t.pick);

const short = (v:unknown,max=300) => typeof v==='string' && v.length>0 && v.length<=max;
const lines = (v:unknown) => Array.isArray(v) && v.length>0 && v.length<=50 && v.every(x=>short(x,800));
function validCard(c:DateCard) {
    return c && short(c.title) && short(c.scene, 1200) && short(c.art,40) && lines(c.lines) &&
        Array.isArray(c.choices) && c.choices.length===2 && c.choices.every(o=>o && short(o.label) && lines(o.reaction));
}
const validHistory = (v:unknown) => Array.isArray(v) && v.length<=13 &&
    v.every(t=>t && (t.pick===0 || t.pick===1) && validCard(t.card));
const validSource = (v:Source) => v==='local' || v==='online';

function validReel(d:ReelProps){
    const g=d.glassReply, r=d.exchange;
    return (d.gift===undefined||short(d.gift,100))&&(d.ornament===undefined||short(d.ornament,100))&&
        (!g||short(g.motif)&&short(g.caption)&&lines(g.words))&&(!r||short(r.present)&&lines(r.words));
}
function validDraft(d:Draft) {
    if (!d || !validReel(d) || d.version!==3 || !short(d.id) || typeof d.plan!=='string' || d.plan.length>5000 ||
        typeof d.online!=='boolean' ||
        !Array.isArray(d.episodes) || d.episodes.length>4 || !d.episodes.every(e=>e && validSource(e.source) &&
            Array.isArray(e.cards) && e.cards.length===3 && e.cards.every(validCard)) ||
        !Array.isArray(d.attempted) || d.attempted.length>6 || d.attempted.some(n=>!Number.isInteger(n) || n<0 || n>5) ||
        new Set(d.attempted).size!==d.attempted.length || !validHistory(d.history)) return false;
    if(!!d.gift!==!!d.ornament || (d.gift && d.history.length<7) || (!d.gift && (d.exchange || d.giftPending || d.opened))
        || (d.opened && (d.history.length<9 || !d.exchange))) return false;
    return d.history.length<=d.episodes.length*3+Number(d.episodes.length===4)
        && (d.history.length<=7 || !!d.gift) && (d.history.length<=9 || !!d.exchange && !!d.opened);
}

export function readDateBook(record?: SpecialMomentRecord,legacy=false):DateBook {
    const raw=legacy?record?.customData?.dateBook:record?.customData?.snowFilm;
    const book:DateBook={routes:{}};
    const glass=(raw?.glass??record?.customData?.dateBook?.glass) as GlassDrawing | undefined;
    if (glass && typeof glass.userPrayerText==='string' && glass.userPrayerText.length<=120 &&
        Array.isArray(glass.userStrokes) && glass.userStrokes.every(stroke=>Array.isArray(stroke) &&
        stroke.every(p=>p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1))) {
        const {reply,...drawing}=glass;
        book.glass=reply && validReel({glassReply:reply})?glass:drawing;
    }
    if (validDraft(raw?.draft)) book.draft=raw.draft;
    for(const id of endingKeys){
        const v=raw?.routes?.[id] as DateMemory | undefined;
        if (v && (v.lastLine===undefined||short(v.lastLine,120)) && validReel(v) && v.ending===id && short(v.id) && Number.isFinite(v.completedAt) && short(v.finale?.title)
            && short(v.finale.message,1000) && lines(v.finale.lines) && validHistory(v.history)
            && v.history.length>=12 && Array.isArray(v.sources) && v.sources.every(validSource)) book.routes[id]=v;
    }
    return book;
}

/** 旧版守夜和卡牌邮戳在同一角色另存，重开约会不会动它们。 */
export function saveDateBook(previous: SpecialMomentRecord | undefined, book:DateBook):SpecialMomentRecord {
    const old = previous ?? {content:'',timestamp:Date.now(),customData:{version:1,completed:false}};
    const latest=Object.values(book.routes).sort((a,b)=>b.completedAt-a.completedAt)[0];
    return {...old, ...(!old.customData?.replaySnapshot && latest ?
        {content:latest.finale.message,timestamp:latest.completedAt,source:'generated' as const} : {}),
        customData:{...old.customData, snowFilm:book}};
}

export const newDraft=(online:boolean,id:string):Draft=>({
    version:3,id,plan:'',episodes:[],history:[],online,attempted:[],
});
