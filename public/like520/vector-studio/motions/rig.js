import {svg} from '../geometry.js';
import {figurePath} from '../figure.js';
import {shareFigureImages} from '../partImages.js';
import {isolatePetIds} from '../petRuntime.js';
import {excludeFromOutline,extractFlowerPanels} from '../petScene.js';
import {pillowArt} from './pillowArt.js';
import {setEyeClosed,closeStickerEye as eyeLine,measureStickerEye} from '../eyes.js';
const I=()=>new DOMMatrix();
const rotAt=(m,[x,y],deg)=>deg?m.translate(x,y).rotate(deg).translate(-x,-y):m;
const along=(m,[x,y],axisDeg,s)=>s===1||s==null?m:m.translate(x,y).rotate(axisDeg).scale(s,1).rotate(-axisDeg).translate(-x,-y);
// All puppet landmarks use the SVG plane. Avoid two DOMPoints and a
// matrix conversion per joint on every frame of a walk.
const pt=(m,[x,y])=>[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f];
const lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const wrap180=d=>((d+180)%360+360)%360-180;

function chordY(ring,y){
  const xs=[];
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length];
    if((a[1]<=y)!==(b[1]<=y))xs.push(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]));
  }
  return xs.length>=2?[Math.min(...xs),Math.max(...xs)]:null;
}
function chordAt(ring,c,u,n){
  const h=[];
  for(let i=0;i<ring.length;i++){
    const p=ring[i],q=ring[(i+1)%ring.length];
    const dp=(p[0]-c[0])*u[0]+(p[1]-c[1])*u[1],dq=(q[0]-c[0])*u[0]+(q[1]-c[1])*u[1];
    if((dp<=0)!==(dq<=0)){
      const k=dp/(dp-dq),x=p[0]+(q[0]-p[0])*k,y=p[1]+(q[1]-p[1])*k;
      h.push((x-c[0])*n[0]+(y-c[1])*n[1]);
    }
  }
  if(h.length<2)return null;
  const lo=Math.min(...h),hi=Math.max(...h);
  return {w:hi-lo,center:[c[0]+n[0]*(lo+hi)/2,c[1]+n[1]*(lo+hi)/2]};
}

// 沿真实中线量出肩/髋、肘/膝、腕/脚底与半宽，保证 01 / 02 左右严格对称。
function measureLimb(ring,kind){
  const ys=ring.map(p=>p[1]),top=Math.min(...ys),bot=Math.max(...ys),arm=kind==='arm';
  const y1=top+(arm?15:18),y2=arm?top+(bot-top)*.67:bot-4;
  const c1=chordY(ring,y1),c2=chordY(ring,y2);
  const p1=[(c1[0]+c1[1])/2,y1],p2=[(c2[0]+c2[1])/2,y2];
  const ax=Math.atan2(p2[1]-p1[1],p2[0]-p1[0]),u=[Math.cos(ax),Math.sin(ax)],n=[-u[1],u[0]];
  const cp=chordAt(ring,p1,u,n),cw=chordAt(ring,p2,u,n);
  const cj=chordAt(ring,lerp(p1,p2,arm?.5:.52),u,n);
  const prox=cp.center,joint=cj.center,end=cw.center;
  const axis=Math.atan2(end[1]-prox[1],end[0]-prox[0])*180/Math.PI;
  const out={
    prox,proxRadius:cp.w/2,
    joint,radius:cj.w/2+.3,
    axis,len1:dist(prox,joint),
  };
  if(arm){
    const wh=cw.w/2,ar=axis*Math.PI/180;
    out.wrist=end;out.wristHalf=wh;out.wristWidth=cw.w;
    out.forearm=dist(joint,end);
    out.pawRadius=wh*1.36;
    out.pawOffset=wh*.73;
    out.palmTip=out.pawRadius+out.pawOffset;
    out.distal=[end[0]+Math.cos(ar)*out.palmTip,end[1]+Math.sin(ar)*out.palmTip];
  }else{
    out.distal=[end[0],bot];
    out.len2=dist(joint,out.distal);
  }
  return out;
}

export function measureBody(figures,body){
  const part=k=>figures.bodies[body].find(p=>p.key===k);
  const L={};
  for(const k of ['armL','armR'])L[k]=measureLimb(part(k).rings[0],'arm');
  for(const k of ['legL','legR'])L[k]=measureLimb(part(k).rings[0],'leg');
  const [tl,tt,tr,tb]=part('torso').bounds,[hl,ht,hr,hb]=part('head').bounds;
  L.waist=[(tl+tr)/2,tb-22];
  L.neck=[(tl+tr)/2,hb-2];
  L.crown=[(hl+hr)/2,ht+6];
  L.chin=[(hl+hr)/2,hb];
  L.hip=[(tl+tr)/2,(L.legL.prox[1]+L.legR.prox[1])/2];
  // 屁股坐面：躯干最底沿（鸭子坐时紧贴输入栏 / Dock 上沿，也用于裙子坐姿压缩对齐）
  L.seat=[(tl+tr)/2,tb];
  L.ground=Math.max(L.legL.distal[1],L.legR.distal[1]);
  L.head=part('head').bounds;L.torso=part('torso').bounds;
  return L;
}

// 解析两骨 IK：让手臂 k（armL / armR）的腕或球球手前缘落到躯干坐标系目标点 target，肘自动向外弯。
export function reach(L,k,target,{bendDir=1,extra=0,f1=1,f2=1}={}){
  const m=L[k],s=k.endsWith('R')?-1:1,dir=(k.endsWith('R')?1:-1)*bendDir;
  const L1=m.len1*f1,L2=m.forearm*f2+extra;
  const dx=target[0]-m.prox[0],dy=target[1]-m.prox[1];
  const d=clamp(Math.hypot(dx,dy),Math.abs(L1-L2)+2,(L1+L2)*.985);
  const base=Math.atan2(dy,dx);
  const alpha=Math.acos(clamp((L1*L1+d*d-L2*L2)/(2*L1*d),-1,1));
  const beta=Math.acos(clamp((L1*L1+L2*L2-d*d)/(2*L1*L2),-1,1));
  const ang1=(base+dir*alpha)*180/Math.PI;
  const rel=(-dir*(Math.PI-beta))*180/Math.PI;
  return [wrap180(ang1-m.axis)/s,wrap180(rel)/s,f1,f2];
}

