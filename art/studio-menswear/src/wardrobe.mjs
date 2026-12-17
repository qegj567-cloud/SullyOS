import {readFileSync,writeFileSync} from 'node:fs';
import patterns from './patterns.mjs';

const tags={
  雪落书店:'daily',海风汽水:'school',黑猫剧院:'stage',青竹宵祭:'festive',
  冬星邮差:'outing',枫坂放课:'school',栗子侦探:'outing',零点电台:'cool',
  柚子冰室:'work',朱砂小满:'festive',月光圆舞:'fantasy',落日牧场:'outing',
};

// The standalone pack cuts each panel out of an existing garment. In the
// catalog use copies even for the first panel, so taking the outfit off
// never leaves its custom contours on the user's stock garments.
function preset({name,recordName,figure}){
  const clothes={},edits={},copies=new Map(),ids=new Map();
  const lining=new Set([figure.clothes.back].flat());
  for(const [slot,worn] of Object.entries(figure.clothes)){
    // A lining belongs to the coat. Leave the back slot free for tails.
    const target=slot==='back'?'coat':slot;
    const stack=clothes[target] ||= [];
    for(const id of [worn].flat()){
      const template=slot==='back'?'cloth-25':id.split('-copy-')[0];
      const number=(copies.get(template) || 1)+1;
      copies.set(template,number);
      const copy=template+'-copy-'+number;
      ids.set(id,copy);
      stack.push(copy);
    }
  }
  for(const [slot,items] of Object.entries(clothes))if(items.length===1)clothes[slot]=items[0];
  for(const [key,edit] of Object.entries(figure.edits)){
    const [id,part]=key.split(':');
    edits[ids.get(id)+':'+part]=lining.has(id)?{...edit,plane:'back'}:edit;
  }
  // The chest panels and fastenings need their original neck anchors, but
  // belong to this jacket when changing to a different outfit.
  const combinations=[{source:'set-coat-details',members:[clothes.collar,clothes.bow].flat()}];
  return {name:recordName || name,collection:'menswear',tag:tags[name],clothes,combinations,edits};
}

export const menswear=patterns.map(preset);

// Keep the existing catalog layout, with one extra line per editable panel.
if(process.argv.includes('--write')){
  const file=new URL('../../../public/like520/vector-studio/wardrobeLooks.json',import.meta.url);
  const looks=JSON.parse(readFileSync(file,'utf8')).filter(look=>look.collection!=='menswear');
  const at=looks.findIndex(look=>look.collection==='atelier');
  looks.splice(at<0?0:at,0,...menswear);
  const rows=looks.map(look=>look.collection==='menswear'
    ?JSON.stringify(look).replace(',"edits":{',',\n   "edits":{\n    ').replaceAll('},"cloth-','},\n    "cloth-')
    :JSON.stringify(look).replace(',"colors":',',\n   "colors":'));
  writeFileSync(file,'[\n  '+rows.join(',\n  ')+'\n]\n');
}
