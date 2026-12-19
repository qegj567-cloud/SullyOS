import {mouthStyles} from './drawnFinishes.js';
import {eyePresets,presetParts} from './eyePresets.js';
import {rollHair} from './hairChoices.js';
import {wearGarments} from './personalCloset.js';
import {inspiredLook} from './wardrobeLooks.js';

const hairColors=['#755456','#4f3d4c','#c9956b','#5a6b82','#d99aa5','#443944','#b4a3c7','#886958','#6d8880','#dbc396'];
const brows=['eyes_01','eyes_02','eyes_03','eyes_04','eyes_05','eyes_06','eyes_07'];

// Build a single undoable look from the same hair, eye and outfit recipes
// as the individual shelves. Hidden facial features keep their saved edits.
export function rollLook(project,figureData,styles,random=Math.random,scope='all'){
  const pick=list=>list[Math.floor(random()*list.length)];
  const state=project.figure || {body:'original',symmetry:true,clothes:{},edits:{}};
  const next={...project};
  if(scope==='all' || scope==='clothes'){
    const outfit=inspiredLook(figureData,state.body,random);
    next.figure=wearGarments(state,outfit.figure,'outfit').figure;
  }
  if(scope==='all' || scope==='hair'){
    const hair=rollHair(project.selected,'all',null,styles,random,state.body!=='original');
    next.selected={...project.selected,...hair};
    next.hairColor=pick(hairColors.filter(color=>color!==project.hairColor));
  }
  if(project.hideFace || (scope!=='all' && scope!=='face'))return next;
  const hidden=project.hiddenFeatures || {};
  if(!hidden.mouth)next.mouthStyle=pick(Object.keys(mouthStyles).filter(id=>id!==project.mouthStyle));
  if(hidden.eyes && hidden.brows)return next;
  const eyes=next.selected.eyes || 'eyes_01';
  const slots={...project.edits[eyes]};
  const preset=pick(eyePresets),brow=pick(brows);
  for(const side of ['left','right']){
    if(!hidden.eyes){
      Object.assign(slots,presetParts(preset,side,slots));
      slots[side+'-iris'].color=preset[5];
    }
    const key=side+'-brow';
    if(!hidden.brows)slots[key]={...slots[key],source:brow,visible:true};
  }
  next.selected={...next.selected,eyes};
  next.edits={...project.edits,[eyes]:slots};
  return next;
}
