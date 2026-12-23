import { clamp, norm, type XY } from './stencils';

export type Bounds={left:number;right:number;top:number;bottom:number};
export const squareBounds:Bounds={left:0,right:1,top:0,bottom:1};
export type GlassView=ReturnType<typeof glassView>;

// Same central crop as object-fit: cover on the glass and the street below.
// Keep square coordinates in saved drawings, even when only part is in view.
export function glassView(width:number,height:number) {
    const size=Math.max(1,width,height);
    const insetX=(1-width/size)/2, insetY=(1-height/size)/2;
    const visible={left:insetX,top:insetY,right:1-insetX,bottom:1-insetY};
    const padX=Math.min(20,width*.045)/size;
    const safe:Bounds={
        left:insetX+padX,right:1-insetX-padX,
        top:insetY+Math.min(178,height*.29)/size,
        bottom:1-insetY-Math.min(194,height*.29)/size,
    };
    return {
        size,visible,safe,
        point:(x:number,y:number)=>({x:norm(insetX+clamp(x,0,width)/size),y:norm(insetY+clamp(y,0,height)/size)}),
        screen:(p:XY)=>({x:(p.x-insetX)*size,y:(p.y-insetY)*size}),
        // Choose widths at input, not when rendering old strokes or printing.
        width:(px:number)=>clamp(px/size,.003,.24),
    };
}

export function currentGlass() {
    return glassView(document.documentElement.clientWidth,document.documentElement.clientHeight);
}
export function room(bounds:Bounds) {
    return Math.max(.01,Math.min(bounds.right-bounds.left,bounds.bottom-bounds.top));
}