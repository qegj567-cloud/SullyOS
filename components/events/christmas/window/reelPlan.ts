import {endOf,remainingMarks,seed,textWidth,visible,type Sheet} from './ink';
import type {Trip} from './trip';

// Keep the actual drawing intact. A single-person picture is preferable to
// attributing a line to somebody who never drew one.
export function printForFilm(t:Pick<Trip,'first'|'last'|'second'>){
    let one:Sheet|undefined;
    // If the last window still contains both hands, keep the new strokes too.
    // A cleared, single-hand last sheet must not displace their shared picture.
    for(const sheet of [t.last,t.first,t.second]){
        if(!sheet.length)continue;
        const marks=remainingMarks(sheet);
        if(!marks.length)continue;
        if(marks.some(e=>e.by==='me')&&marks.some(e=>e.by==='partner'))return sheet;
        one??=sheet;
    }
    return one||seed();
}
export function project(sheet:Sheet){
    const events=visible(sheet);
    // A restored patch of mist may hide words. Never reveal what was rubbed out.
    const still=events.some(e=>e.kind==='erase');
    let x0=1,x1=0,y0=1,y1=0;
    for(const e of remainingMarks(sheet)){
        const half=(e.kind==='text'?textWidth(e):e.width)*.55;
        for(const line of e.paths)for(const {x,y} of line.points){
            x0=Math.min(x0,x-half);x1=Math.max(x1,x+half);
            y0=Math.min(y0,y-e.width*.6);y1=Math.max(y1,y+e.width*.6);
        }
    }
    // Use a copy for the projection. A five-minute pause between strokes
    // becomes a breath without changing the geometry or the saved drawing.
    let next=0;
    const timed=events.map(e=>{
        const duration=endOf([e])-e.at;
        const span=Math.max(130,Math.min(1250,duration));
        const at=next;next+=span+100;
        return {...e,at,paths:e.paths.map(line=>({...line,points:line.points.map(p=>({...p,t:p.t*span/Math.max(1,duration)}))}))};
    });
    return {sheet:still?sheet:timed,still,duration:next,cx:(x0+x1)/2,cy:(y0+y1)/2,
        width:Math.max(.08,x1-x0),height:Math.max(.08,y1-y0)};
}
export function framing(reel:ReturnType<typeof project>,w:number,h:number){
    const size=Math.min(w*.87/reel.width,h*.49/reel.height,Math.max(w,h)*1.13,Math.min(w,h)*2.32);
    const origin=(length:number,center:number,anchor:number)=>Math.max(length-size,Math.min(0,anchor-size*center));
    return {size,left:size>=w?origin(w,reel.cx,w*.5):w*.5-size*reel.cx,
        top:size>=h?Math.min(h*.64-size*reel.cy,Math.max(h*.56-size*reel.cy,origin(h,reel.cy,h*.6))):h*.61-size*reel.cy};
}
export function timings(lines:string[]){
    let time=850;
    const cues=lines.map(text=>{
        const start=time;
        const length=Math.max(3950,Math.min(7600,Array.from(text).length*175+1460));
        time+=length+220;
        return {text,start,end:start+length};
    });
    return {cues,fade:time-150,black:time+1280,end:time+2400};
}
