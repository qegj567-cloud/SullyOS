import { startSize as side } from './ink';
import { windowLight } from './WindowLight';
import { clamp, type Pt } from './stencils';

// The only cached bitmaps are the untouched window and a fingertip. No personal
// marks are baked into either. A hole in the mist exposes the actual street.
const veils:Partial<Record<'outside'|'inside',HTMLCanvasElement>>={};
function square(size:number) {
    const out=document.createElement('canvas');
    out.width=out.height=size;
    return out;
}

export function frostBase(outside:boolean) {
    const key=outside?'outside':'inside';
    const existing=veils[key];
    if(existing) return existing;
    const veil=square(side), c=veil.getContext('2d')!;
    // Diffuse the window light through water. Downsampling also works on
    // WebKit versions without CanvasRenderingContext2D.filter.
    const reduced=square(outside?38:52), blur=reduced.getContext('2d')!;
    blur.imageSmoothingQuality='high';
    blur.drawImage(windowLight(),0,0,reduced.width,reduced.height);
    c.imageSmoothingQuality='high';
    c.drawImage(reduced,0,0,side,side);
    c.globalAlpha=outside?.064:.11;
    c.drawImage(windowLight(),0,0);
    c.globalAlpha=1;
    let a=24731;
    const rnd=()=>((a=Math.imul(1664525,a)+1013904223>>>0)/4294967296);
    const glow=(x:number,y:number,r:number,tint:string,spread=0)=>{
        const g=c.createRadialGradient(x,y,r*spread,x,y,r);
        g.addColorStop(0,tint);g.addColorStop(1,tint.slice(0,7)+'00');
        c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);
    };
    const ice=c.createLinearGradient(150,0,330,side);
    ice.addColorStop(0,'#abcafa');ice.addColorStop(.48,'#eff8ff');
    ice.addColorStop(.74,'#d7e7fa');ice.addColorStop(1,'#a0c3ee');
    c.fillStyle=ice;c.globalAlpha=outside?.64:.59;c.fillRect(0,0,side,side);c.globalAlpha=1;
    const edge=c.createRadialGradient(530,515,324,535,525,742);
    edge.addColorStop(0,'#eaf8ff00');edge.addColorStop(.78,'#e2f3ff62');edge.addColorStop(1,'#f1fbffd4');
    c.fillStyle=edge;c.fillRect(0,0,side,side);

    // Vary the density in drifting patches, with a warmer gap by the lamps.
    for(let i=0;i<135;i++) {
        const x=rnd()*side, y=rnd()*side;
        c.save();c.translate(x,y);c.scale(1,.42+rnd()*.76);
        glow(0,0,60+rnd()*190,i%3?'#f2faff24':'#557dc619');c.restore();
    }
    glow(354,294,148,'#fff6dca8');
    glow(523,461,248,'#f7faff57');
    for(const [x,y] of [[289,809],[832,866],[737,522],[377,634],[686,660],[516,681]]){
        glow(x,y,155,'#ffad535b');
        glow(x,y,45,'#ffdda2b0');
        glow(x,y,18,'#fff5cfdf',.58);
    }
    for(let i=0;i<31;i++){
        const x=rnd()*side, y=637+Math.abs(x-540)*.24+(rnd()-.5)*175;
        glow(x,y,5+rnd()**2*27,i%3?'#ffe7b273':'#fffbec70',.7);
    }
    for(let i=0;i<92;i++){
        const x=rnd()*side,y=rnd()*side;
        if(x>162&&x<918&&y>120&&y<931&&i%3)continue;
        glow(x,y,rnd()**2*38+4,'#ffffff4f',.58);
    }

    // A fine, fixed bloom of condensation. The highlights belong to the
    // moisture itself, so even the tiny beads vanish when you rub them.
    const pixels=c.getImageData(0,0,side,side);
    for(let i=0;i<pixels.data.length;i+=4) {
        const v=(rnd()+rnd()-1)*10;
        for(let k=0;k<3;k++) pixels.data[i+k]+=v;
    }
    c.putImageData(pixels,0,0);
    const scatter=(x:number,y:number,r:number)=>{
        const g=c.createLinearGradient(x,y-r,x,y+r);
        g.addColorStop(0,'#2544789c');g.addColorStop(.52,'#829bcd21');g.addColorStop(1,'#faffffed');
        c.fillStyle=g;c.beginPath();c.ellipse(x,y,r*.92,r,0,0,Math.PI*2);c.fill();
        c.fillStyle='#ffffffcf';c.beginPath();c.arc(x-r*.31,y-r*.39,r*.21,0,Math.PI*2);c.fill();
    };
    for(let i=0;i<1780;i++){
        const x=rnd()*side,y=rnd()*side;
        const border=Math.min(x,y,side-x,side-y);
        const r=.6+rnd()**7*(border<124?7.4:5.8);
        scatter(x,y,r);
        if(r>4) scatter(x+5+rnd()*6,y-5-rnd()*11,r*.34);
        if(r>5.5) scatter(x-7-rnd()*8,y+7+rnd()*11,r*.5);
    }
    veils[key]=veil;
    return veil;
}

let pad:HTMLCanvasElement|undefined;
function fingertip() {
    if(pad) return pad;
    const img=square(128),c=img.getContext('2d')!;
    const pixels=c.createImageData(128,128);
    for(let y=0;y<128;y++)for(let x=0;x<128;x++) {
        const u=(x-63.5)/63, v=(y-63.5)/63;
        const distance=Math.hypot(u,v);
        const grain=Math.sin(47*x+29*y+17*x*y);
        const d=clamp((distance-.23+grain*.057)/.77);
        pixels.data[(y*128+x)*4+3]=249*(1-d*d*(3-2*d));
    }
    c.putImageData(pixels,0,0);
    return pad=img;
}

// Space the soft dabs by distance travelled, not by pointermove frequency.
// This gives taps a damp rim and makes the same sweep look alike at 30 or
// 120 Hz. Crossing the same spot again lifts the remaining mist.
export function wipe(c:CanvasRenderingContext2D,points:Pt[],width:number) {
    if(!points.length)return;
    const tip=fingertip();
    const diameter=clamp(width,.003,.25)*side;
    const step=Math.max(1,diameter*.19);
    const dab=(x:number,y:number)=>{
        const r=diameter*(.67+.032*Math.sin(x*.031+y*.016)+.024*Math.cos(y*.045-x*.04));
        c.drawImage(tip,x-r,y-r,2*r,2*r);
    };
    c.save();
    c.globalCompositeOperation='destination-out';
    let x=points[0].x*side,y=points[0].y*side,offset=step;
    dab(x,y);
    for(let i=1;i<points.length;i++){
        const u=points[i].x*side,v=points[i].y*side;
        const length=Math.hypot(u-x,v-y);
        while(offset<=length && length>0) {
            dab(x+(u-x)*offset/length,y+(v-y)*offset/length);
            offset+=step;
        }
        offset-=length;
        x=u;y=v;
    }
    if(offset<step*.65) dab(x,y);
    c.restore();
}
