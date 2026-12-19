// Curated full-body looks. Each look lists the pieces to wear and one colour
// per garment; accent regions follow that garment's own palette rules, so a
// look stays consistent with what the colour swatches would produce by hand.
import {garmentPalette,garmentTemplate,paletteTint,regionColor,wornStyles} from './figure.js';
import {trimInsideDefault} from './trims.js';

export const lookTags=[['sweet','甜美'],['school','学院'],['daily','日常'],['cool','帅气'],['fantasy','幻想'],['festive','节日'],
  ['work','通勤'],['sport','运动'],['home','居家'],['outing','出游'],['stage','舞台']];
const builtInTags={
  晴港水手服:'school',草莓茶会洛丽塔:'sweet',星月小魔女:'fantasy',
  薄荷猫咪女仆:'sweet',奶油小熊睡衣:'daily',樱花学院制服:'school',甜酷小恶魔偶像:'cool',
};
export function lookTag(outfit){
  return outfit.tag || builtInTags[outfit.name] || 'daily';
}
// Keep a reference palette for the worn preset only. Other slots can still
// hold an earlier accessory. Copies are distinct garments, even on one layer.
export function lookPalette(look,parts,lead){
  const ids=new Set(Object.values(look.clothes).flatMap(wornStyles));
  const pieces=parts.filter(p=>ids.has(p.garment));
  const main=pieces.find(p=>p.garment===lead) || pieces[0];
  if(!main)return null;
  // wearGarments renumbers trims to avoid collisions. Match the corresponding
  // trims on each host in insertion order, including repeated stripes.
  const trims=[...(look.trims || [])];
  const colors=new Map(pieces.map(p=>[p,look.edits?.[p.id] || {}]));
  for(const p of parts){
    if(!p.trim || !ids.has(p.trim.host.split(':')[0]))continue;
    const index=trims.findIndex(t=>t.host===p.trim.host && t.kind===p.trim.kind);
    if(index<0)continue;
    const [source]=trims.splice(index,1);
    colors.set(p,look.edits?.[source.id+':whole'] || {});
  }
  const original=colors.get(main).color || main.color;
  function apply(state,color){
    const paint=paletteTint(original,color);
    let edits=state.edits;
    for(const [p,base] of colors){
      const current=edits[p.id] || {};
      const next=paint(base.color || p.color);
      const patch={};
      if(next!==(current.color || p.color).toLowerCase())patch.color=next;
      for(const region of p.regions || []){
        const shade=regionColor(p,region,base);
        if(!shade || current.unifiedRegions)continue;
        const tint=paint(shade,region);
        if(tint===regionColor(p,region,current)?.toLowerCase())continue;
        patch.regionColors ??= {...current.regionColors};
        patch.regionColors[region.key]=tint;
      }
      if(p.trim?.kind==='hem-fold-1'){
        const inside=paint(base.trimInsideColor || trimInsideDefault);
        if(inside!==(current.trimInsideColor || trimInsideDefault).toLowerCase())patch.trimInsideColor=inside;
      }
      if(!Object.keys(patch).length)continue;
      if(edits===state.edits)edits={...edits};
      edits[p.id]={...current,...patch};
    }
    return edits===state.edits?state:{...state,edits};
  }
  return {main,apply};
}

