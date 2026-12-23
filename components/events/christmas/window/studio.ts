import { frostBase, wipe, wipeHandText } from './mist';
import { windowLight } from './WindowLight';
import { clipLine, printFont, startSize, textWidth, visible, type InkEvent, type Sheet } from './ink';
import { clamp, type Pt } from './stencils';

export type PrintOptions = { handwriting:boolean; text:boolean };
export type Crop = { left:number; top:number; right:number; bottom:number };
export const fullPage:Crop={left:0,top:0,right:100,bottom:100};
export const allLayers:PrintOptions={handwriting:true,text:true};
const side=startSize;

function trace(c:CanvasRenderingContext2D, points:Pt[]) {
    const p=points[0];
    c.beginPath();
    c.moveTo(p.x*side,p.y*side);
    if(points.length===1) c.lineTo(p.x*side+.01,p.y*side);
    for(let i=1;i<points.length;i++) c.lineTo(points[i].x*side,points[i].y*side);
    c.stroke();
}

function restoreMist(c:CanvasRenderingContext2D,points:Pt[],veil:HTMLCanvasElement) {
    const mist=c.createPattern(veil,'no-repeat');
    if(!mist) return;
    c.strokeStyle=mist;
    const width=c.lineWidth;
    // A breath of fresh steam fills the cleared area from the centre.
    for(const [scale,opacity] of [[1.33,.06],[1.2,.15],[1.1,.26],[1,.54],[.89,.8],[.8,1]]) {
        c.lineWidth=width*scale;
        c.globalAlpha=opacity;
        trace(c,points);
    }
    c.lineWidth=width;
    c.globalAlpha=1;
}

function mark(c:CanvasRenderingContext2D,e:InkEvent,t:number,moving:boolean,veil?:HTMLCanvasElement) {
    if(e.kind==='undo'||e.kind==='clear'||t<e.at) return;
    c.save();
    c.lineWidth=e.width*side;
    c.lineJoin=c.lineCap='round';
    if(e.kind==='erase'&&!veil) c.globalCompositeOperation='destination-out';
    for(const line of e.paths) {
        if(e.mist && e.kind==='text') {
            const anchor=line.points[0];
            if(!anchor) continue;
            const start=anchor.t, end=line.points[line.points.length-1]?.t??start;
            const progress=end>start?clamp((t-e.at-start)/(end-start)):1;
            if(progress>0) wipeHandText(c,e.text||'',anchor,e.width,progress);
            continue;
        }
        const points=clipLine(line.points,t-e.at);
        if(!points.length) continue;
        if(e.mist) {wipe(c,points,e.width);continue;}
        if(e.kind==='erase' && veil) {restoreMist(c,points,veil);continue;}
        const tip=points[points.length-1];
        c.fillStyle=c.strokeStyle=line.color;
        if(e.kind==='text') {
            c.textAlign='center';
            c.textBaseline='middle';
            c.font='600 '+Math.round(e.width*side)+'px '+printFont;
            c.shadowColor='#0b243e';
            c.shadowBlur=7;
            c.fillText(e.text||'',tip.x*side,tip.y*side,textWidth(e)*side);
        } else {
            if(e.kind!=='erase') {
                c.shadowColor='#1f305ac4';
                c.shadowBlur=8;
                if(e.kind==='asset' && e.motif==='纸飞机' && line===e.paths[0] && points.length>2 && points.at(-1)!.t===line.points.at(-1)!.t && e.paths.length===2){
                    const g=c.createLinearGradient(350,260,650,550);
                    g.addColorStop(0,'#fff9e3d9');g.addColorStop(.53,'#dceeffa3');g.addColorStop(1,'#f5d5deb3');
                    c.beginPath();c.moveTo(points[0].x*side,points[0].y*side);
                    for(const p of points)c.lineTo(p.x*side,p.y*side);
                    c.closePath();c.fillStyle=g;c.shadowColor='#bfdeff';c.shadowBlur=27;c.fill();
                }
            }
            if(e.kind!=='erase' && e.kind!=='pen'){
                c.save();
                c.shadowColor='#d9eaff';
                c.shadowBlur=14;
                c.lineWidth=e.width*side*1.6;
                c.globalAlpha=.34;trace(c,points);c.restore();
            }
            trace(c,points);
            if(moving && tip.t<line.points[line.points.length-1].t && e.kind!=='erase') {
                c.fillStyle='#fffbef';
                c.shadowColor='#f8ce86';
                c.shadowBlur=19;
                c.beginPath();
                c.arc(tip.x*side,tip.y*side,9,0,2*Math.PI);
                c.fill();
            }
        }
    }
    c.restore();
}

