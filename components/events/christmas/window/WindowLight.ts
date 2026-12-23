// Both displays draw the same 1080 × 1080 scene. The only inputs are the
// fixed palette, SVG paths and the seed below. User marks live on another layer.
type Painter<Gradient> = {
    dot:(x:number,y:number,r:number,color:string)=>void;
    wash:(x:number,y:number,r:number,color:string)=>void;
    sky:(lo:number,hi:number,...colors:string[])=>Gradient;
    shape:(path:string,fill:string|Gradient)=>void;
    rect:(x:number,y:number,w:number,h:number,fill:string|Gradient)=>void;
    group:(x:number,y:number,sx:number,sy:number,angle:number,paint:()=>void)=>void;
};
function paintTown<Gradient>({dot,wash,sky,shape,rect,group}:Painter<Gradient>){
    let a=260122;
    const rnd=()=>((a=Math.imul(1664525,a)+1013904223>>>0)/4294967296);
    const brush=(x:number,y:number,scale:number,angle:number,paint:()=>void)=>group(x,y,scale,scale,angle,paint);
    const star=(x:number,y:number,s:number,col:string)=>brush(x,y,s,0,()=>{
        shape('M0 -1Q.05 -.07 .7 0Q.05 .05 0 1Q-.05 .05 -.7 0Q-.05 -.07 0 -1Z',col);
    });
    rect(0,0,1080,1080,sky(0,1080,'#121e43','#2b4178','#657abb','#b6b7db','#d3dbeb','#516691'));
    wash(56,420,625,'#72bbeb6f');
    wash(970,585,400,'#edc1df75');
    wash(621,750,264,'#ffd29f94');
    for(let i=0;i<174;i++){
        const x=rnd()*1080,y=390+rnd()*278;
        const size=.45+rnd();
        group(x,y,size,size*.23,-.18,()=>wash(0,0,40+rnd()*225,'#ffe6f521'));
    }
    // Keep the high, pale cloud bank behind the drawing in dusk shadow.
    // Otherwise a clear patch of sky and the condensation have equal value.
    rect(0,150,1080,540,sky(150,690,'#17347b00','#314e926e','#344f99a4','#526bc16e','#fbbba500'));
    // A crescent over the left bank. The enclosed curve does not cut into the sky.
    wash(354,294,208,'#c6ddff50');
    brush(354,294,1,-.36,()=>{
        shape('M0 -63 A64 64 0 1 0 58 25 C-6 53 -54 -14 0 -63Z','#fff3ce');
    });
    star(388,255,15,'#ffefc3');
    for(let i=0;i<280;i++){
        const x=50+rnd()*980,y=42+rnd()*721;
        if(i%29===0)star(x,y,5+rnd()*9,'#fff5e1d7');
        else dot(x,y,.4+rnd()*2.6,'#edf4ffb5');
    }
    const spire=(x:number,y:number,h:number,body:string,roof:string)=>brush(x,y,h/100,0,()=>{
        shape('M-9 0L-8 -46L-10 -49L10 -49L8 -45L9 0Z',body);
        shape('M-12 -48L-6 -62L0 -100L6 -62L12 -48Z',roof);
        shape('M-11 -49L0 -100L-3 -63Z','#e5f2ff99');
        shape('M-5 -30V-39Q-3 -43 -2 -39V-30M2 -30V-39Q3 -43 5 -39V-30','#ffe7bd');
        dot(0,-99,1.45,'#ffdaa3');
    });
    // Distant roofs dissolve into the fog at the river bend.
    for(let row=0;row<2;row++){
        const y=651+row*52;
        const color=row?'#6479aa':'#8e99c6';
        for(let x=-30;x<1120;x+=16+rnd()*26){
            const h=10+rnd()*46+Math.abs(580-x)*.1;
            const z=y-h;
            brush(x,z,.42+rnd()*.45,0,()=>{
                shape('M-27 242V0L-6 -18H19L42 8V242Z',color);
                shape('M-31 6L-7 -22H22L18 -17H-5Z','#dfeaf8');
                for(let j=0;j<7;j++)if(rnd()<.57)dot(-17+rnd()*48,rnd()*53,2,'#fff3d891');
            });
            if(rnd()<.19)spire(x,z+9,47+rnd()*85,color,color);
        }
    }
    rect(0,554,1080,530,sky(554,710,'#ead6f000','#ecd8e166'));
    shape('M0 645Q209 625 488 681T1080 551V1080H0Z',sky(570,1000,'#c7d3ee','#647da8','#263659'));
    const attic=(x:number,y:number,s:number,flip:boolean,clr:string)=>group(x,y,flip?-s:s,s,0,()=>{
        shape('M-58 17V-72L-24 -121L17 -73L63 -63V17Z',clr);
        shape('M12 12V-72H63V12Z','#1a2f52af');
        shape('M35 -102V-134L46 -135V-102Z','#3c4776');
        shape('M30 -130L32 -137L49 -138L52 -131Z','#f6f0ed');
        shape('M-29 -120L37 -116L72 -68L10 -72Z','#90a4d3');
        shape('M-24 -118L-68 -65Q-58 -87 -27 -128Q-22 -131 32 -124L46 -121L74 -69Q51 -77 12 -75Z','#e3ebff');
        shape('M-24 -118L-62 -68L-54 -70L-25 -105L9 -65L11 -72Z','#344375');
        dot(-24,-84,8,'#ffcf9b');wash(-23,-84,25,'#ffba6449');
        for(const q of [-44,-22,0,23,45]){
            const lit=rnd()>.26;
            if(lit)wash(q,-31,32,'#ffb07480');
            for(const k of [-3,3]){
                const pane=lit?(q%2?'#ffdb9e':'#fff3c9'):'#202f57';
                rect(q+k-2,-53,4,14,pane);rect(q+k-2,-37,4,8,pane);
            }
            rect(q-7,-27,14,2,'#becbea');
        }
    });
    spire(737,646,294,'#57669b','#324774');
    spire(677,682,230,'#677bad','#425585');
    spire(795,664,215,'#6780b2','#344a7f');
    brush(737,522,1,0,()=>{
        dot(0,0,21,'#324368');dot(0,0,17,'#fff2bc');
        shape('M-1 2L-10 -6L-8 -8L-2 -3L-1 -13H2V2Z','#5f4c73');
    });
    star(737,351,19,'#fff3d0');
    const hues=['#445683','#6e70a1','#915f75','#4e5f92','#4e7587'];
    for(let j=0;j<15;j++){
        const x=j*78+2;
        attic(x,727-Math.abs(500-x)*.13,.5+rnd()*.47,j%3===1,hues[j%5]);
    }
    // Snow on the banks, arched stone bridge and a reflection in the ice.
    shape('M0 691Q298 674 479 718T1080 619V1080H0Z',sky(685,1010,'#f3effb','#849dd3','#33436e'));
    shape('M0 726Q378 686 534 748Q782 818 340 949L77 1080H937Q1089 884 669 766Q366 695 0 726Z',sky(720,1050,'#f5d8cf','#51699e','#243257'));
    for(let i=0;i<270;i++){
        const y=rnd(),x=560+(rnd()-.5)*(42+245*y);
        rect(x,758+y*255,1+rnd()*28,1+rnd()*2.3,i%3?'#ffe1ac55':'#e6f0ff50');
    }
    shape('M314 760Q546 679 815 732V814H721C699 717 504 710 479 802H313Z','#444f80');
    shape('M314 767Q544 686 816 738V748Q552 700 314 780Z','#7f96c8');
    shape('M298 762Q554 667 831 731L831 740Q574 681 298 775Z','#fff6f2');
    for(let i=0;i<=6;i++){
        const x=372+i*66,y=716+Math.pow(i-3,2)*2.7;
        rect(x-2,y-22,4,24,'#2d416d');
        wash(x,y-25,36,'#ffbf6899');dot(x,y-25,6,'#fff1bd');
    }
    const pine=(x:number,y:number,s:number,base:string,snow:string)=>brush(x,y,s,0,()=>{
        shape('M-4 0L0 -210L6 0Z',base);
        for(let i=0;i<11;i++){
            const z=-225+i*18;
            for(const dir of [-1,1]){
                const w=(12+i*4.7)*(.76+.39*rnd());
                group(0,z,dir*w/60,1,0,()=>{
                    shape('M0 0Q28 27 66 43L46 40L51 48L28 42L34 48L-4 41Z',base);
                    shape('M0 0Q9 9 18 14L19 18L29 19L34 25L43 26L48 32L66 43Q53 43 41 36L44 40Q25 36 16 27L13 31L-4 18Z',snow);
                });
            }
        }
    });
    for(let i=0;i<19;i++){
        const x=rnd()*1120;
        if(x<361||x>732)pine(x,781+rnd()*42,.44+rnd()*.57,'#415d8e','#bccdf1');
    }
    shape('M0 724Q218 756 412 829Q256 855 313 954L446 1080H0ZM1080 728Q855 773 757 832Q1031 976 630 1080H1080Z',sky(760,1080,'#cedaf6','#798dbd','#162957'));
    pine(95,939,2.27,'#1c315a','#839fd4');
    pine(216,900,1.37,'#273969','#b8cef5');
    pine(1022,975,2.4,'#16284f','#8da9db');
    pine(909,969,1.25,'#293d71','#cbd9fa');
    for(let i=0;i<57;i++){
        const x=(i%2?54:844)+rnd()*204,y=637+rnd()*301;
        wash(x,y,16,'#ffd47c66');dot(x,y,1+rnd()*3,'#ffe09d');
    }
    for(const x of [289,832]){
        const y=x===289?809:866;
        brush(x,y,x===289?1.1:.87,0,()=>{
            shape('M-25 142L-9 118L-4 5H4L9 118L25 142Z M-15 22L-23 -20H23L15 22Z M-27 -20L0 -54L27 -20Z','#172648');
            shape('M-11 14L-16 -16H16L11 14Z','#ffedbb');
            shape('M-26 -24L0 -57L23 -28L1 -43Z','#c0ceec');
            wash(0,0,115,'#ffab4b99');wash(0,0,45,'#ffe287ab');star(0,-2,27,'#fffbea');
        });
    }
    shape('M0 939Q122 901 277 974Q563 1065 803 981Q897 932 1080 945V1080H0Z',sky(931,1080,'#b7caee','#293b6e','#17294e'));
    for(let i=0;i<500;i++){
        const x=rnd()*1080,y=rnd()*1080;
        if(i%29===0){wash(x,y,15+rnd()*24,'#f6e3c64f');star(x,y,6+rnd()*11,'#fff2d9')}
        else dot(x,y,rnd()*2.6+.7,'#f2f4ffc0');
    }
    return rnd;
}

