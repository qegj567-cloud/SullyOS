import {defaultHairColor,drawHairTone,hairFill,hairPath,svg} from './geometry.js';
import {defaultStudioSkin,earLayer,figurePath,hairFit,hairBaseLayer} from './figure.js';

// Only combination cards supply a reference cap. Single fringes rest
// directly on the optional scalp so their actual hairline stays visible.
export function hairPresetCard(catalog,head,project,parts,index){
  return hairCard(catalog,head,project,{...parts,back1:parts.back1 || 'back1_cap1'},'look-'+index);
}
export function frontHairCard(catalog,head,project,id){
  return hairCard(catalog,head,project,{fronthair:id},'fringe',project.edits[id]);
}

// Keep a fixed head size and centre within each length, including room
// for the tallest tufts and the two wide locks of the longest tails.
export function hairCardBox(bottom){
  if(bottom<=390)return '10 8 456 392';
  if(bottom<=478)return '10 8 456 480';
  return '-29 8 534 696';
}

// Use the head registration box from headPose. Keep the reference face light
// so every card can show the whole silhouette without building a pet scene.
function hairCard(catalog,head,project,parts,prefix,edits){
  const thumb=svg('svg',{'aria-hidden':'true'});
  let bottom=329;
  const {body}=project.figure;
  function layer(id){
    if(!id)return;
    const fit=hairFit(id.split('_')[0]);
    const group=svg('g',fit?{transform:fit.toString()}:{});
    const color=defaultHairColor(body,id,'var(--hair-preview)');
    const defaults={gradientStrength:project.hairGradientStrength};
    for(const shape of catalog[id]){
      if(shape.optional)continue;
      const b=(shape.visualBounds || shape.bounds)[3];
      bottom=Math.max(bottom,fit?fit.d*b+fit.f:b);
      const key=prefix+'-'+id+'-'+shape.key;
      const edit=edits?.[shape.key]?{...defaults,...edits[shape.key]}:defaults;
      const dye=project.hairPieceColors && edit.color?edit.color:color;
      const fill=hairFill(group,key,shape,dye,edit.gradient ?? project.hairGradient,edit);
      group.append(hairPath(shape,fill));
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
  thumb.setAttribute('viewBox',hairCardBox(bottom));
  return thumb;
}
