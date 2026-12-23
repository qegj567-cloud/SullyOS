import { room, squareBounds, type Bounds } from './glassView';
import { asset, clamp, dist, half, illustrate, inks, knownMotif, norm,
    type Color, type Half, type Motif, type Pt, type Trace, type XY } from './stencils';

export type Hand = 'me'|'partner';
export type ReplayChoice = Hand|'all';
type Kind = 'pen'|'erase'|'stamp'|'text'|'asset'|'undo'|'clear';
export type InkEvent = {
    id:string;
    layer:number;
    at:number;
    by:Hand;
    source:'seed'|'live'|'replay';
    original?:string;
    triggeredBy:Hand;
    batch:string;
    kind:Kind;
    width:number;
    // A finger removes condensation. Older ink-only recordings omit this flag.
    mist?:true;
    paths:Trace[];
    targets:string[];
    text?:string;
    motif?:string;
    stamp?:{shape:Half; center:XY; right:boolean;scale?:number};
};
export type Sheet = InkEvent[];
export const blank = ():Sheet => [];
export const startSize=1080;
export const printFont='"Songti SC","SimSun",serif';
export const handFont='"Bradley Hand","Segoe Print","Kaiti SC","STKaiti","KaiTi","FangSong",cursive,serif';
export const formatVersion='dec-window-1';
const MAX_EVENTS=600, MAX_POINTS=120000;
export const LIMIT_PER_LINE=1536;
const isNumber=(n:number,bound=1)=>Number.isFinite(n) && n>=0 && n<=bound;
const xy=(p:XY)=>p && isNumber(p.x) && isNumber(p.y);
const time=(t:number)=>Number.isSafeInteger(t)&&isNumber(t,Number.MAX_SAFE_INTEGER);
const hand=(h:Hand)=>h==='me'||h==='partner';
const label=(s:string)=>typeof s==='string'&&/^[a-z0-9_-]{1,48}$/i.test(s);

export function isSheet(value:unknown):value is Sheet {
    if(!Array.isArray(value) || value.length>MAX_EVENTS) return false;
    let count=0,travel=0;
    const seen=new Set<string>();
    return value.every((e:InkEvent, i:number)=>{
        if(!e || !label(e.id) || seen.has(e.id) || !label(e.batch) || e.layer!==i ||
            !time(e.at) || !hand(e.by) || !hand(e.triggeredBy) ||
            !['seed','live','replay'].includes(e.source) ||
            (e.source==='replay' && !label(e.original!)) ||
            !['pen','asset','text','stamp','erase','undo','clear'].includes(e.kind) ||
            (e.mist!==undefined && (e.mist!==true || !(['pen','erase','asset','stamp'].includes(e.kind) || (e.kind==='text' && e.by==='partner')))) ||
            !isNumber(e.width,.25) || !e.width || !Array.isArray(e.paths) || e.paths.length>80 ||
            !Array.isArray(e.targets) || e.targets.length>i || !e.targets.every(t=>seen.has(t)) ||
            (e.kind==='text' && (typeof e.text!=='string'|| e.text.length>80)) ||
            (e.kind==='asset' && !knownMotif(e.motif)) ||
            (e.kind!=='stamp' && e.stamp!==undefined) || (e.kind!=='text' && e.text!==undefined) ||
            (e.kind!=='asset' && e.motif!==undefined) ||
            (e.kind==='stamp' && (!e.stamp || !xy(e.stamp.center) || typeof e.stamp.right!=='boolean' ||
                (e.stamp.scale!==undefined&&(!isNumber(e.stamp.scale)||e.stamp.scale===0)) ||
                !['心','星'].includes(e.stamp.shape))) ||
            ((e.kind==='undo'||e.kind==='clear') !== (e.paths.length===0))) return false;
        seen.add(e.id);
        return e.paths.every(line=>{
            if (!line || !inks.includes(line.color) || !Array.isArray(line.points) ||
                !line.points.length || line.points.length>LIMIT_PER_LINE) return false;
            count+=line.points.length;
            return count<=MAX_POINTS && line.points.every((p,j)=>xy(p)&&time(p.t)&&(!j||(p.t>=line.points[j-1].t && (travel+=dist(p,line.points[j-1]))<3500)));
        });
    });
}

