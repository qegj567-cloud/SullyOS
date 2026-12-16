import {detach} from './hairMirror.js';
import {rings,split} from './curves.js';

// These are shelves, not new serialized slots. The old back1/back2 layers
// determine stacking order, including in old portraits and custom artwork.
export const rearSections={
  crown:{category:'back1',name:'头顶'},
  tuft:{category:'back1',name:'呆毛'},
  wisps:{category:'back2',name:'碎发'},
  tails:{category:'back2',name:'发尾'},
};
const styles={
  crown:{
    back1_01:'圆弧',back1_02:'微翘',back1_03:'羽翅',back1_04:'蓬松',back1_sully:'Sully',
  },
  tuft:{
    back1_02:'小弯钩',back1_03:'短翘',back1_04:'卷月',back1_sully:'Sully',
  },
  wisps:{back2_retouch2:'两鬓'},
  tails:{
    back2_01:'轻翘短尾',back2_02:'齐切短尾',back2_03:'短碎尾',back2_04:'长碎尾',
    back2_05:'双丸子',back2_06:'侧丸子',back2_07:'高马尾',back2_08:'层叠短尾',back2_09:'内卷',
    back2_010:'侧翘',back2_011:'双侧翘',back2_012:'短发束',back2_013:'小发髻',back2_014:'三角耳',
    back2_sully:'Sully',
  },
};
const fringeNames={
  fronthair_01:'斜分',fronthair_02:'齐刘海',fronthair_03:'中分',fronthair_04:'侧分',
  fronthair_05:'偏分',fronthair_06:'轻碎',fronthair_07:'长斜分',
  earhair_01:'长直',earhair_02:'螺旋',earhair_03:'短翘',earhair_04:'细长',earhair_05:'微翘',
};

// Cut the joined outline between its two original Bézier anchors. Keep
// "whole" intact. The extra sources are only used when explicitly picked;
// their bounds stay inside the old envelope so group transforms never move.
const splitPoints={
  back1_02:['222.43,46.33','246.27,47.32','Q234,46 246.27,47.32',[218,12,268,54]],
  back1_03:['215.21,46.68','240.30,48.66','Q228,46 240.30,48.66',[215,16,265,55]],
  back1_04:['216.42,41.10','238.63,44.08','Q229,41 238.63,44.08',[216,9,286,53]],
};
export function appendCrownParts(catalog){
  for(const [id,[start,end,bridge,bounds]] of Object.entries(splitPoints)){
    const shapes=catalog[id];
    if(!shapes || shapes.some(s=>s.sectionOnly))continue;
    const base=shapes.find(s=>s.key==='whole');
    const path=base?.path;
    if(!path?.includes(start) || !path.includes(end))continue;
    const from=path.indexOf(start)+start.length,to=path.indexOf(end)+end.length;
    const crown=path.slice(0,from)+bridge+path.slice(to);
    const tuft='M'+start+path.slice(from,to)+'Q231,61 '+start+'Z';
    // Do not mutate the shared IndexedDB / WeakRef catalog.
    catalog[id]=[...shapes,
      {key:'crown',sectionOnly:true,optional:true,bounds:[base.bounds[0],bounds[3]-13,base.bounds[2],base.bounds[3]],path:crown},
      {key:'tuft',sectionOnly:true,optional:true,bounds,path:tuft},
    ];
  }
}

// The lower round crown needs a little more overlap behind it. Extend only
// the middle third of the closing Bézier, leaving both ends and the curl
// above the other crowns in place. Keep the original bounds for pose().
export function fitRoundTuft(shape,source){
  if(!shape.sectionOnly || shape.key!=='tuft' || (source!=='back1_02' && source!=='back1_03'))return shape;
  const [start,end]=splitPoints[source],root='Q231,61 '+start+'Z';
  if(!shape.path.endsWith(root))return shape;
  const [[bridge]]=rings('M'+end+root);
  const [first,rest]=split(bridge,1/3),[middle,last]=split(rest,.5);
  const [a,b]=split(middle,.5);
  // The shared midpoint and its handles travel together for a smooth join.
  for(const point of [a[2],a[3],b[1]])point[1]+=2;
  const xy=p=>p.map(v=>Number(v.toFixed(3))).join(',');
  const path=shape.path.slice(0,-root.length)+[first,a,b,last].map(s=>'C'+s.slice(1).map(xy).join(' ')).join('')+'Z';
  const visualBounds=[...shape.bounds];
  visualBounds[3]+=2;
  return {...shape,path,visualBounds};
}

