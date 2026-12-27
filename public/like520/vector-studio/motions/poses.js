// 桌宠动作表：每个动作 = (时间, 素体尺寸 L) → 关节姿态。
// 角度以屏幕左侧肢体为准，右侧自动镜像：
//   armX:[肩, 肘, 上臂缩短, 前臂缩短]  正=向外/向上抬，负=向身体内侧收
//   legX:[髋, 膝, 大腿缩短, 小腿缩短]  正=向外撇，负=向内收
// 抬手时用球球手，raised 指定贴近下巴等仅靠角度不易识别的动作。
import {svg} from '../geometry.js';
import {reach,paw} from './rig.js';

const TAU=Math.PI*2;
export const S=(t,p,ph=0)=>Math.sin(TAU*(t/p+ph));
const pos=v=>Math.max(0,v);
const ease=u=>u<.5?2*u*u:1-2*(1-u)*(1-u);
const frac=(t,p,ph=0)=>(((t/p+ph)%1)+1)%1;
const LIMBS=['armL','armR','legL','legR'];

function norm(p){
  const o={...p};
  for(const k of LIMBS){const v=p[k]||[];o[k]=[v[0]??0,v[1]??0,v[2]??1,v[3]??1];}
  o.root={x:0,y:0,rot:0,sy:1,...p.root};
  return o;
}
function mix(a,b,u){
  if(typeof a==='number' && typeof b==='number')return a+(b-a)*u;
  if(Array.isArray(a) && Array.isArray(b))return a.map((v,i)=>mix(v,b[i],u));
  if(a && b && typeof a==='object' && typeof b==='object' && !Array.isArray(a)){
    const o={};for(const k of new Set([...Object.keys(a),...Object.keys(b)]))o[k]=k in a && k in b?mix(a[k],b[k],u):(k in b?b[k]:a[k]);return o;
  }
  if(typeof a==='number' && b===undefined)return a*(1-u);
  if(typeof b==='number' && a===undefined)return b*u;
  return u<.5?a:b;
}
function keys(t,period,frames){
  const tt=((t%period)+period)%period,F=frames.map(([at,p])=>[at,norm(p)]);
  for(let i=0;i<F.length;i++){
    const [t0,a]=F[i],[t1,b]=F[(i+1)%F.length],end=i+1<F.length?t1:period+F[0][0];
    if(tt>=t0 && tt<end)return mix(a,b,ease((tt-t0)/(end-t0)));
  }
  return F[0][1];
}
// 默认把眨眼错开 t=0，避免胶片第一帧闭眼
const blink=(t,base='open',period=3.7,ph=.35)=>((t/period+ph)%1)*period<.13?'soft':base;

function rotPt([x,y],[cx,cy],deg){
  const r=deg*Math.PI/180,c=Math.cos(r),s=Math.sin(r),dx=x-cx,dy=y-cy;
  return [cx+dx*c-dy*s,cy+dx*s+dy*c];
}

