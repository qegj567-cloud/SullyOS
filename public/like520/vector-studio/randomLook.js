import {arcIris,hairLightStyles,originalShines,shineNames} from './geometry.js';
import {eyeLights,mouthStyles} from './drawnFinishes.js';
import {applyCombination} from './faceCombinations.js';
import {extraEyes,isExtraEye} from './eyeProfiles.js';
import {hairShelfStyles,wearSection} from './hairSections.js';
import {inspiredLook} from './wardrobeLooks.js';
import {fitsBody} from './figure.js';
import {legwearItems} from './glassLeg.js';
import {garmentSnapshot,wearGarments} from './personalCloset.js';

const dyes=['#36313c','#4c3934','#755152','#966448','#c28860','#e6c399','#d4b4bf',
  '#b58491','#8a6f91','#b9b3dc','#93b3c6','#4d5c78','#526660','#aaadaf','#e2dad4'];
const irises=['#875344','#7e5847','#658c9e','#7b729c','#81916a','#cf8f52','#b87988','#645b79'];

// Build off the live project without writing into it. One editor snapshot
// can undo the whole roll; the closet and embedded user images stay intact.
export function randomLook(current,figures,items,catalog,random=Math.random){
  const pick=list=>list[Math.floor(random()*list.length)];
  const selected={...current.selected};
  const edits=Object.fromEntries(Object.entries(current.edits).map(([id,slots])=>
    [id,Object.fromEntries(Object.entries(slots).map(([k,v])=>[k,{...v}]))]));
  const project={...current,selected,edits,hideFace:false,hairPieceColors:false,
    hairColor:pick(dyes.filter(c=>c!==current.hairColor)),
    hairHighlights:random()<.82,hairShineStyle:pick(Object.keys(hairLightStyles))};
  delete project.hiddenFeatures;
  if(current.artwork)project.artwork=Object.fromEntries(Object.entries(current.artwork).map(
    ([k,shelf])=>[k,k==='skin'?shelf:{...shelf,selected:null}]));

  const hair=section=>pick(hairShelfStyles(section,items,catalog));
  selected.fronthair=hair('fronthair').id;
  selected.earhair=random()<.9?hair('earhair').id:null;
  wearSection(project,catalog,'crown',hair('crown'));
  wearSection(project,catalog,'tuft',random()<.53?hair('tuft'):null);
  wearSection(project,catalog,'wisps',hair('wisps'));
  wearSection(project,catalog,'tails',hair('tails'));
  const eyes=items.filter(i=>i.categoryKey==='eyes' && i.id!=='eyes_sully').map(i=>i.id);
  const open=eyes.filter(id=>catalog[id].some(s=>s.key==='left-iris'));
  const frame=pick(eyes);
  applyCombination(project,catalog,{eyes:frame,brow:pick(eyes),mouth:pick(Object.keys(mouthStyles))});
  if(random()<.22)project.nose.style='none';
  const sources=kind=>project.artVersion>=3?
    [...open,...extraEyes.filter(item=>isExtraEye(item.id,'left-'+kind)).map(item=>item.id)]:open;
  const slots=edits[selected.eyes],iris=pick(sources('iris')),lower=pick(open),lid=pick(eyes);
  const upper=project.artVersion>=3 && open.includes(frame)?pick(sources('upper')):frame;
  if(project.artVersion>=3)project.earStyle=pick(['round','point','wing','longWing']);
  const color=pick(irises),shine=pick([...originalShines,...Object.keys(shineNames),...Object.keys(eyeLights)]);
  // The eye assembly and its pieces each scale independently. Clear both
  // multipliers, including pieces hidden by a closed-eye roll. Uploaded
  // images depend on the local transform they were placed against.
  for(const {key} of catalog.eyes_01){
    const edit=slots[key];
    if(!edit || key.endsWith('-brow') || edit.texture || edit.highlight)continue;
    delete edit.width;
    delete edit.height;
  }
  for(const side of ['left','right']){
    const pupil=slots[side+'-iris'];
    pupil.source=iris;
    if(!pupil.texture && !pupil.highlight)pupil.color=color;
    if(!pupil.texture)pupil.irisArt=arcIris;
    if(!pupil.highlight)pupil.shine=shine;
    slots[side+'-upper'].source=upper;
    slots[side+'-lower'].source=lower;
    slots[side+'-lid'].source=lid;
  }

  const body=current.figure || {body:'original',symmetry:true,clothes:{},edits:{}};
  const outfit=inspiredLook(figures,body.body,random);
  let change=outfit.figure || {clothes:outfit.clothes,edits:{},trims:[]};
  const pairs=legwearItems.filter(item=>fitsBody(item,body.body));
  const pair=pairs.length && random()<1/3 ? pick(pairs) : null;
  // Skip the generated socks and their dye so they neither hide the glass
  // nor replace the wearer's stored sock edits. Shoes stay in the outfit.
  if(pair && change.clothes.sock){
    const {sock,...clothes}=change.clothes;
    change=garmentSnapshot(change,clothes);
  }
  // Seed the worn slot instead of replacing it with an unedited outfit item.
  const previous=body.clothes.legwear;
  const legwear=pair && (previous?.split('-copy-')[0]===pair.id?previous:pair.id);
  const result=wearGarments({...body,clothes:legwear?{legwear}:{}},change,'outfit');
  // A randomly chosen catalog item might also have a hand-painted overlay.
  for(const [key,edit] of Object.entries(body.edits)){
    if(edit.texture || edit.customArt)result.figure.edits[key]=edit;
  }
  project.figure=result.figure;
  return project;
}
