import {drawEyes} from './eyes.js';
import {arcIris,svg} from './geometry.js';

// New parts have their own sources. Keep the visible numbers consecutive
// per shelf, even when two shelves use the same number for different art.
export const extraEyeParts={
  upper:{12:'eyes_upper08',13:'eyes_upper09',14:'eyes_upper10',15:'eyes_upper11',16:'eyes_upper12'},
  lower:{8:'eyes_lower02',9:'eyes_lower03',10:'eyes_lower05',11:'eyes_lower07'},
  iris:{10:'eyes_iris08',11:'eyes_iris09',12:'eyes_iris10'},
};

// These are recipes for ordinary editable slots. No preset ID is persisted.
// Name, upper lash, iris, lower lash, crease, iris dye for global Roll only, light, light size.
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
  ['花信', 12,11,9,1,'#c66c92','dot',68],
  ['霜蓝', 13,10,8,3,'#577dab','03',90],
  ['赤霞', 14,12,0,5,'#ac5346','ink-diamond',86],
  ['柳烟', 15,6,11,2,'#518877','06',80],
  ['暮雪', 16,10,0,0,'#8471a4','dot',77],
  ['金桂', 5,11,10,4,'#c28745','spark',89],
  ['琉璃', 16,12,0,0,'#347bb0','05',80],
  ['榛果', 12,2,3,3,'#805341','02',89],
  ['青柠', 14,9,0,0,'#a3bb54','star',94],
  ['海盐', 15,8,2,4,'#86bfcd','03',100],
  ['墨玉', 13,7,0,6,'#264f50','none',100],
  ['绣球', 7,11,9,1,'#8d72c3','ink-heart',73],
  ['流金', 11,10,8,2,'#e2ad4a','06',102],
  ['莓果', 2,12,10,3,'#c35169','01',78],
  ['长夜', 6,1,0,5,'#353660','dot',56],
  ['黑樱', 8,10,11,2,'#732447','ink-cross',74],
  ['甜橙', 3,9,0,0,'#e88a47','spark',88],
  ['银雾', 1,7,2,4,'#9295a3','ink-diamond',88],
];

export const facePresets=[
  {name:'开怀',eye:'小憩',brow:'eyes_02',nose:'none',mouth:'mouth_02'},
  {name:'得意',eye:'流金',brow:'eyes_05',nose:'nose_01',mouth:'mouth_07'},
  {name:'浅笑',eye:'榛果',brow:'eyes_03',nose:'nose_01',mouth:'mouth_04'},
  {name:'气鼓鼓',eye:'莓果',brow:'eyes_01',nose:'nose_01',mouth:'mouth_01'},
  {name:'出神',eye:'银雾',brow:'eyes_07',nose:'none',mouth:'mouth_06'},
  {name:'心动',eye:'绣球',brow:'eyes_04',nose:'none',mouth:'mouth_05'},
  {name:'淘气',eye:'青柠',brow:'eyes_05',nose:'none',mouth:'mouth_10'},
  {name:'紧张',eye:'琉璃',brow:'eyes_02',nose:'nose_01',mouth:'mouth_03'},
  {name:'委屈',eye:'海盐',brow:'eyes_06',nose:'nose_01',mouth:'mouth_09'},
  {name:'自信',eye:'墨玉',brow:'eyes_01',nose:'nose_01',mouth:'mouth_08'},
  {name:'惊喜',eye:'甜橙',brow:'eyes_03',nose:'nose_01',mouth:'mouth_05'},
  {name:'困倦',eye:'长夜',brow:'eyes_07',nose:'nose_01',mouth:'mouth_06'},
];

export function presetParts(preset,side,edits={}){
  const recipe=preset.eye?eyePresets.find(item=>item[0]===preset.eye):preset;
  const [,upper,iris,lower,lid,,shine,shineSize]=recipe;
  const parts={};
  for(const [kind,num] of Object.entries({upper,iris,white:1,lower,lid})){
    const key=side+'-'+kind;
    const source=extraEyeParts[kind]?.[num] || 'eyes_'+String(num || 1).padStart(2,'0');
    const part=parts[key]={source,visible:!!num};
    if(kind==='iris'){
      Object.assign(part,{shine,shineSize,irisArt:arcIris});
      if(edits[key]?.shineColor)part.shineColor=edits[key].shineColor;
    }
    if(edits[key]?.color)part.color=edits[key].color;
    else if(edits[key]?.followHair)part.followHair=true;
  }
  if(preset.brow){
    const key=side+'-brow';
    parts[key]={source:preset.brow,visible:true};
    if(edits[key]?.color)parts[key].color=edits[key].color;
  }
  return parts;
}

// Preset cards share the exact edits that will be applied. Single parts
// use a neutral eye even if the character has a closed or hidden eye.
export function eyeCard(catalog,side,kind,id,upper='eyes_01',drawNose,drawMouth,preview={}){
  const {parts,hair='#593f50',lid='#c78f80'}=preview;
  if(kind==='combo' || kind==='preset' && side==='both'){
    const face=kind==='combo',preset=(face?facePresets:eyePresets)[id];
    const edits=parts || {...presetParts(preset,'left'),...presetParts(preset,'right')};
    const thumb=svg('svg',{viewBox:face?'108 191 259 141':'108 220 259 90','aria-hidden':'true'});
    thumb.append(drawEyes('eyes_01',catalog,edits,null,hair,{brows:!face},'swatch-'+kind+'-'+id+'-',lid));
    if(face){
      if(preset.nose!=='none')thumb.append(drawNose(preset.nose));
      thumb.append(drawMouth(preset.mouth));
    }
    return thumb;
  }
  const preset=kind==='preset',brow=kind==='brow',left=side==='left';
  const edits=parts || presetParts(eyePresets[preset?id:0],side);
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
  const eye=drawEyes('eyes_01',catalog,edits,[side],hair,{brows:!brow},prefix,kind==='lid'?'#995b55':lid);
  if(['lid','lower','brow'].includes(kind)){
    for(const node of eye.querySelectorAll('[data-piece]')){
      if(node.dataset.piece!==side+'-'+kind)node.setAttribute('opacity','.62');
    }
  }
  thumb.append(eye);
  return thumb;
}