export function endOf(s:Sheet) {
    let end=0;
    for(const event of s) {
        end=Math.max(end,event.at);
        for(const path of event.paths) end=Math.max(end,event.at+(path.points.at(-1)?.t || 0));
    }
    return end;
}
const make=(s:Sheet, kind:Kind, by:Hand, at:number, paths:Trace[]=[], width=.008):InkEvent=>{
    const id='p'+s.length;
    return {id,layer:s.length,at:Math.max(0,Math.round(at)),by,source:'live',triggeredBy:by,
        batch:id,kind,width,paths,targets:[]};
};
// Event order is pen-down order. A replay is a reversible batch. Its embedded
// undo/clear events refer only to the copied ids, never to the original sheet.
export function visible(s:Sheet, t=Infinity):Sheet {
    const out:Sheet=[], removed=new Set<string>();
    for(let i=s.length-1;i>=0;i--){
        const e=s[i];
        if(e.at>t || removed.has(e.id)) continue;
        if(e.kind==='clear') break;
        if(e.kind==='undo') {
            for(const id of e.targets) removed.add(id);
        } else out.push(e);
    }
    return out.reverse();
}
export function undoGroup(s:Sheet) {
    const gone=new Set<string>();
    for(let i=s.length-1;i>=0;i--) {
        const e=s[i];
        if(gone.has(e.id)) continue;
        if(e.kind==='undo' && e.source!=='replay') e.targets.forEach(k=>gone.add(k));
        else if(e.source!=='seed') return e.batch;
    }
    return undefined;
}
export function undo(s:Sheet, at=endOf(s)):Sheet {
    const batch=undoGroup(s);
    if(!batch) return s;
    const e=make(s,'undo','me',at);
    e.targets=s.filter(a=>a.batch===batch).map(a=>a.id);
    return [...s,e];
}
export function clearSheet(s:Sheet,at=endOf(s)):Sheet {
    return [...s,make(s,'clear','me',at)];
}
export function seed():Sheet {
    // Fold the paper in place. Only draw the faces of the plane, never a flight path.
    const faces=illustrate('纸飞机',{x:.5,y:.445},.236,1100).slice(0,2);
    const e=make([],'asset','partner',0,faces.map((p,i)=>({...p,color:inks[i]})),.0105);
    e.mist=true;
    return [{...e,id:'opening',batch:'opening',motif:'纸飞机',source:'seed'}];
}

// Opening takes as many swipes as the player wants. Only actual contact
// with the paper plane can trigger the damaged-plane response.
export function openingGesture(sheet:Sheet) {
    if(sheet.some(e=>e.kind==='erase' && e.targets.includes('opening'))) return 'erase';
    if(sheet.some(e=>e.kind==='pen')) return 'add';
    return sheet.some(e=>e.kind==='erase')?'miss':'open';
}

export function clipLine(ps:Pt[], elapsed:number) {
    if (!ps.length || elapsed<ps[0].t) return [];
    if (elapsed>=ps[ps.length-1].t) return ps;
    const i=ps.findIndex(p=>p.t>elapsed), a=ps[i-1], b=ps[i];
    if (elapsed===a.t) return ps.slice(0,i);
    const u=clamp((elapsed-a.t)/(b.t-a.t));
    return ps.slice(0,i).concat({x:a.x+u*(b.x-a.x),y:a.y+u*(b.y-a.y),t:elapsed});
}