// The live backdrop is a self-contained SVG. Reuse the silhouettes of the
// fir branches, houses and towers and share one light gradient per hue.
let svg:string|undefined;
export function windowLightSvg():string{
    if(svg)return svg;
    const defs:string[]=[],body:string[]=[];
    const paths=new Map<string,string>(),halos=new Map<string,string>();
    const n=(x:number)=>Math.round(x*1000)/1000;
    paintTown<string>({
        dot(x,y,r,col){
            body.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${col}"/>`);
        },
        wash(x,y,r,col){
            let id=halos.get(col);
            if(!id){
                id='h'+halos.size;
                halos.set(col,id);
                defs.push(`<radialGradient id="${id}"><stop stop-color="${col}"/><stop offset="1" stop-color="${col.slice(0,7)}" stop-opacity="0"/></radialGradient>`);
            }
            body.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="url(#${id})"/>`);
        },
        sky(lo,hi,...colors){
            const id='s'+defs.length;
            const stops=colors.map((col,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${col}"/>`).join('');
            defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${lo}" y2="${hi}">${stops}</linearGradient>`);
            return 'url(#'+id+')';
        },
        shape(d,fill){
            let id=paths.get(d);
            if(!id){
                id='p'+paths.size;
                paths.set(d,id);
                defs.push(`<path id="${id}" d="${d}"/>`);
            }
            body.push(`<use href="#${id}" fill="${fill}"/>`);
        },
        rect(x,y,w,h,fill){
            body.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"/>`);
        },
        group(x,y,sx,sy,angle,paint){
            const turn=angle?' rotate('+n(angle*180/Math.PI)+')':'';
            body.push(`<g transform="translate(${n(x)} ${n(y)})${turn} scale(${n(sx)} ${n(sy)})">`);
            paint();
            body.push('</g>');
        }
    });
    const xml='<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><defs>'+defs.join('')+'</defs>'+body.join('')+'</svg>';
    svg='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml);
    return svg;
}

