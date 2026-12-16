import {svg} from '../geometry.js';
import {deviceArt,deviceBeat} from './acts.js';
import {mountPuppet} from './rig.js';

const tau=2*Math.PI;
const smooth=u=>{u=Math.max(0,Math.min(1,u));return u*u*u*(10+u*(6*u-15))};
const ramp=(t,a,b)=>smooth((t-a)/(b-a));
const beat=(t,a,b,c,d)=>ramp(t,a,b)-ramp(t,c,d);
const mix=(a,b,u)=>a+(b-a)*u;
const blend=(a,b,u)=>a.map((v,i)=>mix(v,b[i],u));
const wave=t=>Math.sin(t*tau);
const peach='#f5b5a3',mint='#9fcabc',rose='#e39bab',cream='#fff0d5',blue='#94bed2',honey='#eab978',berry='#aa7388';
function add(p,tag,attr){const n=svg(tag,attr);p.append(n);return n}
const group=p=>add(p,'g',{});
const shape=(p,d,fill)=>add(p,'path',{d,fill});
const dot=(p,cx,cy,r,fill)=>add(p,'circle',{cx,cy,r,fill});
const box=(p,x,y,width,height,rx,fill)=>add(p,'rect',{x,y,width,height,rx,fill});
const stroke=(p,d,color,w)=>add(p,'path',{d,fill:'none',stroke:color,'stroke-width':w,'stroke-linecap':'round','stroke-linejoin':'round'});
function place(g,x,y,r=0){g.setAttribute('transform','translate('+x+' '+y+') rotate('+r+')')}
function alpha(g,u){g.setAttribute('opacity',Math.max(0,Math.min(1,u)))}
function spark(p,c=honey){const g=group(p);shape(g,'M0 -12Q3 -3 11 0Q3 2 0 13Q-2 3 -10 0Q-2 -3 0 -12Z',c);return g}
function ball(p){const g=group(p);dot(g,0,0,18,peach);shape(g,'M-13 11Q9 20 17 -7A18 18 0 0 1 -13 11Z',rose);dot(g,-6,-8,4,cream);return g}
function cup(p,c,side){const g=group(p);stroke(g,'M12 -12C44 -25 39 8 14 6',c,5).setAttribute('transform','scale('+side+' 1)');shape(g,'M-20 -17H19L15 7Q13 14 0 14Q-15 14 -17 5Z',c);add(g,'ellipse',{cx:0,cy:-17,rx:20,ry:5,fill:cream});add(g,'ellipse',{cx:0,cy:-17,rx:16,ry:3,fill:'#c99b78'});return g}
function flower(p){const g=group(p);stroke(g,'M0 17Q2 -3 0 -26',mint,4);shape(g,'M0 6Q-20 5 -19 -8Q-6 -10 0 6Z',mint);for(let k=0;k<5;k++)dot(g,10*Math.sin(tau*k/5),-25+10*Math.cos(tau*k/5),9,rose);dot(g,0,-25,7,honey);return g}
function note(p,c){const g=group(p);stroke(g,'M4 0V-18L16 -15',c,4);add(g,'ellipse',{cx:0,cy:0,rx:7,ry:5,fill:c});return g}
function envelope(p){const g=group(p);box(g,-28,-18,56,36,4,rose);shape(g,'M-27 -16H27L4 3Q0 7 -4 3Z','#ffe3d7');dot(g,0,2,4,berry);return g}
function bell(p,c){const g=group(p);shape(g,'M-21 5Q-18 1 -16 -8Q-14 -22 0 -23Q14 -23 16 -8Q18 1 21 5Z',c);box(g,-22,4,44,5,2,cream);dot(g,0,11,4,honey);return g}
function block(p,w,c){const g=group(p);box(g,-w/2,-12,w,24,4,c);shape(g,'M'+(-w/2+2)+' -10L'+(-w/2+9)+' -16H'+(w/2+4)+'L'+(w/2-1)+' -10Z',cream);return g}

function actor(world,hands,model){
  const holder=group(world), puppet=mountPuppet(holder,model,true);
  const edge=puppet.L.chin[1]+38, hip=puppet.L.hip[0];
  const palm=puppet.root.querySelector('[data-resting-hands]');
  const front=group(hands);front.append(palm);
  puppet.root.setAttribute('width','472');puppet.root.setAttribute('height','472');
  puppet.root.setAttribute('overflow','visible');
  return {skin:puppet.skin,
    set(center,visible){holder.style.display=front.style.display=visible?'':'none';place(holder,center-hip,-edge);place(front,center-hip,-edge)},
    lips(p,center){const [x,y]=puppet.mouthPoint(p);return [center+x-hip,y-edge]},
    draw(p){puppet.apply({edge,x:p.x,y:p.y,head:p.head,yaw:p.yaw,gaze:p.gaze,eyes:p.eyes,mouth:p.mouth,hands:p.hands.map(([x,y],i)=>[x-puppet.palmOrigins[i][0],y-puppet.palmOrigins[i][1]])})}};
}
export function ensembleStage(host,models){
  const world=add(host,'svg',{'aria-label':'桌宠同台互动',role:'img'});
  const back=group(world),figures=group(world),mid=group(world),hands=group(world),front=group(world);
  const cast=models.map(model=>actor(figures,hands,model));
  let centers,sequence,frame;
  const stage={back,mid,front,skins:cast.map(p=>p.skin),get centers(){return centers},
    hiddenFaces:models.map(model=>model.project.hideFace===true || model.project.hiddenFeatures?.effects===true),
    lips(i){return cast[i].lips(frame[i],centers[i])},
    lean(i,x,y,eyes='open',mouth='mouth_04'){Object.assign(frame[i],{x,y,eyes,mouth,head:Math.max(-6,Math.min(6,x*.23))});frame[i].hands=[[42+x,4+y],[-42+x,4+y]]},
    turn(i,head,x,y){frame[i].head=head;frame[i].gaze=[x,y]},
    face(i,yaw,y=0){frame[i].yaw=yaw;frame[i].gaze=[5*yaw,y]},
    reach(i,side,wx,wy,u=1){const h=side==='R'?0:1;frame[i].hands[h]=blend(frame[i].hands[h],[wx-centers[i],wy],u)}};
  return {set(act){
    centers=act.count===2?[-132,132]:[-252,0,252];
    world.setAttribute('viewBox',act.count===2?'-282 -252 564 336':'-394 -252 788 336');
    cast.forEach((c,i)=>c.set(centers[i]??0,i<act.count));
    for(const layer of [back,mid,front])layer.replaceChildren();
    sequence=act.build(stage);
  },draw(t){
    frame=centers.map(()=>({}));centers.forEach((_,i)=>{
      stage.lean(i,0,0);
      if(centers.length===2)stage.face(i,(i?-1:1)*(.52+.12*beat(t,.08,.28,.68,.95)));
    });sequence(t);
    frame.forEach((p,i)=>cast[i].draw(p));
  }};
}

