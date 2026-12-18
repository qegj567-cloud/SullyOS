// Render saved pre-redesign eyes without fitting the lids or recentering the iris.
// Old hand-painted highlights use each side's own iris-relative coordinates.
import {clippedImage} from './partImages.js';
import {belowOutline,sampleRings,smoothEdge,warpPath} from './curves.js';
import {matchesHair,baseColor,bendPoint,drawPiece,pose,roundedPath,shapedPath,shineNames,svg,units} from './geometry.js';
import {deformContour,eyeContour} from './contour.js';
import {irisPaint,shineSymbol} from './eyeArt.js';
import {sullyParts} from './sullyParts.js';
import {sullyInk,sullyIris,edgeAt} from './eyes.js';

const eyeLights={
  "ink-cross":{"name":"十字亮纹","right":"M0.368 0.244 0.428 0.244 0.465 0.291 0.479 0.362 0.561 0.362 0.605 0.409 0.605 0.457 0.591 0.488 0.509 0.528 0.531 0.827 0.524 0.866 0.487 0.906 0.435 0.906 0.398 0.858 0.368 0.551 0.294 0.543 0.265 0.52 0.257 0.496 0.279 0.433 0.346 0.402 0.339 0.283Z","left":"M0.594 0.244 0.624 0.244 0.66 0.268 0.66 0.409 0.719 0.433 0.741 0.465 0.749 0.504 0.741 0.528 0.712 0.551 0.638 0.551 0.609 0.866 0.58 0.906 0.528 0.913 0.484 0.874 0.477 0.843 0.499 0.528 0.455 0.52 0.41 0.48 0.403 0.417 0.418 0.386 0.455 0.362 0.528 0.362 0.55 0.283Z"},
  "ink-heart":{"name":"爱心","right":"M0.261 0.354 0.365 0.362 0.409 0.386 0.431 0.417 0.513 0.362 0.631 0.362 0.683 0.417 0.691 0.543 0.616 0.646 0.528 0.701 0.461 0.724 0.416 0.724 0.313 0.685 0.231 0.614 0.187 0.535 0.194 0.417 0.231 0.37Z","left":"M0.4 0.354 0.495 0.362 0.547 0.394 0.561 0.417 0.664 0.354 0.745 0.354 0.775 0.37 0.811 0.417 0.811 0.559 0.716 0.669 0.591 0.724 0.547 0.724 0.444 0.685 0.355 0.606 0.319 0.543 0.326 0.417 0.355 0.378Z"},
  "ink-stroke":{"name":"短竖光","right":"M0.414 0.307 0.466 0.315 0.496 0.378 0.503 0.583 0.489 0.622 0.466 0.638 0.407 0.63 0.385 0.591 0.377 0.346Z","left":"M0.548 0.315 0.6 0.315 0.629 0.346 0.622 0.598 0.578 0.646 0.533 0.638 0.504 0.591 0.511 0.386 0.526 0.339Z"},
  "ink-mark":{"name":"感叹号","right":"M0.37 0.299 0.481 0.299 0.518 0.315 0.547 0.346 0.562 0.417 0.562 0.583 0.533 0.717 0.377 0.732 0.34 0.693 0.296 0.417 0.31 0.394 0.31 0.339 0.34 0.307ZM0.473 0.787 0.51 0.787 0.54 0.811 0.547 0.874 0.562 0.89 0.555 0.945 0.384 0.961 0.347 0.906 0.347 0.85 0.362 0.819 0.451 0.803Z","left":"M0.512 0.307 0.652 0.307 0.681 0.323 0.703 0.362 0.696 0.402 0.711 0.417 0.711 0.457 0.689 0.614 0.659 0.709 0.623 0.74 0.483 0.724 0.461 0.685 0.446 0.591 0.453 0.378 0.461 0.354ZM0.49 0.795 0.542 0.795 0.645 0.827 0.659 0.866 0.645 0.945 0.63 0.961 0.453 0.953 0.453 0.85Z"},
  "ink-diamond":{"name":"菱形星光","right":"M0.391 0.291 0.436 0.291 0.502 0.402 0.569 0.457 0.465 0.661 0.443 0.74 0.443 0.803 0.428 0.795 0.421 0.693 0.376 0.551 0.354 0.543 0.354 0.528 0.317 0.496 0.376 0.378Z","left":"M0.571 0.299 0.623 0.307 0.637 0.402 0.689 0.48 0.689 0.504 0.652 0.535 0.652 0.551 0.63 0.559 0.608 0.654 0.586 0.693 0.579 0.803 0.564 0.803 0.557 0.717 0.527 0.63 0.468 0.512 0.439 0.48 0.439 0.457 0.454 0.457 0.505 0.409Z"},
};