function paintPart(part,spec){
  if(!spec)return null;
  const own=typeof spec==='string'?{color:spec}:spec;
  const edit={};
  if(own.color)Object.assign(edit,part.regions?.some(r=>r.defaultColor)?garmentPalette(part,own.color):{color:own.color});
  if(own.regions){
    const known=new Set((part.regions || []).map(r=>r.key));
    const regions=Object.fromEntries(Object.entries(own.regions).filter(([key])=>known.has(key)));
    if(Object.keys(regions).length)edit.regionColors={...edit.regionColors,...regions};
  }
  if(edit.regionColors && !Object.keys(edit.regionColors).length)delete edit.regionColors;
  return Object.assign(edit,own.edit);
}
// These small bows were drawn at the neck. Position their centres just
// below the sailor collar's V (y=224.2). The scarf has its own low cut.
const knotCenters={'cloth-12':204.7,'cloth-13':209.4,'cloth-184':206.5,'cloth-117':211,'cloth-14':212,'cloth-118':203};
function seatSailorKnot(data,clothes,edits,reset=false){
  const id=clothes.bow;
  if(clothes.collar!=='cloth-26' || typeof id!=='string' || !Object.hasOwn(knotCenters,id))return edits;
  const key=id+':whole',edit=edits[key] || {},collar=edits['cloth-26:whole'] || {};
  if(edit.points || edit.angle || collar.angle || collar.points)return edits;
  const top=garmentTemplate(data,id).parts[0].bounds[1];
  const join=193.65+30.55*(collar.height ?? 100)/100+(collar.y || 0);
  const centre=top+(knotCenters[id]-top)*(edit.height ?? 100)/100;
  const y=Math.round(join+1.8-centre);
  if(reset){
    if(edit.y!==y)return edits;
    const restored={...edit};delete restored.y;
    return {...edits,[key]:restored};
  }
  return edit.y!=null?edits:{...edits,[key]:{...edit,y}};
}

// Run only for a new single-item choice. Never rewrite saved outfits, uploads,
// deliberate layering, or a custom shoe silhouette when opening the editor.
export function fitSeparate(data,state,clothes,slot){
  let edits=state.edits;
  if(slot==='bow' || slot==='collar'){
    edits=seatSailorKnot(data,state.clothes,edits,true);
    edits=seatSailorKnot(data,clothes,edits);
  }
  if(slot==='sock' && clothes.sock==='cloth-20'){
    const id=clothes.shoe;
    const stock=!id || typeof id==='string' && data.clothes.some(g=>g.id===id && g.slot==='shoe');
    const sides=['left','right'];
    const custom=id && sides.some(side=>{
      const e=edits[id+':'+side];
      return e && (e.points || e.bends || e.texture || e.x || e.y || e.angle || e.removed);
    });
    if(stock && !custom && id!=='cloth-190'){
      clothes={...clothes,shoe:'cloth-190'};
      edits={...edits};
      for(const side of sides){
        const color=id && edits[id+':'+side]?.color,key='cloth-190:'+side;
        if(color && !edits[key])edits[key]={color};
      }
    }
  }
  return {...state,clothes,edits};
}
// Expand one authored look into the outfit format the closet already wears.
export function expandLook(data,look){
  const edits={};
  for(const id of Object.values(look.clothes).flatMap(wornStyles)){
    const garment=garmentTemplate(data,id),spec=look.colors?.[id];
    if(!garment || !spec)continue;
    for(const part of garment.parts){
      const edit=paintPart(part,typeof spec==='object' && spec.parts?.[part.key] || spec);
      if(edit && Object.keys(edit).length)edits[id+':'+part.key]=edit;
    }
  }
  for(const [key,edit] of Object.entries(look.edits || {}))edits[key]={...edits[key],...edit};
  return {
    name:look.name,
    ...(look.collection && {collection:look.collection}),
    ...(look.tag && {tag:look.tag}),
    ...(look.source && {source:look.source}),
    ...(look.shelf && {shelf:look.shelf}),
    figure:{
      clothes:structuredClone(look.clothes),edits:seatSailorKnot(data,look.clothes,edits),trims:structuredClone(look.trims || []),
      ...(look.combinations && {combinations:structuredClone(look.combinations)}),
    },
  };
}

