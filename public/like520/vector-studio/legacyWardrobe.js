import {fitsBody,garmentTemplate,wornStyles} from './figure.js';
import {garmentSnapshot,removeWorn,wearCombination,wearGarments} from './personalCloset.js';
import {visibleClothes} from './specialBody.js';

export const previousStyle=(figure,id)=>figure?.edits?.[id+':whole']?.previousStyle===true;

// Treat the initial outfit like an import, but keep its original vector parts,
// attachment points and per-instance edits. No new image or closet entry.
export function legacyWardrobe(data,state,saved){
  const items=[],clothes={};
  if(!saved || (saved.body==='original')!==(state.body==='original'))return {items};
  for(const [slot,worn] of Object.entries(visibleClothes(state,saved.clothes))){
    const ids=[];
    for(const id of wornStyles(worn)){
      const template=garmentTemplate(data,id,saved);
      if(template?.slot!==slot || !fitsBody(template,state.body))continue;
      ids.push(id);
      // Uploads already own a card on their shelf. Retain them in the complete look.
      if(template.art)continue;
      const copy=id.split('-copy-')[1];
      // Shelf names follow today's editor even if the old cut was reclassified
      // (e.g. the astrological cape still occupies the collar slot).
      const shelf=garmentTemplate(data,id)?.shelf;
      items.push({...template,shelf,name:'旧版 · '+template.name+(copy?' · '+copy:''),legacyId:id,archive:saved});
    }
    if(ids.length)clothes[slot]=ids.length===1?ids[0]:ids;
  }
  if(!Object.keys(clothes).length)return {items};
  return {items,outfit:{name:'旧版穿搭',setId:'legacy-outfit',figure:{...saved,clothes}}};
}

// The regular catalog remembers the last edits on an unworn base id. When
// deliberately choosing its new design, don't revive the previous cut or
// apply its old landmark edits and trims to an unrelated new outline.
export function resetPreviousStyles(state,ids,before=state){
  // A preset may already have overwritten :whole while leaving old sleeve
  // edits and trims attached, so check the incoming state in that case.
  const drop=new Set(ids.filter(id=>previousStyle(state,id) || previousStyle(before,id)));
  if(!drop.size)return state;
  const trims=(state.trims || []).filter(t=>{
    if(!drop.has(t.host.split(':')[0]))return true;
    drop.add(t.id);
    return false;
  }).map(t=>{
    if(!drop.has(t.peer))return t;
    const {peer,...rest}=t;
    return rest;
  });
  const edits=Object.fromEntries(Object.entries(state.edits).filter(([key])=>!drop.has(key.split(':')[0])));
  return {...state,edits,trims};
}

export function legacyPiece(item){
  return garmentSnapshot(item.archive,{[item.slot]:item.legacyId});
}

export function matchesLegacyPiece(state,item,id){
  if(!previousStyle(state,id) || id.split('-copy-')[0]!==item.id)return false;
  // Trying on an old item next to a modern edit can allocate a fresh copy.
  // Prefer an exact archived instance if the old outfit itself had copies.
  const ids=wornStyles(item.archive.clothes[item.slot]);
  return ids.includes(id)?item.legacyId===id:item.legacyId===ids.find(k=>k.split('-copy-')[0]===item.id);
}

export function wearLegacyPiece(state,item,target,append){
  const {slot}=item,stack=wornStyles(state.clothes[slot]);
  const replace=!append && stack.includes(target);
  let current=replace?removeWorn(state,new Set([target])):state;
  if(!wornStyles(current.clothes[slot]).includes(item.id))current=resetPreviousStyles(current,[item.id]);
  const result=wearGarments(current,legacyPiece(item),'item');
  // wearGarments allocates an independent instance and rewires trims. A
  // replacement must stay in the previous layer, e.g. below an outer coat.
  if(replace && stack.length>1){
    result.figure.clothes[slot]=stack.map(id=>id===target?result.id:id);
  }
  return result;
}

// Category combinations normally keep the last edits for each catalog id.
// Only reset legacy instances supplied by this combination, not old layers
// intentionally worn underneath it or another piece on the same shelf.
export function wearCurrentCombination(data,state,outfit,previous,activeId,stack){
  const result=wearCombination(data,state,outfit,previous,activeId,stack);
  if(!result.id)return result;
  const members=result.figure.combinations.at(-1).members;
  const clean=resetPreviousStyles(result.figure,members,state);
  if(clean===result.figure)return result;
  const sources=Object.values(visibleClothes(state,outfit.figure.clothes)).flatMap(wornStyles);
  members.forEach((id,index)=>{
    if(!previousStyle(result.figure,id) && !previousStyle(state,id))return;
    for(const [key,edit] of Object.entries(outfit.figure.edits || {})){
      const [owner,part]=key.split(':');
      if(owner===sources[index])clean.edits[id+':'+part]=structuredClone(edit);
    }
  });
  return {...result,figure:clean};
}