const originalShines=['01','02','03','05','06'];
// The old Sully glint was normalized against the authored 52 × 37 iris.
const glint=sullyParts.glint[0].d.trim();
eyeLights.sully={};
for(const side of ['left','right']){
  eyeLights.sully[side]=glint.replace(/(\d+)\s+(\d+)/g,(_,x,y)=>{
    const u=(x-154)/52;
    return (side==='left'?u:(206-x)/52)+','+(y-262)/37;
  });
}
function legacyCross(curve,fill='white'){
  const path='M-0.2,-1 L0.2,-1 0.2,-0.2 1,-0.2 1,0.2 0.2,0.2 0.2,1 -0.2,1 -0.2,0.2 -1,0.2 -1,-0.2 -0.2,-0.2 Z';
  return svg('path',{d:curve?roundedPath(path,[-1,-1,1,1],curve):path,fill});
}

// Eye positions use a 472 × 472 coordinate space.
function originalShineSwatch(code,side,catalog,bounds){
  const reference=catalog['eyes_'+code]?.find(s=>s.key===side+'-iris') || catalog.eyes_01.find(s=>s.key===side+'-iris');
  const [l,t,r,b]=reference.bounds,[x,y,right,bottom]=bounds;
  const crop=svg('svg',{x,y,width:right-x,height:bottom-y,viewBox:[l,t,r-l,b-t].join(' '),preserveAspectRatio:'none',overflow:'hidden'});
  const file='highlight-original-'+code;
  crop.append(svg('image',{href:'../../room3d/face/'+file+'.png',width:472,height:472}));
  return crop;
}
function drawnShineSwatch(style,side,[l,t,r,b],fill='white'){
  return svg('path',{d:eyeLights[style][side],transform:'translate('+l+' '+t+') scale('+(r-l)+' '+(b-t)+')',fill,'fill-rule':'evenodd'});
}
function eyeShine(layer,side,catalog,transform){
  const {edit,shape}=layer,style=edit.shine;
  if((!style || style==='none') && !edit.highlight)return null;
  const [l,t,r,b]=shape.bounds,w=r-l,h=b-t,cx=(l+r)/2,cy=(t+b)/2;
  const x=(edit.shineX || 0)+(side==='left'?1:-1)*(edit.shineIn || 0);
  const y=edit.shineY || 0,scale=(edit.shineSize ?? 100)/100;
  const sx=scale*(edit.shineWidth ?? 100)/100,sy=scale*(edit.shineHeight ?? 100)/100;
  const group=svg('g',{transform,'data-eye-shine':side,'pointer-events':'none'});
  const adjusted=svg('g',{transform:'translate('+(cx+x)+' '+(cy+y)+') rotate('+(edit.shineAngle || 0)+') scale('+sx+' '+sy+') translate('+(-cx)+' '+(-cy)+')'});
  if(Object.hasOwn(shineNames,style)){
    const symbol=style==='cross'?legacyCross(edit.shineCurve,edit.shineColor):shineSymbol(style,edit.shineCurve,edit.shineColor);
    symbol.setAttribute('transform','translate('+cx+' '+cy+') scale('+Math.min(w,h)*.16+')');
    adjusted.append(symbol);
  }else if(Object.hasOwn(eyeLights,style))adjusted.append(drawnShineSwatch(style,side,shape.bounds,edit.shineColor));
  else if(originalShines.includes(style))adjusted.append(originalShineSwatch(style,side,catalog,shape.bounds));
  if(edit.highlight)adjusted.append(svg('image',{href:edit.highlight,width:472,height:472}));
  group.append(adjusted);
  return group;
}