// 灵感搭配: pieces are drawn from compatible recipes and painted from one
// coordinated palette, so a random look never pairs loose cuffs with a bare
// torso or leaves template-grey garments next to coloured ones.
const palettes=[
  {main:'#f4b6c8',light:'#fff4f6',accent:'#ee8fae',dark:'#6b3a4a'},
  {main:'#8fb2e8',light:'#f4f7ff',accent:'#5b7fc4',dark:'#2e3a5c'},
  {main:'#b4d2a4',light:'#f3f8ec',accent:'#5f8a5a',dark:'#3a4a36'},
  {main:'#c9b08c',light:'#fbf8f1',accent:'#7a4c3c',dark:'#3a2c28'},
  {main:'#ceb8f0',light:'#f8f4ff',accent:'#8a6cc4',dark:'#3b2d5c'},
  {main:'#ffd2c2',light:'#fffaf4',accent:'#f0907f',dark:'#6b3a2e'},
  {main:'#8fd3c4',light:'#fffbe3',accent:'#f2b43a',dark:'#2f4a52'},
  {main:'#3d4757',light:'#f3f0ea',accent:'#c43d4f',dark:'#1e1e24'},
  {main:'#2b2630',light:'#f2efe8',accent:'#c8323f',dark:'#16131b'},
  {main:'#e8c9a4',light:'#fffaf0',accent:'#b97d52',dark:'#4a3328'},
  {main:'#9fb8a6',light:'#f4efe6',accent:'#4c5b75',dark:'#2d3340'},
  {main:'#f2e2c4',light:'#fffaf0',accent:'#d9726e',dark:'#6d5e51'},
];
// Tops that read as complete garments: [slot, id, palette role].
const studioTops=[
  {pieces:[['coat','cloth-57','light'],['sleeve','cloth-53','light']]},
  {pieces:[['coat','cloth-196','main'],['sleeve','cloth-198','main'],['collar','cloth-194','light']]},
  {pieces:[['coat','cloth-199','light'],['sleeve','cloth-198','light'],['collar','cloth-203','accent']]},
  {pieces:[['coat','cloth-25','light'],['sleeve','cloth-195','light'],['collar','cloth-194','main']]},
  {pieces:[['coat','cloth-177','main'],['sleeve','cloth-168','light']]},
  {pieces:[['coat','cloth-167','main'],['sleeve','cloth-168','light']],collar:true},
  {pieces:[['coat','cloth-179','dark'],['sleeve','cloth-27','light'],['collar','cloth-180','dark']]},
  {pieces:[['coat','cloth-25','light'],['sleeve','cloth-27','light'],['collar','cloth-26','main']]},
  {pieces:[['coat','cloth-25','light'],['sleeve','cloth-27','light']],collar:true},
  {pieces:[['coat','cloth-160','main'],['sleeve','cloth-55','light']],dress:true},
  {pieces:[['coat','cloth-160','dark'],['sleeve','cloth-54','dark']],dress:true},
  {pieces:[['coat','cloth-160','dark'],['coat','cloth-161','light'],['sleeve','cloth-162','dark'],['sleeve','cloth-163','light'],['collar','cloth-164','light']],dress:true},
  {pieces:[['coat','cloth-17','dark'],['sleeve','cloth-15','dark'],['collar','cloth-10','light']]},
  {pieces:[['coat','cloth-25','light'],['coat','cloth-171','main'],['sleeve','cloth-172','main']]},
  {pieces:[['coat','cloth-25','light'],['coat','cloth-169','main'],['sleeve','cloth-170','main']]},
  {pieces:[['coat','cloth-25','light'],['coat','cloth-173','main'],['coat','cloth-176','dark'],['sleeve','cloth-174','main'],['collar','cloth-175','dark']]},
];
const studioBottoms=[[['cloth-18','main']],[['cloth-23','dark']],[['cloth-197','dark']],[['cloth-28','dark']],[['cloth-63','light']],[['cloth-64','main']],[['cloth-88','main']],[['cloth-94','dark']],[['cloth-95','dark']],[['cloth-96','dark']],[['cloth-182','main']],[['cloth-192','dark']],[['cloth-193','main']]];
const originalLooks=['cloth-140','cloth-141','cloth-143','cloth-144','cloth-146','cloth-147','cloth-148'];
const extras={
  collar:[['cloth-10','light'],['cloth-11','light'],['cloth-46','light'],['cloth-47','main'],['cloth-183','light'],['cloth-48','accent']],
  sock:[['cloth-19','light'],['cloth-19','dark'],['cloth-20','light'],['cloth-66','light'],['cloth-67','light'],['cloth-68','light']],
  shoe:[['cloth-21','dark'],['cloth-22','dark'],['cloth-69','accent'],['cloth-70','main'],['cloth-71','light'],['cloth-89','light'],['cloth-92',null]],
  headwear:[['cloth-29','dark'],['cloth-34','accent'],['cloth-35',null],['cloth-82','light'],['cloth-114','accent'],['cloth-32','light'],['cloth-33',null],['cloth-36',null],['cloth-38','light'],['cloth-101',null],['cloth-119',null],['cloth-120','main'],['cloth-266',null],['cloth-267',null],['cloth-122',null]],
  bow:[['cloth-12','accent'],['cloth-13','accent'],['cloth-14','accent'],['cloth-49','accent'],['cloth-52','accent'],['cloth-117','dark'],['cloth-184','accent']],
  face:[['cloth-115','dark'],['cloth-116','dark'],['cloth-133',null],['cloth-134',null],['cloth-135',null],['cloth-136',null]],
  bag:[['cloth-72',null],['cloth-73',null],['cloth-74',null],['cloth-100',null]],
  back:[['cloth-76','light'],['cloth-78','main'],['cloth-79','dark'],['cloth-80','accent'],['cloth-90','light'],['cloth-91','light']],
};
export function inspiredLook(data,body,random=Math.random){
  const pick=list=>list[Math.floor(random()*list.length)];
  const palette=pick(palettes),clothes={},colors={};
  const fits=id=>{const g=garmentTemplate(data,id);return Boolean(g) && (!g.bodyFamily || g.bodyFamily===(body==='original'?'original':'studio'));};
  const wear=(slot,id,role)=>{
    if(!id || !fits(id))return;
    const worn=wornStyles(clothes[slot]);
    if(worn.includes(id))return;
    clothes[slot]=worn.length?[...worn,id]:id;
    if(role)colors[id]=palette[role];
  };
  const extra=slot=>pick(extras[slot].filter(([id])=>fits(id))) || [];
  if(body==='original'){
    wear('coat',pick(originalLooks),random()<.45?null:'main');
    if(random()<.35)wear('coat',pick(['cloth-150','cloth-152','cloth-153']),'light');
  }else{
    const top=pick(studioTops);
    for(const [slot,id,role] of top.pieces)wear(slot,id,role);
    if(!top.dress)for(const [id,role] of pick(studioBottoms))wear('bottom',id,role);
    if(top.collar || random()<.3 && !clothes.collar)wear('collar',...extra('collar'));
  }
  if(random()<.8){
    const [sock,role]=extra('sock');
    const short=['cloth-18','cloth-28','cloth-63','cloth-88','cloth-182','cloth-192'].includes(clothes.bottom);
    wear('sock',sock==='cloth-20' && body!=='original' && !short?'cloth-19':sock,role);
  }
  if(clothes.sock==='cloth-20')wear('shoe','cloth-190','dark');
  else wear('shoe',...extra('shoe'));
  if(clothes.collar==='cloth-26'){
    wear('bow',pick(['cloth-191','cloth-12','cloth-13']),'accent');
  }else if(clothes.collar!=='cloth-194' && random()<.35)wear('bow',...extra('bow'));
  for(const [slot,chance] of [['headwear',.48],['face',.18],['bag',.16],['back',.09]]){
    if(random()<chance)wear(slot,...extra(slot));
  }
  return expandLook(data,{name:'灵感搭配',clothes,colors});
}
