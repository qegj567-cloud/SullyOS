import {svg} from '../geometry.js';

// 坐标以桌沿正中为原点，手的位置指掌心。道具只创建一次。
const cream='#fff5dc', rose='#eea2ad', blue='#9bcbd8', mint='#a5cebd', gold='#f1c581', plum='#9283ab';
const tau=Math.PI*2;
const bound=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{const u=bound(x);return u*u*(3-2*u)};
const rise=(t,a,b)=>smooth((t-a)/(b-a));
const beat=(t,a,b,c,d)=>rise(t,a,b)-rise(t,c,d);
const arc=u=>4*u*(1-u);
const osc=u=>Math.sin(tau*u);
const mix=(a,b,u)=>a+(b-a)*u;
const point=(a,b,u)=>[mix(a[0],b[0],u),mix(a[1],b[1],u)];
function node(tag,attrs,parent){const el=svg(tag,attrs);parent.append(el);return el}
const group=p=>node('g',{},p);
const path=(p,d,fill,attrs={})=>node('path',{d,fill,...attrs},p);
const line=(p,d,color,w)=>path(p,d,'none',{stroke:color,'stroke-width':w,'stroke-linecap':'round','stroke-linejoin':'round'});
const disc=(p,x,y,r,color,attrs={})=>node('circle',{cx:x,cy:y,r,fill:color,...attrs},p);
const rect=(p,x,y,w,h,r,color)=>node('rect',{x,y,width:w,height:h,rx:r,fill:color},p);
function at(n,x,y,angle=0,sx=1,sy=sx){n.setAttribute('transform','translate('+x+' '+y+') rotate('+angle+') scale('+sx+' '+sy+')')}
function opacity(n,a){n.setAttribute('opacity',bound(a))}
function star(p,x,y,r,fill=gold){
 const g=group(p);path(g,'M0 -12 Q2 -2 11 0 Q2 2 0 12 Q-2 2 -11 0 Q-2 -2 0 -12Z',fill,{stroke:'none'});at(g,x,y,0,r/12);return g;
}
function palmPair(right,left,x=0,y=0,eyes='open',mouth='mouth_04'){return {right,left,x,y,eyes,mouth}}
function orbitBall(p,color){
 const g=group(p);
 disc(g,0,0,13,color);
 path(g,'M-12 4C-5 11 7 9 12 -4C15 3 10 12 3 13C-4 15 -10 10 -12 4Z','#945f79',{opacity:.21});
 path(g,'M-8 -4Q-6 -11 1 -10Q4 -8 -1 -7Q-5 -6 -7 -3Z','#fff6df');
 return g;
}

function juggle({front}){
 const balls=[rose,blue,gold].map(c=>orbitBall(front,c));
 return t=>{
   // 一个球经过「空中交叉 / 外侧接 / 内侧送」，三球相差一个拍子。
   const cycle=t*2; // 两次完整三球循环，左右手各送三次。
   for(let i=0;i<3;i++){
     const flight=(cycle+i/3)%1, half=flight<.5?0:1;
     const u=(flight*2)%1, side=half?1:-1, airborne=u<.78;
     const k=airborne?u/.78:(u-.78)/.22;
     const x=airborne?side*mix(45,-81,k):-side*mix(81,45,smooth(k));
     const y=airborne?-16-209*arc(k):-16+13*Math.sin(Math.PI*k);
     at(balls[i],x,y);
   }
   function catching(side){
     // 跟随最近一球的接送段，空拍沿外侧回到接点。
     const stride=2/3, offset=side===1?.78:1.78;
     const u=((2*cycle-offset)%stride+stride)%stride;
     return u<.22?[side*mix(81,45,smooth(u/.22)),6+13*Math.sin(Math.PI*u/.22)]:
       [side*mix(45,81,smooth((u-.22)/(stride-.22))),6-6*Math.sin(Math.PI*(u-.22)/(stride-.22))];
   }
   return palmPair(catching(1),catching(-1),4*osc(t*6),-2*Math.cos(tau*t*6),'open','mouth_05');
 };
}