// The mist, thumbnails and print pipeline need a synchronous pixel source,
// even before the browser has decoded the backdrop.
let plate:HTMLCanvasElement|undefined;
export function windowLight(){
    if(plate)return plate;
    const page=document.createElement('canvas');
    page.width=page.height=1080;
    const c=page.getContext('2d')!;
    const rnd=paintTown<CanvasGradient>({
        dot(x,y,r,col){
            c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
        },
        wash(x,y,r,col){
            const g=c.createRadialGradient(x,y,0,x,y,r);
            g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');
            c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);
        },
        sky(lo,hi,...colors){
            const g=c.createLinearGradient(0,lo,0,hi);
            colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
            return g;
        },
        shape(d,col){c.fillStyle=col;c.fill(new Path2D(d))},
        rect(x,y,w,h,col){c.fillStyle=col;c.fillRect(x,y,w,h)},
        group(x,y,sx,sy,angle,paint){
            c.save();c.translate(x,y);c.rotate(angle);c.scale(sx,sy);paint();c.restore();
        }
    });
    // Cool ink granulation, fixed at print resolution.
    const img=c.getImageData(0,0,1080,1080);
    for(let i=0;i<img.data.length;i+=4){
        const v=(rnd()+rnd()-1)*17;
        img.data[i]+=v;img.data[i+1]+=v;img.data[i+2]+=v;
    }
    c.putImageData(img,0,0);
    plate=page;
    return page;
}