export const rearCategory=category=>category==='back1'||category==='back2';
export function rearSectionOf(id,kind,owner){
  // Cross-layer borrowing was allowed in the old piece library. Preserve
  // those pieces' existing group positioning and keep them editable.
  if(owner==='back1' && id.startsWith('back2_'))return 'crown';
  if(owner==='back2' && id.startsWith('back1_'))return 'tails';
  if(id.startsWith('back1_'))return kind==='tuft'?'tuft':'crown';
  if(id==='back2_retouch2')return kind==='right'?'wisps':'tails';
  return id.startsWith('back2_wisp')?'wisps':'tails';
}
export function shelfName(id,kind,name){
  return fringeNames[id] || styles[rearSectionOf(id,kind)]?.[id] || name;
}
export function hairShelfStyles(section,items,catalog,{includeRetired=false}={}){
  const rear=rearSections[section];
  const cards=[];
  for(const item of items){
    const {id,categoryKey}=item;
    if(categoryKey!==(rear?.category || section))continue;
    // Only retire the side wisps. The same source supplies 齐切中发 on
    // the tails shelf, and saved looks can still reference both pieces.
    if(!includeRetired && section==='wisps' && id==='back2_retouch2')continue;
    const parts=catalog[id].filter(s=>{
      if(s.optional && !s.sectionOnly)return false;
      if(!rear)return true;
      if(s.key==='whole' && catalog[id].some(part=>part.sectionOnly))return false;
      return rearSectionOf(id,s.key)===section;
    });
    if(parts.length)cards.push({id,name:shelfName(id,parts[0].key,item.name),shapes:parts});
  }
  return cards;
}

function rearRows(project,catalog,category){
  const id=project.selected[category];
  if(!id)return [];
  const slots=project.edits[id] || {};
  const keys=[...catalog[id].filter(s=>!s.sectionOnly).map(s=>s.key),
    ...Object.keys(slots).filter(key=>/^extra-[1-9]\d*$/.test(key))];
  return keys.map(key=>{
    const edit=slots[key] || {},source=edit.source || id,kind=edit.shapeKey || key;
    const shape=catalog[source].find(s=>s.key===kind);
    const joined=kind==='whole' && !edit.texture && !edit.highlight && !edit.contour &&
      !edit.contourNodes && catalog[source].some(s=>s.sectionOnly && s.key==='tuft');
    return {key,source,kind,show:edit.visible ?? !shape.optional,section:rearSectionOf(source,kind,category),joined};
  });
}
export function wornInSection(project,catalog,section){
  const category=rearSections[section].category;
  const rows=rearRows(project,catalog,category).filter(row=>row.show);
  return rows.filter(row=>row.section===section || section==='tuft' && row.joined);
}
export function matchesShelfCard(worn,card){
  if(!card)return !worn.length;
  return worn.length===card.shapes.length && card.shapes.every(shape=>
    worn.some(row=>row.source===card.id && (row.kind===shape.key ||
      (shape.key==='crown' && row.kind==='whole') || (shape.key==='tuft' && row.joined))));
}

// Reuse the same source + shapeKey overrides as the existing add/copy tools.
// A hidden slot retains its user's texture, placement and colour when trying
// a different style. Repeated picks reuse that slot instead of duplicating it.
export function wearSection(project,catalog,section,card){
  const {category}=rearSections[section];
  const id=project.selected[category] || card?.id;
  if(!id)return null;
  const slots=project.edits[id] ??= {};
  if(!project.selected[category]){
    project.selected[category]=id;
    for(const row of rearRows(project,catalog,category))(slots[row.key] ??= {}).visible=false;
  }
  const rows=rearRows(project,catalog,category);
  function pick(source,shapeKey,base){
    const key=rows.find(row=>row.source===source && row.kind===shapeKey)?.key;
    if(key){
      (slots[key] ??= {}).visible=true;
      return key;
    }
    let n=1;
    while(slots['extra-'+n])n++;
    slots['extra-'+n]={...base,source,shapeKey,visible:true};
    return 'extra-'+n;
  }
  for(const {key,show,section:group,joined,source} of rows){
    // An untouched old silhouette includes its own curl. Split it only on
    // an explicit change. Keep the other half when switching either shelf.
    if(show && joined && (section==='tuft' || section==='crown')){
      detach(slots,key);
      slots[key]={...slots[key],source,shapeKey:'crown',visible:section==='tuft'};
      if(section==='tuft')continue;
      pick(source,'tuft',slots[key]);
    }
    if(!show || group!==section)continue;
    detach(slots,key);
    (slots[key] ??= {}).visible=false;
  }
  const picked=(card?.shapes || []).map(shape=>pick(card.id,shape.key));
  if(!picked.length && !rearRows(project,catalog,category).some(row=>row.show)){
    project.selected[category]=null;
  }
  return picked[0] || null;
}