function pancake({mid}){
 const handle=group(mid);path(handle,'M-7 -2 L-75 6 Q-83 8 -83 14 Q-83 20 -74 18 L0 7Z','#b58369');
 path(handle,'M-12 -6 Q30 -14 69 -6 Q67 14 31 17 Q-1 18 -12 -6Z','#6c7b90');
 path(handle,'M-12 -6 Q21 -18 69 -6 Q31 5 -12 -6Z','#9faabd');
 const cake=group(mid);path(cake,'M-25 -4 Q-23 -14 2 -14 Q25 -14 28 -5 L27 1 Q20 10 -4 9 Q-24 8 -25 1Z','#eebd76');
 path(cake,'M-25 -4 Q-19 -17 5 -15 Q26 -14 28 -5 Q22 4 -2 3 Q-21 2 -25 -4Z','#ffdb93');
 path(cake,'M-19 -7Q-13 -13 0 -13Q12 -14 18 -9Q23 -5 14 -4Q6 -3 1 -4Q-6 -6 -13 -4Q-21 -3 -19 -7Z','#edb778');
 path(cake,'M-7 -10 l12 -2 6 5 -13 3Z','#fff2b5');
 path(handle,'M-66 9L-27 3Q-24 3 -26 5L-65 12Z','#d8aa87');
 return t=>{
   const prep=beat(t,.03,.22,.23,.31), u=bound((t-.28)/.44), flight=t>.28&&t<.72;
   const flick=beat(t,.22,.31,.35,.5),catchDip=beat(t,.68,.75,.77,.90);
   const y=-4+9*prep-14*flick+7*catchDip,angle=7*prep-17*flick+4*catchDip;
   at(handle,84,y,angle);
   const a=angle*Math.PI/180, cx=84+29*Math.cos(a)+9*Math.sin(a),cy=y+29*Math.sin(a)-9*Math.cos(a);
   at(cake,cx+(flight?12*Math.sin(Math.PI*u):0),cy-(flight?141*arc(u):0),angle,1,flight?Math.cos(tau*u):1);
   return palmPair([84-72*Math.cos(a),y-72*Math.sin(a)+12],[-52,5-5*flick],-5*prep+8*flick,5*prep-4*flick,catchDip>.5?'happy':'open');
 };
}

function photo({mid,front}){
 const rig=group(mid),print=group(rig);
 rect(print,-24,0,48,51,2,'#fff9f2');rect(print,-19,5,38,31,1,blue);
 path(print,'M-18 32 l13 -15 9 9 5 -5 9 12Z',mint,{stroke:'none'});
 disc(print,11,12,4,gold,{stroke:'none'});
 path(rig,'M-48 -23 Q-48 -30 -40 -30 H-22 L-17 -38 H7 L14 -30 H39 Q48 -30 48 -21 V15 Q48 23 38 23 H-39 Q-48 23 -48 13Z','#ffcfbe');
 path(rig,'M-48 1Q-26 5 -14 3L37 0Q44 0 48 -3V15Q48 23 38 23H-39Q-48 23 -48 13Z','#edab9f');
 rect(rig,-35,-23,18,10,3,cream);
 disc(rig,6,-3,17,'#eee0ca');disc(rig,6,-3,12,'#708397');
 path(rig,'M-5 0Q2 3 11 -12Q17 -10 17 -4Q14 10 4 8Q-3 7 -5 0Z','#56667d');
 disc(rig,3,-7,3,'#def1e9');rect(rig,-24,16,49,3,1.5,'#ab7e83');
 const glint=star(front,0,0,12,cream);
 return t=>{
   const lift=beat(t,.05,.27,.48,.66), click=beat(t,.30,.32,.34,.4);
   const show=beat(t,.39,.61,.84,.99), y=2-71*lift+3*click;
   at(rig,0,y);at(print,0,-32+50*show,0,1,show);opacity(print,show);
   at(glint,-29,y-22,12,2*click);opacity(glint,click);
   return palmPair([43,y+3],[-43,y+3-4*click],0,3*lift,lift>.7?'peek':show>.85?'happy':'open');
 };
}

function airplane({mid,front}){
 const sheet=group(mid);path(sheet,'M-44 -3 L-14 -30 46 -7 14 17Z','#fff6db');
 line(sheet,'M-35 -3 L29 -8 M-13 -27 L8 8','#cebca0',2);
 const plane=group(front);path(plane,'M-36 -12 L42 -9 -21 19 -10 3Z','#fff3d5');
 path(plane,'M-36 -12 L-12 1 42 -9 -13 10Z','#ddbfae');path(plane,'M-13 10L42 -9 -21 19Z','#fae2bc');
 const trail=line(front,'M0 0','none',2.5);trail.setAttribute('stroke-dasharray','6 8');trail.setAttribute('stroke','#bc9890');
 return t=>{
   const fold=rise(t,.12,.30),load=beat(t,.3,.43,.44,.51),release=beat(t,.44,.53,.65,.82);
   const u=bound((t-.48)/.32), takeoff=t>=.48,reset=rise(t,.83,.98);
   at(sheet,0,0,0,1-.44*fold,1-.65*fold);opacity(sheet,1-fold+reset);
   const handX=24-30*load+43*release,handY=-15-10*load-29*release;
   const x=takeoff?mix(21,219,u):handX, y=takeoff?-21-93*u-24*arc(u):handY;
   at(plane,x,y,takeoff?-26+34*u:-10-8*load,.89);opacity(plane,fold*(1-rise(t,.70,.80)));
   trail.setAttribute('d','M22 -23 Q98 -93 '+x+' '+y);opacity(trail,beat(t,.51,.64,.7,.82)*.8);
   return palmPair([handX,handY+6],[-34+15*fold*(1-reset),-1],-7*load+12*release,4*load-3*release,release>.8?'happy':'open');
 };
}