function sullyWhite(shape,edit){
  const {margin=0,flank=0,topHeight=0}=edit;
  if(!margin && !flank && !topHeight)return drawPiece('eyes',shape,{...edit,texture:null});
  const [l,t,r,b]=shape.bounds;
  const path=warpPath(shape.path,([x,y])=>{
    const u=(x-l)/(r-l)*2-1,v=clamp01((y-t)/(b-t));
    return [x+u*(margin+flank*.4*v*(1-v)),y-topHeight*(1-v)];
  });
  return drawPiece('eyes',{...shape,path},{...edit,texture:null});
}

const clamp01=n=>Math.max(0,Math.min(1,n));
const smooth=n=>{const t=clamp01(n);return t*t*(3-2*t);};
const outlines=new WeakMap();
function outline(shape){
  if(!outlines.has(shape))outlines.set(shape,sampleRings(shape.path));
  return outlines.get(shape);
}

const lastWhite=new Map();
function sclera(side,catalog,lid,white){
  const shape=white.shape;
  const fill=white.edit.color || baseColor(shape);
  const matrix=pose('eyes',shape,white.edit);
  const [l,,r,b]=shape.bounds,w=r-l,cx=(l+r)/2;

  const {margin=0,flank=0,topHeight=0}=white.edit;
  const lidMatrix=pose('eyes',lid.shape,lid.edit);
  const signature=[white.source,lid.source,lid.visible,lidMatrix.toString(),lid.edit.curve || 0,matrix.toString(),white.edit.curve || 0,margin,flank,topHeight].join('|');
  const node=svg('g',{'data-category':'eyes','data-piece':white.shape.key,transform:matrix.toString()});
  const previous=lastWhite.get(side);
  if(previous?.signature===signature && previous.shape===shape){
    node.append(svg('path',{d:previous.path,fill,'fill-rule':'evenodd'}));return node;
  }
  const source=catalog[white.source];
  const rim=source.find(s=>s.key===side+'-upper').edge;
  const yAt=x=>{
    const index=Math.max(0,Math.min(rim.length-1,Math.round(x-rim[0][0])));
    const neighbors=rim.slice(Math.max(0,index-3),index+4);
    return neighbors.reduce((sum,p)=>sum+p[1],0)/neighbors.length;
  };
  let anchor=null;
  if(lid.visible){
    const m=matrix.inverse().multiply(lidMatrix);
    const rings=outline(lid.shape).map(ring=>ring.map(([x,y])=>{
      const p=new DOMPoint(...bendPoint(x,y,lid.shape.bounds,lid.edit.curve || 0)).matrixTransform(m);
      return [p.x,p.y];
    }));
    const xs=rings.flat().map(p=>p[0]),x=(Math.min(...xs)+Math.max(...xs))/2;
    const y=edgeAt(rings,x,true);
    if(y!==null)anchor=[x,y-.2];
  }
  const left=Math.min(cx-2,l-margin,anchor?anchor[0]-1:Infinity);
  const right=Math.max(cx+2,r+margin,anchor?anchor[0]+1:-Infinity);
  const naturalTop=x=>yAt(l+(x-left)/(right-left)*w)-.75-topHeight;
  const attachment=anchor?anchor[1]-naturalTop(anchor[0]):0;
  const topY=x=>naturalTop(x)+(anchor?attachment*(1-smooth(Math.abs(x-anchor[0])/(w*.55))):0);
  const xs=Array.from({length:13},(_,i)=>left+(right-left)*i/12)
    .filter((x,i)=>i===0 || i===12 || !anchor || Math.abs(x-anchor[0])>1);
  if(anchor)xs.push(anchor[0]);
  const top=[...new Set(xs)].sort((a,b)=>a-b).map(x=>[x,topY(x)]);
  // Use the preset's resting lower contour. Moving the live pupil only moves its own artwork.
  const guide=source.find(s=>s.key===side+'-iris') || shape;
  const rings=outline(guide).map(ring=>ring.map(([x,y])=>bendPoint(x,y,guide.bounds,white.edit.curve || 0)));
  const guideXs=rings.flat().map(p=>p[0]),il=Math.min(...guideXs),iw=Math.max(...guideXs)-il;
  const bottom=Array.from({length:13},(_,i)=>{
    const x=il+iw*(.78-.56*i/12);
    return [x,edgeAt(rings,x,true) ?? b];
  });
  const A=top[0],D=top.at(-1),C=bottom[0],B=bottom.at(-1);
  const bow=flank/100;
  const sideCurve=(start,end,outward)=>{
    const width=Math.max(2,Math.abs(end[0]-start[0]));
    return [start[0]+outward*width*bow*.42,start[1]+(end[1]-start[1])*.56,end[0]+outward*width*(.38+bow*.35),end[1]];
  };
  const rightSide=sideCurve(D,C,1),leftSide=sideCurve(A,B,-1);
  const path=smoothEdge(top)+'C'+rightSide.join(' ')+' '+C.join(' ')+smoothEdge(bottom).replace('M','L')
    +'C'+[leftSide[2],leftSide[3],leftSide[0],leftSide[1],...A].join(' ')+'Z';
  lastWhite.set(side,{signature,shape,path});
  node.append(svg('path',{d:path,fill,'fill-rule':'evenodd'}));
  return node;
}