// Small CPU-only raster used for occupancy and accessibility. It is never sent
// to a model. Final pixels come from the fixed-size canvas, not this mask.
const resolution=112;
type MapGrid=Uint16Array;
function eachPixel(ps:Pt[],width:number,apply:(index:number)=>void) {
    const r=Math.max(.72,width*resolution/2);
    for(let i=0;i<ps.length;i++) {
        const p=ps[i], prev=ps[Math.max(0,i-1)];
        const n=Math.max(1,Math.ceil(dist(prev,p)*resolution*1.3/Math.max(1,r/3)));
        for(let j=1;j<=n;j++){
            const x=clamp(prev.x+(p.x-prev.x)*j/n)*resolution;
            const y=clamp(prev.y+(p.y-prev.y)*j/n)*resolution;
            for(let a=Math.max(0,Math.floor(y-r));a<=Math.min(resolution-1,y+r);a++){
                const row=a*resolution;
                for(let b=Math.max(0,Math.floor(x-r));b<=Math.min(resolution-1,x+r);b++){
                    if((a+.5-y)**2+(b+.5-x)**2<=r*r) apply(row+b);
                }
            }
        }
    }
}
function mask(s:Sheet,t=Infinity):MapGrid {
    const grid=new Uint16Array(resolution*resolution);
    for(const e of visible(s,t)) {
        if(e.kind==='erase' && !e.targets.length) continue;
        if(e.kind==='text') {
            const p=e.paths[0].points[0], ext=textWidth(e)/2;
            eachPixel([{...p,x:p.x-ext},{...p,x:p.x+ext}],e.width,k=>{grid[k]=e.layer+1;});
        } else {
            for(const trace of e.paths) eachPixel(clipLine(trace.points,t-e.at),e.width,
                k=>{grid[k]=e.kind==='erase'?0:e.layer+1;});
        }
    }
    return grid;
}
export function coverage(s:Sheet) {
    let used=0;
    const cells=mask(s);
    for(const k of cells) if(k) used++;
    return used/cells.length;
}

// Exact closed-segment test, including a tap (one degenerate segment).
const projection=(p:XY,a:XY,b:XY)=>{
    const dx=b.x-a.x,dy=b.y-a.y;
    const u=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1));
    return {x:a.x+u*dx,y:a.y+u*dy};
};
const cross=(a:XY,b:XY,p:XY)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
export function touches(a:XY,b:XY,c:XY,d:XY,w:number) {
    if (Math.max(a.x,b.x)+w<Math.min(c.x,d.x) || Math.min(a.x,b.x)-w>Math.max(c.x,d.x) ||
        Math.max(a.y,b.y)+w<Math.min(c.y,d.y) || Math.min(a.y,b.y)-w>Math.max(c.y,d.y)) return false;
    if(cross(a,b,c)*cross(a,b,d)<0 && cross(c,d,a)*cross(c,d,b)<0) return true;
    return Math.min(dist(a,projection(a,c,d)),dist(b,projection(b,c,d)),
        dist(c,projection(c,a,b)),dist(d,projection(d,a,b)))<=w;
}
function crossed(e:InkEvent, cloth:Pt[],start:number,width:number) {
    for(const tr of e.paths) {
        let points=tr.points;
        if(e.kind==='text') {
            const p=points[0], ext=textWidth(e)/2;
            points=[{...p,x:p.x-ext},{...p,x:p.x+ext}];
        }
        for(let i=0;i<cloth.length;i++) {
            const until=start+cloth[i].t-e.at;
            if(points[0].t>until) continue;
            const shown=clipLine(points,until);
            for(let j=0;j<shown.length;j++) {
                if(touches(cloth[Math.max(0,i-1)],cloth[i],shown[Math.max(0,j-1)],shown[j],(width+e.width)/2)) return true;
            }
        }
    }
    return false;
}
export function stroke(s:Sheet,points:Pt[],tool:'pen'|'erase',at=endOf(s),color:Color=inks[0],width=tool==='pen'?.009:.103,mist=false):Sheet {
    if (!points.length) return s;
    const e=make(s,tool,'me',at,[{points:points.map(p=>({...p})),color}],width);
    if(mist) e.mist=true;
    if(tool==='erase') e.targets=visible(s,at+points[points.length-1].t)
        .filter(v=>v.kind!=='erase' && crossed(v,points,e.at,width)).map(v=>v.id);
    return [...s,e];
}
export function textWidth(e:InkEvent) {
    return Math.min(.84,Math.max(1,Array.from(e.text||'').length)*e.width);
}
export function writeText(s:Sheet, value:string, p:XY,at=endOf(s),bounds=squareBounds):Sheet {
    const text=Array.from(value.trim().replace(/\s+/g,' ')).slice(0,20).join('');
    if(!text) return s;
    const count=Array.from(text).length;
    const width=Math.min(.062*room(bounds),(bounds.right-bounds.left)*.94/count);
    const size=count*width/2;
    const anchor={x:clamp(p.x,bounds.left+size,bounds.right-size),y:clamp(p.y,bounds.top+width,bounds.bottom-width),t:0};
    return [...s,{...make(s,'text','me',at,[{points:[anchor],color:inks[0]}],width),text}];
}

