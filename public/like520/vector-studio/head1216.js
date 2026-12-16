import {svg} from './geometry.js';
import {rings} from './curves.js';
import {headPaths} from './head1216.paths.js';

export const validEarStyle=style=>style==='none' || Object.hasOwn(headPaths.ears,style);

// Latest 675 × 640 sketch, centred on the existing neck. Mirrored cubics
// smooth the cheeks into a horizontal tangent at the chin.
const refinedFace='M233.125,30C265.513,30 290.732,47.475 305.875,70C312.099,79.258 317.25,93.597 317.25,108.5C317.25,130.535 310.478,150.228 297.75,165C283.593,181.43 255.351,189.5 233.125,189.5C210.899,189.5 182.657,181.43 168.5,165C155.772,150.228 149,130.535 149,108.5C149,93.597 154.151,79.258 160.375,70C175.518,47.475 200.737,30 233.125,30Z';

// The face occupies less of the same head frame now the ears are separate.
// Keep the original bounds as the common mount for hair, clothing and eyes.
export function splitHeadBodies(bodies,version=3){
  const next={...bodies};
  const face=version===4?refinedFace:headPaths.face;
  const [outline]=rings(face);
  outline[outline.length-1][3]=outline[0][0];
  for(const id of ['01','02']){
    if(!bodies[id])continue;
    next[id]=bodies[id].map(part=>{
      if(part.key==='neck')return {...part,neckShadow:true};
      if(part.key!=='head')return part;
      return {...part,splitHead:true,facePath:face,rings:[outline.map(edge=>edge[0])],curveEdges:outline.map(edge=>[edge])};
    });
  }
  return next;
}

// Derive the second pigment from the user's current skin. Preserve the
// artist's exact colours on the original #ffe8dc base.
function pigment(skin,reference){
  return '#'+skin.slice(1).match(/../g).map((hex,i)=>
    Math.round(parseInt(hex,16)*reference[i]/[255,232,220][i]).toString(16).padStart(2,'0')).join('');
}
function ears(style,skin){
  const layer=svg('g',{'data-ears':style});
  if(style==='none')return layer;
  const wings=style==='wing' || style==='longWing';
  layer.append(svg('path',{d:headPaths.ears[style],fill:wings?'#fff6e9':skin}));
  if(style==='point')layer.append(svg('path',{d:headPaths.inner,fill:pigment(skin,[221,200,190])}));
  return layer;
}
export function earPreview(style,skin='#ffefe5',face=headPaths.face){
  const root=svg('svg',{viewBox:'64 14 340 192','aria-hidden':'true'});
  root.append(ears(style,skin),svg('path',{d:face,fill:skin}));
  return root;
}
export function drawHeadDetails(node,part,d,skin,style='round'){
  if(part.splitHead && style!=='none'){
    // The editable contour remains the first direct path in the node.
    node.prepend(ears(style,skin));
  }
  if(part.neckShadow){
    const id='neck-shade-'+part.id;
    const clip=svg('clipPath',{id});
    clip.append(svg('path',{d}));
    const accent=svg('g',{'data-neck-shadow':'','clip-path':'url(#'+id+')','pointer-events':'none'});
    accent.append(svg('path',{d:headPaths.shadow,fill:pigment(skin,[237,202,184])}));
    node.append(clip,accent);
  }
}