// Old works can inherit different source artwork on the two sides.
function eyePart(catalog, id, edits, key) {
  const side=key.split('-')[0], edit=edits[key] || {};
  const base=edits[side]?.frame || id || 'eyes_01';
  const source=edit.source || base;
  const native=catalog[source].find(shape=>shape.key===key);
  const shape=native || catalog.eyes_01.find(shape=>shape.key===key);
  return {source:native?source:'eyes_01',shape:eyeContour(key)?deformContour(shape,edit.contour,edit.contourNodes):shape,edit,visible:edit.visible ?? Boolean(native)};
}

const openingCache=new WeakMap();
function updateEyeOpening(eye,upper){
  const {shape,edit}=upper,m=pose('eyes',shape,edit);
  const signature=[m.a,m.b,m.c,m.d,edit.curve || 0].join('|');
  let cached=openingCache.get(shape);
  if(cached?.signature!==signature){
    const lash=shapedPath(shape,edit.curve);
    cached={signature,lash,opening:shape.closed?'':belowOutline(lash,m,4*units)};
    openingCache.set(shape,cached);
  }
  for(const path of eye.querySelectorAll('[data-opening-edge]')){
    if(path.getAttribute('d')!==cached.opening)path.setAttribute('d',cached.opening);
    path.setAttribute('transform','translate('+m.e+' '+m.f+')');
  }
  const ink=eye.querySelector('[data-opening-ink]');
  if(ink){
    ink.setAttribute('d',upper.visible && !shape.closed?cached.lash:'');
    ink.setAttribute('transform',m.toString());
  }
}