// Look for a clear square near the last real endpoint. Only a deliberately
// selected half stamp can be paired. Free strokes carry no semantic label.
export function vacant(s:Sheet, prefer:XY={x:.5,y:.46}, desired=.34,bounds:Bounds=squareBounds,
    penalty?:(slot:XY & {size:number})=>number) {
    const grid=mask(s), stride=resolution+1;
    const prefix=new Uint16Array(stride*stride);
    for(let y=1;y<=resolution;y++) for(let x=1;x<=resolution;x++) {
        const i=y*stride+x;
        prefix[i]=prefix[i-1]+prefix[i-stride]-prefix[i-stride-1]+(grid[(y-1)*resolution+x-1]?1:0);
    }
    const scale=room(bounds);
    desired*=scale;
    let best={x:.5,y:.5,size:desired}, score=Infinity;
    for(let size=desired;size>=.119*scale;size-=.04*scale) {
        const r=Math.ceil((size/2+.022*scale)*resolution);
        for(let y=Math.ceil(bounds.top*resolution)+r;y<=bounds.bottom*resolution-r;y+=3)
        for(let x=Math.ceil(bounds.left*resolution)+r;x<=bounds.right*resolution-r;x+=3) {
            const n=prefix[(y+r)*stride+x+r]-prefix[(y-r)*stride+x+r]-
                prefix[(y+r)*stride+x-r]+prefix[(y-r)*stride+x-r];
            const p={x:x/resolution,y:y/resolution,size};
            const cost=n*4+dist(p,prefer)+(desired-size)*1.6+(penalty?.(p)??0);
            if(cost<score) {score=cost;best=p;}
        }
    }
    return best;
}
export function remainingMarks(s:Sheet) {
    const ids=new Set(mask(s));
    return visible(s).filter(e=>ids.has(e.layer+1));
}
export function openStamp(s:Sheet,who:Hand) {
    const marks=visible(s);
    const open=remainingMarks(s).reverse().find(e=>e.stamp && !e.stamp.right && e.by!==who &&
        !marks.some(m=>m.targets.includes(e.id) && (m.kind==='erase' || m.stamp?.right)));
    return open;
}
export function stamp(s:Sheet, shape:Half, point:XY,by:Hand='me',at=endOf(s),mate?:InkEvent,bounds=squareBounds):Sheet {
    const scale=mate?.stamp?.scale??(mate?1:room(bounds));
    const margin=.17*scale;
    const center=mate?.stamp?.center ?? {
        x:norm(clamp(point.x,bounds.left+margin,bounds.right-margin)),
        y:norm(clamp(point.y,bounds.top+margin,bounds.bottom-margin)),
    };
    const right=!!mate;
    const trace=half(shape,center,right,by==='me'?inks[0]:inks[1],scale);
    const e=make(s,'stamp',by,at,[trace],mate?.width??.017*scale);
    e.mist=true;
    e.stamp={shape,center:{...center},right,scale};
    if(mate) e.targets=[mate.id];
    return [...s,e];
}
export function partnerLead(s:Sheet,at=endOf(s),bounds=squareBounds):Sheet {
    const p=vacant(s,undefined,.34,bounds);
    return stamp(s,'星',p,'partner',at,undefined,bounds);
}
export function joinStamp(s:Sheet,at=endOf(s)):Sheet {
    const mate=openStamp(s,'me');
    return mate?.stamp?stamp(s,mate.stamp.shape,mate.stamp.center,'me',at,mate):s;
}
export function partnerMotif(s:Sheet,motif:Motif,at:number,paths:Trace[],width:number):InkEvent {
    return {...make(s,'asset','partner',at,paths,width),mist:true,motif};
}
export function partnerMistText(s:Sheet,text:string,anchor:XY,width:number,at:number,duration=0):InkEvent {
    const p={x:norm(anchor.x),y:norm(anchor.y),t:0};
    const points=duration>0?[p,{...p,t:Math.round(duration)}]:[p];
    return {...make(s,'text','partner',at,[{color:inks[0],points}],width),mist:true,text};
}
export function companion(s:Sheet,motif?:string,at=endOf(s),bounds=squareBounds):Sheet {
    const mate=openStamp(s,'partner');
    if (mate?.stamp) return stamp(s,mate.stamp.shape,mate.stamp.center,'partner',at,mate);
    const active=remainingMarks(s).reverse();
    const user=active.find(e=>e.by==='me');
    const last=user?.paths.at(-1)?.points.at(-1);
    const previous=active.find(e=>e.motif)?.motif;
    const fallback=knownMotif(previous) ? asset(previous).accessories[s.length%2] : '雪人';
    const selected=knownMotif(motif)?motif:fallback;
    const art=asset(selected);
    const slot=vacant(s,last || {x:.48,y:.44},.40,bounds);
    const size=clamp(slot.size,Math.min(art.scale[0],room(bounds)*.35),art.scale[1]);
    return [...s,partnerMotif(s,selected,at,illustrate(selected,slot,size),clamp(.041*size,.005,.014))];
}