function highFive(s){
 const flash=spark(s.front);
 return t=>{const meet=beat(t,.15,.38,.43,.60),after=beat(t,.42,.55,.70,.92);
  s.lean(0,18*meet,-9*after,after>.4?'happy':'open');s.lean(1,-18*meet,-7*after,after>.4?'happy':'open');
  s.reach(0,'R',-12,-74,meet);s.reach(1,'L',12,-74,meet);
  place(flash,0,-101);alpha(flash,beat(t,.36,.4,.45,.54));
 };
}
function tea(s){
 const cups=[cup(s.mid,peach,-1),cup(s.mid,mint,1)],glint=spark(s.front);
 return t=>{
   const toast=beat(t,.06,.29,.35,.51),sip=beat(t,.43,.62,.84,.98);
   const gulp=beat(t,.61,.66,.675,.72)+beat(t,.73,.78,.795,.84);
   [-1,1].forEach((d,i)=>{
     s.lean(i,-d*14*toast,5*sip+3*gulp,sip>.56?'soft':'open');
     s.face(i,-d*(.71-.54*sip),sip*3);
     s.turn(i,d*(4*sip+2*gulp-4*toast),-d*3,3*sip);
     const lips=s.lips(i),angle=d*(-5*toast+(13+7*gulp)*sip),a=angle*Math.PI/180;
     // The ellipse is centred at (0,-17) in cup coordinates. Rotate the
     // handle around the rim, never around a guessed point near the face.
     const x=mix(d*(77-57*toast),lips[0]-17*Math.sin(a),sip);
     const y=mix(-8-53*toast,lips[1]+17*Math.cos(a),sip);
     place(cups[i],x,y,angle);
     s.reach(i,i?'L':'R',x+d*34*Math.cos(a)-16*Math.sin(a),y+d*34*Math.sin(a)+16*Math.cos(a));
     s.reach(i,i?'R':'L',x-d*17,y+29,sip);
   });
   place(glint,0,-93);alpha(glint,beat(t,.27,.3,.35,.43));
 };
}
function passFlower(s){
 const f=flower(s.mid);
 return t=>{const give=beat(t,.07,.36,.46,.58),take=beat(t,.31,.47,.75,.94),sniff=beat(t,.52,.68,.77,.95);
  const travel=ramp(t,.1,.36),receive=ramp(t,.43,.67),reset=ramp(t,.84,.98);
  const x=-80+81*travel+101*receive,y=-11-25*travel-35*sniff;
  place(f,x,y,8-19*receive);alpha(f,ramp(t,0,.08)*(1-reset));
  s.lean(0,16*give,-2*give,take>.5?'happy':'open');s.lean(1,-15*take,6*sniff,sniff>.6?'soft':'open');
  s.reach(0,'R',x-9,y+8,1-ramp(t,.45,.59));s.reach(1,'L',x+8,y+9,take);
 };
}
function rally(s){
 const b=ball(s.mid);
 return t=>{const phase=t*2,k=Math.floor(phase)%2,u=phase%1,d=k?-1:1,air=ramp(u,.15,.83);
 const x=d*mix(-76,76,air),y=-14-117*4*air*(1-air)+8*beat(u,.01,.09,.1,.16);
 place(b,x,y,130*t);[-1,1].forEach((side,i)=>{const sending=i===k,v=sending?beat(u,0,.13,.20,.47):ramp(u,.49,.82);
 s.lean(i,-side*8*v,-5*v,!sending&&v>.8?'happy':'open');s.reach(i,i?'L':'R',side*76,y+15,(!sending&&air>.5?air: sending?1-air:0));});};
}
function secret(s){
 const whispers=[0,1,2].map(()=>dot(s.mid,0,0,3.5,'#c49ab1')),surprise=spark(s.front);
 return t=>{const tell=beat(t,.06,.29,.54,.73),hear=beat(t,.18,.37,.55,.72),jump=beat(t,.52,.63,.7,.84);
 s.lean(0,36*tell,5*tell,'open',tell>.4?'mouth_05':'mouth_04');s.lean(1,-36*hear,-15*jump,jump>.6?'happy':'open');
 s.reach(0,'R',-46,-47,tell);s.reach(1,'L',49,-68,hear);
 whispers.forEach((n,i)=>{const u=(t*3+i/3)%1;place(n,mix(-33,32,u),-63-9*Math.sin(u*Math.PI));alpha(n,tell*Math.sin(u*Math.PI))});
 place(surprise,192,-175);alpha(surprise,jump);};
}
function ribbon(s){
 const rope=group(s.mid),flag=group(rope);
 const lines=[-1,1].map(d=>{
   const g=group(s.front);
   stroke(g,'M0 0h22M5 11h29M4 22h13','#c67b49',4);
   return g;
 });
 stroke(rope,'M-135 0H135','#aa6738',14);
 stroke(rope,'M-135 -1H135','#efb45d',10);
 for(let x=-130;x<134;x+=12)stroke(rope,'M'+x+' -5l-6 9','#bb7341',3);
 shape(flag,'M-8 0H8L12 41L0 34L-12 41Z','#d94d48');box(flag,-10,-9,20,16,3,'#ec6357');
 const center=group(s.back);
 stroke(center,'M0 19v28','#bc8862',4);shape(center,'M-8 30L0 18L8 30Z','#bc8862');
 return t=>{
   const tug=beat(t,.045,.12,.17,.27)-beat(t,.2,.28,.33,.41)
       +beat(t,.36,.43,.46,.54)-beat(t,.48,.555,.59,.665);
   const strain=beat(t,.58,.655,.77,.83),win=beat(t,.775,.835,.90,.99);
   const pull=39*tug+6*strain*wave(t*17)-63*win;
   const height=-23+3*wave(t*6)-6*strain+8*win,angle=tug*6+9*win;
   const a=angle*Math.PI/180;
   place(rope,pull,height,angle);
   place(flag,0,0,-angle-17*tug+23*win);
   for(let i=0;i<2;i++){
     const d=i?1:-1,effort=Math.max(0,d*tug)+strain,drag=Math.max(0,-d*tug);
     const dx=d*(18*effort-19*drag)-win*(i?47:24);
     const y=6*effort-10*drag+(i?17:-20)*win;
     s.lean(i,dx,y,win>.5?(i?'squeeze':'happy'):effort>.5?'squeeze':'open',win>.5&&!i?'mouth_02':effort>.3?'mouth_03':'mouth_05');
     s.turn(i,d*(11*effort-7*drag)-win*13,-4*d,2);
     s.face(i,-d*(.62-.3*effort),2);
     for(const h of [-1,1]){
       const grip=d*89+h*24;
       s.reach(i,h<0?'L':'R',pull+grip*Math.cos(a),height+grip*Math.sin(a)-5*h*d);
     }
     const mark=lines[i];
     place(mark,d*221+dx,-80+y,i?180:0);alpha(mark,Math.min(1,effort+.4*drag));
   }
 };
}