// ---------- 小道具（世界坐标，素体单位）----------
const g=(attrs,...kids)=>{const n=svg('g',attrs);n.append(...kids);return n;};
const P=(d,attrs)=>svg('path',{d,...attrs});
function sweat(x,y,s=1,op=1){return P(`M${x} ${y-14*s}C${x+9*s} ${y-2*s} ${x+9*s} ${y+8*s} ${x} ${y+8*s}C${x-9*s} ${y+8*s} ${x-9*s} ${y-2*s} ${x} ${y-14*s}Z`,{fill:'#9fd3f2',stroke:'#6aa9d4','stroke-width':1.6,opacity:op});}
function heart(x,y,s=1,op=1,previous){
  const node=previous?.hasAttribute('data-heart')?previous:
    P('M0 9C-16 -2 -10 -15 0 -6C10 -15 16 -2 0 9Z',{'data-heart':'',fill:'#ff8fab'});
  node.setAttribute('transform',`translate(${x} ${y}) scale(${s})`);
  node.setAttribute('opacity',op);
  return node;
}
// The question mark and the three sleep glyphs keep their type and size.
// Only their positions and opacity change during a performance.
function text(previous,x,y,str,size,fill,op,extra){
  if(previous?.dataset.motionText===str && previous.getAttribute('font-size')===String(size)){
    if(previous.getAttribute('x')!==String(x))previous.setAttribute('x',x);
    if(previous.getAttribute('y')!==String(y))previous.setAttribute('y',y);
    if(previous.getAttribute('opacity')!==String(op))previous.setAttribute('opacity',op);
    return previous;
  }
  const n=svg('text',{'data-motion-text':str,x,y,'font-size':size,'font-weight':700,
    'font-family':'ui-rounded,"Segoe UI",sans-serif',fill,opacity:op,'text-anchor':'middle',...extra});
  n.textContent=str;
  return n;
}
function blush(H,previous){
  const node=previous?.hasAttribute('data-motion-blush')?previous:
    g({'data-motion-blush':'',opacity:.5},svg('ellipse',{cx:176,cy:170,rx:15,ry:7,fill:'#ff9fae'}),svg('ellipse',{cx:291,cy:170,rx:15,ry:7,fill:'#ff9fae'}));
  node.setAttribute('transform',H.toString());
  return node;
}
function lines(x,y,angle,n=3,len=16,gap=9,op=1){
  const out=g({transform:`translate(${x} ${y}) rotate(${angle})`,stroke:'#8a7a84','stroke-width':3,'stroke-linecap':'round',opacity:op});
  for(let i=0;i<n;i++)out.append(svg('line',{x1:0,y1:(i-(n-1)/2)*gap,x2:len,y2:(i-(n-1)/2)*gap}));
  return out;
}
function cookie(x,y,r,bites=1){
  const n=g({});
  const paint={fill:'#e2a65d',stroke:'#b9783a','stroke-width':2.5};
  n.append(bites?P('M6 -24.27A25 25 0 1 0 23 -9.8Q14 -8 15 -16Q7 -15 6 -24.27Z',
    {...paint,transform:'translate('+x+' '+y+') scale('+r/25+')'}):svg('circle',{cx:x,cy:y,r,...paint}));
  for(const [dx,dy] of [[-.4,-.25],[.15,.3],[-.1,-.55],[.35,.08],[-.42,.4]])n.append(svg('circle',{cx:x+dx*r,cy:y+dy*r,r:r*.12,fill:'#6b3f22'}));
  return n;
}
function laptop(x,y,w,h){
  return g({'data-study-laptop':''},
    svg('rect',{x:x-w/2,y,width:w,height:h,rx:10,fill:'#dce2eb',stroke:'#9aa6b5','stroke-width':2.6}),
    svg('circle',{cx:x,cy:y+h*.44,r:8,fill:'#fff',opacity:.92}),
    svg('rect',{x:x-w/2-10,y:y+h-5,width:w+20,height:10,rx:5,fill:'#b8c2cf'}));
}
// 支点在 UI 上，与头颈的运动分开。两个素体各用自己的下巴和肩宽。
// At rest, face forward with both eyes above the rail and the paws at
// the sides. Keep the same scale and pose in the floating player, between
// Dock acts and in Android's fallback frames.
export function tuckAtRail(frame,L,amount=1){
  frame.y+=(frame.edge-L.head[1]-154)*amount;
  frame.hands[0][0]+=31*amount;
  frame.hands[1][0]-=31*amount;
}

const chinLine = (L, gap) => L.chin[1] + gap;
const ledgeAnchor = gap => (_, L) => [L.hip[0], chinLine(L, gap)];
const smooth = value => value * value * (3 - 2 * value);
const ramp = (value, start, end) => smooth(Math.max(0, Math.min(1, (value - start) / (end - start))));

const beat=(u,a,b,c,d)=>ramp(u,a,b)-ramp(u,c,d);

// grip() is called on the final, blended pose with solved world coordinates.
// Both bodies have short arms. Slide the sticker palms from their own resting
// wrists around the outside of the eyes to the forehead, even while tilted.
function foreheadGrip({crown,chin,armL,armR}){
  const up=this.pawLift;
  const dx=chin[0]-crown[0],dy=chin[1]-crown[1];
  const x=crown[0]+dx*.29,y=crown[1]+dy*.29;
  const spread=up*(.32+.68*(1-up));
  return [armL,armR].map(({wrist,tip},i)=>{
    const side=i?spread:-spread;
    const wx=wrist[0]+(tip[0]-wrist[0])*.4,wy=wrist[1]+(tip[1]-wrist[1])*.4;
    return [wx+(x-wx)*up+side*dy,wy+(y-wy)*up-side*dx];
  });
}

