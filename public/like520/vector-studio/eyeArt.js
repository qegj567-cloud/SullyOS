import {eyeLights} from './drawnFinishes.js';
import {roundedPath,shineNames,svg} from './geometry.js';
const crossHeight=2.35;
export const shinePaths={
  dot:'M0,-1 C0.552,-1 1,-0.552 1,0 C1,0.552 0.552,1 0,1 C-0.552,1 -1,0.552 -1,0 C-1,-0.552 -0.552,-1 0,-1 Z',
  star:'M0,-0.905 L0.24,-0.235 0.95,-0.215 0.38,0.215 0.59,0.905 0,0.555 -0.59,0.905 -0.38,0.215 -0.95,-0.215 -0.24,-0.235 Z',
  cross:`M-0.2,-${crossHeight} L0.2,-${crossHeight} 0.2,-0.2 1,-0.2 1,0.2 0.2,0.2 0.2,${crossHeight} -0.2,${crossHeight} -0.2,0.2 -1,0.2 -1,-0.2 -0.2,-0.2 Z`,
  spark:'M0,-1 C0.093,-0.427 0.427,-0.093 1,0 C0.427,0.093 0.093,0.427 0,1 C-0.093,0.427 -0.427,0.093 -1,0 C-0.427,-0.093 -0.093,-0.427 0,-1 Z',
};
export function shineSymbol(kind,curve=0,fill='white'){
  if(kind==='dot' && !curve)return svg('circle',{r:1,fill});
  const path=shinePaths[kind],height=kind==='cross'?crossHeight:1;
  return svg('path',{d:curve?roundedPath(path,[-1,-height,1,height],curve):path,fill});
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
export function eyeShine(layer,side,transform,lashAt){
  const {edit,shape}=layer,style=edit.shine;
  if((!style || style==='none') && !edit.highlight)return null;
  const [l,t,r,b]=shape.bounds,w=r-l,h=b-t,cx=(l+r)/2,cy=(t+b)/2;
  // Uploaded artwork stays in its own coordinates. Built-in glints share
  // one anchor, even for composite shapes with satellite dots.
  const inset=Object.hasOwn(shineNames,style) || Object.hasOwn(eyeLights,style)?w*.12:0;
  const x=(edit.shineX || 0)+(side==='left'?1:-1)*(inset+(edit.shineIn || 0));
  // The crescent is the visible part of a full disk behind the upper lash.
  const anchor=eyeLights[style]?.atLash?lashAt?.(cx+x) ?? cy:cy;
  const y=anchor+(edit.shineY || 0),scale=(edit.shineSize ?? 100)/100;
  const sx=scale*(edit.shineWidth ?? 100)/100,sy=scale*(edit.shineHeight ?? 100)/100;
  const group=svg('g',{transform,'data-eye-shine':side,'pointer-events':'none'});
  const adjusted=svg('g',{transform:'translate('+(cx+x)+' '+y+') rotate('+(edit.shineAngle || 0)+') scale('+sx+' '+sy+') translate('+(-cx)+' '+(-cy)+')'});
  if(Object.hasOwn(shineNames,style)){
    const symbol=shineSymbol(style,edit.shineCurve,edit.shineColor);
    symbol.setAttribute('transform','translate('+cx+' '+cy+') scale('+Math.min(w,h)*.16+')');
    adjusted.append(symbol);
  }else if(Object.hasOwn(eyeLights,style)){
    const light=eyeLights[style],size=Math.min(w,h)*.16;
    adjusted.append(svg('path',{d:light.path,fill:edit.shineColor || '#ffffff',
      transform:'translate('+cx+' '+cy+') scale('+(side==='left'?size:-size)+' '+size+') '+(light.transform || '')}));
  }
  if(edit.highlight)adjusted.append(svg('image',{href:edit.highlight,width:472,height:472}));
  group.append(adjusted);
  return group;
}
