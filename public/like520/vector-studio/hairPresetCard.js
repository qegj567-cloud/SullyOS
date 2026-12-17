import {defaultHairColor,drawHairTone,hairFill,svg} from './geometry.js';
import {defaultStudioSkin,earLayer,figurePath} from './figure.js';

// Use the head registration box from headPose. Keep the reference face light
// so every card can show the whole silhouette without building a pet scene.
export function hairPresetCard(catalog,head,project,parts,index){
  const thumb=svg('svg',{'aria-hidden':'true'});
  let w=174,top=65,bottom=336;
  const {body}=project.figure;
  function layer(id,side=false){
    if(!id)return;
    const group=svg('g',side?{transform:'translate(238 0) scale(.94 1) translate(-238 0)'}:{});
    const color=defaultHairColor(body,id,'var(--hair-preview)');
    const edit={gradientStrength:project.hairGradientStrength};
    for(const shape of catalog[id]){
      if(shape.optional)continue;
      const [l,t,r,b]=shape.visualBounds || shape.bounds;
      w=Math.max(w,238-l,r-238);
      top=Math.min(top,t);bottom=Math.max(bottom,b);
      const key='look-'+index+'-'+id+'-'+shape.key;
      const fill=hairFill(group,key,shape,color,project.hairGradient,edit);
      group.append(svg('path',{d:shape.path,fill,'fill-rule':'evenodd'}));
      drawHairTone(group,key+'-tone',shape,edit,project.rearHairLight);
    }
    thumb.append(group);
  }
  layer(parts.back2);
  // A fixed cap keeps all front-only previews comparable.
  layer(parts.back1 || 'back1_cap1');
  layer(parts.tuft);
  const [l,t,r,b]=head.bounds;
  const face=svg('g',{transform:'translate(76 88) scale('+324/(r-l)+' '+241/(b-t)+') translate('+(-l)+' '+(-t)+')'});
  face.append(earLayer(head),svg('path',{d:figurePath(head),fill:defaultStudioSkin,'fill-rule':'evenodd'}));
  thumb.append(face);
  layer(parts.earhair,true);
  for(const cx of [183,293]){
    thumb.append(svg('ellipse',{cx,cy:267,rx:10,ry:15,fill:'#593f50'}),
      svg('circle',{cx:cx+(cx<238?3:-3),cy:261,r:3.6,fill:'white'}));
  }
  thumb.append(svg('path',{d:'M228 290q10 9 20 0',fill:'none',stroke:'#ad7276','stroke-width':4,'stroke-linecap':'round'}));
  layer(parts.fronthair);
  thumb.setAttribute('viewBox',[228-w,top-10,2*w+20,bottom-top+20].join(' '));
  return thumb;
}
