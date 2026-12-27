import {setEyeClosed,closeStickerEye} from './eyes.js';
import {svg} from './geometry.js';
import {paintedBounds} from './figure.js';

function showBlush(character,ms=680){
  clearBlush(character);
  for(const eye of character.querySelectorAll('[data-eye]:not([data-hide-effects])')){
    const side=eye.dataset.eye;
    const anchor=['white','iris','upper'].map(kind=>eye.querySelector('[data-piece="'+side+'-'+kind+'"]')).find(Boolean);
    if(!anchor)continue;
    const {x,y,width:w,height:h}=anchor.querySelector(':scope > path').getBBox();
    if(!w || !h)continue;
    const cx=x+w*(side==='left'?.28:.72),cy=y+h*1.04;
    const cheek=svg('ellipse',{
      'data-wear-blush':'',style:'display:var(--eye-extras,inline)','aria-hidden':'true','pointer-events':'none',
      cx,cy,rx:Math.max(4,w*.26),ry:Math.max(2.4,h*.14),
      fill:'#ff6fa5',opacity:'.34',transform:anchor.getAttribute('transform') || ''
    });
    eye.append(cheek);
  }
  if(ms>0)character._blushTimer=setTimeout(()=>clearBlush(character),ms);
}
function clearBlush(character){
  if(character._blushTimer){clearTimeout(character._blushTimer);character._blushTimer=null;}
  for(const node of character.querySelectorAll('[data-wear-blush]'))node.remove();
}