// Opposing waves grow between held palms, meet, seesaw and burst.
function clash(s){
 const colors=['#448fcb','#e86675'],light=['#8deaff','#ffc17f'];
 const sides=colors.map((color,i)=>{
   const beam=group(s.mid);
   const lines=[32,23,10].map((w,j)=>stroke(beam,'M0 0H1',[color,light[i],'#fff9df'][j],w));
   const pulse=group(s.mid);
   dot(pulse,0,0,28,color);dot(pulse,0,0,23,light[i]);dot(pulse,0,0,15,'#fff9df');
   const rays=[0,1,2,3,4,5].map(j=>spark(s.front,j%2?color:light[i]));
   return {lines,pulse,rays};
 });
 const hit=group(s.front),burst=group(s.front);
 shape(hit,'M-9 -18L0 -48L9 -19L27 -29L17 -6L35 2L13 11L19 34L2 18L-10 44L-14 16L-32 21L-18 1L-29 -19Z','#ffbd51');
 shape(hit,'M-10 -6L1 -28L7 -7L22 1L6 6L-3 23L-7 6L-20 3Z','#fff9d5');
 for(let i=0;i<8;i++){
   const ray=group(burst);place(ray,0,0,i*45);
   stroke(ray,'M0 -40V-65',i%2?peach:honey,6);
 }
 return t=>{
   const charge=beat(t,.015,.21,.65,.72),fire=beat(t,.205,.285,.656,.72);
   const impact=beat(t,.278,.318,.66,.731),kick=beat(t,.66,.728,.752,.897);
   const recover=beat(t,.81,.9,.94,.99),blast=ramp(t,.65,.805);
   const sway=24*(beat(t,.315,.38,.417,.49)-beat(t,.458,.535,.562,.63));
   const mx=sway+4*wave(17*t)*impact,my=-37+4*wave(9*t)*impact;
   sides.forEach(({lines,pulse,rays},i)=>{
     const d=i?1:-1,stress=Math.max(0,d*sway/24);
     const x=d*(14*charge-7*fire+7*stress+18*kick);
     const y=6*charge-12*fire+9*stress-21*kick+6*recover;
     s.lean(i,x,y,kick>.3||stress>.6?'squeeze':recover>.5?'happy':'open',fire>.38?'mouth_05':recover>.4?'mouth_02':'mouth_08');
     s.face(i,-d*(.53+.4*fire),1);
     s.turn(i,d*(8*charge-16*fire+8*stress+11*kick),-5*d,1);
     const px=d*(72-17*fire+17*kick),py=-25-12*fire+3*wave(7*t)*charge;
     for(const h of [-1,1])s.reach(i,h<0?'L':'R',px+d*(17+h*d*4),py+h*d*22,charge);
     const endX=mix(px,mx,fire),endY=mix(py,my,fire);
     lines.forEach((line,j)=>{
       line.setAttribute('d','M'+px+' '+py+'Q'+((px+endX)/2)+' '+(py+5*wave(18*t+j*.07))+' '+endX+' '+endY);
       alpha(line,fire);
     });
     popAt(pulse,px,py,charge*(.93+.085*wave(10*t)));
     rays.forEach((el,j)=>{
       const a=j*tau/6+7*t,v=(4*t+j/6)%1,r=36+30*v;
       popAt(el,px+r*Math.cos(a),py+r*Math.sin(a),charge*Math.sin(Math.PI*v)*.68,a*57);
     });
     for(const h of [-1,1])s.reach(i,h<0?'L':'R',s.centers[i]+x+h*65,-58+y,kick);
   });
   popAt(hit,mx,my,impact*(1+.15*wave(15*t))+kick*.75,12*wave(10*t));
   popAt(burst,0,-43,1.55*blast,19*blast);alpha(burst,Math.sin(Math.PI*blast));
 };
}
function mirror(s){
 const sideSpark=spark(s.front);
 return t=>{for(let i=0;i<2;i++){const u=(t+1-i*.13)%1,a=beat(u,.02,.13,.24,.37),b=beat(u,.36,.49,.62,.76),d=i?-1:1;
  s.lean(i,d*(11*a-7*b),-8*b,a>.8?'peek':b>.8?'happy':'open');
  s.reach(i,i?'L':'R',s.centers[i]+d*78,-82,a);s.reach(i,i?'R':'L',s.centers[i]-d*75,-45,b);}
 place(sideSpark,0,-104);alpha(sideSpark,beat(t,.72,.78,.84,.93));};
}
function umbrella(s){
 const shade=group(s.front);stroke(shade,'M0 0V-165','#b19383',5);shape(shade,'M-131 -162Q-94 -224 0 -227Q89 -225 131 -162Q105 -175 86 -161Q61 -173 43 -161Q16 -173 0 -160Q-25 -174 -43 -161Q-67 -174 -86 -161Q-109 -174 -131 -162Z',mint);shape(shade,'M-43 -161Q-44 -201 0 -227Q-14 -202 0 -160Q-22 -174 -43 -161Z','#cbe4cc');
 const rain=Array.from({length:12},()=>stroke(s.back,'M0 0l-3 9',blue,2));
 return t=>{const share=beat(t,.11,.42,.72,.97),x=-77+76*share;
 place(shade,x,2,5-8*share);s.lean(0,27*share,5*share,'open');s.lean(1,-37*share,5*share,share>.8?'happy':'open');s.reach(0,'R',x,-2);
 s.reach(1,'L',26,-1,share);rain.forEach((n,i)=>{const u=(t*3+i*.17)%1;place(n,-265+i*47-13*u,-239+215*u);alpha(n,Math.sin(Math.PI*u)*.8)});};
}
function relay(s){
 const letter=envelope(s.mid);
 return t=>{const a=ramp(t,.04,.25),b=ramp(t,.3,.45),c=ramp(t,.48,.65),d=ramp(t,.7,.91);
 const x=-190+68*a+104*b+143*c+76*d, y=-9-15*Math.sin(Math.PI*a)-19*Math.sin(Math.PI*c)-42*d;
 place(letter,x,y,-8+12*b-10*d);alpha(letter,ramp(t,0,.05)*(1-ramp(t,.93,1)));
 s.lean(0,16*a*(1-b),0);s.lean(1,-13*a*(1-b)+13*c*(1-d),0);s.lean(2,-13*c*(1-d),-3*d,d>.8?'happy':'open');
 s.reach(0,'R',x-17,y+10,1-b);s.reach(1,'L',x+16,y+9,a*(1-c));s.reach(1,'R',x-16,y+9,b*(1-d));s.reach(2,'L',x+16,y+10,c);};
}
function bakery(s){
 const base=group(s.mid),icing=group(s.mid),cherry=group(s.mid);
 box(base,-50,-15,100,29,10,'#deb582');add(base,'ellipse',{cx:0,cy:-13,rx:50,ry:10,fill:'#ffdaa3'});
 shape(icing,'M-51 -11Q-47 -24 0 -24Q47 -24 51 -10Q51 0 44 -2Q36 -8 33 0Q26 10 19 0Q13 -6 6 -1Q0 7 -6 0Q-12 -7 -22 -2Q-34 4 -39 -3Q-46 -9 -50 -5Z','#f6b4bc');
 dot(cherry,0,-5,10,'#d88191');stroke(cherry,'M0 -13q-3 -10 8 -16',mint,3);
 return t=>{const a=ramp(t,.03,.25),b=ramp(t,.29,.53),c=ramp(t,.56,.78),end=ramp(t,.9,1);
 const x=mix(-180,-5,a),ix=-4,iy=mix(-62,-2,b),cx=mix(185,3,c),cy=mix(-14,-28,c)-34*Math.sin(Math.PI*c);
 place(base,x,7);place(icing,ix,iy);place(cherry,cx,cy);[base,icing,cherry].forEach(n=>alpha(n,ramp(t,0,.04)*(1-end)));
 for(let i=0;i<3;i++)s.lean(i,[25,0,-26][i]*[a,b,c][i],-4*c,c>.92?'happy':'open');
 s.reach(0,'R',Math.min(x-40,-118),8,1-b);s.reach(1,'L',x+38,10,a*(1-b));s.reach(1,'R',ix+32,iy-4,1-c);s.reach(2,'L',Math.max(99,cx+12),cy,c<.93?1:1-end);s.reach(1,'R',cx+11,cy+3,c);};
}
function bells(s){
 const colors=[peach,mint,blue],bells=colors.map(c=>bell(s.mid,c)),notes=colors.map(c=>note(s.front,c));
 return t=>{for(let i=0;i<3;i++){const u=(3*t+3-i)%3,hit=beat(u,.05,.20,.25,.52);const x=s.centers[i]+30;
 s.lean(i,3*hit,5*hit,hit>.7?'happy':'open');s.reach(i,'R',x,-6-25*(1-hit),.9);place(bells[i],x,10,8*hit);
 const v=ramp(u,.17,.84);place(notes[i],x+30*v,-30-87*v,-10*v);alpha(notes[i],Math.sin(Math.PI*v));}};
}
function blocks(s){
 const colors=[blue,peach,mint],pieces=colors.map((c,i)=>block(s.mid,74-15*i,c));
 return t=>{for(let i=0;i<3;i++){const u=ramp(t,i*.24+.02,i*.24+.22);s.lean(i,[13,-13,-13][i]*Math.sin(u*Math.PI),-4*u,u===1?'happy':'open');}
 for(let i=0;i<3;i++){const start=i*.24,u=ramp(t,start+.02,start+.22),from=s.centers[i]+[61,37,-59][i],x=mix(from,0,u);
 const y=mix(10,14-26*i,u)-54*Math.sin(Math.PI*u),fade=ramp(t,.90,1);
 place(pieces[i],x,y);alpha(pieces[i],(1-fade)*ramp(t,0,.045));
 const side=i===2?'L':'R',limit=s.centers[i]+Math.sign(x-s.centers[i])*Math.min(116,Math.abs(x-s.centers[i]));
 s.reach(i,side,limit,y+9,1-ramp(t,start+.20,start+.31));
 if(i!==1){const toward=i===0?'L':'R';s.reach(1,toward,x+(i===0?19:-15),y+7,beat(t,start+.09,start+.18,start+.22,start+.27));}
 }};
}
function volley(s){
 const b=ball(s.mid),route=[0,1,2,1,0];
 return t=>{const k=Math.min(3,Math.floor(4*t)),u=t*4-k,a=route[k],z=route[k+1],dir=Math.sign(z-a),h=ramp(u,.25,.90);
 const previous=route[(k+3)%4],receiveSide=Math.sign(previous-a);
 const handoff=ramp(u,.01,.23),from=s.centers[a]+50*mix(receiveSide,dir,handoff);
 const x=mix(from,s.centers[z]-50*dir,h),y=-15-143*4*h*(1-h);
 place(b,x,y,40*t);for(let i=0;i<3;i++){const hit=i===a?1-h:i===z?h:0;s.lean(i,(i===a?dir:-dir)*8*hit,5*hit,hit>.93?'happy':'open');
 if(i===a||i===z){const side=i===a?dir:-dir;
 s.reach(i,side>0?'R':'L',x,y+18,hit*hit*(i===a&&receiveSide!==dir?handoff:1));
 if(i===a&&receiveSide!==dir)s.reach(i,receiveSide>0?'R':'L',x,y+18,1-handoff);}}
 };
}
function portrait(s){
 const camera=group(s.mid);box(camera,-32,-21,64,42,7,peach);dot(camera,2,-2,13,cream);dot(camera,2,-2,9,'#758a9e');dot(camera,-1,-5,3,'#d9eee8');
 const wink=spark(s.front,cream),strip=group(s.mid);box(strip,-23,0,46,42,2,cream);box(strip,-19,4,38,27,2,mint);[-10,0,10].forEach((x,i)=>dot(strip,x,16,5,['#806067','#696781','#b0826e'][i]));
 return t=>{const ready=beat(t,.12,.38,.61,.83),click=beat(t,.49,.51,.54,.60),show=beat(t,.60,.77,.88,.99);
 s.lean(0,42*ready,-8*ready,ready>.75?'happy':'open');s.lean(1,0,5*ready,click>.4?'soft':'open');s.lean(2,-42*ready,-12*ready,ready>.75?'peek':'open');
 s.reach(0,'R',-157,-67,ready);s.reach(2,'L',154,-72,ready);
 const y=-13-56*ready;place(camera,0,y);place(strip,0,y+14+12*show);alpha(strip,show);
 s.reach(1,'L',-34,y+5);s.reach(1,'R',34,y+5);place(wink,22,y-28);alpha(wink,click);};
}
function lanterns(s){
 const lamps=s.centers.map((_,i)=>{const g=group(s.mid);box(g,-19,-22,38,40,10,[rose,honey,blue][i]);box(g,-14,-24,28,5,2,cream);stroke(g,'M0 -24v-11',berry,2);stroke(g,'M0 18v9',honey,3);return g});
 const lights=s.centers.map(()=>spark(s.front,cream));
 return t=>{for(let i=0;i<3;i++){const u=beat(t,.04+i*.17,.18+i*.17,.77,.98),x=s.centers[i]+(i===2?-48:48),y=-5-75*u;
 s.lean(i,0,-6*u,u>.85?'happy':'open');s.reach(i,i===2?'L':'R',x,y-32);place(lamps[i],x,y,4*wave(t+i/5)*u);place(lights[i],x,y-1);alpha(lights[i],u);}};
}
function curtain(s){
 const blooms=[flower(s.mid),flower(s.mid),flower(s.mid)];
 return t=>{for(let i=0;i<3;i++){const bow=beat(t,.08+i*.12,.18+i*.12,.26+i*.12,.40+i*.12),all=beat(t,.68,.77,.84,.99);
 const bend=bow+all; s.lean(i,4*bow,27*bend,bend>.5?'soft':'happy');
 const x=s.centers[i]+40,y=-15+18*bow-45*all;place(blooms[i],x,y,15-24*all);s.reach(i,'R',x,y+9);
 s.reach(i,'L',s.centers[i]-57,-44,all);}};
}
// The actors look and lean toward the speaker. The reply starts on the
// other's recoil, leaving a silent beat before the final reaction.
function quarrel(s){
 const trio=s.centers.length===3,last=trio?2:1;
 const marks=[-1,1].map(d=>{
   if(s.hiddenFaces[d<0?0:last])return null;
   const lines=group(s.front);
   stroke(lines,'M-8 8L-25 -6M0 3V-21M8 8L25 -6',d<0?'#c45268':'#6175b2',5);
   const steam=group(s.front);
   stroke(steam,'M-15 -5Q-5 -5 -5 -15M5 -15Q5 -5 15 -5M15 5Q5 5 5 15M-5 15Q-5 5 -15 5','#ce5362',5);
   return {lines,steam};
 });
 const end=group(s.front);
 if(trio && !s.hiddenFaces[1]){
   // Little flustered drops above the temples, clear of the face.
   for(const d of [-1,1]){
     const drops=group(end);drops.setAttribute('transform','scale('+d+' 1) translate(102 0)');
     shape(drops,'M0 0Q6 -31 18 -24Q29 -13 0 0',blue);
     shape(drops,'M5 7Q31 -4 30 7Q28 16 5 7',blue);
   }
 }else if(!trio){
   shape(end,'M0 16C-7 8 -27 -4 -14 -15Q-6 -21 0 -12Q7 -21 15 -14C27 -3 8 9 0 16',rose);
 }
 return t=>{
   const pulse=start=>beat(t,start,start+.032,start+.055,start+.109);
   const a=pulse(.015)+pulse(.155)+pulse(.43),b=pulse(.09)+pulse(.28)+pulse(.46);
   const both=beat(t,.39,.48,.51,.575),stop=beat(t,.525,.585,.66,.77);
   const settle=beat(t,.69,.76,.886,.99);
   for(let j=0;j<2;j++){
     const i=j?last:0,d=j?-1:1,shout=j?b:a,flinch=j?a:b;
     const lunge=shout+.36*both-.52*flinch-.85*stop;
     const shake=both*wave(t*19);
     const x=d*((trio?31:40)*lunge+15*settle+4*shake),y=-21*shout+11*flinch-26*stop+8*settle+6*shake;
     const eyes=stop>.58?'squeeze':settle>.55?'happy':flinch>.8?'soft':'open';
     s.lean(i,x,y,eyes,shout>.32||stop>.5?'mouth_05':settle>.45?'mouth_04':'mouth_08');
     s.turn(i,d*(13*lunge-5*settle),d*6,stop>0?-4:0);
     s.face(i,d*(.66+.32*shout-.56*stop),-4*stop);
     s.reach(i,j?'L':'R',s.centers[i]+d*(86+28*shout+6*shake),-36-32*shout+11*shake,Math.max(shout,both,stop*.6));
     s.reach(i,j?'R':'L',s.centers[i]-d*78,-65,stop);
     if(!marks[j])continue;
     const {lines,steam}=marks[j];
     popAt(lines,s.centers[i]+d*89+x,-108+y,.6+.78*shout,d*68);alpha(lines,shout);
     place(steam,s.centers[i]-d*84+x,-153+y,d*(15+9*shout));alpha(steam,beat(t,.08+.1*j,.13+.1*j,.505,.56));
   }
   if(trio){
     const panic=beat(t,.12,.20,.44,.53),look=(b-a)*panic;
     s.lean(1,11*look,12*panic-32*stop+4*settle,settle>.45?'happy':stop>.58?'squeeze':'open',panic+stop>.35?'mouth_05':'mouth_04');
     s.turn(1,9*look-3*settle,8*look,0);
     for(const d of [-1,1])s.reach(1,d<0?'L':'R',d*(51+56*stop),-55-20*stop,Math.max(panic,stop));
   }
   const u=trio?beat(t,.51,.58,.69,.76):beat(t,.66,.75,.86,.97);
   if(trio)end.setAttribute('transform','translate(0 '+(-160-16*u)+') scale(1 '+u+')');
   else end.setAttribute('transform','translate(0 '+(-68-22*u)+') scale('+u+')');
 };
}
function lastCookie(s){
 const halves=[-1,1].map(d=>{
   const h=group(s.mid);
   shape(h,'M0 -34A34 34 0 0 1 0 34L-5 18L5 5L-5 -10Z','#df9b59');
   for(const [x,y] of [[12,-17],[22,-2],[10,16]])dot(h,x,y,4,'#834831');
   return h;
 });
 const crumbs=[0,1,2,3,4].map(()=>dot(s.front,0,0,3,'#d98c4f'));
 return t=>{
   const reach=beat(t,.02,.12,.77,.94),pull=beat(t,.1,.17,.39,.45)*wave(t*5);
   const snap=beat(t,.4,.47,.51,.615),eat=beat(t,.58,.68,.76,.9),split=ramp(t,.39,.485);
   halves.forEach((h,i)=>{
     const d=i?1:-1,x=21*pull+d*(99*split+11*snap+20*eat),y=-12-23*reach-21*snap-16*eat;
     const scale=1-.32*eat;
     h.setAttribute('transform','translate('+x+' '+y+') rotate('+d*(29*snap-9*eat)+') scale('+d*scale+' '+scale+')');
     alpha(h,1-ramp(t,.72,.8));
     s.lean(i,13*pull-d*(18*reach-24*snap),-12*snap+6*eat,eat>.4?'happy':snap>.45?'squeeze':'open',snap+eat>.45?'mouth_05':'mouth_08');
     s.reach(i,i?'L':'R',x+d*27,y+15,reach);
   });
   const u=ramp(t,.4,.68);
   crumbs.forEach((n,i)=>{place(n,(i-2)*36*u,-33-260*u*(1-u)+87*u*u+i*3);alpha(n,Math.sin(Math.PI*u))});
 };
}
function sneeze(s){
 const trails=s.centers.map((_,i)=>{
   if(s.hiddenFaces[i])return null;
   const g=group(s.front);stroke(g,'M0 0L17 -13M5 8L31 5M3 16L23 29',blue,5);return g;
 });
 return t=>{
   for(let i=0;i<3;i++){
     const u=t-.205*i,inhale=beat(u,.015,.116,.131,.166),burst=beat(u,.13,.17,.186,.245),bounce=beat(u,.195,.244,.255,.325);
     const startled=beat(u,-.06,-.025,0,.06)*(i?1:0),laugh=beat(t,.735+i*.035,.795+i*.035,.9,.997);
     const x=-14*inhale+27*burst-8*bounce+9*startled,y=-18*inhale+19*burst-11*bounce-9*startled-8*wave(t*6+i*.15)*laugh;
     s.lean(i,x,y,burst>.28?'squeeze':laugh>.4?'happy':inhale>.72?'soft':'open',inhale+burst+startled>.28?'mouth_05':'mouth_04');
     s.turn(i,-7*inhale+12*burst-5*bounce,-5*startled,0);
     s.reach(i,'R',s.centers[i]+37+x,-45+y,Math.max(inhale,burst,laugh));
     s.reach(i,'L',s.centers[i]-24+x,-46+y,Math.max(inhale,burst,laugh));
     if(trails[i]){place(trails[i],s.centers[i]+72+x,-62+y);alpha(trails[i],burst);}
   }
 };
}

