import {defaultHairColor,drawHairTone,hairFill,hairGroup,hairPath,hairShape,isExtra,pose,svg} from './geometry.js';
import {defaultStudioSkin,earLayer,figurePath,hairFit,hairBaseLayer} from './figure.js';

// Only combination cards supply a reference cap. Single fringes rest
// directly on the optional scalp so their actual hairline stays visible.
export function hairPresetCard(catalog,head,project,parts,index,edits={}){
  return hairCard(catalog,head,project,{...parts,back1:parts.back1 || 'back1_cap1'},'look-'+index,edits);
}
export function frontHairCard(catalog,head,project,id){
  return hairCard(catalog,head,project,{fronthair:id},'fringe',undefined,project.edits[id]);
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
function hairCard(catalog,head,project,parts,prefix,edits,fringeDyes){
  const thumb=svg('svg',{'aria-hidden':'true'});
  let bottom=329;
  const {body}=project.figure;
  function layer(id){
    if(!id)return;
    const category=id.split('_')[0],slots=edits?.[id];
    let fit=hairFit(category);
    if(slots?.[hairGroup])fit=fit.multiply(pose(category,hairShape(catalog,id,slots,hairGroup),slots[hairGroup]));
    const group=svg('g',{transform:fit.toString()});
    const color=defaultHairColor(body,id,'var(--hair-preview)');
    const defaults={gradientStrength:project.hairGradientStrength};
    function paint(key,base){
      // Only preset overrides need a source lookup and a local transform.
      // A single fringe card keeps the stock silhouette with the user's dye.
      const change=slots?.[key];
      const shape=change?hairShape(catalog,id,slots,key):base;
      if(!shape || !(change?.visible ?? !shape.optional))return;
      const local=change && pose(category,shape,change);
      const matrix=local?fit.multiply(local):fit;
      const [l,t,r,b]=shape.visualBounds || shape.bounds;
      // SVG y' = bx + dy + f. Select the lowest corner after rotation or mirroring.
      bottom=Math.max(bottom,matrix.b*(matrix.b<0?l:r)+matrix.d*(matrix.d<0?t:b)+matrix.f);
      const target=local?svg('g',{transform:local.toString()}):group;
      if(local)group.append(target);
      const paintId=prefix+'-'+id+'-'+key;
      const override=change || fringeDyes?.[key];
      const edit=override?{...defaults,...override}:defaults;
      const baseColor=change?defaultHairColor(body,id,'var(--hair-preview)',change):color;
      const dye=project.hairPieceColors && edit.color?edit.color:baseColor;
      const fill=hairFill(target,paintId,shape,dye,edit.gradient ?? project.hairGradient,edit,category);
      target.append(hairPath(shape,fill));
      drawHairTone(target,paintId+'-tone',shape,edit,project.rearHairLight);
    }
    for(const shape of catalog[id])paint(shape.key,shape);
    if(slots)for(const key of Object.keys(slots))if(isExtra(key))paint(key);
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