// Only measure painted silhouettes. Clip paths, texture rectangles and editor
// handles can extend far below the character and are unsuitable as pivots.
function contactPoint(paths,parent,bottom){
  const boxes=paths.map(p=>p.getBoundingClientRect()).filter(b=>b.width && b.height);
  if(!boxes.length)return null;
  const x=(Math.min(...boxes.map(b=>b.left))+Math.max(...boxes.map(b=>b.right)))/2;
  const y=bottom?Math.max(...boxes.map(b=>b.bottom)):Math.min(...boxes.map(b=>b.top));
  return new DOMPoint(x,y).matrixTransform(parent.getScreenCTM().inverse());
}
function standingFoot(character,slots){
  const feet=[...character.querySelectorAll('[data-figure-part] > path:first-child')].filter(path=>{
    const id=path.parentNode.dataset.figurePart;
    return /:leg[LR]$/.test(id) || slots.get(id.split(':')[0])==='shoe';
  });
  const base=character.querySelector('[data-category="skin"][data-piece="body"] > :is(path,image)');
  const lowerBody=character.querySelector('[data-special-body] > path:first-of-type');
  if(lowerBody)feet.push(lowerBody);
  if(base)feet.push(base);
  return contactPoint(feet,character,true);
}
export function standingBounds(character,figure){
  const sole=standingFoot(character,clothSlots(figure));
  if(!sole)return null;
  const bounds=paintedBounds(character);
  return {sole:sole.y,crown:bounds?.top,half:bounds?.half || 0};
}
function pivot(node,point){
  const box=node.getBBox();
  node.style.transformBox='fill-box';
  node.style.transformOrigin=(point.x-box.x)+'px '+(point.y-box.y)+'px';
}
function clothSlots(figure){
  const slots=new Map();
  for(const [slot,ids] of Object.entries(figure?.clothes || {})){
    for(const id of [ids].flat())slots.set(id,slot);
  }
  return slots;
}
// The stock bases have ears drawn into the head silhouette. Reuse its exact
// live artwork (including skin colour and images) through three preview clips.
function prepareEars(character){
  if(character.querySelector('[data-pet-ear]'))return;
  const head=character.querySelector('[data-figure-part$=":head"],[data-category="skin"][data-piece="head"]');
  const path=head?.querySelector(':scope > path');if(!path)return;
  const {x,y,width:w,height:h}=path.getBBox();
  if(!w || !h)return;
  const defs=svg('defs'),art=svg('g',{id:'pet-head-art'});
  art.append(...head.children);defs.append(art);head.append(defs);
  const silhouette=`M${x-w},${y-h}h${3*w}v${3*h}h${-3*w}Z`;
  const holes=[];
  function slice(id,d){
    const clip=svg('clipPath',{id:'pet-clip-'+id});clip.append(svg('path',{d,'clip-rule':'evenodd'}));defs.append(clip);
    const group=svg('g',{});group.append(svg('use',{href:'#pet-head-art','clip-path':'url(#pet-clip-'+id+')'}));head.append(group);
    return group;
  }
  for(const [side,sign] of [['left',1],['right',-1]]){
    const at=u=>x+(sign===1?u:1-u)*w;
    const ear=(overlap)=>`M${at(-.1)},${y+h*.525}H${at(.072+overlap)}L${at(.113+overlap)},${y+h*.82}H${at(-.1)}Z`;
    holes.push(ear(0));
    const group=slice(side,ear(.008));
    group.dataset.petEar=side;
    group.dataset.hingeX=at(.086);group.dataset.hingeY=y+h*.66;
  }
  slice('face',silhouette+holes.join(''));
}
// Animate an identity wrapper in the parent's coordinates. CSS transform on
// the piece itself would replace its SVG placement on some mobile browsers.
function followLayers(character,slots){
  const layers=[],hosts=new Map(),toCharacter=DOMMatrix.fromMatrix(character.getScreenCTM()).inverse();
  function register(node,point,weight){
    const matrix=toCharacter.multiply(node.parentNode.getScreenCTM());
    const toParent=matrix.inverse();
    if(!Number.isFinite(toParent.a))return;
    const motion=svg('g',{'data-wear-motion':'',style:'transform-origin:0 0;transform-box:view-box'});
    layers.push({node,motion,rotate(degrees){
      const rotation=new DOMMatrix().translate(point.x,point.y).rotate(degrees*weight).translate(-point.x,-point.y);
      return toParent.multiply(rotation).multiply(matrix).toString();
    }});
  }
  for(const ear of character.querySelectorAll('[data-pet-ear]')){
    const hinge=new DOMPoint(Number(ear.dataset.hingeX),Number(ear.dataset.hingeY));
    register(ear,hinge.matrixTransform(toCharacter.multiply(ear.getScreenCTM())),ear.dataset.petEar==='left'?1.45:-1.45);
  }
  for(const hair of character.querySelectorAll('[data-pet-hair],#studio-fronthair,#studio-earhair,#studio-back1,#studio-back2')){
    const point=contactPoint([...hair.querySelectorAll(':scope > [data-piece] > path:first-of-type')],character,false)
      || contactPoint([...hair.querySelectorAll(':scope > [data-piece]')],character,false);
    if(point)register(hair,point,hair.id==='studio-earhair' || hair.dataset.petHair==='studio-earhair'?1.25:.65);
  }
  const parts=[...character.querySelectorAll('[data-figure-part]')];
  const weights={bow:1.55,back:1.2,bag:.85,headwear:.75,bottom:.55,face:.5,sleeve:.45,collar:.25};
  for(const part of parts){
    if(part.dataset.basewear)continue;
    const id=part.dataset.figurePart,weight=weights[slots.get(id.split(':')[0])];
    if(!weight)continue;
    const path=part.querySelector(':scope > path');
    const point=path && contactPoint([path],character,false);
    if(point){hosts.set(id,{point,weight});register(part,point,weight);}
  }
  for(const part of parts){
    const host=hosts.get(part.dataset.trimHost);
    if(host)register(part,host.point,host.weight);
  }
  return layers;
}
// The reciprocal scale preserves projected area.
const pose=(height=1,angle=0,y=0)=>`translateY(${y}px) rotate(${angle}deg) scale(${1/height},${height})`;
const zoomPose=(sx=1,sy=1,angle=0,y=0)=>`translateY(${y}px) rotate(${angle}deg) scale(${sx},${sy})`;
const frame=(offset,transform,easing='ease-in-out')=>({offset,transform,easing});