// Three hands, one trick. Fan the backs below the face, flick a single
// card up, then drop it on the felt. The middle player saves the ace.
function poker(s){
 const felt=group(s.back);
 box(felt,-386,-3,772,83,25,'#47786e');
 box(felt,-378,3,756,70,20,'#629889');
 function card(parent,rank,suit,color){
   const el=group(parent);
   box(el,-25,-34,50,68,6,'#fff5e5').setAttribute('stroke','#b99077');
   if(rank){
     const text=add(el,'text',{x:-19,y:-9,fill:color,'font-size':24,'font-weight':800,'font-family':'Georgia,serif'});
     text.textContent=rank;
     const pip=group(el);place(pip,5,10);
     shape(pip,suit,color);
   }else{
     box(el,-21,-30,42,60,4,color);
     stroke(el,'M0 -17L13 0 0 17 -13 0Z',cream,2);
     dot(el,0,0,4,honey);
   }
   return el;
 }
 const deck=s.centers.map((_,i)=>[-1,0,1].map(()=>card(s.mid,null,null,['#b76274','#54688e','#8a678d'][i])));
 const suits=['M0 -14L11 0 0 14 -11 0Z','M0 12C-24 -5 -9 -19 0 -8C9 -19 24 -5 0 12Z',
   'M0 -15C-24 3 -11 13 -2 6L-6 13H6L2 6C11 13 24 3 0 -15Z'];
 const shots=['7','A','K'].map((r,i)=>card(s.front,r,suits[i],i===2?'#302e44':'#b53e50'));
 const gleams=[0,1,2].map(()=>spark(s.front,'#ffd65c'));
 const starts=[.03,.49,.26];
 const confetti=scatter(s.front,18);
 const streaks=group(s.front);
 for(const d of [-1,1])for(let j=0;j<3;j++){
   const x=d*(56+j*11);
   stroke(streaks,'M'+x+' -98l'+(d*(24+j*7))+' '+(-53+j*26),j===1?'#dc7c62':'#f5b854',5);
 }
 s.front.append(shots[1]);
 return t=>{
   const win=beat(t,.685,.737,.87,.97),bounce=beat(t,.76,.80,.82,.89);
   const slam=beat(t,.651,.683,.701,.738);
   confetti(ramp(t,.67,.98),0,-32,274);
   alpha(streaks,beat(t,.585,.62,.665,.695));
   for(const [i,center] of s.centers.entries()){
     const u=t-starts[i],side=i===2?-1:1;
     const prep=beat(u,0,.05,.055,.09),throwing=beat(u,.05,.105,.13,.20);
     const flight=ramp(u,.085,.18),drop=beat(u,.165,.183,.19,.22);
     const happy=i===1,react=win*(happy?-1:1);
     const x=side*(32*throwing-13*prep)-23*react*side+7*slam*wave(t*23);
     const y=13*prep-21*throwing+react*24+10*bounce+slam*(happy?19:-28);
     s.face(i,happy ? .5*wave(t*2):side*(.6+.27*throwing),3);
     s.lean(i,x,y,win>.45?(happy?'happy':'squeeze'):'open',win>.45?(happy?'mouth_02':'mouth_03'):throwing>.45?'mouth_05':'mouth_04');
     s.turn(i,side*(6*throwing-5*prep+8*react),i===1?5*wave(2*t):side*6,3);
     const deckX=center+x-side*35,deckY=-12+y;
     deck[i].forEach((card,j)=>{
       const offset=(j-1)*side;
       const scatterCard=happy?0:beat(t,.675,.758,.79,.93);
       place(card,deckX+offset*(18+36*scatterCard),deckY+3*Math.abs(offset)-scatterCard*(96+27*j),offset*19+side*scatterCard*(54+j*47));
       if(j===2)alpha(card,1-beat(u,.035,.073,.94-starts[i],.99-starts[i]));
     });
     s.reach(i,side===1?'L':'R',deckX-side*8,deckY+18);
     s.reach(i,side===1?'R':'L',center+x+side*(24+54*throwing+56*(happy?win:0)),y+6-25*prep-36*throwing-37*(happy?win:0));
     const arc=4*flight*(1-flight),from=center+side*68;
     const tx=mix(from,(i-1)*65,flight),ty=mix(-40,32,flight)-48*arc-5*drop;
     const closeUp=happy?beat(u,.081,.123,.146,.182):.3*arc;
     popAt(shots[i],tx,ty-38*closeUp,1+1.45*closeUp,side*(18-26*flight+18*arc-32*closeUp));
     alpha(shots[i],ramp(u,.075,.10)*(1-ramp(t,.94,.99)));
     place(gleams[i],(i-1)*58,-177-17*win-23*(i%2),24*bounce);
     alpha(gleams[i],win);
   }
 };
}