// Blend only articulated channels. The pointer and the compositor own the
// floating figure's position and rotation. Never interpolate callbacks or props.
export function approachPose(frame,from,t,duration,releasing=false){
  if(!from)return;
  // A quick flick may interrupt the lift. Never finish raising the hands
  // after the finger has left, even if the first lifted frame was skipped.
  const held=from.grip===foreheadGrip?from.pawLift:0;
  if(releasing)frame.pawLift*=held;
  if(t>=duration)return;
  const k=ramp(t,0,duration);
  if(!releasing)frame.pawLift=mix(held,1,k);
  for(const key of LIMBS){
    const neutral=key.startsWith('leg')?[0,0,1,1]:[0,0];
    frame[key]=mix(from[key]??neutral,frame[key]??neutral,k);
  }
  for(const key of ['head','headY','lean','fringe']){
    frame[key]=mix(from[key]??0,frame[key]??0,k);
  }
  frame.gaze=mix(from.gaze??[0,0],frame.gaze??[0,0],k);
}

// Keep this out of the performance picker. A tap lasts 900 ms in both entrances.
export const touch={id:'touch',duration:.9,at(t,L,from){
  const u=t/.9,duck=beat(u,0,.12,.14,.27),perk=beat(u,.12,.31,.33,.62);
  const cuddle=beat(u,.19,.42,.62,.97),lift=beat(u,.115,.38,.445,.875);
  const glow=beat(u,.21,.35,.59,.87);
  const pose={plant:true,head:3*duck-6*cuddle,headY:5*duck-2*perk,lean:-1.3*cuddle,
    // A single lift envelope keeps the two palms together even though the right rises higher.
    root:{y:-6*perk},pawLift:lift,armL:[26*lift,0],armR:[37*lift,5*lift],
    fringe:3*beat(u,.09,.18,.19,.26)-2.5*beat(u,.25,.38,.4,.59),
    eyes:u>=.19 && u<.85?'happy':duck>.65?'squeeze':'open',
    mouth:perk>.35?'mouth_02':'mouth_04',restMouth:u<.13 || u>.85,
    props:({lm},L,previous)=>glow>0?[heart(lm.chin[0]+107,lm.chin[1]-52-72*ramp(u,.2,.95),1.55*glow,glow,previous)]:[]};
  // Start from the pose on screen, including another tap in progress.
  if(from && t<.16){
    const k=ramp(t,0,.16);
    for(const key of ['lean','head','headY','fringe','armL','armR','pawLift']){
      pose[key]=mix(from[key] ?? 0,pose[key],k);
    }
    pose.root.y=mix(from.root?.y || 0,pose.root.y,k);
    pose.gaze=mix(from.gaze || [0,0],[0,0],k);
    if(k<.5){pose.eyes=from.eyes;pose.mouth=from.mouth;pose.restMouth=from.restMouth;}
  }
  return pose;
}};

// Sitting on a ledge, facing out: the thighs are foreshortened and the shins hang.
// dir is the side to glance at. Only placed pages use it, so it stays out of the picker.
export const sit={id:'sit',duration:6.4,at(t,L,dir=1){
  const u=t/6.4,glance=beat(u,.2,.3,.52,.62),smile=u>.31&&u<.5,swing=S(t,1.6);
  return {lean:.8*S(t,3.2)+2*dir*glance,head:1.5*S(t,3.2,-.1)+5*dir*glance,headY:2*S(t,3.2),
    gaze:[5*dir*glance,-1.5*glance],armL:[12,-8],armR:[12,-8],
    legL:[6+3*swing,-4,.42,.87+.05*swing],legR:[6-3*swing,-4,.42,.87-.05*swing],
    eyes:smile?'happy':blink(t),mouth:'mouth_02',restMouth:!smile};
}};

