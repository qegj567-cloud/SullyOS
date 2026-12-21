import {stickerEyes} from './stickerInk.js';
import {clippedImage} from './partImages.js';
import {belowOutline,sampleRings, smoothEdge} from './curves.js';
import {matchesHair,baseColor, drawPiece, pose, shapedPath, svg, units} from './geometry.js';
import {deformContour,eyeContour} from './contour.js';
import {irisPaint,eyeShine} from './eyeArt.js';
import {sullyParts} from './sullyParts.js';
import {eyeLights} from './drawnFinishes.js';

// The expression artwork is already in head space. Split its ink into
// ordinary editable eye slots before applying the editor's pose matrices.
export function createSullyEyes(){
  const {iris,glint,lid,brows,sclera}=sullyParts;
  const shapes=[];
  // The original star sits below the main glint at (182,272).
  eyeLights.sully={name:'Sully 星光',path:glint[0].d,transform:'scale(.13) translate(-182 -272)'};
  for(const side of ['left','right']){
    const right=side==='right',mirror=x=>right?475-x:x;
    const path=({d})=>d.trim().replace(/(\d+)\s+(\d+)/g,(_,x,y)=>mirror(Number(x))+','+y);
    const add=(key,ink,[l,t,r,b],props={})=>{
      const shape={key:side+'-'+key,path:path(ink),bounds:right?[mirror(r),t,mirror(l),b]:[l,t,r,b],color:ink.fill,...props};
      shapes.push(shape);
      return shape;
    };
    add('iris',iris[0],[154,262,206,299],{color:iris[1].fill});
    const white=add('white',sclera[0],[138,258,211,300]);
    const upper=add('upper',lid[1],[117,244,216,276]);
    add('lid',lid[0],[163,240,211,259]);
    const brow=add('brow',brows[0],[143,218,207,240]);
    shapes.push({key:side,assembly:true,bounds:[upper.bounds[0],218,upper.bounds[2],300],
      path:white.path+upper.path+brow.path});
  }
  return shapes;
}

export function sullyInk(side,paths){
  const group=svg('g',{'pointer-events':'none'});
  if(side==='right')group.setAttribute('transform','translate(475 0) scale(-1 1)');
  for(const ink of paths)group.append(svg('path',ink));
  return group;
}