// Its 92 x 86 source sits on a 400-unit sticker canvas at half scale.
const pawPath='M43 1.5Q43 1 52.5 1.5 62 2 67 4 72 6 74.5 8.5 77 11 78 11 79 11 80 13 81 15 82.5 16 84 17 84 18 84 19 85 19.5 86 20 87.5 23.5 89 27 89.5 36 90 45 86.5 53.5 83 62 76 69 69 76 68 76 67 76 66.5 77 66 78 63 79.5 60 81 55 82.5 50 84 41.5 84 33 84 25.5 80.5 18 77 13 72 8 67 5 60.5 2 54 1.5 46.5 1 39 3 32.5 5 26 9.5 20.5 14 15 15 15 16 15 18.5 12.5 21 10 26.5 7 32 4 37.5 3 43 2 43 1.5Z';
export function paw(skin,x,y,radius,previous){
  const node=previous?.dataset.handPart==='paw' && previous.getAttribute('fill')===skin
    ?previous:svg('path',{'data-hand-part':'paw',d:pawPath,fill:skin});
  node.setAttribute('transform','translate('+x+' '+y+') scale('+radius/44+') translate(-46 -43)');
  return node;
}
const restingHands={
  '01':[[9.66249,7.7616],[-6.78286,4.02079]],
  '02':[[1.54542,13.29089],[2.72978,6.26996]],
};

// Keep the editor transforms (including custom pivots) underneath each gesture.
// Move the iris and its highlight together, inside the existing eye opening.
function gazeFor(stage){
  const nodes=[...stage.querySelectorAll('[data-eye] [data-piece$="-iris"],[data-eye-shine]')]
    .map(node=>[node,node.getAttribute('transform') || '']);
  let lastX=0,lastY=0;
  return ([x,y]=[0,0])=>{
    if(lastX===x && lastY===y)return;
    lastX=x;lastY=y;
    for(const [node,base] of nodes)node.setAttribute('transform','translate('+x+' '+y+') '+base);
  };
}

function setIfChanged(node,name,value){
  if(node.getAttribute(name)!==value)node.setAttribute(name,value);
}

// Keep props attached across samples of the same motion on both rigs.
function syncProps(layer,nodes){
  if(layer.childElementCount!==nodes.length || nodes.some((n,i)=>layer.children[i]!==n))layer.replaceChildren(...nodes);
}

function mountStandingPose({root, stage, body, L, sceneApi, parts}) {
  const gaze=gazeFor(stage);
  // Pivot only head layers around the neck. The ledge and clothes never rotate.
  const head=[];
  for(const layer of stage.children){
    // The eye overlay already references the transformed head layers.
    if(layer.tagName==='defs' || layer.dataset.outlineGroup==='hair' || layer.hasAttribute('data-eyes-over-hair'))continue;
    if(!layer.dataset.figure)head.push(layer);
    else for(const piece of layer.children){
      const part=parts.get(piece.dataset.trimHost || piece.dataset.figurePart);
      if(part && (part.key==='head'||part.headAttach||['headwear','face'].includes(part.slot)))head.push(piece);
    }
  }
  // Turn the face within the hair silhouette. Keep the original eye, nose and
  // mouth drawings together with their editor transforms, even on blinks.
  const depth=head.map(node=>{
    const base=node.getAttribute('transform')||'';
    const weight=node.querySelector('[data-eye], [data-category="nose"], [data-category="mouth"]')?1:
      node.querySelector('[id$="studio-fronthair"]') ? .32:0;
    return {node,base,weight};
  });
  let lastTilt=0,lastYaw=0;
  const skin = stage.querySelector(`[data-figure-part="${body}:head"] > path`).getAttribute('fill');
  const defs = svg('defs');
  const clip = svg('clipPath', {id:'standing-edge', clipPathUnits:'userSpaceOnUse'});
  const rect = svg('rect', {x:-1000,y:-1000,width:2500});
  clip.append(rect);
  defs.append(clip);
  const visible = svg('g', {'clip-path':'url(#standing-edge)', 'data-standing-clip':''});
  visible.append(stage);
  const handLayer = svg('g', {'data-resting-hands':'',filter:'drop-shadow(0 1.3px 1px rgba(125,65,68,.23))'});
  // Edge grips share the silhouette clip with the leaning character.
  const edgeHands=svg('g',{'data-hand-plane':''});
  edgeHands.append(handLayer);
  const bareArms=[...stage.querySelectorAll('[data-figure-part], [data-trim-host]')].filter(n=>{
    const meta=parts.get(n.dataset.trimHost || n.dataset.figurePart);
    return meta?.slot==='sleeve'||/^arm[LR]$/.test(meta?.skinPart || meta?.key);
  });
  // All table, edge and group scenes paint detached palms on the prop plane.
  // Hide the original arm artwork even when the cut is below the shoulder.
  for(const n of bareArms)n.style.display='none';
  let wasPeeking=false;
  const pillowLayer = svg('g',{'data-pillow':''});
  const props = svg('g');
  root.append(defs,visible,pillowLayer,edgeHands,props);
  stage.setAttribute('data-standing','');
  const palms=restingHands[body].map(([x,y])=>{
    const group=svg('g');
    group.append(paw(skin,x,y,body==='01'?24:22));
    return group;
  });
  isolatePetIds(root);
  const eyes = [...stage.querySelectorAll('[data-eye]')];
  let eyeStyle, mouth=stage.querySelector('[data-category="mouth"]');
  function apply(p) {
    const edge=p.screenEdge;
    if(wasPeeking!==!!edge){
      wasPeeking=!!edge;
      if(edge)edgeHands.setAttribute('clip-path',visible.getAttribute('clip-path'));
      else edgeHands.removeAttribute('clip-path');
    }
    // A moving head rarely changes the clip. Invalidating a shared clipPath
    // makes the browser repaint even the parts that stayed on the rail.
    setIfChanged(rect,'x',String(edge?(edge.side>0?edge.x:edge.x-1000):-1000));
    setIfChanged(rect,'width',edge?'1000':'2500');
    setIfChanged(rect,'height',String(1000+p.edge));
    const lean=edge?' rotate('+edge.tilt+' '+L.hip[0]+' '+edge.pivot+')':'';
    setIfChanged(stage,'transform','translate('+(p.x||0)+' '+(p.y||0)+')'+lean);
    gaze(p.gaze);
    const yaw=clamp(p.yaw||0,-1,1);
    if(lastTilt!==(p.head||0)||lastYaw!==yaw){
      lastTilt=p.head||0;lastYaw=yaw;
      const tilt='rotate('+lastTilt+' '+L.neck.join(' ')+') ';
      for(const {node,base,weight} of depth){
        const u=weight*yaw,cx=L.neck[0];
        const turn=u?'translate('+(cx+17*u)+' 0) scale('+(1-.13*u*u)+' 1) translate('+(-cx)+' 0) ':'';
        node.setAttribute('transform',tilt+turn+base);
      }
    }
    let handOffsets=p.grips?p.grips.map(([x,y],i)=>[x-restingHands[body][i][0],y-restingHands[body][i][1]]):p.hands;
    let handY=p.edge;
    const pillowDisplay=p.pillowY==null?'none':'';
    if(pillowLayer.style.display!==pillowDisplay)pillowLayer.style.display=pillowDisplay;
    if(p.pillowY!=null){
      const scale=body==='01'?.237:.213;
      if(!pillowLayer.childElementCount){
        pillowLayer.append(svg('path',{d:pillowArt.cover,fill:'#f6c5d4'}),svg('path',{d:pillowArt.fold,fill:'#df9eb5'}));
      }
      setIfChanged(pillowLayer,'transform',`translate(${L.hip[0]} ${p.pillowY}) scale(${scale}) translate(-301 -47)`);
      // 两侧握点相对枕头凹口定位。手掌沿用扒气泡时的尺寸和朝向。
      handY=p.pillowY;
      handOffsets=restingHands[body].map(([x,y],i)=>[(i?-234:234)*scale-x,129*scale-y]);
    }
    if(handOffsets){
      if(!handLayer.childElementCount)handLayer.append(...palms);
      setIfChanged(handLayer,'transform',`translate(${L.hip[0]} ${handY})`);
      palms.forEach((g,i)=>{
        const [x,y]=handOffsets[i];
        setIfChanged(g,'transform',`translate(${x} ${y})`);
      });
    }
    if(eyeStyle!==p.eyes){
      for(const eye of eyes){
        setEyeClosed(eye,false);
        if(p.eyes==='happy' || p.eyes==='squeeze')eyeLine(eye,p.eyes);
        else if(p.eyes==='soft' || (p.eyes==='peek' && eye.dataset.eye==='right'))eyeLine(eye,'soft');
      }
      eyeStyle=p.eyes;
    }
    if(mouth && p.mouth && (mouth.dataset.motionMouth!==p.mouth)){
      const next=sceneApi.drawMotionMouth(p.mouth);
      mouth.replaceWith(next);
      mouth=next;
    }
    if(p.props)syncProps(props,p.props(null,L,props.firstElementChild));
    else if(props.childElementCount)props.replaceChildren();
  }
  // Motion mouths share a local centre in face coordinates.
  // Follow that point through the same head turn and lean as the face.
  const lips=mouth?pt(mouth.parentNode.transform.baseVal.consolidate()?.matrix||I(),[237,308]):[L.chin[0],L.chin[1]-14];
  function mouthPoint(p){
    const u=clamp(p.yaw||0,-1,1),cx=L.neck[0];
    const at=[cx+17*u+(lips[0]-cx)*(1-.13*u*u),lips[1]];
    return pt(rotAt(I().translate(p.x||0,p.y||0),L.neck,p.head||0),at);
  }
  function prepareEyes(){for(const eye of eyes)measureStickerEye(eye);}
  return {root,L,apply,mouthPoint,skin,palmOrigins:restingHands[body],prepareEyes};
}