// Each phrase goes out on one foot and returns on the other. Stations are measured
// along the ledge; the supporting sole stays at its station throughout the swing.
function ledgeWalk(style,t,L){
  const {duration,stops,stride,lift}=style;
  const half=frac(t,duration)*2,forward=half<1,dir=forward?1:-1;
  const u=half%1,n=stops.length-1;
  let step=0;
  while(step<n-1 && u>=stops[step+1])step++;
  const phase=Math.min(1,(u-stops[step])/(stops[step+1]-stops[step]));
  const advance=ramp(phase,.09,.89),arc=Math.sin(Math.PI*advance);
  const spread=stride*Math.min(1,L.legL.len2/64);
  const station=i=>(forward?0:(n-1)*spread)+dir*Math.max(0,Math.min(n-1,i))*spread;
  const movingRight=forward===(step%2===0);
  const support=station(step),from=station(step-1),to=station(step+1);
  const swing=from+(to-from)*advance;
  const liftHeight=lift*arc*Math.min(1,L.legL.len2/64);
  const liftFoot=[swing,liftHeight],standFoot=[support,0];
  const weight=(movingRight?-1:1)*arc;
  const travel=ramp(u,0,.13)*(1-ramp(u,stops[n],1));
  const rest=ramp(u,stops[n-1],stops[n])*(1-ramp(u,.96,1));
  // Eyes find the return direction before the head. Heels settle before the glance.
  const look=beat(u,.61,.71,.87,.985),settle=beat(phase,.72,.92,.92,1);
  const hands=style.arms(weight,arc,rest,dir);
  return {plant:true,root:{x:(support+from+(to-from)*smooth(phase))/2+style.shift*weight,y:1.8*travel-style.rise*arc+settle},
    footsteps:{legL:movingRight?standFoot:liftFoot,legR:movingRight?liftFoot:standFoot},
    lean:style.lean*dir*travel+.4*weight,head:style.glance*dir*rest-.85*weight,
    headY:1.3*settle-1.4*arc,fringe:1.7*settle-1.25*arc,gaze:[dir*(2*travel-6*look),-1.8*look],
    armL:hands[0],armR:hands[1],eyes:u>.675&&u<.714?'soft':'open',mouth:'mouth_04'};
}
const walk={id:'walkStride',name:'停步回眸',duration:5.8,stops:[0,.18,.35,.54,.72],stride:15,lift:9,shift:1.35,rise:2.7,lean:.9,glance:-6,
   note:'迈几步后双脚收稳，回头看一眼，再往回走。',arms:(w,a,rest,dir)=>[[-12+7*w+7*rest*(dir<0),-8-5*a],[-12-7*w+7*rest*(dir>0),-8-5*a]]};

// Blinks and the sideways glance share the same cues in both players.
// The floating player can sleep between cues while the browser handles breathing.
export function idleGlance(t){
  const u=frac(t,6.4),notice=beat(u,.22,.26,.36,.49),turn=beat(u,.255,.34,.405,.55);
  return {head:6*turn,gaze:[5*notice,-2*notice],eyes:blink(t,'open',3.2)};
}

function thinking(t,L,lift){
  const s=S(t,2.6),hd=14+2*s;
  const chinTarget=rotPt([L.chin[0]+14,L.chin[1]-7],L.neck,hd);
  const [shoulder,elbow]=reach(L,'armR',chinTarget,{bendDir:1,extra:L.armR.palmTip*.85});
  return {plant:true,head:hd*lift,lean:-3*lift,pawLift:lift,raised:['armR'],
    armR:[shoulder*lift,elbow*lift],armL:[-12*lift,-12*lift],
    eyes:blink(t,'open',3),mouth:'mouth_08',restMouth:!lift,
    props:(sol,L,previous)=>[text(previous,L.head[2]-4,L.head[1]+34+3*s,'?',52,'#8a7a84',lift)]};
}

// Unlike the short, selectable gesture, waiting can last several cycles.
// Ease both ends to rest. At the rail keep the body and both hands anchored.
const attention=u=>beat(u,0,.065,.91,.99);
export const waiting={
  id:'think',duration:7.8,
  at(t,L){return thinking(t,L,attention(t/this.duration));},
  atRail(rest,u){
    const tilt=attention(u),t=u*this.duration,s=S(t,2.6);
    if(!tilt)return rest;
    return {...rest,head:(10+1.5*s)*tilt,gaze:[4*tilt,-3*tilt],eyes:blink(t,'open',2.6),
      props:(_,L,previous)=>[text(previous,L.head[2]-4,L.head[1]+rest.y+34+3*s,'?',52,'#8a7a84',tilt)]};
  },
};

// Swap the pose channels, leaving asymmetric clothes, hair and art intact.
function toward(frame,dir){
  if(dir<0){
    [frame.armL,frame.armR]=[frame.armR,frame.armL];
    frame.raised=['armL'];
    frame.head=-frame.head;
    frame.lean=-frame.lean;
    frame.gaze[0]=-frame.gaze[0];
  }
  return frame;
}