// Props share the same stage units and hand positions as the sticker acts.
function popAt(el,x,y,scale,angle=0){
  el.setAttribute('transform','translate('+x+' '+y+') rotate('+angle+') scale('+scale+')');
}
function scatter(parent,count){
  const bits=Array.from({length:count},(_,i)=>{
    const color=[rose,honey,mint,blue,'#fe8358'][i%5];
    return i%3===0?spark(parent,color):box(parent,-3,-7,6,14,2,color);
  });
  return (u,x,y,spread)=>{
    bits.forEach((bit,i)=>{
      const dx=((i*7)%count)/(count-1)*2-1;
      const a=4*u*(1-u);
      const fly=Math.sign(dx)*(.29+.71*Math.abs(dx))*Math.sqrt(u);
      popAt(bit,x+spread*fly,y-(102+26*(i%4))*a+100*u*u,Math.min(1,12*u,5*(1-u)),u*540+i*43);
    });
  };
}

// A wind-up, two quick exchanges, then the delayed bump and rub from
// reaction-bump. The paws and the flinch are offset by a few frames.
function tussle(s){
  const cloud=group(s.mid),stars=Array.from({length:5},()=>spark(s.front,'#f8b440'));
  for(let j=0;j<8;j++){
    const a=j*tau/8;
    dot(cloud,49*Math.cos(a),31*Math.sin(a),28+j%3*5,j<5?'#ffd2ac':'#fff2d7');
  }
  add(cloud,'ellipse',{cx:0,cy:-3,rx:71,ry:44,fill:'#fff2d7'});
  stroke(cloud,'M-39 -3Q-24 -28 2 -12T38 -16M-13 14Q15 25 32 9','#f5c496',5);
  const bumps=s.skins.map((skin,i)=>{
    if(s.hiddenFaces[i])return null;
    // The cutout and highlight are the original reaction-bump drawings.
    const g=group(s.mid),art=group(g);
    art.setAttribute('transform','scale(.265) translate(-112 -247)');
    shape(art,'M9 177C-9 140 5 102 40 86C69 72 107 82 130 97C145 60 187 56 206 92C225 126 219 166 181 168C193 227 150 269 97 260C53 253 16 214 9 177Z',skin);
    shape(art,'M54 141C34 150 50 187 70 205Q44 162 54 141Z','#fff');
    stroke(g,'M-14 -52L-20 -60M-2 -56V-65M11 -54L17 -61',berry,4);
    return g;
  });
  return t=>{
    const prep=beat(t,.02,.095,.12,.19),rush=beat(t,.11,.185,.465,.525);
    const scuffle=beat(t,.15,.21,.46,.54),bounce=beat(t,.46,.53,.55,.665);
    const rub=beat(t,.56,.665,.83,.94),grin=beat(t,.82,.87,.93,.995);
    popAt(cloud,8*wave(10*t),-61+8*wave(13*t),scuffle*(1+.13*wave(11*t)),17*wave(8*t));
    stars.forEach((star,i)=>{
      const v=(t*4+i*.41)%1,ang=i*2.4+7*t;
      popAt(star,(55+52*v)*Math.cos(ang),-67+(50+37*v)*Math.sin(ang),1.5*scuffle*Math.sin(Math.PI*v),v*100);
    });
    for(let i=0;i<2;i++){
      const d=i?-1:1,flail=wave(t*9+.5*i)*scuffle;
      const x=d*(51*rush-14*prep-23*bounce+9*flail+12*grin),y=9*prep-23*bounce+9*flail+7*rub;
      s.lean(i,x,y,grin>.28?'happy':rush+bounce+rub>.3?'squeeze':'open',grin>.28?'mouth_02':rush+bounce>.4?'mouth_05':'mouth_03');
      s.turn(i,d*(12*rush-11*bounce+6*flail+3*rub*wave(6*t)),d*6,0);
      s.face(i,d*(.76+.24*rush-.6*rub),-3*rub);
      const cx=s.centers[i]+x;
      s.reach(i,i?'L':'R',-d*(33+35*flail),-42+42*flail,rush);
      s.reach(i,i?'R':'L',cx-d*95,-72-33*bounce,Math.max(rush,bounce));
      const swell=beat(t,.525,.595,.82,.92)+.26*beat(t,.56,.6,.605,.646);
      const bx=cx-d*55,by=-166+y;
      if(bumps[i])popAt(bumps[i],bx,by,swell,-d*21);
      s.reach(i,i?'R':'L',bx-d*(24+10*wave(6*t)),by-4+4*wave(9*t),rub);
    }
  };
}
function coOp(s){
  const consoles=[deviceArt(s.mid,true),deviceArt(s.mid,true)];
  const hearts=[-1,1].map((d,i)=>[0,1,2].map(j=>{
    const h=group(s.front);
    shape(h,'M-12 -7H-8V-11H-3V-7H3V-11H8V-7H12V1H8V5H4V9H-4V5H-8V1H-12Z',i?'#dd6391':'#3eacac');
    box(h,-8,-7,4,4,0,cream);return h;
  }));
  const winFx=scatter(s.front,12);
  return t=>{
    const clash=beat(t,.48,.535,.55,.64),win=beat(t,.615,.683,.81,.96),glance=beat(t,.71,.79,.895,.985);
    winFx(ramp(t,.636,.91),127,-39,152);
    for(let i=0;i<2;i++){
      const d=i?-1:1,m=deviceBeat(true,(t+i*.058)%1),w=i?win:-win;
      const x=m.lean*1.45+12*d*clash+d*14*glance,y=m.nod-21*w+12*clash;
      s.lean(i,x,y,win>.36?(i?'happy':'squeeze'):'open',win>.36?(i?'mouth_02':'mouth_03'):clash>.43?'mouth_05':'mouth_08');
      s.turn(i,m.head+8*d*clash+6*w,0,3);
      s.face(i,d*(.09+.84*glance),4-5*glance);
      const cx=s.centers[i],cy=-6-37*Math.max(0,w)+14*Math.max(0,-w),k=.79;
      popAt(consoles[i],cx+k*m.x,cy+k*m.y,k,m.angle);
      for(const [side,[px,py]] of [['L',m.left],['R',m.right]])s.reach(i,side,cx+px*k,cy+py*k);
      hearts[i].forEach((h,j)=>{
        const lost=i?0:beat(t,.18+j*.2,.22+j*.2,.90,.98);
        popAt(h,cx+(j-1)*32,-222-5*wave(3*t+j*.1)*win,.95+.16*clash);
        alpha(h,1-.82*lost);
      });
    }
  };
}
function florist(s){
  const stems=group(s.mid),vase=group(s.mid);
  const flowers=[rose,'#ffe2a0','#fcf4dc','#f58a80','#c5abdc'].map((color,i)=>{
    const g=group(stems);
    stroke(g,'M0 4Q-3 -25 0 -55','#639b81',4);
    shape(g,'M0 -12Q-25 -15 -22 -32Q-2 -31 0 -12M0 -20Q15 -38 23 -29Q16 -17 0 -20',mint);
    for(let j=0;j<6;j++)dot(g,11*Math.cos(tau*j/6),-55+11*Math.sin(tau*j/6),9,color);
    dot(g,0,-55,8,i===1?'#e88e68':'#e9ac54');
    return g;
  });
  shape(vase,'M-19 -15H19C13 5 41 6 32 29Q27 45 0 44Q-31 44 -33 25C-39 5 -13 5 -19 -15','#70b1b2');
  shape(vase,'M-31 10Q0 24 31 10Q37 16 33 25Q0 39 -33 25Q-36 17 -31 10','#d3efe0');
  box(vase,-22,-19,44,9,4,'#add8c8');stroke(vase,'M-21 11Q-27 19 -21 26','#e5f5e7',4);
  const twinkles=[spark(s.front),spark(s.front),spark(s.front)];
  return t=>{
    const bloom=beat(t,.60,.715,.87,.98),smell=beat(t,.69,.79,.86,.99);
    for(let i=0;i<2;i++){
      const d=i?-1:1,u=t-.22*i,bring=ramp(u,.05,.255),lift=beat(u,.02,.14,.16,.26),hold=beat(u,0,.055,.265,.345);
      const x=-d*(87-78*bring),y=-4-10*bring-42*lift;
      const angle=d*(12-46*bring);
      popAt(flowers[i],x,y,beat(u,0,.045,.91-.22*i,.99-.22*i),angle);
      s.lean(i,d*(23*hold+12*smell),-8*lift+8*smell,smell>.48?'happy':'open',bloom>.3?'mouth_02':'mouth_04');
      s.face(i,d*.84,4);
      s.reach(i,i?'L':'R',x-d*12,y-5,hold);
    }
    [-1,1,0].forEach((d,i)=>{
      const k=beat(t,.46+i*.05,.57+i*.05,.88,.97)+.13*beat(t,.56+i*.05,.59+i*.05,.60+i*.05,.65+i*.05);
      popAt(flowers[i+2],d*5,-12,k*(d?1.06:1.39),d*17+3*wave(3*t));
      popAt(twinkles[i],d*64,-127+30*Math.abs(d),bloom*(1+.35*wave(4*t+i/3)));
    });
  };
}
function opening(s){
  const ribbons=[-1,1].map(()=>stroke(s.mid,'','#e56571',16));
  const shears=group(s.front);
  const halves=[-1,1].map(d=>{
    const g=group(shears);
    shape(g,'M-5 3L-5 -66Q7 -60 5 3Z',d>0?'#7791af':'#a6c6dc');
    stroke(g,'M0 0L0 18',berry,7);
    add(g,'ellipse',{cx:0,cy:28,rx:10,ry:14,fill:'none',stroke:d>0?rose:peach,'stroke-width':8});
    return g;
  });
  dot(shears,0,0,5,honey);
  const party=scatter(s.front,23);
  return t=>{
    const raise=beat(t,.025,.22,.59,.8),snip=ramp(t,.392,.435),shock=beat(t,.43,.5,.53,.71),laugh=beat(t,.57,.67,.84,.97);
    const drop=ramp(t,.435,.655);
    popAt(shears,0,-4+7*snip,beat(t,.14,.28,.45,.57));
    party(ramp(t,.428,.916),0,-42,245);
    for(let i=0;i<2;i++){
      const d=i?-1:1,x=-d*(73+27*shock),y=-4-31*raise+8*shock;
      place(halves[i],0,0,d*(28-28*snip));
      ribbons[i].setAttribute('d','M'+x+' '+y+'Q'+(x*.55)+' '+(y+6+41*drop)+' '+(x*.71*drop)+' '+(y+85*drop));
      alpha(ribbons[i],beat(t,0,.06,.68,.78));
      s.lean(i,d*(14*raise-39*shock),-19*shock+7*laugh*wave(6*t),laugh>.4?'happy':shock>.4?'squeeze':'open',shock>.37?'mouth_05':laugh>.4?'mouth_02':'mouth_04');
      s.reach(i,i?'L':'R',x,y,1-ramp(t,.7,.79));
      s.reach(i,i?'R':'L',s.centers[i]-d*77,-64,Math.max(shock,laugh));
    }
  };
}

