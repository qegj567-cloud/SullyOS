import {eyeLights} from './drawnFinishes.js';
import {originalShines,roundedPath,shineNames,svg} from './geometry.js';
export const shinePaths={
  dot:'M0,-1 C0.552,-1 1,-0.552 1,0 C1,0.552 0.552,1 0,1 C-0.552,1 -1,0.552 -1,0 C-1,-0.552 -0.552,-1 0,-1 Z',
  star:'M0,-0.905 L0.24,-0.235 0.95,-0.215 0.38,0.215 0.59,0.905 0,0.555 -0.59,0.905 -0.38,0.215 -0.95,-0.215 -0.24,-0.235 Z',
  cross:'M-0.2,-1 L0.2,-1 0.2,-0.2 1,-0.2 1,0.2 0.2,0.2 0.2,1 -0.2,1 -0.2,0.2 -1,0.2 -1,-0.2 -0.2,-0.2 Z',
  spark:'M0,-1 C0.093,-0.427 0.427,-0.093 1,0 C0.427,0.093 0.093,0.427 0,1 C-0.093,0.427 -0.427,0.093 -1,0 C-0.427,-0.093 -0.093,-0.427 0,-1 Z',
};
// Redrawn highlights use iris-relative coordinates. Their vertical centres
// stay just under the lash, even on narrow irises. Prior projects retain
// their PNG crops and the hand-placed original outline from drawnFinishes.
const softShines={
  'ink-cross':'M.435 .29 Q.51 .29 .51 .36 V.44 H.59 Q.66 .44 .66 .51 Q.66 .58 .59 .58 H.51 V.67 Q.51 .74 .435 .74 Q.36 .74 .36 .67 V.58 H.28 Q.21 .58 .21 .51 Q.21 .44 .28 .44 H.36 V.36 Q.36 .29 .435 .29Z',
  'ink-heart':'M.46 .73 C.396 .68 .21 .563 .21 .46 C.21 .316 .37 .299 .46 .41 C.55 .299 .71 .316 .71 .46 C.71 .563 .524 .68 .46 .73Z',
  'ink-stroke':'M.44 .32 Q.506 .32 .506 .39 V.64 Q.506 .71 .44 .71 Q.374 .71 .374 .64 V.39 Q.374 .32 .44 .32Z',
  'ink-mark':'M.45 .28 Q.552 .28 .54 .37 L.51 .58 Q.504 .63 .45 .63 Q.396 .63 .39 .58 L.36 .37 Q.348 .28 .45 .28Z M.45 .67 A.065 .065 0 1 0 .45 .8 A.065 .065 0 1 0 .45 .67Z',
  'ink-diamond':'M.44 .235 C.46 .405 .51 .48 .654 .51 C.51 .54 .46 .615 .44 .785 C.42 .615 .37 .54 .226 .51 C.37 .48 .42 .405 .44 .235Z',
  '01':'M.22 .42 C.22 .328 .72 .328 .72 .42 C.72 .477 .66 .514 .58 .53 C.669 .665 .331 .665 .397 .53 C.29 .525 .22 .477 .22 .42Z',
  '02':'M.243 .47 C.262 .39 .662 .311 .691 .424 C.709 .493 .655 .548 .572 .566 C.612 .696 .384 .736 .391 .597 C.296 .608 .224 .558 .243 .47Z',
  '03':'M.23 .407 C.252 .33 .38 .351 .496 .335 C.621 .317 .668 .346 .664 .43 C.66 .483 .617 .535 .567 .55 C.578 .722 .356 .715 .345 .558 C.271 .544 .209 .485 .23 .407Z',
  '05':'M.293 .416 C.286 .297 .601 .313 .61 .434 C.619 .584 .3 .549 .293 .416Z M.44 .572 A.073 .066 0 1 0 .44 .704 A.073 .066 0 1 0 .44 .572Z',
  '06':'M.235 .462 Q.24 .392 .322 .405 Q.46 .43 .603 .416 Q.72 .402 .651 .513 Q.612 .567 .533 .587 C.527 .69 .373 .69 .362 .587 Q.225 .556 .235 .462Z',
};
function softShine(style,[l,t,r,b],fill='white'){
  return svg('path',{d:softShines[style],transform:'translate('+l+' '+t+') scale('+(r-l)+' '+(b-t)+')',fill});
}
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
export function originalShineSwatch(code,side,catalog,bounds,project){
  if(project?.artVersion===2 && softShines[code])return softShine(code,bounds);
  const reference=catalog['eyes_'+code].find(s=>s.key===side+'-iris') || catalog.eyes_01.find(s=>s.key===side+'-iris');
  const [l,t,r,b]=reference.bounds,[x,y,right,bottom]=bounds;
  const crop=svg('svg',{x,y,width:right-x,height:bottom-y,viewBox:[l,t,r-l,b-t].join(' '),preserveAspectRatio:'none',overflow:'hidden'});
  const file='highlight-original-'+code;
  crop.append(svg('image',{href:'../../room3d/face/'+file+'.png',width:472,height:472}));
  return crop;
}
export function drawnShineSwatch(style,side,[l,t,r,b],fill='white',project){
  if(project?.artVersion===2 && softShines[style])return softShine(style,[l,t,r,b],fill);
  return svg('path',{d:eyeLights[style][side],transform:'translate('+l+' '+t+') scale('+(r-l)+' '+(b-t)+')',fill,'fill-rule':'evenodd'});
}
export function eyeShine(layer,side,catalog,transform,project){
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
  }else if(Object.hasOwn(eyeLights,style))adjusted.append(drawnShineSwatch(style,side,shape.bounds,edit.shineColor,project));
  else if(originalShines.includes(style))adjusted.append(originalShineSwatch(style,side,catalog,shape.bounds,project));
  if(edit.highlight)adjusted.append(svg('image',{href:edit.highlight,width:472,height:472}));
  group.append(adjusted);
  return group;
}
