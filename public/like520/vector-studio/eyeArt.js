import {eyeLights} from './drawnFinishes.js';
import {originalShines,roundedPath,shineNames,svg} from './geometry.js';
export const shinePaths={
  dot:'M0,-1 C0.552,-1 1,-0.552 1,0 C1,0.552 0.552,1 0,1 C-0.552,1 -1,0.552 -1,0 C-1,-0.552 -0.552,-1 0,-1 Z',
  star:'M0,-0.905 L0.24,-0.235 0.95,-0.215 0.38,0.215 0.59,0.905 0,0.555 -0.59,0.905 -0.38,0.215 -0.95,-0.215 -0.24,-0.235 Z',
  cross:'M-0.2,-1 L0.2,-1 0.2,-0.2 1,-0.2 1,0.2 0.2,0.2 0.2,1 -0.2,1 -0.2,0.2 -1,0.2 -1,-0.2 -0.2,-0.2 Z',
  spark:'M0,-1 C0.093,-0.427 0.427,-0.093 1,0 C0.427,0.093 0.093,0.427 0,1 C-0.093,0.427 -0.427,0.093 -1,0 C-0.427,-0.093 -0.093,-0.427 0,-1 Z',
};
// Front-facing left-eye highlights drawn around x=0, with the upper edge
// at y=0. Mirror the entire path for the other eye, including tilted lobes.
// Widths are in the 44-unit reference iris. 05 and 06 are the large pair.
const glints={
  'ink-cross':[20,'M0 0 Q3 0 3 3 V7 H7 Q10 7 10 10 Q10 13 7 13 H3 V17 Q3 20 0 20 Q-3 20 -3 17 V13 H-7 Q-10 13 -10 10 Q-10 7 -7 7 H-3 V3 Q-3 0 0 0Z'],
  'ink-heart':[18,'M0 18 C-3 16 -11 11 -11 5.5 C-11 -1.2 -4 -2 0 3 C4 -2 11 -1.2 11 5.5 C11 11 3 16 0 18Z'],
  'ink-stroke':[18,'M0 0 Q3 0 3 3 V15 Q3 18 0 18 Q-3 18 -3 15 V3 Q-3 0 0 0Z'],
  'ink-mark':[22,'M0 0 Q4.5 0 4 4 L2.6 13 Q2.4 15 0 15 Q-2.4 15 -2.6 13 L-4 4 Q-4.5 0 0 0Z M0 16 A3 3 0 1 0 0 22 A3 3 0 1 0 0 16Z'],
  'ink-diamond':[22,'M0 0 C.9 7 3 10 9.5 11 C3 12 .9 15 0 22 C-.9 15 -3 12 -9.5 11 C-3 10 -.9 7 0 0Z'],
  '01':[14,'M-11 3.8 C-11 -1.25 11 -1.25 11 3.8 C11 6.8 8.5 8.7 5 9.3 C8.3 15.6 -6.2 15.6 -3.2 9.3 C-8 9 -11 6.6 -11 3.8Z'],
  '02':[15,'M-11 5 C-10 1 9 -2.5 10.5 2.75 C11.5 6 9 8.75 5 9.5 C7 15.5 -4.5 17.5 -4 10.7 C-8.6 11.2 -12 9 -11 5Z'],
  '03':[17,'M-10.5 4 C-9.5 .2 -3 .9 2 0 C8 -.6 11 1 10.5 5 C10 7.7 8 10.2 6 11 C6.4 19 -4.5 19 -5 11 C-8.5 10.4 -11.5 7 -10.5 4Z'],
  '05':[28,'M-14 8 C-14 -3.5 13 -2 14 9 C15 19 -14 18 -14 8Z M0 18 A5 5 0 1 0 0 28 A5 5 0 1 0 0 18Z'],
  '06':[24,'M-16 5 Q-16 -1  -10 .2 Q0 2.2 10 1 Q19 -.1 15 8 Q12 14 6.5 15.5 C6.3 26.5 -5.6 27.5 -6.5 15.5 Q-16 13 -16 5Z'],
  sully:[25,'M0 1 C-11 -3 -13 10 -3 11 Q-1 16 3 12 Q15 2 0 1Z M0 14 L1.8 18 7 19.5 1.8 21 0 25 -1.8 21 -7 19.5 -1.8 18Z'],
};
// Keep the crossbar near the lash. Extending only the ends keeps the
// strokes slim and leaves a longer lower arm, even on a short iris.
const longCross='M-0.18,-1 L0.18,-1 0.18,-0.38 1,-0.38 1,-0.12 0.18,-0.12 0.18,1 -0.18,1 -0.18,-0.12 -1,-0.12 -1,-0.38 -0.18,-0.38 Z';
const longInkCross=[30,'M0 0 Q3 0 3 3 V8 H9 Q12 8 12 11 Q12 14 9 14 H3 V27 Q3 30 0 30 Q-3 30 -3 27 V14 H-9 Q-12 14 -12 11 Q-12 8 -9 8 H-3 V3 Q-3 0 0 0Z'];
export function shineSymbol(kind,curve=0,fill='white',path=shinePaths[kind]){
  if(kind==='dot' && !curve)return svg('circle',{r:1,fill});
  return svg('path',{d:curve?roundedPath(path,[-1,-1,1,1],curve):path,fill});
}
export function irisPaint(bounds,color='#9c9c9c'){
  const [l,t,r,b]=bounds;
  const tone=(target,amount)=>'#'+color.slice(1).match(/../g).map(pair=>{
    const channel=parseInt(pair,16);
    return Math.round(channel+(target-channel)*amount).toString(16).padStart(2,'0');
  }).join('');
  const paint=svg('g',{transform:'translate('+l+' '+t+') scale('+(r-l)+' '+(b-t)+')','data-iris-paint':'arc'});
  paint.append(svg('rect',{x:-.2,y:-.2,width:1.4,height:1.4,fill:color}),
    svg('path',{d:'M-.2 -.2 H1.2 V.71 Q.5 .42 -.2 .71 Z',fill:tone(0,.62)}),
    svg('ellipse',{cx:.5,cy:1.08,rx:.43,ry:.28,fill:tone(255,.5)}));
  return paint;
}
// Eye positions use a 472 × 472 coordinate space.
export function originalShineSwatch(code,side,catalog,bounds){
  const reference=catalog['eyes_'+code].find(s=>s.key===side+'-iris') || catalog.eyes_01.find(s=>s.key===side+'-iris');
  const [l,t,r,b]=reference.bounds,[x,y,right,bottom]=bounds;
  const crop=svg('svg',{x,y,width:right-x,height:bottom-y,viewBox:[l,t,r-l,b-t].join(' '),preserveAspectRatio:'none',overflow:'hidden'});
  const file='highlight-original-'+code;
  crop.append(svg('image',{href:'../../room3d/face/'+file+'.png',width:472,height:472}));
  return crop;
}
export function drawnShineSwatch(style,side,[l,t,r,b],fill='white'){
  return svg('path',{d:eyeLights[style][side],transform:'translate('+l+' '+t+') scale('+(r-l)+' '+(b-t)+')',fill,'fill-rule':'evenodd'});
}
// Anchor the art before applying user adjustments. The transform origin is
// the glint itself so changing its size never swings it back outside the eye.
function positionedGlint(edit,side,[cx,top],width,bottom,version){
  const style=edit.shine,fill=edit.shineColor || '#fff',dir=side==='left'?1:-1;
  let mark,height;
  if(Object.hasOwn(shineNames,style)){
    const stretch=version>=6 && style==='cross';
    height=stretch?27:style==='dot'?10.7:15;
    mark=shineSymbol(style,edit.shineCurve,fill,stretch?longCross:shinePaths[style]);
    mark.setAttribute('transform',stretch?'scale(9.5 13.5)':'scale('+height/2+')');
  }else{
    const [h,d]=version>=6 && style==='ink-cross'?longInkCross:glints[style];
    height=h;
    mark=svg('path',{d,fill,transform:'translate(0 '+(-h/2)+')'});
  }
  const fit=Math.min(width/44,Math.max(.6,(bottom-top-1)/height));
  const scale=fit*(edit.shineSize ?? 100)/100;
  const sx=scale*(edit.shineWidth ?? 100)/100,sy=scale*(edit.shineHeight ?? 100)/100;
  const x=cx+(edit.shineX || 0)+dir*(edit.shineIn || 0);
  const y=top+fit*height/2+(edit.shineY || 0);
  const group=svg('g',{transform:'translate('+x+' '+y+') rotate('+(edit.shineAngle || 0)+') scale('+(dir*sx)+' '+sy+')'});
  group.append(mark);
  return group;
}
export function eyeShine(layer,side,catalog,transform,anchor,version){
  const {edit,shape}=layer,style=edit.shine;
  if((!style || style==='none') && !edit.highlight)return null;
  const [l,t,r,b]=shape.bounds,w=r-l,h=b-t,cx=(l+r)/2,cy=(t+b)/2;
  const group=svg('g',{transform,'data-eye-shine':side,'pointer-events':'none'});
  if(anchor && !edit.highlight && (Object.hasOwn(shineNames,style) || Object.hasOwn(glints,style))){
    group.append(positionedGlint(edit,side,anchor,w,b,version));
    return group;
  }
  const x=(edit.shineX || 0)+(side==='left'?1:-1)*(edit.shineIn || 0);
  const y=edit.shineY || 0,scale=(edit.shineSize ?? 100)/100;
  const sx=scale*(edit.shineWidth ?? 100)/100,sy=scale*(edit.shineHeight ?? 100)/100;
  const adjusted=svg('g',{transform:'translate('+(cx+x)+' '+(cy+y)+') rotate('+(edit.shineAngle || 0)+') scale('+sx+' '+sy+') translate('+(-cx)+' '+(-cy)+')'});
  if(Object.hasOwn(shineNames,style)){
    const symbol=shineSymbol(style,edit.shineCurve,edit.shineColor);
    symbol.setAttribute('transform','translate('+cx+' '+cy+') scale('+Math.min(w,h)*.16+')');
    adjusted.append(symbol);
  }else if(Object.hasOwn(eyeLights,style))adjusted.append(drawnShineSwatch(style,side,shape.bounds,edit.shineColor));
  else if(originalShines.includes(style))adjusted.append(originalShineSwatch(style,side,catalog,shape.bounds));
  if(edit.highlight)adjusted.append(svg('image',{href:edit.highlight,width:472,height:472}));
  group.append(adjusted);
  return group;
}
