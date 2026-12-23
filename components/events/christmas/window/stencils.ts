import { GLASS_MOTIFS, GLASS_PATHS } from '../GlassArt';

export type Motif = typeof GLASS_MOTIFS[number];
export type XY = { x:number; y:number };
export type Pt = XY & { t:number };
export const inks = ['#ffeecc','#bcddff','#ffb6ae','#c2f0e4','#f6ce85'] as const;
export type Color = typeof inks[number];
export type Trace = {color:Color; points: Pt[]};
export const clamp = (v:number, min=0, max=1) => Math.min(max,Math.max(min,v));
export const norm = (v:number) => Math.round(clamp(v)*10000)/10000;
export const dist = (a:XY,b:XY) => Math.hypot(a.x-b.x,a.y-b.y);

export const knownMotif = (name:unknown): name is Motif =>
    typeof name === 'string' && GLASS_MOTIFS.some(m=>m===name);

// This parser is private to the bundled path catalogue. It deliberately accepts only
// its commands (including the two axis-aligned half-ellipses used by oval()).
// No network, imported save or generated response can supply path markup here.
function samples(d:string) {
    const tokens=d.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)/gi) || [];
    const points:XY[]=[];
    let i=0, command='', p={x:0,y:0}, lastControl:XY|undefined;
    const number=()=>Number(tokens[i++]);
    while (i<tokens.length) {
        if (/^[a-z]$/i.test(tokens[i])) command=tokens[i++];
        const relative=command===command.toLowerCase();
        const start=p;
        const point=()=>({x:number()+(relative?start.x:0),y:number()+(relative?start.y:0)});
        const line=(end:XY)=>{ p=end; points.push(end); };
        const op=command.toUpperCase();
        if(op==='M'||op==='L') {
            line(point());
            command=relative?'l':'L';
        } else if(op==='V') line({x:p.x,y:number()+(relative?p.y:0)});
        else if(op==='H') line({x:number()+(relative?p.x:0),y:p.y});
        else if(op==='Z') line(points[0]);
        else if(op==='A') {
            const rx=number(),ry=number();
            i+=3;
            const end=point(), side=Math.sign(end.x-start.x);
            for(let j=1;j<=16;j++){
                const a=Math.PI*j/16;
                line({x:start.x+side*rx*(1-Math.cos(a)),y:start.y+side*ry*Math.sin(a)});
            }
        } else if(op==='Q'||op==='T'||op==='C') {
            const control:XY=op==='T' && lastControl
                ? {x:2*start.x-lastControl.x,y:2*start.y-lastControl.y} : point();
            const c2=op==='C' ? point() : undefined;
            const end=point();
            const steps=clamp(Math.ceil((dist(start,control)+dist(control,end))/5),4,20);
            for(let j=1;j<=steps;j++){
                const t=j/steps, u=1-t;
                const axis=(k:keyof XY)=> c2
                    ? u*u*u*start[k]+3*u*u*t*control[k]+3*u*t*t*c2[k]+t*t*t*end[k]
                    : u*u*start[k]+2*u*t*control[k]+t*t*end[k];
                line({x:axis('x'),y:axis('y')});
            }
            lastControl=control;
        } else throw Error('Unknown command in bundled Christmas art');
        if(op!=='Q' && op!=='T') lastControl=undefined;
    }
    return points;
}

type Part = {color:Color; points:XY[]};
export type Asset = {
    groups:Part[];
    entry:XY;
    exit:XY;
    bounds:{left:number;right:number;top:number;bottom:number};
    accessories:readonly Motif[];
    scale:[number,number];
};
const library = new Map<Motif, Asset>();
export function asset(name:Motif):Asset {
    if(!knownMotif(name)) throw Error('Unknown Christmas motif');
    const existing=library.get(name);
    if(existing) return existing;
    const groups:Part[]=[];
    GLASS_PATHS[name].split('|').forEach((part,n)=>{
        const color=inks[n===0?1:n===1?2:4];
        for(const d of part.split(/(?=M)/).filter(Boolean)) groups.push({color,points:samples(d)});
    });
    const points=groups.flatMap(g=>g.points);
    const xx=points.map(p=>p.x), yy=points.map(p=>p.y);
    const result:Asset = {
        groups, entry:points[0], exit:points[points.length-1],
        bounds:{left:Math.min(...xx),right:Math.max(...xx),top:Math.min(...yy),bottom:Math.max(...yy)},
        accessories:name==='小屋'||name==='圣诞树' ? ['雪花','铃铛'] :
            name==='咖啡杯'||name==='热可可' ? ['姜饼人','甜甜圈'] : ['流星','雪花'],
        scale:[.12,.46],
    };
    library.set(name,result);
    return result;
}

// Preserve the lift between subpaths, slowing slightly at the end of each stroke.
export function illustrate(name:Motif, center:XY, size:number, duration=1650) {
    const a=asset(name);
    size=clamp(size,...a.scale);
    let length=0;
    const paths:Trace[]=a.groups.map(g=>({
        color:g.color,
        points:g.points.map((p,i)=>{
            length+=i===0 ? 10 : Math.max(.8,dist(p,g.points[i-1]));
            return {x:norm(center.x+(p.x-50)*size/100),y:norm(center.y+(p.y-50)*size/100),t:length};
        }),
    }));
    const first=paths[0].points[0].t;
    for(const tr of paths) for(const p of tr.points) p.t=Math.round((p.t-first)*duration/(length-first));
    return paths;
}

export type Half='心'|'星';
export function half(shape:Half, center:XY, right:boolean, color:Color,scale=1):Trace {
    const path=shape==='心'?'M50 19C11-16-18 41 50 89':'M50 7L35 35 4 41 26 64 22 93 50 78';
    const ps=samples(path);
    if (right) ps.reverse();
    return {color,points:ps.map((p,i)=>({
        x:norm(center.x+(right?-1:1)*(p.x-50)*.003*scale),
        y:norm(center.y+(p.y-50)*.003*scale), t:Math.round(550*i/(ps.length-1)),
    }))};
}
