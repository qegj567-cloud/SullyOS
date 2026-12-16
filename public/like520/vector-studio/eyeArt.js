import {eyeLights} from './drawnFinishes.js';
import {originalShines,roundedPath,shineNames,svg} from './geometry.js';
export const shinePaths={
  dot:'M0,-1 C0.552,-1 1,-0.552 1,0 C1,0.552 0.552,1 0,1 C-0.552,1 -1,0.552 -1,0 C-1,-0.552 -0.552,-1 0,-1 Z',
  star:'M0,-0.905 L0.24,-0.235 0.95,-0.215 0.38,0.215 0.59,0.905 0,0.555 -0.59,0.905 -0.38,0.215 -0.95,-0.215 -0.24,-0.235 Z',
  cross:'M-0.2,-1 L0.2,-1 0.2,-0.2 1,-0.2 1,0.2 0.2,0.2 0.2,1 -0.2,1 -0.2,0.2 -1,0.2 -1,-0.2 -0.2,-0.2 Z',
  spark:'M0,-1 C0.093,-0.427 0.427,-0.093 1,0 C0.427,0.093 0.093,0.427 0,1 C-0.093,0.427 -0.427,0.093 -1,0 C-0.427,-0.093 -0.093,-0.427 0,-1 Z',
};
export function shineSymbol(kind,curve=0,fill='white'){
  if(kind==='dot' && !curve)return svg('circle',{r:1,fill});
  const path=shinePaths[kind];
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
export function eyeShine(layer,side,catalog,transform){
  const {edit,shape}=layer,style=edit.shine;
  if((!style || style==='none') && !edit.highlight)return null;
  const [l,t,r,b]=shape.bounds,w=r-l,h=b-t,cx=(l+r)/2,cy=(t+b)/2;
  const x=(edit.shineX || 0)+(side==='left'?1:-1)*(edit.shineIn || 0);
  const y=edit.shineY || 0,scale=(edit.shineSize ?? 100)/100;
  const sx=scale*(edit.shineWidth ?? 100)/100,sy=scale*(edit.shineHeight ?? 100)/100;
  const group=svg('g',{transform,'data-eye-shine':side,'pointer-events':'none'});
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