function musicBox({mid}){
 const base=group(mid);rect(base,-52,-3,93,43,7,'#b78b8c');rect(base,-55,-8,99,12,4,'#e5bca4');rect(base,-37,8,14,12,3,gold);line(base,'M-10 16H27','#9d747d',2);
 const lid=group(mid);rect(lid,-55,-54,100,49,5,'#d9a79c');rect(lid,-48,-47,86,34,3,'#fff1d6');
 const dancer=group(mid);line(dancer,'M0 1 V-15 M0 -15 L-7 -4 M0 -16 L9 -24 M0 -17 L-11 -20',plum,3.2);
 disc(dancer,0,-29,6,'#fff2db');path(dancer,'M-3 -21 Q0 -24 4 -21 L5 -14 14 -7 Q2 -3 -12 -8 L-3 -15Z',rose);
 path(lid,'M-47 -46H34L-14 -14H-47Z','#f6dfc4');star(lid,13,-32,6,'#fff8e5');
 const crank=line(mid,'M41 15h12v-10h8','#aa8c81',3);const knob=disc(mid,0,0,5,gold);
 return t=>{
   const open=beat(t,.06,.26,.82,.97), wind=tau*t*4;
   at(lid,0,-8,0,1,open);at(dancer,-3,-5,0,.7+.65*Math.abs(Math.cos(wind)),1.34*open);
   const y=13+10*Math.sin(wind);crank.setAttribute('d','M42 14h10V'+y+'h11');at(knob,64,y);
   return palmPair([70,y],[-54,6],-3+3*Math.cos(wind),-2*open,open>.8?'happy':'open');
 };
}

function rain({back,front}){
 const drops=Array.from({length:15},(_,i)=>line(back,'M0 0l-3 11',i%2?'#8fb4cb':'#a8cedd',2.4));
 const umbrella=group(front);line(umbrella,'M0 -219 V1 Q0 14 9 12 Q15 12 15 5','#876f68',4);
 const hood=group(umbrella);
 path(hood,'M-79 0 Q-63 -41 -6 -46 Q-2 -52 0 -52 Q2 -52 3 -47 Q52 -46 79 0 Q64 -9 51 1 Q34 -8 18 2 Q0 -8 -18 2 Q-34 -8 -51 1 Q-67 -8 -79 0Z',mint);
 path(hood,'M-51 0 Q-40 -30 0 -47 Q-18 -28 -18 1 Q-36 -8 -51 0ZM18 1 Q17 -27 1 -47 Q37 -30 51 0 Q34 -7 18 1Z','#84b7a6',{stroke:'none'});
 path(hood,'M-18 1Q-17 -29 0 -46Q8 -35 12 -22Q3 -10 -18 1Z','#bee0ca');
 return t=>{
   const open=beat(t,.13,.26,.80,.96),wind=osc(t*2);
   drops.forEach((d,i)=>{const x=-185+((i*61)%371),v=(t*4+i*.173)%1;at(d,x-16*v,-252+310*v);opacity(d,.8*Math.sin(Math.PI*v))});
   const x=108-17*open, y=15-35*open, ang=9-27*open+2*wind;
   at(umbrella,x,y,ang);at(hood,0,-219,-ang*open-4*open,.14+1.58*open,1);
   return palmPair([x,y],[-48+17*open,3],-8+17*open,7*(1-open),open>.75?'happy':'open');
 };
}

function shadows({mid,back}){
 const screen=group(back);rect(screen,40,-159,148,146,7,'#c3988a');rect(screen,47,-151,134,125,3,'#fae2bc');
 path(screen,'M48 -148Q92 -151 143 -149Q160 -143 171 -124Q182 -99 179 -66Q169 -106 140 -121Q99 -141 48 -127Z','#fff1ce');
 rect(screen,46,-14,6,24,2,'#ad897e');rect(screen,175,-14,6,24,2,'#ad897e');
 const rabbit=group(back),shade='#786777';
 node('ellipse',{cx:0,cy:-8,rx:22,ry:16,fill:shade},rabbit);disc(rabbit,13,-24,13,shade,{stroke:'none'});
 path(rabbit,'M8 -28 Q-5 -56 3 -56 Q11 -58 16 -34 Q17 -58 25 -55 Q32 -51 21 -27Z',shade,{stroke:'none'});
 disc(rabbit,-22,-9,7,shade,{stroke:'none'});disc(rabbit,19,-25,2,'#fff0d3',{stroke:'none'});
 const rod=line(mid,'M0 0L65 -55','#997a72',3.2), twig=line(mid,'M0 0L95 -48','#aa9280',2.7);
 return t=>{
   const u=(t*2)%1, hop=arc(u), x=102+33*osc(t),y=-44-30*hop;
   at(rabbit,x,y,6*osc(t*2));const a=[x-55,-1-8*hop],b=[-36,1+5*osc(t*2)];
   rod.setAttribute('d','M'+a.join(' ')+'L'+x+' '+(y-6));twig.setAttribute('d','M'+b.join(' ')+'L'+(x+12)+' '+(y-23));
   return palmPair(a,b,-44+4*osc(t),3*(1-hop),'open');
 };
}