const list=[
 ['clash','双人对波',2,'circus',clash,3.25],
 ['tussle','打闹 · 一人一个包',2,'peach',tussle,3.25],
 ['coOp','一起打游戏',2,'mint',coOp,3.45],
 ['florist','一起插花',2,'rose',florist,3.9],
 ['opening','咔嚓！开张剪彩',2,'circus',opening,3.05],
 ['poker','三人打扑克',3,'mint',poker,3.9],
 ['bicker','吵两句又和好',2,'rose',quarrel,2.75],['lastCookie','抢最后一块饼干',2,'peach',lastCookie,2.55],
 ['truce','你俩别吵啦',3,'mint',quarrel,3.1],['sneeze','喷嚏也会传染',3,'rain',sneeze,2.85],
 ['highFive','啪，击个掌',2,'peach',highFive],['tea','碰杯喝花茶',2,'mint',tea],['passFlower','这一朵给你',2,'rose',passFlower],['rally','抛球给对方',2,'circus',rally],
 ['secret','凑近说悄悄话',2,'rose',secret],['ribbon','拔河大赛',2,'peach',ribbon,3.4],['mirror','慢半拍学你',2,'circus',mirror],['umbrella','雨伞分你一半',2,'rain',umbrella],
 ['relay','信件传三站',3,'mint',relay],['bakery','一起装饰小蛋糕',3,'peach',bakery],['bells','三声手铃合奏',3,'circus',bells],['blocks','积木叠高高',3,'rose',blocks],
 ['volley','来回颠彩球',3,'rain',volley],['portrait','挤一张合照',3,'rose',portrait],['lanterns','沿街依次亮灯',3,'night',lanterns],['curtain','捧花轮流谢幕',3,'mint',curtain]
];
export const ensembles=list.map(([id,name,count,theme,build,duration])=>({id,name,count,theme,build,kind:'ensemble',scene:count===2?'双人同台':'三人同台',duration:duration ?? (count===2?2.9:3.55)}));
