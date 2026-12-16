import {svg} from './geometry.js';
import {drawEyes,eyePart} from './eyes.js';
import {faceShift} from './eyeProfiles.js';

// A combination uses only ordinary, editable feature choices. No separate
// preset index needs to be kept in sync with manual edits or old JSON files.
export const faceCombinations=[
  ['安静','01','01','01'],['浅笑','02','02','04'],['好奇','03','03','05'],
  ['眯眯笑','04','02','02'],['乖巧','05','05','06'],['认真','06','01','01'],
  ['困倦','07','07','03'],['俏皮','03','05','10'],['得意','02','06','07'],
  ['开心','05','03','08'],['委屈','01','07','09'],['小憩','04','07','06'],
].map(([name,eyes,brow,mouth])=>({name,eyes:'eyes_'+eyes,brow:'eyes_'+brow,mouth:'mouth_'+mouth}));

function parts(catalog,choice,callback){
  for(const {key,assembly} of catalog.eyes_01){
    if(assembly)continue;
    const source=key.endsWith('-brow')?choice.brow:choice.eyes;
    if(source)callback(key,source,catalog[source].some(part=>part.key===key));
  }
}

export function applyCombination(project,catalog,choice){
  const id=project.selected.eyes ||= 'eyes_01';
  const slots=project.edits[id] ??= {};
  parts(catalog,choice,(key,source,visible)=>{
    // Retain custom images, colours, fine adjustments, and the last open
    // iris behind closed lids. Restore the latter on the next open choice.
    slots[key]={...slots[key],visible,...(visible?{source}:{})};
  });
  if(choice.mouth){
    project.mouthStyle=choice.mouth;
    project.nose={...project.nose,style:'nose_01'};
  }
}

export function matchesCombination(project,catalog,choice){
  const id=project.selected.eyes;
  if(!id || choice.mouth && (project.mouthStyle!==choice.mouth || project.nose?.style!=='nose_01'))return false;
  let matches=true;
  parts(catalog,choice,(key,source,visible)=>{
    const part=eyePart(catalog,id,project.edits[id] || {},key,project);
    if(part.visible!==visible || visible && part.source!==source)matches=false;
  });
  return matches;
}

export function faceSwatch(project,catalog,choice,drawNose,drawMouth){
  const full=!!choice.mouth;
  const preview={...project,selected:{eyes:'eyes_01'},edits:{}};
  applyCombination(preview,catalog,choice);
  const edits=preview.edits.eyes_01;
  for(const side of ['left','right']){
    const iris=edits[side+'-iris'];
    Object.assign(iris,{irisArt:'arc',shine:'dot',color:'#916551'});
    if(!full)edits[side+'-brow']={visible:false};
  }
  const top=(full?182:216)+faceShift(project,'eyes');
  const view=svg('svg',{viewBox:'113 '+top+' 249 '+(full?148:103),'aria-hidden':true});
  const skin=project.figure?.edits?.[project.figure.body+':head']?.color || '#ffe8dc';
  view.append(svg('rect',{width:472,height:472,fill:skin,opacity:.75}));
  const eyes=drawEyes('eyes_01',catalog,edits,null,project.hairColor,{},preview);
  const prefix='combo-'+choice.eyes+'-'+(choice.mouth || 'pair')+'-';
  for(const node of [eyes,...eyes.querySelectorAll('[id]')])node.id=prefix+node.id;
  for(const node of eyes.querySelectorAll('[clip-path]'))node.setAttribute('clip-path',node.getAttribute('clip-path').replace('url(#','url(#'+prefix));
  view.append(eyes);
  if(full){
    for(const node of [drawNose(preview.nose.style),drawMouth(choice.mouth)]){
      const offset=faceShift(project,node.dataset.category);
      if(offset)node.setAttribute('transform','translate(0 '+offset+')');
      view.append(node);
    }
  }
  return view;
}