function postmark({mid,front}){
 const letter=group(mid);rect(letter,-48,-11,96,49,3,'#fff1d6');line(letter,'M-46 -8 L0 17 46 -8','#d0a593',2);
 rect(letter,26,-7,13,12,1,rose);
 const mark=group(letter);disc(mark,15,11,12,'none',{stroke:'#b97577','stroke-width':2.3});line(mark,'M6 11h19 M9 15h13','#b97577',1.6);
 const stamp=group(front);path(stamp,'M-15 2 Q-16 -6 -9 -10 Q-14 -24 0 -25 Q14 -24 9 -10 Q16 -7 15 2Z','#a77670');rect(stamp,-22,0,44,9,2,'#756171');
 path(stamp,'M-8 -15Q-10 -22 -2 -23Q3 -23 0 -20Q-4 -19 -5 -15Q-7 -12 -8 -15Z','#d9aa91');
 rect(stamp,-22,0,44,4,2,'#c29a88');
 return t=>{
   const slide=rise(t,.05,.25)-rise(t,.74,.97),push=beat(t,.32,.42,.48,.57);
   const lx=-154+154*slide,sy=-43+44*push;
   at(letter,lx,0,-4*(1-slide));opacity(letter,slide);opacity(mark,rise(t,.42,.44)*(1-rise(t,.91,.98)));
   at(stamp,14,sy,6*(1-push));return palmPair([23,sy-9],[-54-24*(1-slide),3],3-6*push,1+7*push,push>.8?'soft':'open');
 };
}

function moonwatch({mid,back}){
 const moon=group(back);disc(moon,0,0,22,'#ffe4a3');
 path(moon,'M-14 16Q13 23 20 -9A22 22 0 0 1 -14 16Z','#edc58c');
 disc(moon,-6,-6,4,'#f4d092');disc(moon,-12,2,2,'#f4d092');
 const twinkles=[[99,-181,6],[-153,-151,8],[-98,-204,5],[153,-126,4]].map(([x,y,r])=>star(back,x,y,r,cream));
 const binoculars=group(mid);rect(binoculars,-30,-12,60,21,8,plum);
 for(const x of [-22,22]){
   const lens=group(binoculars);at(lens,x,-1);disc(lens,0,0,17,'#788598');disc(lens,0,-1,12,'#a4ccd4');
   path(lens,'M-11 -4A12 12 0 0 1 6 -11Q3 -4 -6 1Q-12 4 -11 -4Z','#d6ebe3');
 }
 return t=>{
   const lift=beat(t,.08,.31,.72,.94),sweep=osc(t)*lift;
   at(moon,133,-177+3*Math.cos(tau*t));twinkles.forEach((s,i)=>opacity(s,.5+.45*Math.cos(tau*(t+i*.23))));
   const x=13*sweep, y=-7-85*lift;at(binoculars,x,y,3*sweep);
   return palmPair([x+51,y+14],[x-51,y+14],x*.55,2-4*lift,'open',lift>.9?'mouth_05':'mouth_04');
 };
}

function conductor({mid,front}){
 const baton=group(mid);path(baton,'M-4 8 Q-6 12 -8 9 L-4 -5 46 -71 48 -70 3 -1Z',cream);
 const stand=group(mid);line(stand,'M-40 20v32','#ac8d83',3);path(stand,'M-90 -19 L-40 -13 8 -18 2 21 -40 27 -84 21Z','#ffecd3');
 path(stand,'M-40 -13Q-52 -20 -86 -22L-82 17Q-59 17 -40 25Z','#f3d9b9');
 path(baton,'M-8 9Q-7 4 -2 -4L2 -2L-4 10Q-6 12 -8 9Z','#bd8d83');
 line(stand,'M-40 -10v35 M-76 -7l22 3 M-75 2l22 3 M-31 -3l22 -3 M-31 6l22 -3','#b0a095',2);
 const notes=Array.from({length:3},()=>{const n=group(front);disc(n,0,0,5,plum,{stroke:'none'});line(n,'M4 0v-16l8 3',plum,3);return n});
 const pattern=[[35,-32],[40,7],[16,-13],[67,-24],[35,-32]];
 return t=>{
   const stop=beat(t,.68,.75,.86,.97), ph=Math.min(t/.70,1)*2;
   const k=(ph*4)%4,i=Math.floor(k),p=point(pattern[i],pattern[i+1],smooth(k-i));
   at(baton,p[0],p[1]-13,-15+33*(p[0]-15)/52-15*stop);
   notes.forEach((n,j)=>{const u=(t*2+j/3)%1;at(n,-86-24*u,-39-58*u,-8);opacity(n,(1-u)*(1-stop))});
   return palmPair(p,[-41-16*stop,-26-14*stop+7*osc(ph)],3*osc(ph),2+4*Math.cos(tau*ph),'open',stop>.8?'mouth_05':'mouth_04');
 };
}