// ---------- 动作表 ----------
export const poses=[
  // --- 待机 ---
  {id:'idle',name:'待机 · 站着发呆',scene:'desk',anchor:'ground',trigger:'idle（默认）',
    note:'轻轻呼吸、视线先望向一侧再歪头；手臂留在身体后方，手掌与手腕无缝衔接。',
    at:t=>{
      const b=S(t,3.2),w=S(t,6.4),glance=idleGlance(t);
      return {...glance,plant:true,lean:.8*w,head:1.5*b-1.6*w+glance.head,headY:2.6*b,fringe:1.4*S(t,3.2,-.08),
        armL:[0,0],armR:[0,0],mouth:'mouth_04'};
    }},

  {id:'walkStride',name:walk.name,duration:walk.duration,at:(t,L)=>ledgeWalk(walk,t,L)},

  // --- 互动 / 表情 ---
  {id:'wave',name:'挥手打招呼',scene:'desk',anchor:'ground',trigger:'空闲挥手 / 散步时遇见伙伴',
    note:'先看向你，再把手举到脸侧，挥两下，停一停再补一下。',
    at:(t,L,dir)=>{
      const u=frac(t,4),up=beat(u,.035,.175,.755,.915),lift=beat(u,.015,.15,.8,.96);
      const swing=beat(u,.16,.23,.245,.31)+.90*beat(u,.31,.38,.395,.46)+beat(u,.56,.635,.66,.755);
      return toward({plant:true,lean:-3.5*lift+1.8*swing,head:-7*up+4*swing,headY:-4*swing,gaze:[5*lift,0],
        pawLift:lift,raised:['armR'],armR:[50*lift,54*up+43*swing],armL:[-6*lift,-8*lift],
        eyes:up>.7?'happy':'open',mouth:up>.5?'mouth_02':'mouth_04'},dir);
    }},

  {id:'point',name:'指着新回复',scene:'reply',anchor:'ground',trigger:'私聊回复显示 / 手动借眼短评',
    note:'靠近气泡的手臂自然伸向气泡，球球手随手臂一起抬起，脚下轻蹦一下提示「快看」。',
    atRail(rest,u,dir){
      const lift=beat(u,.035,.23,.74,.985),look=beat(u,0,.135,.7,.94);
      const side=dir<0?-1:1,index=side<0?1:0;
      const hands=rest.hands.slice(),[x,y]=hands[index];
      hands[index]=[x+side*66*lift,y-54*lift-9*beat(u,.34,.45,.49,.61)];
      return {...rest,hands,head:side*6*look,gaze:[side*5*look,-3*look]};
    },
    at:(t,L,dir)=>{
      const lift=1-ramp(frac(t,4),.76,.98);
      return toward({plant:true,root:{y:-7*pos(S(t,.8))*lift},lean:5*lift,head:8*lift,gaze:[5*lift,0],
        pawLift:lift,raised:['armR'],armR:[(78+10*S(t,.8))*lift,14*lift],armL:[-10*lift,-22*lift],
        eyes:'open',mouth:'mouth_05'},dir);
    }},

  {id:'think',name:'歪头想想 · 托下巴',scene:'chat',anchor:'ground',trigger:'等待自己的私聊回复 / 空闲想想',
    note:'头大幅歪向右侧，右臂从身侧屈肘上来，球球手轻托下巴（两骨 IK 自动适配 01 / 02 臂长）；上臂在身后、前臂与手无缝连成一体。',
    at:(t,L)=>thinking(t,L,1-ramp(frac(t,4),.76,.98))},

  // --- 躲框 / 趴气泡 / Dock 趴睡 / 敲电脑（全部避开坐姿腿部）---
  {id:'hideChat',name:'扒着输入栏偷看',scene:'chatbar',flat:true,anchor:ledgeAnchor(34),trigger:'手动拖到输入栏或底栏',
    note:'一只手扒住输入栏，探高时另一只手轻轻敲两下。',
    at:(t,L)=>{
      const u=frac(t,4),peek=beat(u,.135,.34,.71,.94),look=beat(u,.08,.17,.54,.64);
      const tap=beat(u,.355,.42,.42,.46)+.68*beat(u,.47,.525,.525,.565);
      return {edge:chinLine(L,34),x:7*peek,y:17-16*peek+2.5*tap,head:4*look-2*peek,
        gaze:[5*look,-3*peek],hands:[[31+3*peek,-17*tap],[-32,0]],
        eyes:u>.655&&u<.695?'soft':'open',mouth:tap>.4?'mouth_05':'mouth_04'};
    }},

  {id:'lieBubble',name:'趴在消息气泡上看你',scene:'bubble',flat:true,anchor:ledgeAnchor(32),trigger:'读消息时',
    note:'两只手分开搭在气泡上沿，身体轻轻靠近。',
    at:(t,L)=>{
      const u=frac(t,4),read=beat(u,.08,.49,.57,.7),nest=beat(u,.43,.65,.8,.98);
      const scan=beat(u,.045,.27,.3,.35)+beat(u,.35,.5,.51,.56);
      return {edge:chinLine(L,32),x:-4+8*read-4*nest,y:7+5*read+12*nest,head:2*read-6*nest,
        gaze:[-2+6*scan,3-4*nest],hands:[[36-4*nest,0],[-36+7*nest,-10*nest]],
        eyes:nest>.64?'happy':'open',mouth:nest>.35?'mouth_04':'mouth_09'};
    }},

  {id:'doze',name:'枕着 Dock 打瞌睡',scene:'desk',flat:true,anchor:ledgeAnchor(20),trigger:'长时间无操作',
    note:'两只手扶着枕头，困了就慢慢靠上去；滑下一点，又偷偷睁一只眼。',
    at:(t,L)=>{
      const phase=frac(t,4);
      const settle=ramp(phase,.14,.48)-ramp(phase,.84,.98);
      const slip=ramp(phase,.61,.68)-ramp(phase,.72,.80);
      const yawn=phase>.08 && phase<.28;
      const wake=ramp(phase,.72,.78)-ramp(phase,.81,.94);
      const dream=ramp(phase,.25,.42)-ramp(phase,.68,.79);
      const edge=chinLine(L,20);
      return {edge, head:-6*settle-2*slip+4*wake,gaze:[-3*wake,1],x:-11*settle-3*slip, y:1+12*settle+8*slip-5*wake,
        pillowY:edge-9+3*settle+2*slip,
        eyes:phase<.12||phase>.94?'open':phase>.72&&phase<.84?'peek':'soft',
        mouth:yawn?'mouth_05':'mouth_06',
        props:(_,__,previous)=>[0,1,2].map(i=>{
          const glyph=text(previous,L.crown[0]+67+30*i+5*dream,L.crown[1]+37-22*i-7*dream,
            'Z',34+10*i,'#65799e',dream,{'paint-order':'stroke',stroke:'#fffaf6','stroke-width':4,'stroke-linejoin':'round'});
          previous=previous?.nextElementSibling;
          return glyph;
        })};
    }},

  {id:'study',name:'在电脑后敲字',scene:'desk',flat:true,anchor:ledgeAnchor(95),trigger:'打工 / 学习',
    note:'手藏在电脑后交替敲键；停下来读屏时，一只手扶一下屏幕侧边。',
    at:(t,L)=>{
      const phase=frac(t,4), reading=ramp(phase,.44,.55)-ramp(phase,.77,.90);
      const key=(1-reading)*S(t,.4),scan=beat(phase,.48,.68,.72,.84);
      const screen=chinLine(L,30);
      return {edge:screen+1, y:6+1.8*Math.abs(key)-7*reading,head:2*S(t,2)-5*reading, gaze:[5*scan-2,3],
        hands:[[54+12*reading,12-6*reading+10*key],[-54,12-10*key]],
        eyes:blink(t,'open',4), mouth:'mouth_08',
        props:(_,__,previous)=>[previous?.hasAttribute('data-study-laptop')?previous:laptop(L.hip[0],screen,132,64)]};
    }},

  // --- 拖拽 / 边缘 / 情绪 ---
  {id:'hang',name:'倒挂在顶栏上荡秋千',scene:'topbar',anchor:'feet',trigger:'拖到屏幕顶部松手（y < 10%）',
    note:'脚尖搭住顶栏，双腿伸展开，双手在身体后方自然张开随摆动起伏。',
    at:t=>{const s=S(t,1.8);return {root:{rot:180+9*s,pivot:'feet'},legL:[2,-4],legR:[2,-4],
      armL:[66+12*S(t,1.8,.15),-10],armR:[66-12*S(t,1.8,.15),-10],head:-3*s,
      eyes:'happy',mouth:'mouth_02'};}},

  {id:'peek',name:'贴边探头',scene:'edge',anchor:'hip',flat:true,trigger:'贴边藏好 / peek',
    note:'从屏幕边缘露出一只眼睛和手，轻点时身体和头一起歪出来。',
    at:(t,L,side=1,x=L.hip[0]-side*32)=>{
      const u=frac(t,4),show=beat(u,.04,.28,.74,.97),look=beat(u,.29,.4,.57,.69);
      const pop=beat(u,.18,.26,.27,.36),tilt=side*(12+13*show+2*pop);
      const pivot=L.chin[1]+45,edge=L.ground+80;
      const dx=x-L.hip[0]+side*1.5;
      return {edge,screenEdge:{x,side,tilt,pivot},x:x-L.hip[0]+side*(-31+26*show+3*pop),y:10-12*show,
        gaze:[side*(2+4*look),-2*look],grips:[[dx,pivot-100+10*show-edge],[dx,pivot-32+3*S(t,4)-edge]],
        eyes:blink(t,'open',4),mouth:look>.5?'mouth_05':'mouth_04'};
    }},

  {id:'lift',name:'被拎起来',scene:'lift',anchor:'crown',trigger:'lift 拖动中',
    note:'双手扶住额头，身体来回轻晃，脚偶尔蹬两下；挤眼 + 波浪嘴 + 汗。',
    at:t=>{const s=S(t,1.4);return {root:{rot:7*s,pivot:'crown'},head:-2*s,
      pawLift:1,grip:foreheadGrip,armL:[0,0],armR:[0,0],
      legL:[-1,9*S(t,.5)*pos(S(t,2.8)),1,1],legR:[-1,-9*S(t,.5)*pos(S(t,2.8)),1,1],eyes:'squeeze',mouth:'mouth_03',
      faceProps:({lm},L,previous)=>{
        const drop=previous?.hasAttribute('data-lift-drop')?previous:sweat(0,0,1.3);
        if(drop!==previous)drop.setAttribute('data-lift-drop','');
        drop.setAttribute('transform','translate('+(lm.crown[0]+92)+' '+(lm.crown[1]+70)+')');
        return [drop];
      },
      props:({lm},L,previous)=>{
        const marks=previous?.hasAttribute('data-lift-lines')?previous:lines(0,0,180,3,22,12);
        if(marks!==previous)marks.setAttribute('data-lift-lines','');
        marks.setAttribute('transform','translate('+(lm.crown[0]-120)+' '+(lm.crown[1]+150)+') rotate(180)');
        marks.setAttribute('opacity',.6*Math.abs(s));
        return [marks];
      }};}},

  {id:'land',name:'松手落地 · 蹲一下再站起',scene:'desk',anchor:'ground',trigger:'release',
    note:'松手后双手从额头自然放下，双腿并拢屈膝缓冲，然后弹回站立。',
    at:t=>{
      // This is a one-shot. Never interpolate from a planted landing back to free fall.
      const fall=Math.min(t/.22,1),brace=beat(t,.19,.29,.305,.49),recover=ramp(t,.25,.64);
      const swing=beat(t,.31,.52,.54,.81);
      const leg=[1-recover+brace,-4*brace,1-.17*brace,1-.04*brace];
      return {plant:true,root:{y:-58*(1-fall*fall)},legL:leg,legR:leg,
        headY:5*brace-2*swing,fringe:4*beat(t,.24,.335,.34,.48)-2*swing,
        pawLift:1-ramp(t,0,.32),grip:foreheadGrip,armL:[0,0],armR:[0,0],
        eyes:t>.16&&t<.42?'squeeze':'open',mouth:t<.22?'mouth_05':t<.41?'mouth_03':'mouth_04'};
    }},

  {id:'pat',name:'被摸头 · 眯眼蹭手',scene:'desk',anchor:'ground',trigger:'pet（横向滑过头部）',
    note:'头往手的方向歪着蹭，双臂留在身体后方自然微屈跟着轻摇，配球球手和爱心。',
    at:t=>{
      const u=frac(t,4),close=beat(u,0,.095,.8,.98),stroke=S(t,1.38)*close;
      const nuzzle=S(t,1.38,-.085)*close;
      return {plant:true,head:2*close+5*nuzzle,headY:3*close+2*stroke,lean:1.5*nuzzle,
        armL:[5*close+6*nuzzle,-19*close],armR:[5*close-6*nuzzle,-19*close],
        eyes:close>.45?'happy':'open',mouth:'mouth_04',
        faceProps:(sol,L,previous)=>close>.4?[blush(sol.H,previous)]:[],
        props:(sol,L,previous)=>{
          const hand=paw('#ffe8dc',sol.lm.crown[0]+27*stroke,sol.lm.crown[1]-6-20*(1-close),24,previous);
          hand.setAttribute('opacity',close);
          const marks=[hand];
          let prior=hand.nextElementSibling;
          for(const i of [-1,1]){
            const f=frac(t,1.65,i===1?0:.5),s=close*Math.sin(f*Math.PI);
            marks.push(heart(sol.lm.chin[0]+i*(94+23*f),sol.lm.chin[1]-44-93*f,1.45*s,s,prior));
            prior=prior?.nextElementSibling;
          }
          return marks;
        }};
    }},

  {id:'snack',name:'抱着饼干啃',scene:'desk',anchor:'ground',trigger:'喂饼干',
    note:'像表情包里吃汉堡一样，两只球球手随食物一起抬到嘴边。',
    at:(t,L)=>{
      const u=frac(t,4),bite=[.06,.36,.65].reduce((v,a)=>v+beat(u,a,a+.08,a+.12,a+.24),0);
      // On the last crumb, reveal the saved mouth and lower both palms
      // from the face to their own wrists before bringing the sleeves back.
      const left=1-ramp(u,.775,.845),lift=1-ramp(u,.845,.975);
      const r=(30-6*ramp(u,.17,.22)-7*ramp(u,.47,.52))*left;
      const jaw=5*bite,tilt=3*S(t,2)*lift;
      const [mx,my]=rotPt([L.chin[0],L.chin[1]-14],L.neck,tilt);
      const cx=mx+2*S(t,4),cy=my+jaw+r*(.58-.36*bite);
      const gap=Math.max(L.armL.wristHalf*1.48,r+8),handY=cy+10+3*left;
      return {plant:true,head:tilt,headY:jaw,pawLift:lift,
        grip:[[cx-gap,handY],[cx+gap,handY]],
        eyes:lift>.3?'happy':'open',mouth:'none',restMouth:left===0,
        midProps:()=>r>.5?[cookie(cx,cy,r,u>.17)]:[],
        faceProps:(sol,L,previous)=>[blush(sol.H,previous)],
        props:()=>[0,.33,.66].map(ph=>{
          const f=frac(t,1.2,ph);
          return svg('circle',{cx:cx+(ph-.33)*47,cy:cy+r+f*f*60,r:2.8*(1-f),fill:'#c98a45',opacity:(1-f)*(1-ramp(u,.85,.97))});
        })};
    }},

  {id:'stretch',name:'伸懒腰 · 打哈欠',scene:'desk',anchor:'ground',trigger:'回到桌面 / 唤醒',
    note:'双臂往两侧平举略向上，踮脚、身体拉长，挤眼张嘴打哈欠；手臂全层无缝。',
    at:t=>keys(t,3.2,[
      [0,{plant:true,pawLift:0,lean:0,head:0,eyes:'open',mouth:'mouth_04'}],
      [.9,{plant:true,pawLift:1,root:{y:-9,sy:1.03},lean:-2,head:-4,armL:[70,-6],armR:[70,-6],eyes:'squeeze',mouth:'mouth_05'}],
      [1.9,{plant:true,pawLift:1,root:{y:-10,sy:1.035},lean:2,head:4,armL:[76,-10],armR:[76,-10],eyes:'squeeze',mouth:'mouth_05'}],
      [2.5,{plant:true,pawLift:0,lean:0,head:0,root:{sy:.985},eyes:'soft',mouth:'mouth_06'}]])},

  {id:'jump',name:'开心蹦一下',scene:'desk',anchor:'ground',trigger:'开心回应 / 喂食后',
    note:'双腿并拢屈膝蓄力（不罗圈腿），起跳时双手自然张开、小腿微收，落地再轻蹲缓冲。',
    at:t=>{
      const dip=beat(t,.01,.155,.175,.25),land=beat(t,.675,.765,.79,.98);
      const flight=Math.max(0,Math.min(1,(t-.22)/.48)),air=4*flight*(1-flight);
      const up=beat(t,.165,.36,.54,.89),follow=beat(t,.705,.82,.86,1.08);
      const leg=[up,-3*(dip+land),1-.15*dip-.17*land,1-.12*air];
      return {plant:true,root:{y:-48*air},legL:leg,legR:leg,
        head:3*air-2*follow,headY:3*land-2*air,fringe:4*follow-3*beat(t,.4,.53,.59,.715),
        pawLift:up,armL:[65*up,8*up],armR:[65*up,8*up],
        eyes:t<.12||t>.96?'open':'happy',mouth:air>.03?'mouth_10':'mouth_04'};
    }},
];

export function resolve(spec,pup){
  const p={...spec};
  if(p.clip && typeof p.clip.y==='string'){
    const L=pup.L;
    if(p.clip.y==='knees'){const sol=pup.solve({...p,clip:null});p.clip={...p.clip,y:sol.lm.knees[1]-4};}
  }
  return p;
}
