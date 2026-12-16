import {stickerEyes} from './stickerInk.js';
import {clippedImage} from './partImages.js';
import {belowOutline,sampleRings, smoothEdge,warpPath} from './curves.js';
import {matchesHair,baseColor,bendPoint, drawPiece, effectiveEdit, pose, shapedPath, svg, units} from './geometry.js';
import {deformContour,eyeContour} from './contour.js';
import {irisPaint,eyeShine} from './eyeArt.js';
import {sullyParts} from './sullyParts.js';
import {eyeLights} from './drawnFinishes.js';
import {eyeProfile,extraEyeShape,faceTransform,eyeTransform} from './eyeProfiles.js';

// The expression artwork is already in head space. Split its ink into
// ordinary editable eye slots before applying the editor's pose matrices.
export function createSullyEyes(){
  const {iris,glint,lid,brows,sclera}=sullyParts;
  const shapes=[];
  const light={name:'Sully 星光'};
  for(const side of ['left','right']){
    const right=side==='right',mirror=x=>right?475-x:x;
    const path=({d})=>d.trim().replace(/(\d+)\s+(\d+)/g,(_,x,y)=>mirror(Number(x))+','+y);
    const add=(key,ink,[l,t,r,b],props={})=>{
      const shape={key:side+'-'+key,path:path(ink),bounds:right?[mirror(r),t,mirror(l),b]:[l,t,r,b],color:ink.fill,...props};
      shapes.push(shape);
      return shape;
    };
    const irisShape=add('iris',iris[0],[154,262,206,299],{color:iris[1].fill});
    const white=add('white',sclera[0],[138,258,211,300]);
    const upper=add('upper',lid[1],[117,244,216,276]);
    add('lid',lid[0],[163,240,211,259]);
    const brow=add('brow',brows[0],[143,218,207,240]);
    shapes.push({key:side,assembly:true,bounds:[upper.bounds[0],218,upper.bounds[2],300],
      path:white.path+upper.path+brow.path});
    const [l,t,r,b]=irisShape.bounds;
    light[side]=path(glint[0]).replace(/(\d+),(\d+)/g,(_,x,y)=>(x-l)/(r-l)+','+(y-t)/(b-t));
  }
  eyeLights.sully=light;
  return shapes;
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

function sullyInk(side,paths){
  const group=svg('g',{'pointer-events':'none'});
  if(side==='right')group.setAttribute('transform','translate(475 0) scale(-1 1)');
  for(const ink of paths)group.append(svg('path',ink));
  return group;
}

function sullyIris(node,edit,side,clipId){
  const [base,mid,low,rim]=sullyParts.iris;
  const color=edit.color || mid.fill;
  // Keep the exact original tones until a user picks another iris colour.
  const tint=(ink,target,weight)=>color===mid.fill?ink.fill:'#'+color.slice(1).match(/../g).map(value=>{
    const n=parseInt(value,16);
    return Math.round(n+(target-n)*weight).toString(16).padStart(2,'0');
  }).join('');
  node.querySelector(':scope > path').setAttribute('fill',tint(base,0,.4));
  const group=svg('g',{'clip-path':'url(#'+clipId+')','pointer-events':'none'});
  group.append(sullyInk(side,[{...mid,fill:color},{...low,fill:tint(low,255,.56)},rim]));
  node.append(group);
}

// Intersect the vector outline in its local axes. The contact uses the lid's
// lower edge and the white's top edge, including their actual transforms.
function edgeAt(rings,x,lower){
  let hit=lower?-Infinity:Infinity;
  for(const ring of rings){
    for(let i=1;i<ring.length;i++){
      const [ax,ay]=ring[i-1],[bx,by]=ring[i];
      if((ax<=x)===(bx<=x))continue;
      const y=ay+(by-ay)*(x-ax)/(bx-ax);
      hit=lower?Math.max(hit,y):Math.min(hit,y);
    }
  }
  return Number.isFinite(hit)?hit:null;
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

const lashColor='#48302d';
function skinColor(project){
  const {body,edits}=project.figure || {};
  return edits?.[body+':head']?.color || '#ffe8dc';
}
export function eyeColor(shape,edit,project){
  if(edit.color)return edit.color;
  if(project?.artVersion>=2){
    if(shape.key.endsWith('-iris') && edit.irisArt==='arc')return '#9c9c9c';
    if(/-(upper|lower)$/.test(shape.key))return lashColor;
    if(shape.key.endsWith('-lid')){
      const skin=skinColor(project);
      return '#'+skin.slice(1).match(/../g).map((c,i)=>
        Math.round(parseInt(c,16)*[.81,.67,.64][i]).toString(16).padStart(2,'0')).join('');
    }
  }
  return matchesHair(shape.key)?project?.hairColor || '#000000':baseColor(shape);
}

// A white is the opening under the current lash, not a second draggable eye.
// The top is clipped by updateEyeOpening. Keep the bowl on the resting iris
// rather than moving the whole socket when the user changes the gaze.
function automaticWhite(side,upper,iris){
  if(!upper.visible || upper.shape.closed || !iris.visible)return;
  const matrix=pose('eyes',upper.shape,upper.edit);
  const points=outline(upper.shape).flat().map(([x,y])=>{
    const [u,v]=bendPoint(x,y,upper.shape.bounds,upper.edit.curve || 0);
    return [matrix.a*u+matrix.c*v+matrix.e,matrix.b*u+matrix.d*v+matrix.f];
  });
  const xs=points.map(p=>p[0]),l=Math.min(...xs),r=Math.max(...xs),width=r-l;
  // In the reference, the white starts 22.4% in from the outer wing and
  // 8% in from the nose. Reverse the margins for a horizontally flipped lash.
  const wingOnLeft=(side==='left')!==Boolean(upper.edit.flipX);
  const left=l+width*(wingOnLeft ? .224 : .08),right=r-width*(wingOnLeft ? .08 : .224);
  const top=Math.min(...points.map(p=>p[1]))-1;
  const [il,,ir,bottom]=iris.shape.bounds;
  const midpoint=(il+ir)/2;
  const cx=Math.max(left,Math.min(right,midpoint));
  const rx=Math.max(0,Math.min((ir-il)*.19,cx-left,right-cx));
  const height=bottom-top;
  if(height<=0 || width<=0)return;
  const d='M'+left+','+top+'L'+right+','+top+
    'C'+right+','+(top+height*.72)+' '+(right-(right-cx)*.26)+','+bottom+' '+(cx+rx)+','+bottom+
    'L'+(cx-rx)+','+bottom+'C'+(left+(cx-left)*.26)+','+bottom+' '+left+','+(top+height*.72)+' '+left+','+top+'Z';
  const group=svg('g',{'data-category':'eyes','data-piece':side+'-white','pointer-events':'none'});
  group.append(svg('path',{d,fill:'#fff'}));
  return group;
}

// Measure the lash in the iris' local space, including any bend or rotation.
// Keep imported highlights on their original, hand-placed image transform.
export function positionedShine(iris,side,catalog,transform,project,upper){
  const {shape,edit}=iris;
  if(!(project?.artVersion>=2) || !edit.shine || edit.shine==='none' || edit.highlight)
    return eyeShine(iris,side,catalog,transform);
  const [l,t,r,b]=shape.bounds;
  const inward=(side==='left')!==Boolean(edit.flipX)?1:-1;
  const x=(l+r)/2+inward*(r-l)*.105;
  let rim;
  if(upper.visible && !upper.shape.closed){
    const matrix=pose('eyes',shape,edit).inverse().multiply(pose('eyes',upper.shape,upper.edit));
    const rings=outline(upper.shape).map(ring=>ring.map(([u,v])=>{
      const [a,c]=bendPoint(u,v,upper.shape.bounds,upper.edit.curve || 0);
      return [matrix.a*a+matrix.c*c+matrix.e,matrix.b*a+matrix.d*c+matrix.f];
    }));
    rim=edgeAt(rings,x,true);
  }
  const top=Math.max(t+1,Math.min(b-5,(rim ?? t+(b-t)*.18)+1));
  return eyeShine(iris,side,catalog,transform,[x,top],project.artVersion);
}

// Old works can inherit different source artwork on the two sides.
export function eyePart(catalog, id, edits, key, project) {
  const side=key.split('-')[0];
  const base=edits[side]?.frame || id || 'eyes_01';
  const edit=effectiveEdit(project,base,key,edits[key] || {});
  const source=edit.source || base;
  const extra=project?.artVersion>=3 && extraEyeShape(source,key,edit.texture?null:project);
  const native=extra || catalog[source]?.find(shape=>shape.key===key);
  const baseShape=native || catalog.eyes_01.find(shape=>shape.key===key);
  const shape=extra || (project?.artVersion>=2?eyeProfile(native?source:'eyes_01',baseShape,edit.texture?null:project):baseShape);
  return {source:native?source:'eyes_01',shape:eyeContour(key)?deformContour(shape,edit.contour,edit.contourNodes):shape,edit,visible:edit.visible ?? Boolean(native)};
}

const openingCache=new WeakMap();
export function updateEyeOpening(eye,upper){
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

// Keep the closed pose intact when the SVG leaves the editor's stylesheet
// (standalone players, postcards and exported stills).
export function setEyeClosed(eye,closed){
  eye.classList.toggle('wear-blink',closed);
  if(!closed){
    eye.querySelectorAll('[data-wear-crease]').forEach(n=>n.remove());
    for(const layer of eye.querySelectorAll('[data-blink-hidden]')){
      layer.removeAttribute('visibility');
      layer.removeAttribute('data-blink-hidden');
    }
    return;
  }
  // Both the clipped iris and above-lash highlights are direct groups.
  for(const layer of eye.querySelectorAll(':scope > g:not([data-piece$="-brow"]):not([data-wear-blush])')){
    if(layer.hasAttribute('visibility'))continue;
    layer.setAttribute('visibility','hidden');
    layer.setAttribute('data-blink-hidden','');
  }
}

export function closeStickerEye(eye,kind){
  const side=eye.dataset.eye,ink=stickerEyes[kind];
  const anchor=['white','iris','upper'].map(k=>eye.querySelector('[data-piece="'+side+'-'+k+'"]')).find(Boolean);
  const box=anchor?.querySelector(':scope > path')?.getBBox();
  if(!box?.width || !box.height || !ink)return;
  const [cx,cy,width,,d]=ink[side];
  const scale=box.width*(kind==='happy'?.74:.83)/width;
  const lash=eye.querySelector('[data-piece="'+side+'-upper"]')?.querySelector(':scope > path,:scope > g[clip-path] > rect');
  const socket=eye.querySelector('[data-eye-size]')?.getAttribute('transform');
  const transform=(socket?socket+' ':'')+(anchor.getAttribute('transform') || '')+' translate('+(box.x+box.width/2)+' '+(box.y+box.height*.54)+') scale('+scale+') translate('+(-cx)+' '+(-cy)+')';
  eye.append(svg('path',{'data-wear-crease':kind,'data-sticker-ink':ink.source,d,transform,
    fill:lash?.getAttribute('fill') || '#000000','fill-rule':'evenodd','pointer-events':'none'}));
  setEyeClosed(eye,true);
}

export function paintInheritedEyes(root,color){
  for(const fill of root.querySelectorAll('[data-inherit-hair]'))fill.setAttribute('fill',color || '#000000');
}

export function drawEyes(id, catalog, edits, keys, mainColor, hidden={}, project) {
  const result=svg('g',{id:'studio-eyes'});
  const modern=project?.artVersion>=2;
  const mount=faceTransform(project,'eyes');
  if(mount)result.setAttribute('transform',mount);
  for(const side of ['left','right']){
    const only=keys?.find(key=>key.startsWith(side));
    if(keys && !only)continue;
    const part=kind=>eyePart(catalog,id,edits,side+'-'+kind,project);
    const assembly=eyePart(catalog,id,edits,side,project);
    const group=svg('g',{'data-eye':side,transform:pose('eyes',assembly.shape,assembly.edit).toString()});
    if(hidden.effects)group.setAttribute('data-hide-effects','');
    // Keep brows in the full face mount. The opening clip, all iris passes,
    // both lashes and over-lash glints share one additional local transform.
    const transform=eyeTransform(project,side);
    const socket=transform?svg('g',{'data-eye-size':side,transform}):group;
    if(transform && !hidden.eyes)group.append(socket);
    const openingId='eye-opening-'+side;
    const opening=svg('clipPath',{id:openingId,clipPathUnits:'userSpaceOnUse'});
    opening.append(svg('path',{'data-opening-edge':''}));
    const inside=svg('g',{'clip-path':'url(#'+openingId+')'});
    const upper=part('upper');
    if(modern && !upper.visible)inside.removeAttribute('clip-path');
    if(!hidden.eyes)socket.append(opening,inside);
    let topShine;
    const order=modern ? ['white','iris','lower','lid','upper','brow'] : ['white','iris','lower','upper','lid','brow'];
    for(const kind of order){
      if(kind==='brow'?hidden.brows:hidden.eyes)continue;
      const layer=kind==='upper'?upper:part(kind);
      if(modern && kind==='white' && !layer.edit.texture){
        if(!only || only===side){
          const white=automaticWhite(side,upper,part('iris'));
          if(white)inside.append(white);
        }
        continue;
      }
      if(!layer.visible || (only && only!==side && only!==layer.shape.key))continue;
      const shape=layer.shape;
      if(kind==='iris'){
        const {edit}=layer;
        const original=layer.source==='eyes_sully' && !edit.texture && (!edit.irisArt || edit.irisArt==='none');
        const node=drawPiece('eyes',shape,{...edit,texture:null,highlight:null});
        inside.append(node);
        const shine=positionedShine(layer,side,catalog,node.getAttribute('transform'),project,upper);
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
          if(edit.shineOrder==='above' && (!modern || upper.visible))topShine=shine;else inside.append(shine);
        }
        continue;
      }
      if(kind!=='white'){
        const inherited=matchesHair(shape.key) && !layer.edit.color && (!modern || kind==='brow');
        const paint=modern?{...layer.edit,color:eyeColor(shape,layer.edit,project)}
          :inherited?{...layer.edit,color:mainColor}:layer.edit;
        const node=drawPiece('eyes',shape,paint);
        if(inherited)node.querySelector(':scope > path,:scope > g[clip-path] > rect')?.setAttribute('data-inherit-hair','');
        if(layer.source==='eyes_sully' && kind==='upper' && !layer.edit.texture){
          const clip=svg('clipPath',{id:'sully-lash-'+side});
          clip.append(svg('path',{d:node.querySelector(':scope > path').getAttribute('d')}));
          const details=svg('g',{'clip-path':'url(#'+clip.id+')'});
          details.append(sullyInk(side,sullyParts.lid.slice(2)));
          node.append(clip,details);
        }
        (kind==='brow'?group:socket).append(node);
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
      socket.append(clip,over);
    }
    if(!hidden.eyes)updateEyeOpening(group,upper);
    result.append(group);
  }
  return result;
}

// Every style is shown on a common open eye; selected texture uploads stay
// on the real project. SVG fragment ids must be unique across the page.
export function eyePreview(catalog,id,key,project){
  const [side,kind]=key.split('-'),current=project.edits?.[project.selected?.eyes] || {};
  const iris=side+'-iris';
  const edits={
    [iris]:{color:current[iris]?.color || '#9c715e',irisArt:current[iris]?.irisArt || 'arc',
      shine:current[iris]?.shine || 'dot'},
    [side+'-brow']:{color:current[side+'-brow']?.color || lashColor,visible:kind==='brow'},
  };
  if(kind==='shine')edits[iris].shine=id;
  else edits[key]={...edits[key],source:id};
  const view=svg('svg',{viewBox:[side==='left'?114:248,kind==='brow'?193:222,113,kind==='brow'?111:86].join(' '),'aria-hidden':true});
  if(kind==='shine')view.setAttribute('viewBox',[side==='left'?142:257,239,76,64].join(' '));
  view.append(svg('rect',{width:472,height:472,fill:skinColor(project),opacity:.65}));
  const pair=drawEyes('eyes_01',catalog,edits,[side],project.hairColor,{},project);
  const eye=pair.firstElementChild;
  const prefix='swatch-'+id+'-'+key+'-';
  for(const node of eye.querySelectorAll('[id]'))node.id=prefix+node.id;
  for(const node of eye.querySelectorAll('[clip-path]')){
    node.setAttribute('clip-path',node.getAttribute('clip-path').replace('url(#','url(#'+prefix));
  }
  for(const node of eye.querySelectorAll('[data-piece]')){
    if(kind!=='shine' && kind!=='iris' && node.dataset.piece!==key && !node.dataset.piece.endsWith('-white'))node.setAttribute('opacity','.48');
  }
  if(project.artVersion>=4){
    pair.removeAttribute('id');
    view.append(pair);
  }else view.append(eye);
  return view;
}
