// Only built-in parts in a new design use the revised silhouettes.
// The original catalog, including immutable cache entries, is never changed.
import {rings} from './curves.js';
import {studioPaths} from './studioArtworkV2.paths.js';

// The runtime loads only the chosen styles. Share all untouched paths, and
// never put amended shapes back into the built-in cache or a user's project.
export function artworkForNewDesigns(source,figures){
  const catalog={...source},next={...figures};
  applyStudioArtworkV2(catalog,next);
  // The traced neck had different shoulder heights and widths on the two
  // sides. Keep the original 11 control points, centred on the shared head.
  next.bodies={...next.bodies};
  for(const id of ['01','02']){
    const body=next.bodies[id],head=body?.find(p=>p.key==='head');
    if(!head)continue;
    const axis=(head.bounds[0]+head.bounds[2])/2;
    const left=[[-6.5,183.35],[-8.1,184],[-9.1,188.55],[-6.7,197],[-3,199.3]];
    const ring=[...left.slice(1),[0,199.64],...left.slice().reverse().map(([x,y])=>[-x,y]),left[0]];
    next.bodies[id]=body.map(p=>p.key!=='neck'?p:{
      ...p,bounds:[axis-9.1,183.35,axis+9.1,199.64],rings:[ring.map(([x,y])=>[axis+x,y])],
    });
  }
  for(const [id,parts] of Object.entries(catalog)){
    if(!id.startsWith('fronthair_') || id==='fronthair_sully')continue;
    const parting=id==='fronthair_03' || id==='fronthair_04';
    catalog[id]=parts.map(part=>part.key.startsWith('root-') && part.shade==null
      ? {...part,shade:.269,rootTint:true,...(parting?{optional:false}:{})} : part);
  }
  return {catalog,bodies:next.bodies};
}

export function applyStudioArtworkV2(shapes,figures){
  for(const [style,edits] of Object.entries(studioPaths.hair)){
    const items=shapes[style];
    if(!Array.isArray(items))continue;
    shapes[style]=items.map(part=>edits[part.key]?{...part,...edits[part.key]}:part);
  }
  if(studioPaths.head && figures?.bodies){
    // Keep the original mount rectangle used by headPose: the PSD was
    // exported with that transform, including all face and hair anchors.
    const [outline]=rings(studioPaths.head);
    // figurePath uses point identity to spot a gap between fitted edges.
    outline[outline.length-1][3]=outline[0][0];
    const bodies={...figures.bodies};
    for(const id of ['01','02']){
      if(!bodies[id])continue;
      bodies[id]=bodies[id].map(part=>part.key==='head'
        ?{...part,rings:[outline.map(span=>span[0])],curveEdges:outline.map(span=>[span])}
        :part);
    }
    figures.bodies=bodies;
  }
}