function soap({mid,front}){
 const bottle=group(mid);rect(bottle,-58,-7,34,37,7,mint);rect(bottle,-55,-12,28,9,2,'#718d9a');star(bottle,-41,11,6,cream);
 const wand=group(mid);line(wand,'M0 0L23 -37','#af899d',5);disc(wand,29,-46,13,'none',{stroke:'#af899d','stroke-width':4});
 const bubble=group(front);disc(bubble,0,0,24,'#c6e6ef',{'fill-opacity':.60});
 path(bubble,'M-19 14Q4 29 19 5Q22 0 23 -6A24 24 0 0 1 -19 14Z','#c8aad3');
 path(bubble,'M-18 -7Q-15 -19 -4 -20Q1 -20 -3 -17Q-12 -15 -15 -8Q-18 -4 -18 -7Z','#fffaf1');
 disc(bubble,4,-19,2,'#fffaf1');
 const pop=Array.from({length:6},()=>line(front,'M0 -3v-6','#9bbad2',2.4));
 return t=>{
   const raise=beat(t,.06,.26,.54,.73), u=rise(t,.36,.68),burst=beat(t,.64,.69,.75,.81);
   const hx=11-12*raise,hy=3-27*raise;at(wand,hx,hy);
   const bx=mix(hx+29,111,u),by=mix(hy-46,-108,u)-10*Math.sin(Math.PI*u);
   at(bubble,bx,by,0,.05+.95*rise(t,.23,.40));opacity(bubble,beat(t,.22,.27,.65,.68));
   pop.forEach((p,i)=>{const a=tau*i/6;at(p,bx+(24+11*burst)*Math.sin(a),by-(24+11*burst)*Math.cos(a),60*i);opacity(p,burst)});
   return palmPair([hx,hy],[-52,5],6*raise-8*burst,4*burst,burst>.4?'soft':'open',raise>.7?'mouth_05':'mouth_04');
 };
}

function catchLetter({mid,front}){
 const rod=group(mid);path(rod,'M-5 6 Q8 -27 47 -61 Q77 -85 116 -77 L116 -74 Q76 -76 51 -55 L4 8Z','#d9ac86');
 const string=line(mid,'M0 0','#937c8b',1.8);
 const envelope=group(front);rect(envelope,-20,-12,40,27,3,'#f9d7dc');line(envelope,'M-19 -10L0 3 18 -10','#b18292',2);
 path(envelope,'M-19 -11H19L2 3Q0 5 -2 3Z','#ffe8df');disc(envelope,0,3,3,'#db93a3');
 const bob=orbitBall(mid,blue);
 return t=>{
   const tug=beat(t,.32,.40,.44,.49),lift=beat(t,.48,.66,.82,.99);
   const a=-19*lift+8*tug,angle=a*Math.PI/180,x=-36,y=4-12*lift;
   at(rod,x,y,a);const tip=[x+116*Math.cos(angle)+77*Math.sin(angle),y+116*Math.sin(angle)-77*Math.cos(angle)];
   const bx=tip[0]+5*osc(t*3),by=12+6*tug-72*lift;
   string.setAttribute('d','M'+tip.join(' ')+'Q'+(bx+6)+' '+(tip[1]+24)+' '+bx+' '+by);
   at(bob,bx,by,0,.45);at(envelope,bx,by+18,8*osc(t*2));opacity(envelope,rise(t,.49,.56)*(1-rise(t,.88,.99)));
   return palmPair([47+32*lift,2-25*lift],[x,y],-3-12*lift,6*tug-4*lift,lift>.8?'happy':'open');
 };
}

