// Only built-in parts in a new design use the revised silhouettes.
// The original catalog, including immutable cache entries, is never changed.
import {rings} from './curves.js';
import {studioPaths} from './studioArtworkV2.paths.js';

// The runtime loads only the chosen styles. Share all untouched paths, and
// never put amended shapes back into the built-in cache or a user's project.
export function artworkForNewDesigns(source,figures){
  const catalog={...source},next={...figures};
  applyStudioArtworkV2(catalog,next);
  for(const [id,parts] of Object.entries(catalog)){
    if(!id.startsWith('fronthair_') || id==='fronthair_sully')continue;
    catalog[id]=parts.map(part=>part.key.startsWith('root-') && part.shade==null
      ? {...part,shade:.269,rootTint:true} : part);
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
