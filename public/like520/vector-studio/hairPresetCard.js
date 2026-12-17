import {defaultHairColor,drawHairTone,hairFill,svg} from './geometry.js';
import {defaultStudioSkin,earLayer,figurePath,hairFit,hairBaseLayer} from './figure.js';

// Only combination cards supply a reference cap. Single fringes rest
// directly on the optional scalp so their actual hairline stays visible.
export function hairPresetCard(catalog,head,project,parts,index){
  return hairCard(catalog,head,project,{...parts,back1:parts.back1 || 'back1_cap1'},'look-'+index);
}
export function frontHairCard(catalog,head,project,id){
  return hairCard(catalog,head,project,{fronthair:id},'fringe',project.edits[id]);
}

// Use the head registration box from headPose. Keep the reference face light
// so every card can show the whole silhouette without building a pet scene.
function hairCard(catalog,head,project,parts,prefix,edits){
  const thumb=svg('svg',{'aria-hidden':'true'});
  let w=162,top=80,bottom=329;
  if(parts.back1){w=174;top=65;bottom=336;}
  const {body}=project.figure;
  function layer(id){
    if(!id)return;
    const fit=hairFit(id.split('_')[0]);
    const group=svg('g',fit?{transform:fit.toString()}:{});
    const color=defaultHairColor(body,id,'var(--hair-preview)');
    const defaults={gradientStrength:project.hairGradientStrength};
    for(const shape of catalog[id]){
      if(shape.optional)continue;
      const [l,t,r,b]=shape.visualBounds || shape.bounds;
      const {a=1,d=1,e=0,f=0}=fit || {};
      w=Math.max(w,238-(a*l+e),a*r+e-238);
      top=Math.min(top,d*t+f);bottom=Math.max(bottom,d*b+f);
      const key=prefix+'-'+id+'-'+shape.key;
      const edit=edits?.[shape.key]?{...defaults,...edits[shape.key]}:defaults;
      const dye=project.hairPieceColors && edit.color?edit.color:color;
      const fill=hairFill(group,key,shape,dye,edit.gradient ?? project.hairGradient,edit);
      group.append(svg('path',{d:shape.path,fill,'fill-rule':'evenodd'}));
      drawHairTone(group,key+'-tone',shape,edit,project.rearHairLight);
    }
    thumb.append(group);
  }
  layer(parts.back2);
  layer(parts.back1);
  layer(parts.tuft);
  const [l,t,r,b]=head.bounds;
  const face=svg('g',{transform:'translate(76 88) scale('+324/(r-l)+' '+241/(b-t)+') translate('+(-l)+' '+(-t)+')'});
  face.append(earLayer(head),svg('path',{d:figurePath(head),fill:defaultStudioSkin,'fill-rule':'evenodd'}));
  if(project.hairBase)face.append(hairBaseLayer('var(--hair-preview)'));
  thumb.append(face);
  layer(parts.earhair);
  layer(parts.fronthair);
  thumb.setAttribute('viewBox',[228-w,top-10,2*w+20,bottom-top+20].join(' '));
  return thumb;
}