export function wearFeedback(character){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let body,followers=[],layers,blinkTimer,chewTimer,idleTimer,carry,live=false,ready=false,slots=new Map();
  function openEyes(){
    for(const eye of character.querySelectorAll('.wear-blink')){
      setEyeClosed(eye,false);
    }
  }
  function blink(style=false,ms=100){
    clearTimeout(blinkTimer);openEyes();
    const kind=style==='sleepy'?'soft':style===true?'happy':style || 'squeeze';
    for(const eye of character.querySelectorAll('[data-eye]'))closeStickerEye(eye,kind);
    if(ms>0)blinkTimer=setTimeout(openEyes,ms);
  }
  function setExpression(expr='normal'){
    clearTimeout(blinkTimer);openEyes();
    if(expr==='normal'){clearBlush(character);return;}
    if(expr==='blush'){showBlush(character,1200);return;}
    if(expr==='happy'){blink('happy',0);showBlush(character,0);return;}
    if(expr==='sleepy'){blink('sleepy',0);return;}
    if(expr==='pout'){blink('pout',0);showBlush(character,0);return;}
    if(expr==='dizzy'){blink('dizzy',0);return;}
  }
  function unwrap(){
    for(const {node,motion} of layers || []){
      if(node.parentNode===motion)motion.replaceWith(node);
    }
    // A live character keeps the same artwork until refresh. Reuse its hinges
    // and empty groups without measuring every path on each return from idle.
    if(!live)layers=null;
  }
  function stop(keepLayers=false){
    clearTimeout(idleTimer);idleTimer=null;clearTimeout(blinkTimer);openEyes();
    clearTimeout(chewTimer);chewTimer=null;character.classList.remove('pet-chewing');
    clearBlush(character);
    if(body){body.onfinish=null;body.cancel();body=null;}
    followers.forEach(a=>{a.onfinish=null;a.cancel();});followers=[];
    if(!keepLayers)unwrap();
    character.style.removeProperty('translate');
  }
  const allowed=()=>!reduced.matches && !document.hidden;
  function ground(){
    if(ready)return;
    pivot(character,standingFoot(character,slots) || new DOMPoint(238,424));
    ready=true;
  }
  function idle(start='none'){
    if(!live || !allowed())return;
    ground();
    body=character.animate([frame(0,start),frame(.46,pose(1.006,.24)),frame(1,'none')],{duration:2900});
    body.onfinish=()=>{body=null;idle();};
    if(!idleTimer)scheduleIdle();
  }
  function scheduleIdle(){
    idleTimer=setTimeout(()=>{
      idleTimer=null;
      if(Math.random()<.28)act('tilt',Math.random()<.5?-1:1);
      else{blink('sleepy',110);scheduleIdle();}
    },2300+Math.random()*3200);
  }
  function act(kind='wear',dir=1,onFinish){
    const current=body?getComputedStyle(character).transform:carry || 'none';
    const lift=character.style.translate;
    // An interrupted reaction starts at its visible pose, already in parent space.
    const animate=allowed();
    const prior=animate && followers.length ? layers.map(({motion})=>getComputedStyle(motion).transform) : null;
    stop(animate);carry=null;
    if(!animate){
      if(kind==='happy' || kind==='cheer' || kind==='eat')showBlush(character,700);
      return;
    }
    ground();
    layers ??= followLayers(character,slots);
    // Finish geometry reads before changing the tree. Leave the authored
    // scale, position and reflection on the inner node.
    if(!prior)for(const {node,motion} of layers){
      node.replaceWith(motion);
      motion.append(node);
    }
    let duration=195,lag=.8,hold=false,oscillate=false;
    let keys=[frame(.31,pose(.946),'ease-out'),frame(.46,pose(.946)),frame(1,'none')];
    if(kind==='press' || kind==='lift'){
      hold=true;duration=95;lag=kind==='press'?.6:1.3;
      keys=[frame(1,kind==='press'?pose(.95):pose(1.025,dir*1.7))];
    }else if(kind==='jump'){
      duration=540;lag=3;
      keys=[frame(.16,pose(.91),'ease-in'),frame(.28,pose(1.065,0,-10),'ease-out'),frame(.52,pose(.99,0,-29),'ease-in'),
        frame(.72,pose(1.035),'ease-out'),frame(.82,pose(.915)),frame(.94,pose(1.009)),frame(1,'none')];
    }else if(kind==='pet' || kind==='tilt'){
      duration=kind==='pet'?350:650;lag=2.5;
      keys=[frame(.38,pose(.99,dir*1.8)),frame(.78,pose(1.002,-dir*.35)),frame(1,'none')];
    }else if(kind==='release'){
      duration=240;lag=2;
      keys=[frame(.43,pose(.954),'ease-out'),frame(.78,pose(1.006)),frame(1,'none')];
    }else if(kind==='happy' || kind==='cheer'){
      duration=840;lag=3.4;oscillate=true;
      keys=[
        frame(.12,pose(.905,0,0),'ease-in'),
        frame(.30,pose(1.055,-dir*4.2,-20),'ease-out'),
        frame(.48,pose(.93,0,0),'ease-in'),
        frame(.68,pose(1.06,dir*4.6,-26),'ease-out'),
        frame(.85,pose(.935,0,0)),
        frame(.95,pose(1.012,-dir*.8,-2)),
        frame(1,'none'),
      ];
    }else if(kind==='wave'){
      duration=760;lag=2.8;oscillate=true;
      keys=[
        frame(.15,pose(.94,0,0)),
        frame(.34,pose(1.04,dir*5.6,-12),'ease-out'),
        frame(.56,pose(.99,-dir*4.4,-3)),
        frame(.78,pose(1.02,dir*3.2,-6)),
        frame(1,'none'),
      ];
    }else if(kind==='dance'){
      duration=1160;lag=3.3;oscillate=true;
      keys=[
        frame(.14,pose(.945,-5.5,0)),
        frame(.28,pose(1.035,0,-10),'ease-out'),
        frame(.44,pose(.945,5.5,0)),
        frame(.58,pose(1.035,0,-10),'ease-out'),
        frame(.74,pose(.95,-4.8,0)),
        frame(.88,pose(1.025,2.2,-6)),
        frame(1,'none'),
      ];
    }else if(kind==='eat'){
      duration=960;lag=2.1;oscillate=true;
      keys=[
        frame(.18,pose(.94,dir*3.5,2)),
        frame(.36,pose(1.025,-dir*2.2,-4)),
        frame(.54,pose(.955,dir*2.6,1)),
        frame(.72,pose(1.02,-dir*2.0,-3)),
        frame(.88,pose(.975,dir*1.1,0)),
        frame(1,'none'),
      ];
    }else if(kind==='sleepy'){
      duration=1620;lag=1.4;
      keys=[
        frame(.28,pose(.96,dir*2.8,2)),
        frame(.58,pose(.935,dir*5.2,4)),
        frame(.74,pose(1.018,-dir*1.4,-3),'ease-out'),
        frame(.90,pose(.975,dir*1.6,1)),
        frame(1,'none'),
      ];
    }else if(kind==='observe'){
      duration=920;lag=2.1;oscillate=true;
      keys=[
        frame(.26,zoomPose(1.06,1.05,-dir*3.8,3),'ease-out'),
        frame(.62,zoomPose(1.06,1.05,dir*4.2,3)),
        frame(.84,zoomPose(1.02,1.01,-dir*1.2,1)),
        frame(1,'none'),
      ];
    }else if(kind==='pout'){
      duration=720;lag=3.0;oscillate=true;
      keys=[
        frame(.14,pose(.905,0,2),'ease-in'),
        frame(.30,pose(1.04,-4.8,-12),'ease-out'),
        frame(.46,pose(.92,0,1)),
        frame(.64,pose(1.035,4.8,-11),'ease-out'),
        frame(.80,pose(.93,-2.4,1)),
        frame(1,'none'),
      ];
    }else if(kind==='dizzy'){
      duration=1080;lag=3.5;oscillate=true;
      keys=[
        frame(.18,pose(.97,6.8,1)),
        frame(.38,pose(1.01,-6.2,0)),
        frame(.58,pose(.98,4.4,1)),
        frame(.78,pose(1.005,-2.6,0)),
        frame(1,'none'),
      ];
    }else if(kind==='sigh'){
      duration=900;lag=1.5;
      keys=[
        frame(.24,pose(1.022,0,-3)),
        frame(.66,pose(.935,dir*2.8,3)),
        frame(.88,pose(.965,dir*1.4,1)),
        frame(1,'none'),
      ];
    }else if(kind==='step'){
      duration=420;lag=1.7;
      keys=[
        frame(.28,pose(.975,-dir*2.2,0)),
        frame(.64,pose(1.026,dir*2.0,-6),'ease-out'),
        frame(1,'none'),
      ];
    }

    const start=lift?`translate(${lift.split(' ').join(',')}) ${current==='none'?'':current}`:current;
    body=character.animate([frame(0,start),...keys],{duration,fill:hold?'forwards':'none'});

    if(kind==='wear' || kind==='press')blink(false,100);
    else if(kind==='pet')blink('happy',280);
    else if(kind==='tilt')blink('sleepy',140);
    else if(kind==='happy' || kind==='cheer' || kind==='wave' || kind==='dance'){blink('happy',duration*.78);showBlush(character,duration*.9);}
    else if(kind==='eat'){
      blink('happy',duration*.85);showBlush(character,duration);
      character.classList.add('pet-chewing');
      chewTimer=setTimeout(()=>character.classList.remove('pet-chewing'),duration);
    }else if(kind==='sleepy'){blink('sleepy',duration*.88);}
    else if(kind==='sigh'){blink('sleepy',duration*.7);}
    else if(kind==='pout'){blink('pout',duration*.85);showBlush(character,duration*.85);}
    else if(kind==='dizzy'){blink('dizzy',duration*.92);}
    else if(kind==='observe'){setTimeout(()=>{if(live)blink(false,90);},380);}

    for(const [i,{motion,rotate}] of layers.entries()){
      const rest='none',startLayer=prior?.[i] || rest;
      const followerKeys=oscillate
        ? [frame(0,startLayer),frame(.22,rotate(-dir*lag)),frame(.52,rotate(dir*lag*.9)),frame(.78,rotate(-dir*lag*.45)),frame(1,rest)]
        : [frame(0,startLayer),frame(.2,startLayer),frame(.57,rotate(-dir*lag)),frame(.82,rotate(dir*lag*.22)),frame(1,rest)];
      followers.push(motion.animate(followerKeys,{duration:duration+(hold?0:75)}));
    }
    // The editor expects clothes to be direct children again after preview.
    if(followers.length)followers[followers.length-1].onfinish=()=>{followers=[];unwrap();};
    if(!hold)body.onfinish=()=>{body=null;if(onFinish)onFinish();else idle();};
  }
  function refresh(){
    carry=body?getComputedStyle(character).transform:carry;
    queueMicrotask(()=>{carry=null;});
    live=false;stop();ready=false;
  }
  function resume(){stop();if(character.isConnected)idle();}
  reduced.addEventListener('change',resume);
  document.addEventListener('visibilitychange',resume);
  return {
    // The studio can edit transforms in place after stopping the preview.
    stop(){stop();},refresh,play:act,setExpression,
    dispose(){live=false;stop();reduced.removeEventListener('change',resume);document.removeEventListener('visibilitychange',resume);},
    mount(interactive,figure){
      slots=clothSlots(figure);live=interactive;
      if(live){prepareEars(character);idle(carry || 'none');}
    },
    move(x,y){if(allowed())character.style.translate=x+'px '+y+'px';},
    rest:resume,
  };
}
