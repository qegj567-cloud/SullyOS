import {drawEyes} from './eyes.js';
import {arcIris,svg} from './geometry.js';

// These are recipes for ordinary editable slots. No preset ID is persisted.
// Name, upper lash, iris, lower lash, crease, iris dye, light, light size.
export const eyePresets=[
  ['桃花', 11,8,1,1,'#b66a80','dot',78],
  ['清泉', 1,9,2,2,'#508ea3','03',99],
  ['蜜糖', 9,5,3,3,'#b87941','05',95],
  ['冷月', 8,3,0,6,'#696e9b','ink-diamond',90],
  ['松烟', 6,7,6,0,'#546660','none',100],
  ['紫藤', 10,8,1,4,'#9071ac','star',104],
  ['乌梅', 3,1,0,2,'#764967','02',79],
  ['春芽', 5,9,2,1,'#799953','spark',104],
  ['琥珀', 2,2,5,7,'#b28045','ink-mark',90],
  ['星海', 11,1,6,0,'#46689b','star',112],
  ['小鹿', 7,8,3,3,'#925a42','01',90],
  ['薄荷', 1,6,0,5,'#519d90','06',86],
  ['绯红', 8,9,1,3,'#ad475c','cross',96],
  ['雨雾', 6,3,0,6,'#727e91','ink-stroke',72],
  ['晨曦', 10,5,7,1,'#cc815e','spark',111],
  ['黑曜', 9,1,0,0,'#443843','dot',63],
  ['青瓷', 2,8,2,4,'#638e8a','ink-cross',82],
  ['晚霞', 5,7,3,5,'#b46370','star',100],
  ['夜航', 7,2,0,2,'#525580','spark',87],
  ['焦糖', 3,6,7,6,'#93694c','none',100],
  ['雪松', 8,8,6,7,'#466d6d','dot',67],
  ['蔷薇', 10,9,2,4,'#a14f78','ink-heart',95],
  ['杏仁', 1,1,5,0,'#a1755c','spark',87],
  ['小憩', 4,8,0,3,'#906675','dot',78],
];

export function presetParts(preset,side,edits={}){
  const [,upper,iris,lower,lid,color,shine,shineSize]=preset;
  const parts={};
  for(const [kind,num] of Object.entries({upper,iris,white:1,lower,lid})){
    const key=side+'-'+kind;
    const part=parts[key]={source:'eyes_'+String(num || 1).padStart(2,'0'),visible:!!num};
    if(kind==='iris')Object.assign(part,{color,shine,shineSize,irisArt:arcIris});
    else if(edits[key]?.color)part.color=edits[key].color;
    else if(edits[key]?.followHair)part.followHair=true;
  }
  return parts;
}

// Render the same clipped SVG as the stage. A fixed neutral eye makes small
// differences legible even if the character has a closed or hidden eye.
export function eyeCard(catalog,side,kind,id,upper='eyes_01'){
  const preset=kind==='preset',brow=kind==='brow',left=side==='left';
  const edits=presetParts(eyePresets[preset?id:0],side);
  if(!preset){
    const iris=edits[side+'-iris'];
    iris.color='#92677b';
    edits[side+'-upper'].source=kind==='lid'?upper:'eyes_01';
    edits[side+'-lid'].visible=kind==='lid';
    edits[side+'-lower'].visible=kind==='lower';
    if(kind==='shine')Object.assign(iris,{shine:id,shineSize:100});
    else if(kind==='art')iris.irisArt=id;
    else edits[side+'-'+kind]={...edits[side+'-'+kind],source:id,visible:true};
  }
  const box=brow?[110,194,116,114]:kind==='lid'?[113,215,112,81]:[113,225,112,85];
  if(!left)box[0]=475-box[0]-box[2];
  const thumb=svg('svg',{viewBox:box.join(' '),'aria-hidden':'true'});
  const prefix='swatch-'+kind+'-'+id+'-'+side+'-';
  const eye=drawEyes('eyes_01',catalog,edits,[side],'#593f50',{brows:!brow},prefix,kind==='lid'?'#995b55':'#c78f80');
  if(['lid','lower','brow'].includes(kind)){
    for(const node of eye.querySelectorAll('[data-piece]')){
      if(node.dataset.piece!==side+'-'+kind)node.setAttribute('opacity','.62');
    }
  }
  thumb.append(eye);
  return thumb;
}
