import React, {useEffect, useRef} from 'react';

// 贴在屏幕前的一层潮气。雾先以低分辨率混合几种尺度的噪声，水滴的高光另画。
// 每次入梦只计算一次，换景不重算，也不需要视频、远程图片或逐帧读回画布。
function paintGlass(canvas:HTMLCanvasElement, seed:number) {
    let state = seed + 1;
    const rand = () => ((state = Math.imul(1664525,state)+1013904223 >>> 0) / 4294967296);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const {width:w,height:h} = canvas;
    const fog = document.createElement('canvas');
    fog.width=180;
    fog.height=360;
    const surface=fog.getContext('2d');
    if (!surface) return;
    const cloudy = new Float32Array(fog.width*fog.height);
    for (let step=80;step>=2;step/=2) {
        const cols = 2+Math.floor(fog.width/step);
        const rows = 2+Math.floor(fog.height/step);
        const table = Float32Array.from({length:cols*rows},()=>rand()-.5);
        const smooth = (u:number) => u*u*(3-2*u);
        const weight = (step/80)**.56;
        for (let y=0;y<fog.height;y++) {
            const row = Math.floor(y/step)*cols;
            const fy = smooth(y/step%1);
            for (let x=0;x<fog.width;x++) {
                const k=row+Math.floor(x/step);
                const fx=smooth(x/step%1);
                const a=table[k]*(1-fx)+table[k+1]*fx;
                const b=table[k+cols]*(1-fx)+table[k+cols+1]*fx;
                cloudy[y*fog.width+x] += (a*(1-fy)+b*fy)*weight;
            }
        }
    }
    const image=surface.createImageData(fog.width,fog.height);
    cloudy.forEach((n,i)=>{
        const a=Math.max(0,n+.22);
        const offset=i*4;
        image.data[offset]=207;
        image.data[offset+1]=222;
        image.data[offset+2]=238;
        image.data[offset+3]=Math.min(106,145*a*a);
    });
    surface.putImageData(image,0,0);
    ctx.drawImage(fog,0,0,w,h);

    // 纸纹和玻璃一起画一次，避免每次滚动都对全屏文字做 SVG 噪声混合。
    const grain=surface.createImageData(128,128);
    let noise=seed+1;
    for(let i=0;i<grain.data.length;i+=4){
        noise=(Math.imul(noise,1664525)+1013904223)>>>0;
        grain.data[i]=grain.data[i+1]=grain.data[i+2]=noise>>>24;
        grain.data[i+3]=22;
    }
    fog.width=fog.height=128;
    surface.putImageData(grain,0,0);
    const tile=ctx.createPattern(fog,'repeat');
    if(tile){ctx.fillStyle=tile;ctx.fillRect(0,0,w,h);}

    // 微小的擦痕顺着一个方向，中心留给正文。
    ctx.scale(w/400,h/800);
    const slant = rand() > .5 ? 1 : -1;
    for(let i=0;i<36;i++) {
        const x=(rand()<.5?0:400)+(rand()-.5)*116;
        const y=rand()*800;
        const d=10+rand()**3*154;
        ctx.beginPath();
        ctx.moveTo(x,y);
        ctx.lineTo(x+slant*d,y-d*(.36+rand()*.06));
        ctx.strokeStyle='rgba(243,245,255,'+(.08+rand()*.26)+')';
        ctx.lineWidth=.26+rand()*.52;
        ctx.stroke();
    }
    for(let i=0;i<870;i++){
        const x=rand()*400, y=rand()*800;
        const r=.15+rand()**6*(Math.abs(x-200)*.008+.3);
        ctx.fillStyle='rgba(255,249,226,'+(.14+rand()*.57)+')';
        ctx.beginPath();
        ctx.ellipse(x,y,r*.74,r,rand()*3,0,Math.PI*2);
        ctx.fill();
    }
    for(let i=0;i<97;i++){
        const x=(i%2 ? 396 : 4)+(i%2 ? -1 : 1)*rand()**2*146;
        const y=rand()*800;
        const r=.7+rand()**4*3.5;
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate((rand()-.5)*.7);
        ctx.scale(r,r*(1+rand()*.65));
        const rim=ctx.createLinearGradient(-.1,-1,.2,1);
        rim.addColorStop(0,'#101022a8');
        rim.addColorStop(.36,'#0714431a');
        rim.addColorStop(.73,'#e1f3ff22');
        rim.addColorStop(1,'#ffffffc9');
        ctx.fillStyle=rim;
        ctx.beginPath();
        ctx.moveTo(0,-1);
        ctx.bezierCurveTo(1,-.98,1.5,1,0,1);
        ctx.bezierCurveTo(-1.54,1,-.87,-.97,0,-1);
        ctx.fill();
        ctx.fillStyle='#f5fcffd9';
        ctx.beginPath();
        ctx.ellipse(-.35,-.53,.27,.14,-.67,0,Math.PI*2);
        ctx.fill();
        ctx.restore();
    }
}

export const Glass = React.memo(function Glass({seed}:{seed:number}){
    const ref=useRef<HTMLCanvasElement>(null);
    useEffect(()=>{
        if(ref.current) paintGlass(ref.current,seed);
    },[seed]);
    return <canvas className="ds-pane" ref={ref} width="640" height="1280" aria-hidden="true"/>;
});