export function sullyIris(node,edit,side,clipId){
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

// The bottommost intersection also handles curled lash tips.
export function edgeAt(rings,x,lower=true,hits){
  let hit=lower?-Infinity:Infinity;
  for(const ring of rings){
    for(let i=1;i<ring.length;i++){
      const [ax,ay]=ring[i-1],[bx,by]=ring[i];
      if((ax<=x)===(bx<=x))continue;
      const y=ay+(by-ay)*(x-ax)/(bx-ax);
      hits?.push(y);
      hit=lower?Math.max(hit,y):Math.min(hit,y);
    }
  }
  return Number.isFinite(hit)?hit:null;
}
// Share local samples between the lid, white and opening. Keep only the
// latest curve and pose per shape. Dragging mutates edits in place, so
// compare the matrix values, including translation, rather than edit identity.
const outlines=new WeakMap();
function eyeOutline({shape,edit}){
  const curve=edit.curve || 0;
  let cached=outlines.get(shape);
  if(cached?.curve!==curve){
    cached={curve,local:sampleRings(shapedPath(shape,curve))};
    outlines.set(shape,cached);
  }
  const m=pose('eyes',shape,edit),last=cached.posed?.matrix;
  if(!last || last.a!==m.a || last.b!==m.b || last.c!==m.c || last.d!==m.d || last.e!==m.e || last.f!==m.f){
    const rings=cached.local.map(ring=>ring.map(([x,y])=>[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f]));
    cached.posed={matrix:m,local:cached.local,rings};
  }
  return cached.posed;
}

// A turned-back lash crosses the scan line four times. Trace only the
// pocket above its bottom stroke, never the space above a decorative spike.
function foldPocket(lash,start,sign,y,step){
  const roof=[],floor=[];
  for(let i=1;i<=80;i++){
    const x=start+sign*i*step/4,ys=[];
    edgeAt(lash,x,true,ys);
    if(ys.length<4){
      if(i<4 && !roof.length)continue;
      break;
    }
    ys.sort((a,b)=>a-b);
    const top=ys.at(-3),bottom=ys.at(-2);
    if(Math.abs(top-y)>step*4)break;
    roof.push([x,top]);floor.push([x,bottom]);
    y=top;
  }
  if(!roof.length)return '';
  // Meet the main clip at the lip of the fold, with subpixel overlap.
  roof.unshift([start,roof[0][1]]);floor.unshift([start,floor[0][1]]);
  const points=sign<0?[...roof.reverse(),...floor]:[...roof,...floor.reverse()];
  return 'M'+points.map(p=>p.map(v=>+v.toFixed(3)).join(',')).join('L')+'Z';
}
function lashCorners(lash,outer){
  const xs=lash.flat().map(p=>p[0]),min=Math.min(...xs),max=Math.max(...xs);
  const center=(min+max)/2,step=(max-min)/80;
  const corner=sign=>{
    let x=center,y=edgeAt(lash,x);
    const limit=sign===outer?33:38;
    for(let i=1;i<=limit;i++){
      const next=center+sign*step*i,h=edgeAt(lash,next);
      if(h===null)break;
      if(h-y>step*4){
        const pocket=foldPocket(lash,x,sign,y,step);
        return {edge:x,reach:Math.abs(x-center)+step*(pocket?8:2),pocket};
      }
      x=next;y=h;
    }
    return {edge:x,reach:Math.abs(x-center),pocket:''};
  };
  return {center,a:corner(-1),b:corner(1)};
}

export function drawEyeShine(iris,side,upper){
  const m=pose('eyes',iris.shape,iris.edit);
  return eyeShine(iris,side,m.toString(),x=>{
    // Intersect in iris space so a rotated or resized pupil still meets
    // the real lash at the glint's x, before manual vertical adjustment.
    const inv=m.inverse();
    const lash=eyeOutline(upper).rings.map(ring=>ring.map(([u,v])=>
      [inv.a*u+inv.c*v+inv.e,inv.b*u+inv.d*v+inv.f]));
    return edgeAt(lash,x);
  });
}

export function scleraPath(iris,upper,{margin=0,flank=0,topHeight=0}={}){
  const pupil=eyeOutline(iris).rings,outline=eyeOutline(upper),lash=outline.rings;
  const points=pupil.flat(),xs=points.map(p=>p[0]);
  const l=Math.min(...xs),w=Math.max(...xs)-l;
  const lowest=Math.max(...points.map(p=>p[1])),highest=Math.min(...points.map(p=>p[1]));
  const {center,a,b}=outline.corners ??= lashCorners(lash,upper.shape.key.startsWith('left')?-1:1);
  const left=center-Math.max(2,a.reach+margin),right=center+Math.max(2,b.reach+margin);
  const bottom=Array.from({length:13},(_,i)=>{
    const x=l+w*(.78-.56*i/12);
    return [x,edgeAt(pupil,x) ?? lowest];
  });
  // The live lash clip cuts off the upper edge, including curved and rotated tips.
  const top=Array.from({length:17},(_,i)=>{
    const x=left+(right-left)*i/16;
    const y=edgeAt(lash,Math.max(a.edge,Math.min(b.edge,x))) ?? highest;
    return [x,Math.min(lowest-1,y-1-topHeight)];
  });
  const A=top[0],D=top.at(-1),C=bottom[0],B=bottom.at(-1);
  const bow=flank/100;
  const sideCurve=(start,end,outward)=>{
    const width=Math.max(2,Math.abs(end[0]-start[0]));
    return [start[0]+outward*width*(bow*.4-.15),start[1]+(end[1]-start[1])*.51,end[0]+outward*width*(.48+bow*.35),end[1]];
  };
  const rightSide=sideCurve(D,C,1),leftSide=sideCurve(A,B,-1);
  const cubic=(x1,y1,x2,y2,end)=>'C'+[ [x1,y1],[x2,y2],end ].map(p=>p.join(',')).join(' ');
  return smoothEdge(top)+cubic(...rightSide,C)+smoothEdge(bottom).replace('M','L')
    +cubic(leftSide[2],leftSide[3],leftSide[0],leftSide[1],A)+'Z';
}

function sclera(iris,upper,{shape,edit}){
  const node=svg('g',{'data-category':'eyes','data-piece':shape.key,transform:pose('eyes',shape,edit).toString()});
  node.append(svg('path',{d:scleraPath(iris,upper,edit),fill:edit.color || baseColor(shape),'fill-rule':'evenodd'}));
  return node;
}

// Width as a fraction of the lash, bow, thickness and optional second line.
// Every primary crease has the same midpoint in lash space.
const creases={
  eyes_01:[[.31,1.6,2.1]],
  eyes_02:[[.53,4.5,2.4]],
  eyes_03:[[.38,1.5,1.7]],
  eyes_04:[[.37,2.5,2],[.37,2.5,1.35,-4.5]],
  eyes_05:[[.23,1,2.4]],
  eyes_06:[[.55,.5,1.7]],
  eyes_07:[[.60,2.9,2.2]],
};
function fittedLid(shape,style,upper){
  const outline=eyeOutline(upper),last=outline.lid;
  if(last?.style===style && last.shape===shape)return {...shape,path:last.path,bounds:[...last.bounds]};
  const [l,,r]=upper.shape.visualBounds || upper.shape.bounds;
  const right=shape.key.startsWith('right');
  const at=t=>right?r-(r-l)*t:l+(r-l)*t;
  const {local:rings,matrix:m}=outline;
  const point=(x,y)=>[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f].map(v=>+v.toFixed(3)).join(',');
  const top=t=>edgeAt(rings,at(t),false) ?? upper.shape.bounds[1];
  // Measure the same span for all styles. A longer crease must not shift
  // the anchor when its tip reaches a raised lash.
  const mid=.625,slope=Math.max(-21,Math.min(21,(top(mid+.15)-top(mid-.15))/.3));
  let y=Infinity;
  for(let i=-12;i<=12;i++){
    const t=i/60;
    y=Math.min(y,top(mid+t)-slope*t-4.5);
  }
  const path=style.map(([width,bow,weight,offset=0])=>{
    const half=width/2,center=y+offset;
    const a=point(at(mid-half),center+bow-slope*half);
    const b=point(at(mid+half),center+bow+slope*half);
    return 'M'+a+'Q'+point(at(mid),center-bow-weight)+' '+b
      +'Q'+point(at(mid),center-bow+weight)+' '+a+'Z';
  }).join('');
  const pts=sampleRings(path).flat(),xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
  const bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  outline.lid={style,shape,path,bounds};
  return {...shape,path,bounds:[...bounds]};
}

export function eyelidColor({figure,edits,selected},catalog,figureData){
  const body=figure?.body,skin=selected.skin;
  const fill=body && body!=='original'
    ?figure.edits?.[body+':head']?.color || figureData?.bodies[body]?.find(s=>s.key==='head')?.color
    :edits[skin]?.head?.color || catalog[skin]?.find(s=>s.key==='head')?.paint?.[0]?.fill;
  return '#'+(fill || '#ffe8dc').slice(1).match(/../g).map(channel=>
    Math.round(parseInt(channel,16)*.82).toString(16).padStart(2,'0')).join('');
}

// Register the unedited pupil before the user's pose. Keep catalog coordinates
// intact for legacy file import and custom textures.
const alignedIrises=new WeakMap();
function centeredIris(shape){
  if(alignedIrises.has(shape))return alignedIrises.get(shape);
  const [l,t,r,b]=shape.bounds;
  const dx=(shape.key.startsWith('left')?180:295)-(l+r)/2,dy=275-(t+b)/2;
  const path=shape.path.replace(/(-?[\d.]+),(-?[\d.]+)/g,(_,x,y)=>
    (+x+dx).toFixed(3)+','+(+y+dy).toFixed(3));
  const aligned={...shape,path,bounds:[l+dx,t+dy,r+dx,b+dy]};
  alignedIrises.set(shape,aligned);
  return aligned;
}

// Old works can inherit different source artwork on the two sides.
export function eyePart(catalog, id, edits, key) {
  const side=key.split('-')[0], edit=edits[key] || {};
  const base=edits[side]?.frame || id || 'eyes_01';
  const source=edit.source || base;
  const native=catalog[source].find(shape=>shape.key===key);
  let shape=native || catalog.eyes_01.find(shape=>shape.key===key);
  if(key.endsWith('-iris') && source!=='eyes_sully')shape=centeredIris(shape);
  const style=creases[native?source:'eyes_01'];
  if(key.endsWith('-lid') && style)shape=fittedLid(shape,style,eyePart(catalog,id,edits,side+'-upper'));
  return {source:native?source:'eyes_01',shape:eyeContour(key)?deformContour(shape,edit.contour,edit.contourNodes):shape,edit,visible:edit.visible ?? Boolean(native)};
}

const openingCache=new WeakMap();
export function updateEyeOpening(eye,upper){
  const {shape,edit}=upper,m=pose('eyes',shape,edit);
  const signature=[m.a,m.b,m.c,m.d,edit.curve || 0].join('|');
  let cached=openingCache.get(shape);
  if(cached?.signature!==signature){
    const lash=shapedPath(shape,edit.curve);
    let opening='';
    if(!shape.closed){
      const rings=eyeOutline(upper).rings.map(ring=>ring.map(([x,y])=>[x-m.e,y-m.f]));
      const {a,b}=lashCorners(rings,shape.key.startsWith('left')?-1:1);
      opening=belowOutline(lash,m,4*units)+a.pocket+b.pocket;
    }
    cached={signature,lash,opening};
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

// Pose transforms move the whole eye. Its local path bounds only change
// when the artwork changes. Never retain a zero box from a hidden preview.
const stickerEyeBoxes=new WeakMap();
function stickerEyeBox(path){
  if(!path)return;
  const d=path.getAttribute('d');
  const previous=stickerEyeBoxes.get(path);
  if(previous && previous.d===d)return previous.box;
  const box=path.getBBox();
  if(box.width && box.height)stickerEyeBoxes.set(path,{d,box});
  return box;
}

export function measureStickerEye(eye){
  const side=eye.dataset.eye;
  const anchor=['white','iris','upper'].map(k=>eye.querySelector('[data-piece="'+side+'-'+k+'"]')).find(Boolean);
  return {anchor,box:stickerEyeBox(anchor?.querySelector(':scope > path'))};
}

export function closeStickerEye(eye,kind){
  const side=eye.dataset.eye,ink=stickerEyes[kind];
  const {anchor,box}=measureStickerEye(eye);
  if(!box?.width || !box.height || !ink)return;
  const [cx,cy,width,,d]=ink[side];
  const scale=box.width*(kind==='happy'?.74:.83)/width;
  const lash=eye.querySelector('[data-piece="'+side+'-upper"]')?.querySelector(':scope > path,:scope > g[clip-path] > rect');
  const transform=(anchor.getAttribute('transform') || '')+' translate('+(box.x+box.width/2)+' '+(box.y+box.height*.54)+') scale('+scale+') translate('+(-cx)+' '+(-cy)+')';
  eye.append(svg('path',{'data-wear-crease':kind,'data-sticker-ink':ink.source,d,transform,
    fill:lash?.getAttribute('fill') || '#000000','fill-rule':'evenodd','pointer-events':'none'}));
  setEyeClosed(eye,true);
}

const lashBrown='#492f2b';
// Both the live mask and the separate sticker overlay composite at 40%.
// Only the new Sully preset opts into a softer white under the fringe.
export const throughEyeStyle='--through-lid:#402622;--through-sclera:.15';
export function browColor(hair){
  if(!hair)return '#000000';
  return '#'+hair.slice(1).match(/../g).map(channel=>
    Math.round(parseInt(channel,16)*.8).toString(16).padStart(2,'0')).join('');
}
export function eyeInk(key,hair,edit){
  if(edit.color)return edit.color;
  return key.endsWith('-brow')?browColor(hair):edit.followHair?hair:lashBrown;
}
export function paintInheritedEyes(root,color){
  const brow=browColor(color);
  for(const fill of root.querySelectorAll('[data-inherit-hair]')){
    fill.setAttribute('fill',fill.dataset.inheritHair==='brow'?brow:color);
  }
}

export function drawEyes(id, catalog, edits, keys, mainColor, hidden={},prefix='',lidColor='#d1beb4') {
  const result=svg('g',{id:prefix+'studio-eyes'});
  for(const side of ['left','right']){
    const only=keys?.find(key=>key.startsWith(side));
    if(keys && !only)continue;
    const part=kind=>eyePart(catalog,id,edits,side+'-'+kind);
    const assembly=eyePart(catalog,id,edits,side);
    const group=svg('g',{'data-eye':side,transform:pose('eyes',assembly.shape,assembly.edit).toString()});
    if(hidden.effects)group.setAttribute('data-hide-effects','');
    const openingId=prefix+'eye-opening-'+side;
    const opening=svg('clipPath',{id:openingId,clipPathUnits:'userSpaceOnUse'});
    opening.append(svg('path',{'data-opening-edge':''}));
    const inside=svg('g',{'clip-path':'url(#'+openingId+')'});
    if(!hidden.eyes)group.append(opening,inside);
    let topShine;
    for(const kind of ['white','iris','lower','lid','upper','brow']){
      if(kind==='brow'?hidden.brows:hidden.eyes)continue;
      const layer=part(kind);
      if(!layer.visible || (only && only!==side && only!==layer.shape.key))continue;
      const shape=layer.shape;
      if(kind==='iris'){
        const {edit}=layer;
        const original=layer.source==='eyes_sully' && !edit.texture && (!edit.irisArt || edit.irisArt==='none');
        const node=drawPiece('eyes',shape,{...edit,texture:null,highlight:null});
        inside.append(node);
        const shine=drawEyeShine(layer,side,part('upper'));
        if(!original && !shine && !edit.texture && (!edit.irisArt || edit.irisArt==='none'))continue;
        const d=node.querySelector('path').getAttribute('d'),id=prefix+'iris-surface-'+side;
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
        const ink=matchesHair(shape.key);
        const color=ink?eyeInk(shape.key,mainColor,layer.edit):layer.edit.color || (kind==='lid'?lidColor:undefined);
        const node=drawPiece('eyes',shape,{...layer.edit,color});
        if(kind==='brow')node.setAttribute('style','display:var(--through-brow,inline)');
        if(!layer.edit.color){
          const paint=node.querySelector(':scope > path,:scope > g[clip-path] > rect');
          if(ink && (kind==='brow' || layer.edit.followHair))paint?.setAttribute('data-inherit-hair',kind);
          // The skin-toned crease would look like a white stroke on dark hair.
          if(kind==='lid')paint?.setAttribute('style','fill:var(--through-lid,'+color+')');
        }
        if(layer.source==='eyes_sully' && kind==='upper' && !layer.edit.texture){
          const clip=svg('clipPath',{id:prefix+'sully-lash-'+side});
          clip.append(svg('path',{d:node.querySelector(':scope > path').getAttribute('d')}));
          const details=svg('g',{'clip-path':'url(#'+clip.id+')'});
          details.append(sullyInk(side,sullyParts.lid.slice(2)));
          node.append(clip,details);
        }
        group.append(node);
        continue;
      }
      const white=sclera(part('iris'),part('upper'),layer);
      if(layer.source==='eyes_sully' && layer.edit.softThroughHair===true)white.setAttribute('style','opacity:var(--through-sclera,1)');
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