// Both rigs clone the same immutable model. Retain only its numeric landmarks,
// and give each rig its own copy, including the catalog's head and torso bounds.
const measurements=new WeakMap();
function puppetLandmarks(model,stage,body){
  const cached=measurements.get(model);
  if(cached)return structuredClone(cached);
  const {project,figures}=model;
  const bodyNodes=stage.querySelector('[data-figure="body"]');
  const adjusted=figures.bodies[body].map(part=>{
    // The neck pivot comes from the torso and chin, not the neck artwork.
    if(part.key==='neck' || !project.figure.edits?.[body+':'+part.key])return part;
    const wrapper=bodyNodes.querySelector('[data-figure-part="'+body+':'+part.key+'"]');
    const path=wrapper?.querySelector(':scope > path');
    if(!path)return part;
    const pose=wrapper.transform.baseVal.consolidate()?.matrix || I();
    // Paint and textures leave the standing outline unchanged. Compare the
    // actual path so new contour tools keep using the exact edited geometry.
    if(pose.a===1 && pose.d===1 && !pose.b && !pose.c && !pose.e && !pose.f &&
       path.getAttribute('d')===figurePath(part))return part;
    const length=path.getTotalLength();
    const ring=Array.from({length:200},(_,i)=>{const q=path.getPointAtLength(length*i/200).matrixTransform(pose);return [q.x,q.y];});
    const xs=ring.map(q=>q[0]),ys=ring.map(q=>q[1]);
    if(Math.max(...ys)-Math.min(...ys)<35)return part;
    return {...part,rings:[ring],bounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
  });
  const L=measureBody({bodies:{[body]:adjusted}},body);
  measurements.set(model,L);
  return structuredClone(L);
}

export function mountPuppet(host,model,flat){
  const {project,sceneApi,template,parts}=model,body=project.figure.body;
  const root=template.cloneNode(true),stage=root.querySelector('[data-preview-character]');
  root.dataset.puppet=body;host.append(root);
  // Both rigs swap the mouth node during expressions. Carry its editor
  // offset on the head wrapper so the jaw pivot and prop targets follow it.
  const lips=(project.mouth?.x || project.mouth?.y) && stage.querySelector('[data-mouth-style][transform]');
  if(lips){
    const wrap=lips.parentNode;
    wrap.setAttribute('transform',wrap.getAttribute('transform')+' '+lips.getAttribute('transform'));
    lips.removeAttribute('transform');
  }
  const L=puppetLandmarks(model,stage,body);
  if(flat)return mountStandingPose({root,stage,body,L,sceneApi,parts});
  const kids=[...stage.children];
  const figIdx=kids.findIndex(n=>n.dataset?.figure==='body'),fig=kids[figIdx];
  const clothNodes=kids.filter(n=>n.dataset?.figure==='clothes');
  const part=k=>fig.querySelector(`[data-figure-part="${body}:${k}"]`);
  // Older saves can paint the torso as a shirt. Never use its fill on exposed skin.
  const skin=part('head').querySelector(':scope > path').getAttribute('fill');
  const defs=svg('defs');root.prepend(defs);
  for(const d of stage.querySelectorAll(':scope > defs'))defs.append(...d.children);
  const uid='pz'+Math.random().toString(36).slice(2,8);

  const pieces={};
  const group=(name,nodes)=>{const g=svg('g',{'data-rig':name});g.append(...nodes);pieces[name]=g;return g;};
  // Split head artwork only where clothing interrupts it. Each run still
  // follows the same head matrix, independently of the garment's own bone.
  const planes=new Map(clothNodes.map(node=>[node,[]]));
  const headRuns=[];
  function headOrder(nodes,base){
    const order=[];
    let run;
    for(const node of nodes){
      if(node.tagName==='defs')continue;
      if(planes.has(node)){order.push(planes.get(node));run=null;continue;}
      if(!run){
        const name=pieces[base]?base+'-'+headRuns.length:base;
        run=group(name,[]);headRuns.push(name);order.push(name);
      }
      run.append(node);
    }
    if(!pieces[base]){group(base,[]);headRuns.push(base);order.push(base);}
    return order;
  }
  const rearOrder=headOrder(kids.slice(0,figIdx),'headBack');
  const frontOrder=headOrder(kids.slice(figIdx+1),'headFront');
  const headFront=kids.slice(figIdx+1).filter(n=>n.tagName!=='defs' && !n.dataset?.figure);
  const mouthIdx=headFront.findIndex(n=>n.querySelector?.('[data-category="mouth"]') || n.dataset?.category==='mouth');
  const torsoNode=part('torso'),headNode=part('head');
  group('headSkin',[headNode]);
  group('torso',[torsoNode]);group('neck',[part('neck')]);
  const mouthWrap=mouthIdx>=0?headFront[mouthIdx]:null;

  // 横切肢体：切线贴合关节圆直径（微缩 0.3px 藏入圆片内），大角度弯折也不鼓出棱角。
  function cut(m,at,side,overlap){
    const a=m.axis*Math.PI/180,u=[Math.cos(a),Math.sin(a)],n=[-u[1],u[0]],B=400,s=side==='prox'?-1:1,o=side==='prox'?overlap:-overlap;
    const e=[at[0]+u[0]*o,at[1]+u[1]*o];
    return [[e[0]+n[0]*B,e[1]+n[1]*B],[e[0]-n[0]*B,e[1]-n[1]*B],[e[0]-n[0]*B+u[0]*B*s,e[1]-n[1]*B+u[1]*B*s],[e[0]+n[0]*B+u[0]*B*s,e[1]+n[1]*B+u[1]*B*s]];
  }
  const poly=P=>'M'+P.map(p=>p.join(',')).join('L')+'Z';
  // The static scene can outline a subset of its children. Rebuild these
  // silhouettes on the moving bones instead of moving the static copies.
  for(const layer of [fig,...clothNodes]){
    const ink=layer.querySelector(':scope > [data-partial-outline]');
    if(!ink)continue;
    layer.setAttribute('filter',ink.getAttribute('filter'));
    ink.remove();
    // These IDs belonged to the static outline. Both halves of a split
    // piece would otherwise retain the same ID on their outermost node.
    for(const piece of layer.children)if(piece.id.startsWith('studio-ink-part-'))piece.removeAttribute('id');
  }
  const skinInk=fig.getAttribute('filter');
  const clothInk=clothNodes.find(n=>n.hasAttribute('filter'))?.getAttribute('filter');
  // petScene already sorted every piece and its trims by plane and layer.
  // Movement and paint order are independent: only merge adjacent pieces
  // that follow the same bone. In particular, a coat tail stays behind skin.
  const attachments=[],sleeveLayers=new Map(),panelOwners=new Map(),glassCuts=new Map();
  const limbRuns=new Map();
  // A sleeve upload can contain either arm or both in one image. Bind the
  // visible halves once, in body space, without duplicating the source image.
  // A whole coat may have a continuous front, so never split it this way.
  function* clothingPanels(layer){
    for(const piece of [...layer.children]){
      const host=piece.dataset.trimHost;
      const meta=parts.get(host || piece.dataset.figurePart);
      if(!meta?.customArt || meta.slot!=='sleeve'){
        yield {piece,meta,host};
        continue;
      }
      const mid=L.hip[0],matrix=piece.transform.baseVal.consolidate()?.matrix || I();
      const [l,t,r,b]=meta.bounds;
      const corners=[[l,t],[r,t],[l,b],[r,b]].map(point=>pt(matrix,point));
      const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1]);
      const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys)-1,bottom=Math.max(...ys)+1;
      if(right<=mid || left>=mid){
        yield {piece,meta:{...meta,key:right<=mid?'left':'right'},host};
        continue;
      }
      const id=uid+'-sleeve-'+defs.children.length;
      piece.id=id;
      defs.append(piece);
      for(const [key,x,end] of [['left',left-1,mid],['right',mid,right+1]]){
        const clip=svg('clipPath',{id:id+'-'+key});
        clip.append(svg('rect',{x,y:top,width:end-x,height:bottom-top}));
        defs.append(clip);
        const half=svg('g',{'clip-path':'url(#'+clip.id+')'});
        half.append(svg('use',{href:'#'+id}));
        yield {piece:half,meta:{...meta,key},host};
      }
    }
  }
  for(const layer of clothNodes){
    const order=planes.get(layer);
    const back=['clothesBack','clothesTail','clothesCrown','clothesBackAccessory'].includes(layer.dataset.figurePlane);
    let run;
    for(const {piece,meta,host} of clothingPanels(layer)){
      const side=meta?.key==='left'?'L':meta?.key==='right'?'R':null;
      const skinHost=host?.startsWith(body+':')?host.split(':')[1]:null;
      const target=meta?.skinPart || meta?.sockLeg || skinHost;
      const limb=meta?.slot==='sleeve' && side?'arm'+side:/^(arm|leg)[LR]$/.test(target)?target:null;
      let bone='torso';
      if(limb)bone=limb+'s';
      else if(meta?.headAttach || ['headwear','face'].includes(meta?.slot) || skinHost==='head')bone='headSkin';
      else if(meta?.trouserLeg && side)bone='trouser'+side;
      else if(['sock','shoe'].includes(meta?.slot) && side)bone='shoe'+side;
      if(run?.bone!==bone){
        const base=bone==='torso'?(back?'tailBack':'clothes'):
          bone==='headSkin'?'headAccessory':bone;
        const name=pieces[base]?base+'-'+Object.keys(pieces).length:base;
        const fabric=group(name,[]);
        run={bone,fabric,items:[],back};
        order.push(name);
        if(limb){
          if(!limbRuns.has(limb))limbRuns.set(limb,[]);
          limbRuns.get(limb).push(run);
        }else{
          attachments.push([name,bone]);
          if(clothInk){
            fabric.dataset.outlineGroup='clothes';
            fabric.setAttribute('filter',clothInk);
          }
        }
      }
      if(limb)run.items.push({piece,meta,host});
      else run.fabric.append(piece);
    }
  }
  for(const [name] of attachments)excludeFromOutline(pieces[name]);
  const lowerBody=fig.querySelector('[data-special-body]');
  if(lowerBody)group('legLp',[lowerBody]);
  for(const k of lowerBody?['armL','armR']:['armL','armR','legL','legR']){
    const m=L[k],node=part(k),copy=node.cloneNode(true),arm=k.startsWith('arm');
    isolatePetIds(copy);
    const glass=node.dataset.glassLeg==='true';
    if(glass)glassCuts.set(k,{});
    for(const side of ['prox','dist']){
      const clip=svg('clipPath',{id:`${uid}-${k}-${side}`,clipPathUnits:'userSpaceOnUse'});
      const edge=svg('path',{d:poly(cut(m,m.joint,side,glass ? .1 : .55))});
      if(glass)glassCuts.get(k)[side]=edge;
      clip.append(edge);defs.append(clip);
    }
    const upper=svg('g',{'clip-path':`url(#${uid}-${k}-prox)`});upper.append(node);
    const lower=svg('g',{'clip-path':`url(#${uid}-${k}-dist)`});lower.append(copy);
    const limbFill=node.querySelector(':scope > path').getAttribute('fill');
    const cap=svg('circle',{cx:m.joint[0],cy:m.joint[1],r:m.radius,fill:limbFill});
    const prox=svg('circle',{cx:m.prox[0],cy:m.prox[1],r:m.proxRadius*(arm?.96:.9),fill:limbFill});
    group(k+'p',glass?[]:[prox]);
    group(k+'1',[upper]);
    group(k+'j',glass?[]:[cap]);
    group(k+'2',[lower]);

    // Each run keeps its own place in the wardrobe while following both
    // segments and the joint. A short sleeve stays entirely on the upper arm.
    const shortIds=new Set(),layers=[];
    let jointClip;
    for(const {items,fabric,back} of limbRuns.get(k) || []){
      const top=upper.cloneNode(false),bottom=lower.cloneNode(false);
      const elbow=svg('g'),short=svg('g',{'data-short-sleeve':''});
      for(const {piece,meta,host} of items){
        const sleeve=meta?.slot==='sleeve';
        // An upload's transparent bounding box is not a painted shoulder.
        if(!host && !meta?.customArt){
          const face=piece.querySelector(':scope > path');
          const pose=piece.transform.baseVal.consolidate()?.matrix || I();
          if(!back){
            // Android WebView 134 still requires an SVGPoint here. Passing a
            // DOMPoint throws and makes every subsequent gesture rebuild the rig.
            const local=new DOMPoint(...m.prox).matrixTransform(pose.inverse());
            const point=root.createSVGPoint();
            point.x=local.x;
            point.y=local.y;
            if(face.isPointInFill(point))prox.setAttribute('fill',face.getAttribute('fill'));
          }
          if(sleeve){
            const axis=m.axis*Math.PI/180,length=face.getTotalLength();
            let lengthBelowElbow=0;
            // Keep exactly the same 48 samples for short sleeves. Visit
            // opposing points first and stop once a long sleeve is certain.
            for(let step=0;step<48 && lengthBelowElbow<m.forearm*.48;step++){
              const i=(step>>1)+(step%2)*24;
              const {x,y}=face.getPointAtLength(i*length/48).matrixTransform(pose);
              lengthBelowElbow=Math.max(lengthBelowElbow,(x-m.joint[0])*Math.cos(axis)+(y-m.joint[1])*Math.sin(axis));
            }
            if(lengthBelowElbow<m.forearm*.48)shortIds.add(meta.id);
          }
        }
        if(sleeve && shortIds.has(meta.id)){short.append(piece);continue;}
        if(!glass && (!host || sleeve || host===body+':'+k)){
          const overlay=piece.cloneNode(true);isolatePetIds(overlay);elbow.append(overlay);
        }
        const twin=piece.cloneNode(true);isolatePetIds(twin);
        top.append(piece);bottom.append(twin);
      }
      if(elbow.childElementCount){
        if(!jointClip){
          const id=uid+'-'+k+'-joint',clip=svg('clipPath',{id}),patch=cap.cloneNode();
          if(arm)patch.setAttribute('r',m.radius*1.12);
          clip.append(patch);defs.append(clip);
          jointClip='url(#'+id+')';
        }
        elbow.setAttribute('clip-path',jointClip);
      }
      const panels=[['1',top],['j',elbow],['2',bottom],['1',short]].filter(([,panel])=>panel.childElementCount);
      const flowers=clothInk?extractFlowerPanels(panels):[];
      const ink=flowers.length?svg('g'):fabric;
      if(clothInk){
        ink.dataset.outlineGroup='clothes';
        ink.setAttribute('filter',clothInk);
      }
      ink.append(...panels.map(([,panel])=>panel));
      if(flowers.length)fabric.append(ink,...flowers.map(([,panel])=>panel));
      layers.push(...panels,...flowers);
      if(!arm)for(const [,panel] of [...panels,...flowers])panelOwners.set(panel,panel.parentNode);
    }
    if(layers.length)sleeveLayers.set(k,layers);
  }
  fig.remove();
  stage.remove();
  const world=svg('g',{'data-world':''});root.append(world);
  const midPropLayer=svg('g',{'data-mid-props':''});
  const propLayer=svg('g',{'data-props':''});
  world.append(...Object.values(pieces));
  // An individual sleeve print can now cover both arm segments and the joint.
  shareFigureImages(root);
  isolatePetIds(root);

  // A straight leg uses one transform from hip to ankle. Draw its uncut
  // artwork once, preserving the sock opening, prints and the calf contour.
  // Restore the two clipped halves only for articulated poses.
  const legs=lowerBody?[]:['legL','legR'].map(k=>{
    const upper=[pieces[k+'1'],pieces[k+'j']];
    const lower=[pieces[k+'2'].firstElementChild];
    for(const [bone,panel] of sleeveLayers.get(k) || [])(bone==='2'?lower:upper).push(panel);
    const clips=lower.map(n=>n.getAttribute('clip-path'));
    const glass=glassCuts.get(k);
    let straight=false,lastBend,lastThigh,lastCalf;
    return p=>{
      const [,bend=0,thigh=1,calf=1]=p[k] || [];
      const next=!p.clip && (!!p.footsteps || (!bend && thigh===1 && calf===1));
      // Translucent limbs cannot hide a seam with an opaque joint or an
      // overlapping print. Meet on the bend bisector in stretched space.
      if(glass && !next && (bend!==lastBend || thigh!==lastThigh || calf!==lastCalf)){
        const half=mirror(k)*bend*Math.PI/360,[x,y]=L[k].joint;
        const tilt=stretch=>Math.atan2(Math.sin(half),stretch*Math.cos(half))*180/Math.PI;
        glass.prox.setAttribute('transform',`rotate(${tilt(thigh)} ${x} ${y})`);
        glass.dist.setAttribute('transform',`rotate(${-tilt(calf)} ${x} ${y})`);
        lastBend=bend;lastThigh=thigh;lastCalf=calf;
      }
      if(straight===next)return;
      straight=next;
      for(const n of upper)n.style.display=straight?'none':'';
      lower.forEach((n,i)=>straight?n.removeAttribute('clip-path'):n.setAttribute('clip-path',clips[i]));
    };
  });

  // isolatePetIds 会给 defs 里的 id 加前缀，取出真实前缀供动态引用的 clipPath / filter 使用。
  // Body bones have to move independently. Composite their alpha once
  // under the pose, without tracing elbows, knees or the hair on top.
  const silhouette=skinInk?svg('g',{'data-outline-group':'skin','pointer-events':'none'}):null;
  const shadows=[];
  if(silhouette){
    const contour=defs.querySelector('filter[id$="studio-outline-skin"]');
    contour.lastElementChild.replaceWith(svg('feComposite',{in:'edge',in2:'SourceAlpha',operator:'out'}));
    silhouette.setAttribute('filter','url(#'+contour.id+')');
    for(const [name,bone] of Object.entries(pieces)){
      if(!['headSkin','torso','neck'].includes(name) && !/^(leg|arm)[LR][pj123]$/.test(name))continue;
      if(glassCuts.has(name.slice(0,-1)))continue;
      const source=name==='headSkin'?headNode:name==='torso'?torsoNode:bone;
      source.id ||= uid+'-skin-'+name;
      const link=svg('use',{href:'#'+source.id});
      silhouette.append(link);
      shadows.push({name,link,attached:source!==bone});
    }
  }
  const fringe=headRuns.map(key=>pieces[key].querySelector('[id$="studio-fronthair"]')).find(Boolean);
  const fringeRest=fringe?.getAttribute('transform')||'';
  const gaze=gazeFor(root);
  function display(node,visible){
    const value=visible?'':'none';
    if(node.style.display!==value)node.style.display=value;
  }
  const editorMouth=mouthWrap?.querySelector('[data-category="mouth"]');
  const mouthStyles=new Map();
  let shownMouth=editorMouth;
  // Only the visible mouth may participate in speech animation and queries.
  function toggleMouth(node,visible){
    display(node,visible);
    for(const [name,value] of mouthStyles.get(node)){
      if(visible)node.setAttribute(name,value);
      else node.removeAttribute(name);
    }
  }
  function rememberMouth(node){
    mouthStyles.set(node,['data-category','data-mouth-style','data-motion-mouth']
      .filter(name=>node.hasAttribute(name)).map(name=>[name,node.getAttribute(name)]));
    return node;
  }
  if(editorMouth)rememberMouth(editorMouth);
  const expressions=new Map();
  const eyesOnStage=[...root.querySelectorAll('[data-eye]')];
  let lastEyes,lastMouth, movingMouth, mouthPose;
  function openJaw(jaw){
    movingMouth.setAttribute('transform','translate(0 '+(308*(1-jaw))+') scale(1 '+jaw+') '+mouthPose);
  }
  function face({eyes='open',mouth='mouth_01',restMouth=false,jaw}){
    if(eyes!==lastEyes){
      lastEyes=eyes;
      for(const eye of eyesOnStage){
        setEyeClosed(eye,false);
        eye.style.transform='';
        if(['soft','squeeze','happy'].includes(eyes))eyeLine(eye,eyes);
      }
    }
    const key=restMouth?'rest':mouth+'|'+(jaw!=null);
    if(key===lastMouth){
      if(movingMouth)openJaw(jaw);
      return;
    }
    lastMouth=key;
    if(mouthWrap){
      let next=restMouth?editorMouth:expressions.get(key);
      if(!next && !restMouth){
        next=rememberMouth(mouth==='none'?svg('g',{'data-category':'mouth'}):sceneApi.drawMotionMouth(mouth));
        expressions.set(key,next);
        if(editorMouth)editorMouth.after(next);else mouthWrap.append(next);
      }
      if(shownMouth!==next){
        if(shownMouth)toggleMouth(shownMouth,false);
        if(next)toggleMouth(next,true);
        shownMouth=next;
      }
      movingMouth=jaw!=null && !restMouth ? next : null;
      if(movingMouth){
        mouthPose=next._restPose??=(next.getAttribute('transform')||'');
        openJaw(jaw);
      }
    }
  }

  const clipCache=new Map();
  function worldClip(y,dir='above'){
    const id=uid+'-ledge-'+dir+Math.round(y);
    if(!clipCache.has(id)){
      const c=svg('clipPath',{id,clipPathUnits:'userSpaceOnUse'});
      c.append(dir==='above'?svg('rect',{x:-2000,y:-2000,width:4472,height:2000+y}):svg('rect',{x:-2000,y,width:4472,height:4000}));
      defs.append(c);clipCache.set(id,c);
    }
    return 'url(#'+id+')';
  }

  // 正向运动学。角度以「屏幕左侧那条肢体」为准，右侧自动镜像：
  // 手臂正值 = 向外/向上抬，负值 = 向身体内侧收；腿正值 = 向外撇。
  const mirror=k=>k.endsWith('R')?-1:1;
  function solve(p){
    const local={},lm={};
    const R0=I();
    let T=rotAt(R0,L.waist,p.lean||0);
    const headBase=p.headY || p.headX ? T.translate(p.headX||0,p.headY||0) : T;
    const H=rotAt(headBase,L.neck,p.head||0);
    local.torso=T;local.neck=T;
    local.headSkin=H;for(const key of headRuns)local[key]=H;
    for(const k of ['armL','armR','legL','legR']){
      const arm=k.startsWith('arm'),m=L[k],base=arm?T:R0;
      if(!arm && p.footsteps){
        // Keep a single fabric coordinate system from hip to sole. Sliding
        // the shin under the thigh used to repeat a band at the knee.
        const [stride,lift]=p.footsteps[k];
        const dx=m.distal[0]-m.prox[0],dy=m.distal[1]-m.prox[1];
        const x=dx+stride-p.root.x,y=L.ground-lift-m.prox[1]-p.root.y;
        const angle=(Math.atan2(y,x)-Math.atan2(dy,dx))*180/Math.PI;
        const hip=rotAt(R0,m.prox,angle);
        const leg=along(hip,m.prox,Math.atan2(dy,dx)*180/Math.PI,Math.hypot(x,y)/Math.hypot(dx,dy));
        const end=pt(hip,m.distal),tip=pt(leg,m.distal);
        local[k+'p']=local[k+'1']=local[k+'j']=local[k+'2']=leg;
        local['shoe'+k.slice(-1)]=I().translate(tip[0]-end[0],tip[1]-end[1]).multiply(hip);
        lm[k]={joint:pt(leg,m.joint),tip};
        continue;
      }
      const [a1=0,a2=0,f1=1,f2=1]=p[k]||[];
      const s=mirror(k);
      const S=rotAt(base,m.prox,a1*s);
      local[k+'p']=S;
      local[k+'1']=along(S,m.prox,m.axis,f1);
      const off=(1-f1)*m.len1,ar=m.axis*Math.PI/180;
      const Ej=off===0?S:S.translate(-Math.cos(ar)*off,-Math.sin(ar)*off);
      local[k+'j']=Ej;
      const Er=rotAt(Ej,m.joint,a2*s);

      const E=along(Er,m.joint,m.axis,f2);
      if(!arm && E===Er)local['shoe'+k.slice(-1)]=Er;
      else if(!arm){
        const contact=pt(E,m.distal),original=pt(Er,m.distal);
        local['shoe'+k.slice(-1)]=I().translate(contact[0]-original[0],contact[1]-original[1]).multiply(Er);
      }
      local[k+'2']=E;
      if(arm){
        const d=(f2-1)*m.forearm;
        const Ew=d===0?Er:Er.translate(Math.cos(ar)*d,Math.sin(ar)*d);
        lm[k]={joint:pt(Ej,m.joint),wrist:pt(Ew,m.wrist),tip:pt(Ew,m.distal)};
      }else{
        lm[k]={joint:pt(Ej,m.joint),tip:pt(E,m.distal)};
      }
    }
    // Long pants cover the top of the shoe. Keep each leg one continuous
    // panel from hip to ankle, with no seam at the animated knee.
    for(const side of ['L','R']){
      if(!pieces['trouser'+side])continue;
      const k='leg'+side,{prox,distal}=L[k],foot=lm[k].tip;
      const angle=([x,y])=>Math.atan2(y-prox[1],x-prox[0])*180/Math.PI;
      const hip=rotAt(I(),prox,angle(foot)-angle(distal));
      local['trouser'+side]=along(hip,prox,angle(distal),dist(foot,prox)/dist(distal,prox));
    }
    for(const [name,bone] of attachments)local[name]=local[bone];
    lm.hip=L.hip;lm.seat=pt(T,L.seat);lm.crown=pt(H,L.crown);lm.chin=pt(H,L.chin);
    lm.hands=lerp(lm.armL.tip,lm.armR.tip,.5);
    lm.knees=lerp(lm.legL.joint,lm.legR.joint,.5);
    lm.ground=[L.hip[0],L.ground];
    lm.feet=[(lm.legL.tip[0]+lm.legR.tip[0])/2,Math.max(lm.legL.tip[1],lm.legR.tip[1])];
    // One continuous lower body. Follow the pose's waist-to-ground distance
    // when landing or walking, without slicing it at either human knee.
    if(lowerBody){
      const waist=L.waist[1],height=Math.max(1,L.ground-waist);
      const scale=clamp((lm.feet[1]-waist)/height,.68,1.2);
      local.legLp=R0.translate(0,waist).scale(1,scale).translate(0,-waist);
      lm.feet=[L.hip[0],waist+height*scale];
    }
    const rt=p.root||{};
    let R=I().translate(rt.x||0,rt.y||0);
    if(p.plant && !p.footsteps)R=R.translate(0,L.ground-lm.feet[1]);
    const pivot=typeof rt.pivot==='string'?lm[rt.pivot]:rt.pivot || L.hip;
    if(rt.rot)R=rotAt(R,pivot,rt.rot);
    if(rt.flip)R=R.translate(L.hip[0],0).scale(-1,1).translate(-L.hip[0],0);
    if(rt.sy && rt.sy!==1)R=R.translate(0,L.ground).scale(1/rt.sy,rt.sy).translate(0,-L.ground);
    if(R.isIdentity)return {W:local,lm,R,H,T,localH:H,localT:T};
    // The head, accessories, clothes and unbent legs share their matrices.
    const W={},worldMatrices=new Map();
    for(const [k,m] of Object.entries(local)){
      let composed=worldMatrices.get(m);
      if(!composed){composed=R.multiply(m);worldMatrices.set(m,composed);}
      W[k]=composed;
    }
    const out={};for(const [k,v] of Object.entries(lm))out[k]=Array.isArray(v)?pt(R,v):Object.fromEntries(Object.entries(v).map(([kk,vv])=>[kk,pt(R,vv)]));
    return {W,lm:out,R,H:W.headSkin,T:W.torso,localH:H,localT:T};
  }

  // 默认顺序：四肢整条都在躯干后面，皮肤自然融合不断缝。
  const defaultOrder=[
    ...rearOrder.flat(),
    'legLp',...(lowerBody?[]:['legL1','legLj','legL2','legRp','legR1','legRj','legR2']),
    'armLp','armL1','armLj','armL2','armRp','armR1','armRj','armR2',
    'torso','neck','headSkin',...frontOrder.flat(),
  ];

  // Keep the actual sleeves, prints and shoulders in their original paint
  // order. Reparenting them during a drag invalidates the surrounding chat.
  const armBones=defaultOrder.filter(name=>name.startsWith('arm')).map(name=>pieces[name]);
  let showingPalms;
  const arms=['armL','armR'];
  function gestureHands(p,sol){
    // Drive the swap and the hand offsets from the same lift curve. Sleeves
    // only return once the wrists have reached their resting position.
    const lift=p.pawLift??1;
    if(lift<=0)return null;
    if(typeof p.grip==='function')return p.grip(sol.lm);
    if(p.grip && lift===1)return p.grip;
    const raised=arms.map(k=>{
      if(p.pawLift!=null)return p.raised?.includes(k)??true;
      const [shoulder=0,elbow=0]=p[k]||[];
      return p.raised?.includes(k) || shoulder>14 || shoulder+elbow>24;
    });
    if(!raised.some(Boolean))return null;
    return arms.map((k,i)=>{
      const hand=sol.lm[k],center=lerp(hand.wrist,hand.tip,.4);
      if(p.grip)return lerp(center,p.grip[i],lift);
      if(raised[i])return lerp(center,sol.lm.chin,(raised.every(Boolean)?.19:.04)*lift);
      // A relaxed companion paw rests against the waist, not in mid-air.
      return lerp(center,sol.lm.hip,.34*lift);
    });
  }
  const grips=svg('g');
  const palms=arms.map(()=>{
    const holder=svg('g');
    holder.append(paw(skin,0,0,body==='01'?21:19));
    grips.append(holder);
    return holder;
  });
  if(silhouette){
    grips.id=uid+'-grips';
    shadows.push({name:'grips',link:svg('use',{href:'#'+grips.id})});
  }
  const groundShadow=svg('ellipse',{cy:L.ground+3,ry:9,fill:'rgba(90,55,70,.16)'});
  function applyTransform(node,matrix){
    setIfChanged(node,'transform',matrix.toString());
  }
  // Once planted, the floating idle pose changes only the head and eyes.
  // Include every head-mounted accessory and the separate skin outline.
  const headLayers=[pieces.headSkin,...headRuns.map(key=>pieces[key])];
  for(const [name,bone] of attachments)if(bone==='headSkin')headLayers.push(pieces[name]);
  for(const {name,link} of shadows)if(name==='headSkin')headLayers.push(link);
  function glance(p){
    const head=rotAt(I(),L.neck,p.head);
    for(const layer of headLayers)applyTransform(layer,head);
    face(p);
    gaze(p.gaze);
  }
  function apply(p){
    const sol=solve(p);
    for(const updateLeg of legs)updateLeg(p);
    const grip=gestureHands(p,sol);
    if(showingPalms!==!!grip){
      showingPalms=!!grip;
      for(const limb of armBones)limb.style.display=grip?'none':'';
      grips.style.display=grip?'':'none';
      grips.toggleAttribute('data-sticker-grip',showingPalms);
    }
    // The hidden sleeves only need their transforms when they return.
    for(const [k,m] of Object.entries(sol.W))if(pieces[k] && !(grip && k.startsWith('arm')))applyTransform(pieces[k],m);
    for(const [arm,panels] of sleeveLayers){
      if(grip && arm.startsWith('arm'))continue;
      for(const [bone,panel] of panels)applyTransform(panel,sol.W[arm+bone]);
    }
    const order=p.order?p.order.filter(n=>pieces[n]):defaultOrder;
    const clipped=new Set(p.clip?.parts || []);
    const wrapClip=(node,name)=>{
      if(p.clip && (clipped.size?clipped.has(name):!(p.clip.keep||[]).includes(name))){
        let w=node._clipWrap;if(!w){w=node._clipWrap=svg('g',{});}
        w.setAttribute('clip-path',worldClip(p.clip.y,p.clip.dir));w.append(node);return w;
      }
      return node;
    };

    const children=[groundShadow];
    const planted=p.shadow!==false && p.plant;
    display(groundShadow,planted);
    if(planted){
      const lift=Math.max(0,-(p.root?.y||0));
      const sc=Math.max(.45,1-lift/140);
      const cx=String(L.hip[0]+(p.root?.x||0)),rx=String(52*sc);
      if(groundShadow.getAttribute('cx')!==cx)groundShadow.setAttribute('cx',cx);
      if(groundShadow.getAttribute('rx')!==rx)groundShadow.setAttribute('rx',rx);
    }
    if(silhouette){
      for(const {name,link,attached} of shadows){
        const visible=name==='grips'?!!grip:order.includes(name) && !(grip && name.startsWith('arm'));
        display(link,visible);
        if(attached)applyTransform(link,sol.W[name]);
        if(p.clip && (clipped.size?clipped.has(name):!(p.clip.keep||[]).includes(name))){
          const holder=wrapClip(link,name);
          silhouette.append(holder);
        }else if(link.parentNode!==silhouette)silhouette.append(link);
      }
    }
    const anchorAfterSkirt=order[order.indexOf('headFront')-1];
    for(const name of order){
      if(silhouette && name==='legLp')children.push(silhouette);
      children.push(wrapClip(pieces[name],name));
      if(name==='legL2' || name==='legR2'){
        const leg=name.slice(0,-1);
        for(const [bone,panel] of sleeveLayers.get(leg) || []){
          const part=leg+bone;
          const needsClip=p.clip && (clipped.size?clipped.has(part):!(p.clip.keep||[]).includes(part));
          const holder=panelOwners.get(panel);
          if(needsClip)holder.append(wrapClip(panel,part));
          else if(panel.parentNode!==holder)holder.append(panel);
        }
      }
      if(name===anchorAfterSkirt && p.midProps && !grip)children.push(midPropLayer);
    }
    if(grip){
      // Match the smaller resting palm at the two ends of a lift.
      const size=p.pawLift==null?1:.68+.32*Math.min(1,p.pawLift*2);
      palms.forEach((node,i)=>{
        const [x,y]=grip[i];
        node.setAttribute('transform','translate('+x+' '+y+') rotate('+(i?14:-14)+') scale('+size+')');
      });
      if(p.midProps)children.push(midPropLayer);
    }
    children.push(grips,propLayer);
    // Keep the live SVG, its filters and clothing references mounted between pose changes.
    if(world.childElementCount!==children.length || children.some((node,i)=>world.children[i]!==node)){
      // Raising or lowering the paws must leave the face, masks and clothes
      // attached. Remove obsolete wrappers before inserting the missing bones.
      const wanted=new Set(children);
      for(const node of [...world.children])if(!wanted.has(node))node.remove();
      let cursor=world.firstElementChild;
      for(const node of children){
        if(node===cursor)cursor=cursor.nextElementSibling;
        else world.insertBefore(node,cursor);
      }
    }
    face(p);
    gaze(p.gaze);
    if(fringe){
      const value='translate(0 '+(p.fringe||0)+') '+fringeRest;
      if(fringe.getAttribute('transform')!==value)fringe.setAttribute('transform',value);
    }
    const middle=p.midProps?.(sol,L) || [];
    const front=p.props?.(sol,L,propLayer.firstElementChild) || [];
    // Pose effects can draw directly over the face even without an eye or mouth node.
    if(!project.hideFace && !project.hiddenFeatures?.effects && p.faceProps)front.push(...p.faceProps(sol,L,propLayer.lastElementChild));
    syncProps(midPropLayer,middle);
    // Retain the two small lift marks through the landing. A later prop
    // still takes their place through the normal reconciliation path.
    const park=!front.length && propLayer.firstElementChild?.hasAttribute('data-lift-lines');
    display(propLayer,!park);
    if(!park)syncProps(propLayer,front);
    return sol;
  }
  // First squeezing the eyes during a lift would otherwise force layout
  // after writing all the joint transforms. Measure during idle preparation.
  function prepareEyes(){for(const eye of eyesOnStage)measureStickerEye(eye);}
  return {root,L,apply,glance,solve,body,skin,prepareEyes};
}