export function single(s:Sheet,who:Hand) {
    return remainingMarks(s).reverse().find(e=>e.by===who);
}
export function appendReplay(s:Sheet, src:Sheet, who:ReplayChoice, at=endOf(s)):Sheet {
    const take=who==='all'?src:[single(src,who)].filter((e):e is InkEvent=>!!e);
    if(!take.length) return s;
    const result=s.slice();
    const base='r'+s.length;
    if(who==='all' && s.length) {
        const clear=make(result,'clear','me',at);
        result.push({...clear,batch:base});
    }
    const map=new Map(take.map((e,i)=>[e.id,base+'_'+i]));
    for(const e of take) {
        result.push({
            ...e,
            id:map.get(e.id)!,
            batch:base, layer:result.length, source:'replay', triggeredBy:'me',
            original:e.original || e.id,
            at:Math.round(at+e.at-take[0].at),
            targets:e.targets.flatMap(k=>map.has(k)?[map.get(k)!]:[]),
            paths:e.paths.map(l=>({color:l.color,points:l.points.map(p=>({...p}))})),
            ...(e.stamp?{stamp:{...e.stamp,center:{...e.stamp.center}}}:{}),
        });
    }
    return result;
}
export const replay=(src:Sheet,who:ReplayChoice)=>appendReplay([],src,who,0);

// Stable signature of the print, not of its provenance or elapsed time.
export const renderKey=(s:Sheet) => JSON.stringify([formatVersion,startSize,printFont,
    visible(s).filter(e=>e.kind!=='erase'||e.targets.length||e.mist).map(e=>[
        e.kind,e.width,e.mist===true,e.text || '',e.paths.map(line=>[line.color,line.points.map(p=>[norm(p.x),norm(p.y)])]),
    ]),
]);
export function inspect(s:Sheet, original:Sheet):'exact'|'partial'|'fresh'|'empty' {
    const shown=remainingMarks(s);
    if(!shown.length) return 'empty';
    if(renderKey(s)===renderKey(original)) return 'exact';
    return shown.some(e=>e.source==='live')?'fresh':'partial';
}