function paint(c:CanvasRenderingContext2D,s:Sheet,t:number,options:PrintOptions,live=false) {
    c.clearRect(0,0,side,side);
    const events=visible(s,t).filter(e=>
        (options.handwriting||e.kind!=='pen') && (options.text||e.kind!=='text') &&
        (e.kind!=='erase'||e.targets.length||e.mist));
    // Keep private finger paths out of both the drawing AND the holes in the
    // mist. Legacy colour-pen drawings still print over the clear street.
    const veil=events.some(e=>e.mist)?frostBase(false):undefined;
    if(veil) c.drawImage(veil,0,0);
    for(const e of events) mark(c,e,t,live,veil);
}

function newCanvas(width=side,height=side) {
    const canvas=document.createElement('canvas');
    canvas.width=width;
    canvas.height=height;
    return canvas;
}

export {frostBase};

// Cache only the finished prefix. A new finger stroke can arrive before the
// other pen has lifted, so all later events are composited in original order.
type Backing = {base:HTMLCanvasElement; frost:HTMLCanvasElement; prefix:Sheet};
const backings=new WeakMap<HTMLCanvasElement,Backing>();
function settled(surface:HTMLCanvasElement,frost:HTMLCanvasElement,events:Sheet,t:number) {
    let n=0;
    for(const event of events) {
        if(event.paths.some(path=>event.at+path.points[path.points.length-1].t>t)) break;
        n++;
    }
    let layer=backings.get(surface);
    if(!layer||layer.frost!==frost) {
        layer={base:newCanvas(),frost,prefix:[]};
        layer.base.getContext('2d')!.drawImage(frost,0,0);
        backings.set(surface,layer);
    }
    const c=layer.base.getContext('2d')!;
    if(layer.prefix.length>n||layer.prefix.some((e,i)=>events[i]!==e)) {
        c.clearRect(0,0,side,side);
        c.drawImage(frost,0,0);
        layer.prefix=[];
    }
    for(let i=layer.prefix.length;i<n;i++) mark(c,events[i],Infinity,false,frost);
    layer.prefix=events.slice(0,n);
    return layer;
}

export function paintPane(surface:HTMLCanvasElement, frost:HTMLCanvasElement, s:Sheet, t:number,
    live?:{ points:Pt[];erase:boolean; mist:boolean; width:number; color:string }) {
    const c=surface.getContext('2d');
    if(!c) return;
    c.clearRect(0,0,side,side);
    // Unlike a conventional eraser, rubbing the outside window works on
    // untouched glass too. Keep the same order during drag, release and replay.
    const events=visible(s,t).filter(e=>e.kind!=='erase'||e.targets.length||e.mist);
    const layer=settled(surface,frost,events,t);
    c.drawImage(layer.base,0,0);
    for(let i=layer.prefix.length;i<events.length;i++) mark(c,events[i],t,true,frost);
    if(live?.points.length) {
        c.save();
        c.lineCap=c.lineJoin='round';
        c.lineWidth=live.width*side;
        c.strokeStyle=live.color;
        if(live.mist) wipe(c,live.points,live.width);
        else if(live.erase) restoreMist(c,live.points,frost);
        else { c.shadowColor='#1f305ac4'; c.shadowBlur=8; trace(c,live.points); }
        c.restore();
    }
}

export function painting(s:Sheet,options:PrintOptions=allLayers) {
    const canvas=newCanvas();
    paint(canvas.getContext('2d')!,s,Infinity,options);
    return canvas;
}
export function samePixels(a:HTMLCanvasElement,b:HTMLCanvasElement) {
    const pixels=(c:HTMLCanvasElement)=>new Uint32Array(c.getContext('2d')!.getImageData(0,0,c.width,c.height).data.buffer);
    const p=pixels(a),q=pixels(b);
    return p.length===q.length && p.every((v,i)=>v===q[i]);
}

// Immutable, non-personal background. During a crop gesture only the art
// layers change. Never keep signatures or drawings on this shared canvas.
export function postcard(core:HTMLCanvasElement,crop:Crop=fullPage,signature?:string) {
    const at=(p:number)=>Math.round(side*clamp(p,0,100)/100);
    const x=at(crop.left),y=at(crop.top);
    const w=Math.max(1,at(crop.right)-x),h=Math.max(1,at(crop.bottom)-y);
    const out=newCanvas(w,h+(signature?86:0));
    const c=out.getContext('2d')!;
    c.drawImage(windowLight(),x,y,w,h,0,0,w,h);
    c.drawImage(core,x,y,w,h,0,0,w,h);
    if(signature) {
        c.fillStyle='#102c39'; c.fillRect(0,h,w,86);
        c.fillStyle='#f6d297'; c.font='38px '+printFont;
        c.textAlign='center'; c.textBaseline='middle';
        c.fillText(signature,w/2,h+43,w*.92);
    }
    return out;
}
