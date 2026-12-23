import {isLegacyLook,usesPreviousHair,usesPreviousFace,readSavedProject,newProject,faceFeatures,setHiddenFeatures} from './geometry.js';
import {garmentSnapshot} from './personalCloset.js';
import {artworkLayers} from './customArtwork.js';

const hair=['fronthair','earhair','back1','back2','tuft'];
const face=['eyes','nose','mouth'];
const slotsFor=key=>key==='hair'?hair:key==='face'?face:[key];
const revision=old=>({version:old.version,previousFace:usesPreviousFace(old)});
const hasOldClothing=raw=>Object.values(raw?.figure?.clothes || {}).flat().some(id=>raw.figure.edits?.[id+':whole']?.previousStyle);

// The editor loads this once. A desktop pet only requests the revisions it
// actually wears, never the archive or another body's unused pieces.
export async function loadRevisions(raw,editor=false){
  const style=raw?.previousStyle;
  const [previous,legacy,eyes]=await Promise.all([
    editor || usesPreviousHair(raw) || style || hasOldClothing(raw)?import('./previousParts.js'):null,
    editor || usesPreviousFace(raw) || style?.previousFace || style?.version===17?import('./legacyParts.js'):null,
    editor || isLegacyLook(raw) || style?.version===17?import('./legacyEyes.js'):null,
  ]);
  return {previous,legacy,eyes};
}

export function resolveStyle(assets,raw,tools){
  const {previous,legacy,eyes}=tools;
  const old=usesPreviousHair(raw);
  const style=old?null:raw?.previousStyle;
  const slots=[17,18].includes(style?.version) && Array.isArray(style.slots)?style.slots:null;
  const classic=old?isLegacyLook(raw):style?.version===17;
  const oldFace=old?usesPreviousFace(raw):classic || style?.previousFace;
  const previousClothes=previous?.earlierClothes;
  if(!old && !slots)return {...assets,figures:{...assets.figures,previousClothes}};
  const prior=previous.previousParts(assets);
  const resolved=oldFace?legacy.legacyParts(prior,classic):prior;
  const use=key=>old || slots.includes(key);
  const drawEyeLayer=classic && use('eyes')?eyes.drawLegacyEyes:undefined;
  if(old)return {...resolved,drawEyeLayer};
  const catalog={...assets.catalog};
  for(const [id,parts] of Object.entries(resolved.catalog)){
    if(use(id.split('_')[0]))catalog[id]=parts;
  }
  const figures={...assets.figures,previousClothes,previousSlots:slots,
    bodies:use('skin')?resolved.figures.bodies:assets.figures.bodies,
    legacyLook:classic,previousFace:oldFace,previousHair:hair.some(use)};
  return {catalog,figures,drawEyeLayer};
}

function pinClothing(figure){
  if(!figure)return;
  for(const id of Object.values(figure.clothes).flat()){
    if(/^cloth-9\d{39}/.test(id))continue;
    (figure.edits[id+':whole'] ??= {}).previousStyle=true;
  }
}

// A native import is a detached set of editable parameters, not a screenshot.
// Keep only worn edits, including copies and their trims, never the entire library.
function archive(project){
  const {bodySlots,legacyStyle,previousStyle,artwork,figure,edits,...look}=project;
  const used=new Set(Object.values(look.selected));
  const result=structuredClone({...look,edits:Object.fromEntries(Object.entries(edits).filter(([id])=>used.has(id)))});
  if(figure){
    result.figure={body:figure.body,symmetry:figure.symmetry,ears:figure.ears,...garmentSnapshot(figure,figure.clothes)};
    // A copy of a custom garment refers to its base image.
    for(const id of Object.values(figure.clothes).flat()){
      const key=id.split('-copy-')[0]+':whole';
      if(figure.edits[key]?.garmentArt)result.figure.edits[key]=structuredClone(figure.edits[key]);
    }
  }
  for(const [key,shelf] of Object.entries(artwork || {})){
    const items=artworkLayers(shelf);
    if(!items.length || key==='skin')continue;
    (result.artwork ??= {})[key]={items:structuredClone(items),selected:items.indexOf(shelf.items[shelf.selected]),layered:items.length>1};
  }
  return result;
}

