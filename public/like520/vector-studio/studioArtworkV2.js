// Only built-in parts in a new design use the revised silhouettes.
// The original catalog, including immutable cache entries, is never changed.
import {rings} from './curves.js';
import {studioPaths} from './studioArtworkV2.paths.js';
import {splitHeadBodies} from './head1216.js';
import {applyHair1216} from './studioHair1216.js';

// Follow the lower edge of the raised bangs. The two supplied sketches
// share a folded centre but the side part has one much taller peak.
const hairlineShadows={
  fronthair_03:'M198.6,171 C199.4,153 208.4,127.8 214.1,120.5 C215.1,119.3 215.7,119.4 216.7,120.5 C223.6,128.4 231.8,143 237.5,154.9 C243.2,143 251.4,128.4 258.3,120.5 C259.3,119.4 259.9,119.3 260.9,120.5 C266.6,127.8 275.6,153 276.4,171 C266,164.4 251.5,161.5 237.5,164.1 C223.5,161.5 209,164.4 198.6,171Z',
  fronthair_04:'M256.9,174.4 C256.8,153.4 258,131.5 266.6,119.6 C267.3,118.5 268.4,118.1 269.6,119.2 C281.9,130.6 291.8,152 297.1,167.7 C301.5,156.9 305.6,147.3 309.7,142.9 C310.2,142.3 310.7,142.4 311,143.2 C316.7,157.6 320.5,174.3 322.6,189.6 C316.3,183.2 304.6,177.9 297.1,176.6 C286.5,171.7 269.6,170.5 256.9,174.4Z',
};

// The runtime loads only the chosen styles. Share all untouched paths, and
// never put amended shapes back into the built-in cache or a user's project.
export function artworkForNewDesigns(source,figures,version=2){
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
    catalog[id]=parts.map(part=>{
      if(parting && version>=3 && part.key==='center'){
        return {...part,hairTone:{path:hairlineShadows[id],mix:-.25}};
      }
      if(!part.key.startsWith('root-'))return part;
      // The second centre part already carries a shade in its source file.
      if(version>=16)return {...part,shade:part.shade ?? .269,rootTint:true,rootShadow:true};
      if(part.shade!=null)return part;
      // v2 showed the two optional crown creases. Preserve those saves.
      return {...part,shade:.269,rootTint:true,...(parting && version===2?{optional:false}:{})};
    });
  }
  if(version>=3){
    next.bodies=splitHeadBodies(next.bodies,version);
    applyHair1216(catalog,version);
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