function paperboat({back,mid,front}){
 const crests=[-116,40,150].map(()=>line(back,'M-23 0q8 7 17 0q8 8 19 0','#90b7be',3));
 const hull=group(mid);
 path(hull,'M-111 -13 L-27 -3 3 -36 30 -4 110 -18 65 37 -61 37Z','#fff0cf');
 path(hull,'M-111 -13 L13 18 110 -18 64 36 -61 36Z','#edbfaa');
 path(hull,'M-111 -13 L13 18 -61 36Z','#f8daba');
 path(hull,'M3 -36L30 -4 11 1Z','#e2bfa0');
 path(hull,'M13 18L110 -18 64 36Z','#deb19e');
 const pennant=group(mid);line(pennant,'M0 2V-73','#8d7772',3.6);path(pennant,'M0 -74q19 -8 36 0l-9 6 7 7q-17 -6 -34 -2Z',rose);
 const spray=Array.from({length:4},()=>disc(front,0,0,3.1,'#f6fff8',{stroke:'#98bdc0','stroke-width':1.1}));
 return t=>{
   const roll=osc(t*2),crest=(1-Math.cos(tau*t*2))/2,x=61*osc(t),y=-12*crest+5*roll;
   const angle=8*roll, a=angle*Math.PI/180;
   function onBoard(px,py){return [x+px*Math.cos(a)-py*Math.sin(a),y+px*Math.sin(a)+py*Math.cos(a)]}
   at(hull,x,y,angle);const pole=onBoard(89,-7);at(pennant,...pole,angle+12+4*osc(t));
   crests.forEach((n,i)=>{const u=(t+(i/3))%1;at(n,220-440*u,22+13*i+4*osc(t*2+i));opacity(n,Math.sin(Math.PI*u))});
   spray.forEach((n,i)=>{const u=(t*2+.05*i)%1;at(n,x-82-u*(22+6*i),y+10-29*arc(u)+2*i);opacity(n,(1-u)*crest)});
   return {...palmPair(onBoard(89,-15),onBoard(-59,-7),x-5*roll,y-6,crest>.86?'happy':'open'),cut:y+8};
 };
}

function balloon({back,mid}){
 const clouds=[[-173,-181],[166,-116],[-86,-290]].map(([x,y])=>{
   const n=group(back);path(n,'M-40 4q-6 -16 12 -17q8 -26 32 -13q16 -5 21 13q18 -3 20 13Z','#fffaed',{stroke:'none'});
   return {n,x,y};
 });
 const rigging=group(back), basket=group(mid);
 const colors=[rose,gold,blue], anchors=[[-119,-218],[18,-245],[121,-220]];
 const balloons=anchors.map((_,i)=>{
   const cord=line(rigging,'M0 0','#bb9e9a',1.8);
   const b=group(rigging);path(b,'M0 36C-11 29 -36 9 -36 -16C-36 -59 32 -61 35 -19C37 4 14 28 0 36Z',colors[i]);
   path(b,'M-26 6Q-4 24 16 4Q31 -10 31 -31Q44 -5 19 19Q8 31 0 36Q-16 24 -26 6Z',['#d9869a','#dfac72','#85b6c7'][i]);
   path(b,'M0 34l-5 8h10Z',colors[i]);path(b,'M-24 -20Q-23 -34 -10 -39Q-4 -39 -8 -34Q-18 -28 -20 -19Q-23 -14 -24 -20Z','#fff3df');return {cord,b};
 });
 path(basket,'M-68 -5 Q0 5 68 -5 L56 47 Q3 57 -54 47Z','#dbb18a');
 for(const x of [-40,-13,13,40])line(basket,'M'+x+' 5l6 40','#c19679',2.4);
 line(basket,'M-60 21Q0 32 61 21 M-57 33Q0 42 58 33','#c19679',2);
 rect(basket,-72,-10,144,14,6,'#e9caa0');star(basket,0,24,10,'#fff1bc');
 const rope=line(mid,'M0 0','#a28b81',2.4);
 return t=>{
   const riseUp=beat(t,.07,.43,.57,.89),pull=beat(t,.48,.60,.68,.78);
   const x=36*osc(t), y=12-47*riseUp+9*pull, wind=osc(t+.12);
   clouds.forEach(({n,x:cx,y:cy},i)=>at(n,cx-11*wind,cy+28*riseUp,0,.64+i*.12));
   at(basket,x,y);balloons.forEach(({cord,b},i)=>{
     const [ax,ay]=anchors[i], bx=x+ax+5*osc(t+i*.15),by=y+ay+4*osc(t+i*.23);
     at(b,bx,by,3*wind);const base=x+(i-1)*54;
     cord.setAttribute('d','M'+bx+' '+(by+37)+' Q'+(base+8*wind)+' '+(y-65)+' '+base+' '+y);
   });
   const h=[x+58,y-30+19*pull];rope.setAttribute('d','M'+(x+89)+' '+(y-130)+'Q'+(x+54)+' '+(y-54)+' '+h.join(' ')+' l-9 19');
   return {...palmPair(h,[x-56,y-4],x,y-9,pull>.85?'peek':'open',riseUp>.9?'mouth_05':'mouth_04'),cut:y+2};
 };
}