export function drawLegacyEyes(id, catalog, edits, keys, mainColor, hidden={}) {
  const result=svg('g',{id:'studio-eyes'});
  for(const side of ['left','right']){
    const only=keys?.find(key=>key.startsWith(side));
    if(keys && !only)continue;
    const part=kind=>eyePart(catalog,id,edits,side+'-'+kind);
    const assembly=eyePart(catalog,id,edits,side);
    const group=svg('g',{'data-eye':side,transform:pose('eyes',assembly.shape,assembly.edit).toString()});
    if(hidden.effects)group.setAttribute('data-hide-effects','');
    const openingId='eye-opening-'+side;
    const opening=svg('clipPath',{id:openingId,clipPathUnits:'userSpaceOnUse'});
    opening.append(svg('path',{'data-opening-edge':''}));
    const inside=svg('g',{'clip-path':'url(#'+openingId+')'});
    if(!hidden.eyes)group.append(opening,inside);
    let topShine;
    for(const kind of ['white','iris','lower','upper','lid','brow']){
      if(kind==='brow'?hidden.brows:hidden.eyes)continue;
      const layer=part(kind);
      if(!layer.visible || (only && only!==side && only!==layer.shape.key))continue;
      const shape=layer.shape;
      if(kind==='iris'){
        const {edit}=layer;
        const original=layer.source==='eyes_sully' && !edit.texture && (!edit.irisArt || edit.irisArt==='none');
        const node=drawPiece('eyes',shape,{...edit,texture:null,highlight:null});
        inside.append(node);
        const shine=eyeShine(layer,side,catalog,node.getAttribute('transform'));
        if(!original && !shine && !edit.texture && (!edit.irisArt || edit.irisArt==='none'))continue;
        const d=node.querySelector('path').getAttribute('d'),id='iris-surface-'+side;
        const clip=svg('clipPath',{id});clip.append(svg('path',{d,'clip-rule':'evenodd'}));
        node.append(clip);
        if(original)sullyIris(node,edit,side,id);
        if(edit.texture || (edit.irisArt && edit.irisArt!=='none')){
          const paint=svg('g',{'clip-path':'url(#'+id+')','pointer-events':'none'});
          if(edit.irisArt && edit.irisArt!=='none')paint.append(irisPaint(shape.bounds,edit.color));
          if(edit.texture)paint.append(svg('image',{href:edit.texture,width:472,height:472}));
          node.insertBefore(paint,node.querySelector('path[stroke]') || clip);
        }
        if(shine){
          shine.setAttribute('clip-path','url(#'+id+')');
          if(edit.shineOrder==='above')topShine=shine;else inside.append(shine);
        }
        continue;
      }
      if(kind!=='white'){
        const inherited=matchesHair(shape.key) && !layer.edit.color;
        const node=drawPiece('eyes',shape,inherited?{...layer.edit,color:mainColor}:layer.edit);
        if(inherited)node.querySelector(':scope > path,:scope > g[clip-path] > rect')?.setAttribute('data-inherit-hair','');
        if(layer.source==='eyes_sully' && kind==='upper' && !layer.edit.texture){
          const clip=svg('clipPath',{id:'sully-lash-'+side});
          clip.append(svg('path',{d:node.querySelector(':scope > path').getAttribute('d')}));
          const details=svg('g',{'clip-path':'url(#'+clip.id+')'});
          details.append(sullyInk(side,sullyParts.lid.slice(2)));
          node.append(clip,details);
        }
        group.append(node);
        continue;
      }
      const white=layer.source==='eyes_sully'?sullyWhite(shape,layer.edit):sclera(side,catalog,part('lid'),layer);
      clippedImage(white,white.querySelector('path').getAttribute('d'),layer.edit.texture,'white-image-'+side);
      inside.append(white);
    }
    if(topShine){
      // An over-lash highlight may cover the ink itself but cannot escape above it.
      const topId=openingId+'-with-ink',clip=svg('clipPath',{id:topId,clipPathUnits:'userSpaceOnUse'});
      clip.append(svg('path',{'data-opening-edge':''}),svg('path',{'data-opening-ink':''}));
      const over=svg('g',{'clip-path':'url(#'+topId+')'});over.append(topShine);
      group.append(clip,over);
    }
    if(!hidden.eyes)updateEyeOpening(group,part('upper'));
    result.append(group);
  }
  return result;
}
