/** A still winter valley. Paint once to the glass-sized backing canvas on each resize. */
export function paintWinterScene(ctx: CanvasRenderingContext2D, W: number, H: number, { spruces = true } = {}): void {
    if (W < 1 || H < 1) return;
    ctx.save();
    const unit = Math.min(W / 390, H / 540);
    ctx.scale(unit, unit);
    const w = W / unit, h = H / unit;
    const TAU = Math.PI * 2;
    let seed = 12242026;
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    const range = (a: number, b: number) => a + (b - a) * random();
    type Ink = string | CanvasGradient;
    const wash = (top: number, bottom: number, ...stops: string[]) => {
        const g = ctx.createLinearGradient(0, top, 0, bottom);
        stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color));
        return g;
    };
    const box = (x: number, y: number, dx: number, dy: number, color: Ink) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, dx, dy);
    };
    const dot = (x: number, y: number, r: number, color: Ink) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
    };
    const light = (x: number, y: number, radius: number, color: string) => {
        const halo = ctx.createRadialGradient(x, y, 0, x, y, radius);
        halo.addColorStop(0, color);
        halo.addColorStop(1, color.slice(0, 7) + '00');
        dot(x, y, radius, halo);
    };
    const shape = (color: Ink, ...p: number[]) => {
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        for (let j = 2; j < p.length; j += 2) ctx.lineTo(p[j], p[j + 1]);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
    };
    const stroke = (x: number, y: number, a: number, b: number, color: Ink, width = 1) => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(a, b);
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
    };
    const star = (x: number, y: number, r: number, color: string) => {
        shape(color, x, y-r, x+.13*r, y-.16*r, x+.74*r, y, x+.13*r, y+.16*r,
            x, y+r, x-.13*r, y+.16*r, x-.74*r, y, x-.13*r, y-.16*r);
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const base = .755*h;
    box(0,0,w,h,wash(0,base,'#0c1024','#192341','#2e4066','#7b90bd','#d8e2f7'));
    light(w*.51,h*.625,h*.38,'#adc1ff69');
    // A dusting of luminous grains and a few fragments of celestial orbits.
    for (let i = 0; i < w*1.2; i++) {
        const x = random()*w, y = random()*h*.59;
        if (Math.abs(x/w-.5)<.34 && y/h>.2 && y/h<.445 && random()<.9) continue;
        dot(x,y,range(.2,.9),i%4 ? '#d2dfff69' : '#f8f9ffd7');
        if (i%23===0) {
            light(x,y,range(6,16),'#afbbff7b');
            star(x,y,range(2,6),'#e5edff');
        }
    }
    for (let i=0;i<3;i++) {
        const angle = i===1 ? -.59 : .39;
        const y=h*(i===1?.28:.259);
        ctx.beginPath();
        ctx.ellipse(w/2,y,w*.56,h*(.191+i*.009),angle,0,TAU);
        ctx.strokeStyle='#b8cafa58';
        ctx.lineWidth=i===2?.3:.55;
        ctx.stroke();
    }
    for (const [u,v,size] of [[.31,.108,7],[.72,.166,4],[.59,.454,5],[.145,.36,4],[.835,.415,8]]) {
        light(w*u,h*v,22,'#b3cdff64');
        star(w*u,h*v,size,'#f6f6ff');
    }
    // Distant ridges almost dissolve into the valley.
    for (let i=0;i<3;i++) {
        const line:number[]=[];
        for (let x=-5;x<w+6;x+=5) {
            const y = h*(.573+i*.045-Math.abs(x/w-.5)*.2) + 10*Math.sin(i+x/36)+range(-1.8,1.8);
            line.push(x,y);
        }
        shape(wash(.44*h,.7*h,['#6b7eab','#8195bf','#95a7ca'][i],'#d0daee'),...line,w,h,0,h);
    }
    const townY = base;
    box(0,base-8,w,h,wash(base,h,'#a9b4cf','#8190b3','#47577b','#182338'));
    const pale = '#e6e8fb';
    // A bend in the stream. Reuse the same bank profile to break up the reflections.
    const waterY = townY+8;
    const mid = (t: number) => .52*w - 37*Math.sin(t*6.25) + t*7;
    const bank = (t: number) => 7+Math.pow(t,.75)*103;
    const water: number[] = [], left: number[] = [];
    const lakeHeight = h - waterY;
    for (let i = 0; i <= lakeHeight; i += 2) {
        const t = i/lakeHeight;
        water.push(mid(t)+bank(t)+range(-3,3), waterY+i);
        left.unshift(mid(t)-bank(t)+range(-3,3), waterY+i);
    }
    ctx.save();
    shape(wash(waterY,h,'#99a6c8','#566486','#2f3959','#171e34'), ...water, mid(1)+bank(1),h+2, mid(1)-bank(1),h+2, ...left);
    ctx.clip();
    for (let i = 0; i < 480; i++) {
        const t = random(), x = mid(t)+range(-1,1)*bank(t);
        const warm = Math.abs(x-w*.505) < range(2, 13) || Math.abs(x-w*.52-54) < range(2, 11);
        const color = warm ? i%2 ? '#f5cfa680' : '#ffdfb680' : i%3 ? '#c5d3ed46' : '#0e253545';
        box(x, waterY+t*lakeHeight, range(1, 8+t*9), range(.3, 1.35), color);
    }
    ctx.restore();
    for (let i = 0; i < 112; i++) {
        const t = random(), side = i%2 ? 1 : -1;
        const x = mid(t) + side*(bank(t)+range(2, 66)), y = waterY+t*lakeHeight;
        stroke(x,y,x+side*range(1,21),y-1, i%3 ? '#bdd8e348' : '#284c6a49', range(.4,1.8));
    }


    // The old quarter, built up from a few engraved roof and facade profiles.
    const quarter = (x:number,y:number,a:number,layer:number,spire=false) => {
        const tall=spire ? 84 : range(20,57), rise=spire ? 53 : range(12,28);
        const main=['#919cbd','#697a9f','#485779'][layer];
        const shade=['#7d8db1','#57698f','#344362'][layer];
        const snow=['#c0cbe4','#d4ddf3','#e6e9fa'][layer];
        ctx.save();
        ctx.translate(x,y);
        box(0,-tall,a,tall,main);
        box(a*.72,-tall,a*.28,tall,shade);
        for (let j=0;j<a*1.5;j++) {
            const xx=random()*a;
            stroke(xx,-tall,xx,-random()*tall,'#24284326',.5);
        }
        for (let row=0;row<tall-10;row+=15) {
            stroke(0,-row-2,a,-row-2,'#29335268',.65);
            for (let dx=3;dx<a-4;dx+=7.5) {
                const lit=random()>.71;
                box(dx-1,-row-11,5.2,8.6,shade);
                box(dx,-row-10,3.4,6.5,lit?'#ffe1ac':'#26375588');
                if (lit) light(dx+1,-row-7,8,'#ffca7865');
                stroke(dx+1.7,-row-11,dx+1.7,-row-3,shade,.65);
                stroke(dx,-row-7,dx+3.6,-row-7,shade,.55);
                stroke(dx-1,-row-3,dx+4,-row-3,snow,.55);
            }
        }
        ctx.translate(0,-tall);
        const apex = a*.355;
        if (spire) {
            box(-2,-4,a+4,5,shade);
            dot(apex,10,7,shade);
            dot(apex,10,5.8,'#fff2cf');
            light(apex,10,20,'#fff3bd5a');
            stroke(apex,10,apex+3,11,shade,.9);
            stroke(apex,10,apex,6,shade,.9);
            stroke(apex,-rise-13,apex,-rise+3,shade,.85);
            dot(apex,-rise-10,1.6,pale);
            shape(shade,-3,-4,apex,-rise,a+2,-4);
            shape(snow,apex,-rise,apex+4,-8,0,-6);
            stroke(-3,-4,a+3,-4,snow,1.3);
        } else {
            const cx=a*.77;
            box(cx,-rise-6,3.8,15,shade);
            box(cx-1,-rise-7,5.7,1.4,snow);
            shape(main,0,0,apex,-rise,a*.72,0);
            shape(snow,apex,-rise,a*.84,-rise,a+3,0,a*.72,0);
            for (let dx=0;dx<a*.45;dx+=2.4) {
                stroke(apex+dx,-rise,a*.72+(dx*.7),0,'#58618461',.6);
            }
            stroke(-2,1,apex,-rise-1,snow,1.9);
            stroke(apex,-rise,a*.72+1,0,shade,1.6);
            stroke(-2,1,a+2,1,shade,1);
            const mx=apex;
            dot(mx,-6,2.4,shade);
            if (random()>.68) dot(mx,-6,1.65,'#f2dfc8');
        }
        ctx.restore();
    };
    for (let layer=0;layer<3;layer++) {
        for (let x=-13;x<w;) {
            const breadth=range(19,41);
            quarter(x,base-50+layer*25+range(-4,4),breadth,layer);
            x+=breadth-1;
        }
        if (layer===1) quarter(.268*w-10,base-18,23,2,true);
        box(0,base-136, w,145,wash(base-136,base+9,'#d7ddff00',layer===2?'#c5d1f134':'#d2daf796'));
    }
    // Sparse fallen snow on the fine, ink-dark needles.
    const spruce = (x:number,y:number,height:number) => {
        stroke(x,y-height,x,y,'#202c46',2.8);
        for (let i=0;i<200;i++) {
            const t=1-i/204;
            const dx=(i%2 ? -1:1)*height*(.014+t*.194)*range(.35,1);
            const sy=y-height+t*height*.78, ey=sy+Math.abs(dx)*range(.43,1.25);
            stroke(x,sy,x+dx,ey,'#1c2942',1.4);
            for (let j=0;j<7;j++) {
                const u=random();
                const ax=x+u*dx, ay=sy+u*(ey-sy);
                stroke(ax,ay,ax+dx*.16,ay+range(1,9),random()<.78?'#19233c':'#475677',.9);
            }
            if(i%7===0) stroke(x+dx,ey,x+dx*.45,sy+(ey-sy)*.45,'#bccaeaaf',.95);
        }
    };
    if (spruces) {
        spruce(w*.85,base+48,.337*h);
        spruce(w*.117,base+31,.196*h);
        for (let i=0;i<29;i++) {
            const t=random(), x=w*.85+Math.sin(t*23)*t*30, y=base+42-.337*h+t*.264*h;
            light(x,y,8,'#ffd89c63');
            dot(x,y,range(.45,1.43),'#ffe7af');
        }
        star(.85*w,base+46-.337*h,7,'#ffeec6');
    }

    // Near loggia, with a wide uninterrupted central view on narrow displays.
    const half=Math.min(w*.464,h*.54), spring=h*.249, archH=h*.238;
    const col=Math.min(18,w*.034);
    const night='#101429';
    for(let offset=0;offset<w/2+half;offset+=half*2) {
        for (const sign of offset ? [1,-1] : [1]) {
            ctx.save();
            ctx.translate(w*.5+offset*sign,0);
            ctx.beginPath();
            ctx.moveTo(-half,-6);
            ctx.lineTo(-half,spring);
            ctx.ellipse(0,spring,half-col*.45,archH,0,Math.PI,TAU);
            ctx.lineTo(half,spring);
            ctx.lineTo(half,-6);
            ctx.fillStyle=night;
            ctx.fill();
            for (const gap of [0,4,10]) {
                ctx.beginPath();
                ctx.ellipse(0,spring,half-col*.45+gap,archH+gap,0,Math.PI,TAU);
                ctx.strokeStyle=gap===0?'#8b99ba99':'#68799d66';
                ctx.lineWidth=.85;
                ctx.stroke();
            }
            for (const side of [-half,half]) {
                ctx.save();
                ctx.translate(side,spring);
                box(-col*.6,0,col*1.2,h,night);
                for(let dx=-col*.46;dx<col*.6;dx+=3) stroke(dx,0,dx,h,'#3d466149',1);
                shape(night,-col*1.26,-4,col*1.26,-4,col*.61,16,-col*.61,16);
                for (const [dy,b] of [[-6,1.45],[-2,1.25],[4,1],[15,.76],[h*.55,.84],[h*.56,1.03],[h*.57,1.36]]) {
                    box(-b*col,dy,b*2*col,4,night);
                    box(-b*col,dy,b*2*col,.7,'#65759a91');
                }
                box(-col,h*.57,col*2,h,night);
                ctx.restore();
            }
            ctx.restore();
        }
    }
    box(0,h*.814,w,h*.19,wash(h*.814,h,'#14172d00','#0e142886','#0d1327cf'));
    // Fine paper flecks; painted once, never animated with the falling snow.
    for (let i = 0; i < Math.min(33000,w*h*.063); i++) {
        box(random()*w,random()*h,range(.4,1.5),range(.5,1.3), i%2 ? '#ddefff0e' : '#09162418');
    }
    ctx.restore();
}