// Draw the back of each device. Both grips and the artwork share the same pivot.
export function deviceArt(parent,game){
  const shell=group(parent);
  if(game){
    rect(shell,-79,-37,35,11,5,'#5f567c');
    rect(shell,44,-37,35,11,5,'#5f567c');
    rect(shell,-87,-32,174,69,17,'#665879');
    rect(shell,-86,-32,172,63,16,'#9b89c3');
    rect(shell,-89,-32,38,67,15,'#59acae');
    rect(shell,51,-32,38,67,15,'#d36487');
    rect(shell,-89,-32,38,61,15,'#89e0d5');
    rect(shell,51,-32,38,61,15,'#ff96ad');
    rect(shell,-48,-31,96,59,7,'#c8b9e7');
    for(let i=-2;i<=2;i++)rect(shell,6*i-1.6,-26,3.2,7,1.6,'#7d729f');
    path(shell,'M0 -14L6 -4L18 -2L9 7L11 18L0 13L-11 18L-9 7L-18 -2L-6 -4Z','#fff6e5');
    star(shell,0,3,11,'#ffbd55');
    for(const side of [-1,1])line(shell,'M'+(side*66)+' -25h'+(side*7),'#fff9eb',4);
  }else{
    rect(shell,-34,-53,68,112,14,'#c67289');
    rect(shell,-34,-55,68,109,14,'#ffacc0');
    rect(shell,-30,-51,60,99,11,'#ffd3da');
    rect(shell,-25,-47,29,27,9,'#f095ac');
    for(const [x,y] of [[-17,-39],[-5,-29]]){
      disc(shell,x,y,6,'#514355');disc(shell,x-1,y-2,2,'#e2e3fc');
    }
    disc(shell,-5,-39,3,'#fff4ce');
    rect(shell,32,-21,4,20,2,'#d87c94');
    // A little rabbit grip, with the ears above its face.
    for(const side of [-1,1])rect(shell,side*7-4,-13,9,24,5,'#fff9ef');
    disc(shell,0,14,17,'#f1a8b5');disc(shell,0,12,17,'#fff9ef');
    for(const side of [-1,1])disc(shell,side*6,12,2,'#584454');
    line(shell,'M-2 16Q0 19 2 16','#cc7281',2);
    star(shell,20,-22,6,'#fff9ef');
  }
  return shell;
}

export function deviceBeat(game,t){
  const swipe=beat(t,.08,.18,.21,.33)+.82*beat(t,.34,.415,.44,.54);
  const tap=beat(t,.54,.59,.60,.66)+beat(t,.65,.69,.70,.75);
  const grin=beat(t,.66,.73,.86,.97);
  const bank=beat(t,.03,.18,.21,.35)-beat(t,.26,.4,.46,.59);
  const hit=beat(t,.48,.56,.58,.65);
  const mash=osc(7*t)*beat(t,.05,.2,.55,.64);
  const angle=game?13*bank+3*mash-7*grin:7+4*swipe-10*grin;
  const x=game?14*bank:-8+28*grin;
  const y=game?-7-9*hit+5*mash+10*grin:1-6*swipe+3*tap+6*grin;
  const a=angle*Math.PI/180;
  const grip=(u,v)=>[x+u*Math.cos(a)-v*Math.sin(a),y+u*Math.sin(a)+v*Math.cos(a)];
  return {x,y,angle,grin,hit,
    right:game?grip(79,9-5*mash):grip(37-6*tap,21-36*swipe-11*tap),
    left:game?grip(-79,9+5*mash):grip(-35,18),
    head:game?6*bank-4*grin:-4+3*swipe+8*grin,
    lean:game?11*bank:-3*swipe,
    nod:game?4*mash+8*hit-9*grin:7+4*swipe-11*grin};
}

function deviceAct({mid,front},game){
  const device=deviceArt(mid,game);
  const accents=[0,1,2].map(i=>{
    const mark=group(front);
    if(game)star(mark,0,0,16,i===1?cream:gold);
    else path(mark,'M0 14C-32 -8 -8 -22 0 -9C10 -23 30 -6 0 14Z',i===1?'#ffb1be':'#f97598',{stroke:'#fff6ee','stroke-width':2});
    return mark;
  });
  return t=>{
    const d=deviceBeat(game,t);
    at(device,d.x,d.y,d.angle);
    accents.forEach((mark,i)=>{
      const u=rise(t,.55+i*.065,.86+i*.065);
      at(mark,game?(i===1?-1:1)*(90+32*u):60+30*i+15*u,-65-u*108-i*14,12*osc(u+i/3),Math.sin(Math.PI*u));
    });
    return {...palmPair(d.right,d.left,d.lean,d.nod,d.grin>.54?'happy':d.hit>.6&&game?'squeeze':'open',
      d.grin>.54?'mouth_10':game?'mouth_08':'mouth_04'),head:d.head,gaze:[d.lean*.48,3*(1-d.grin)]};
  };
}