function importWorn(project){
  if(!usesPreviousHair(project))return;
  pinClothing(project.figure);
  if(!project.wardrobeOnly){
    project.legacyStyle=archive(project);
    project.previousStyle={...revision(project),slots:[...hair,...face,'skin']};
    project.hairBase=false;
    project.eyesOverHair=project.eyesOverHair===true;
    project.rearHairLight=project.rearHairLight===true;
    if(project.version===18)project.hairGradientStrength ??= 35;
  }
  project.version=newProject().version;
}

// Never write through to the character on open. Only the user's save action
// persists the archive. A second visit must not archive the new clothes again.
export function readStudioProject(raw,assets,tools){
  const {catalog}=resolveStyle(assets,raw,tools);
  const project=readSavedProject(raw,catalog);
  importWorn(project);
  for(const draft of Object.values(project.bodySlots || {}))importWorn(draft);
  return project;
}

export function useCurrentStyle(project,keys){
  const style=project.previousStyle;
  if(!style)return false;
  const slots=style.slots.filter(k=>!keys.includes(k));
  if(slots.length===style.slots.length)return false;
  if(slots.length)project.previousStyle={...style,slots};
  else delete project.previousStyle;
  return true;
}

export function wearingPrevious(project,key){
  const old=project.legacyStyle;
  if(!old)return false;
  const slots=slotsFor(key);
  return slots.every(k=>{
    if(!project.previousStyle?.slots.includes(k))return false;
    if(face.includes(k) && (project.hideFace || !!old.hiddenFeatures?.[k]!==!!project.hiddenFeatures?.[k]))return false;
    if(k==='skin')return true;
    const current=artworkLayers(project.artwork?.[k]),saved=artworkLayers(old.artwork?.[k]);
    if(current.length || saved.length){
      return (key==='hair' || key==='face') && saved.length===current.length && saved.every((item,i)=>sameImage(item,current[i]));
    }
    if(k==='nose')return old.nose.style===project.nose.style;
    if(k==='mouth')return old.mouthStyle===project.mouthStyle;
    return (old.selected[k]??null)===(project.selected[k]??null);
  });
}

const sameImage=(a,b)=>a.png===b.png && a.setId===b.setId && a.setIndex===b.setIndex;

export function restorePrevious(project,key){
  const old=project.legacyStyle;
  const keys=slotsFor(key);
  const slots=[...new Set([...(project.previousStyle?.slots || []),...keys])];
  const result={...project,previousStyle:{...revision(old),slots},selected:{...project.selected},edits:{...project.edits}};
  for(const slot of key==='hair'?[...keys,'hairshine']:keys){
    if(slot==='skin'){
      result.figure={...project.figure,ears:old.figure?.ears};
      continue;
    }
    const saved=old.artwork?.[slot];
    const live=project.artwork?.[slot];
    if(saved || live){
      const items=[...(live?.items || [])];
      let selected=null;
      for(const item of saved?.items || []){
        let index=items.findIndex(a=>sameImage(a,item));
        if(index<0)index=items.push(structuredClone(item))-1;
        else items[index]=structuredClone(item);
        if(item===saved.items[saved.selected])selected=index;
      }
      result.artwork={...result.artwork,[slot]:{items,selected,layered:!!saved?.layered}};
    }
    if(slot==='hairshine')continue;
    if(slot==='nose' || slot==='mouth'){
      result[slot]={...old[slot]};
      if(slot==='mouth')result.mouthStyle=old.mouthStyle;
    }else{
      const id=old.selected[slot] ?? null;
      result.selected[slot]=id;
      if(id && old.edits[id])result.edits[id]=structuredClone(old.edits[id]);
      else if(id)delete result.edits[id];
    }
  }
  if(key==='hair'){
    for(const field of ['hairColor','hairPieceColors','hairGradient','hairHighlights','hairShineStyle','hairShineColor','hairShineOpacity','hairOutlines']){
      result[field]=structuredClone(old[field]);
    }
    result.hairGradientStrength=old.hairGradientStrength ?? (old.version===18?35:undefined);
    result.hairGradientColor=old.hairGradientColor;
    result.hairBase=false;
    result.rearHairLight=old.rearHairLight===true;
  }
  if(key==='face'){
    result.hideFace=old.hideFace;
    result.hiddenFeatures=old.hiddenFeatures && {...old.hiddenFeatures};
    result.eyesOverHair=old.eyesOverHair===true;
  }else if(face.includes(key)){
    setHiddenFeatures(result,Object.fromEntries(faceFeatures.map(k=>[k,k!==key && !!(project.hideFace || project.hiddenFeatures?.[k])])));
  }
  return result;
}