// Two fast lifts and impacts. The head lands just after the paws.
function tableTap({front,mid,hideFace}){
  const marks=[-1,1].map(side=>{
    const m=group(front);
    line(m,'M0 -13L-4 -28M10 -8L21 -20M14 1L29 0',gold,5);
    const paw=disc(mid,0,0,27,'#bc7968');
    return {side,m,paw};
  });
  const anger=hideFace?null:group(front);
  if(anger)line(anger,'M-17 -6Q-5 -6 -6 -18M6 -18Q5 -6 18 -6M18 6Q5 6 6 18M-6 18Q-5 6 -17 6','#c75a5c',5);
  return t=>{
    const lift=beat(t,0,.115,.165,.23)+beat(t,.33,.45,.48,.535);
    const hit=beat(t,.20,.235,.25,.315)+beat(t,.51,.54,.575,.66);
    const recoil=beat(t,.26,.325,.34,.43)+beat(t,.585,.665,.68,.84);
    const h=3-73*lift+6*hit-10*recoil,shake=hit*osc(t*22);
    for(const {m,paw,side} of marks){
      at(m,side*79,0,0,side*hit,hit);at(paw,side*54,7,0,1.18,.27);opacity(paw,.22*(1-lift));
    }
    if(anger)at(anger,94,-144-10*lift+6*shake,12*shake,beat(t,.025,.1,.75,.94)*(1+.2*hit));
    return {...palmPair([54+6*lift,h],[-54-6*lift,h+3*lift],5*shake,13*hit-13*lift-5*recoil,
      hit>.35?'squeeze':'open',hit>.35?'mouth_10':'mouth_08'),head:4*shake+3*recoil,gaze:[0,3]};
  };
}
function shyPeek({mid,front,hideFace}){
  const cheeks=hideFace?[]:[-1,1].map(()=>line(mid,'M-9 4l4 -8M0 4l4 -8M9 4l4 -8','#da7881',3));
  const twinkle=hideFace?null:star(front,0,0,12);
  return t=>{
    const cover=beat(t,.02,.135,.83,.96),peek=beat(t,.34,.415,.61,.675);
    const bob=beat(t,.12,.18,.20,.29)+beat(t,.65,.71,.72,.81);
    const x=-10*peek,y=7*cover+6*bob-10*peek;
    cheeks.forEach((n,i)=>{at(n,x+(i?58:-58),y-49);opacity(n,.75*cover)});
    if(twinkle)at(twinkle,100,-99,-28+35*peek,beat(t,.37,.43,.46,.61));
    return {...palmPair([40+x,y+3-86*cover],[-40+x-22*peek,y+3-86*cover+51*peek],
      x,y,peek>.3?'peek':cover>.72?'soft':'open',peek>.4?'mouth_05':'mouth_04'),head:-6*peek+3*bob,gaze:[-5*peek,-2]};
  };
}

export const acts=[
 {id:'tableTap',name:'气到拍桌',scene:'聊天角',theme:'rose',duration:1.95,build:tableTap},
 {id:'shyPeek',name:'捂脸偷看',scene:'聊天角',theme:'peach',duration:2.35,build:shyPeek},
 {id:'phoneScroll',name:'玩手机',scene:'聊天角',theme:'rose',duration:3.2,build:layers=>deviceAct(layers,false)},
 {id:'playGame',name:'打游戏',scene:'游戏角',theme:'mint',duration:2.6,build:layers=>deviceAct(layers,true)},
 {id:'paperboat',name:'纸船过浪',scene:'漂流岸边',theme:'rain',duration:5.6,build:paperboat},
 {id:'juggle',name:'三色球抛接',scene:'杂技台',theme:'circus',duration:5.4,build:juggle},
 {id:'pancake',name:'松饼空翻',scene:'早餐摊',theme:'peach',duration:4.2,build:pancake},
 {id:'photo',name:'咔嚓，出片啦',scene:'照相亭',theme:'rose',duration:5,build:photo},
 {id:'plane',name:'放飞纸飞机',scene:'信件台',theme:'mint',duration:4.8,build:airplane},
 {id:'musicBox',name:'手摇八音盒',scene:'音乐角',theme:'rose',duration:5.6,build:musicBox},
 {id:'rain',name:'听雨撑伞',scene:'雨天窗台',theme:'rain',duration:5,build:rain,wide:true},
 {id:'shadows',name:'小兔影戏',scene:'皮影台',theme:'night',duration:4.5,build:shadows},
 {id:'postmark',name:'咚！盖邮戳',scene:'邮局柜台',theme:'peach',duration:4.2,build:postmark},
 {id:'moonwatch',name:'举镜望月',scene:'观星台',theme:'night',duration:5.6,build:moonwatch},
 {id:'conductor',name:'小小指挥家',scene:'排练厅',theme:'circus',duration:4.8,build:conductor},
 {id:'soap',name:'吹个大泡泡',scene:'窗边',theme:'rain',duration:4.6,build:soap},
 {id:'catchLetter',name:'钓上一封信',scene:'漂流邮局',theme:'mint',duration:5.2,build:catchLetter},
 {id:'balloon',name:'气球吊篮',scene:'云上航站',theme:'mint',duration:6,build:balloon,wide:true},
];
