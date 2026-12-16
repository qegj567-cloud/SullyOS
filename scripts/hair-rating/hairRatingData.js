import {hairShelfStyles} from '../../public/like520/vector-studio/hairSections.js';
import {index} from '../../public/like520/vector-studio/pieces/index.js';
import {isAddedHair} from '../../public/like520/vector-studio/studioHair1216.js';

export const sections=['fronthair','earhair','crown','tuft','wisps','tails'];
export const labels={fronthair:'前发',earhair:'耳发',crown:'头顶',tuft:'呆毛',wisps:'碎发',tails:'发尾'};
const optional=new Set(['earhair','tuft']);
const builtins=new Set([...index.shapes,...index.hair,'fronthair_sully','earhair_sully','back1_sully','back2_sully']);

export function buildPool(items,catalog){
  // A hand-drawn style may live in the wardrobe, the PSD additions or
  // the original manifest. Never pull an uploaded item into a rating.
  const available=items.filter(({id,categoryKey})=>
    (builtins.has(id) || isAddedHair(id)) && id.startsWith(categoryKey+'_') && Array.isArray(catalog[id]));
  return Object.fromEntries(sections.map(section=>{
    const cards=hairShelfStyles(section,available,catalog);
    const options=[...new Map(cards.map(({id,name})=>[id,{id,name}])).values()];
    if(optional.has(section))options.unshift({id:'',name:'无'});
    return [section,options];
  }));
}

export function lookKey(look){
  return JSON.stringify(sections.map(section=>look[section] ?? ''));
}

export function nextLook(pool,records,locks={},random=Math.random){
  const seen=new Set();
  const counts=Object.fromEntries(sections.map(section=>[section,new Map()]));
  for(const {look} of records){
    seen.add(lookKey(look));
    for(const section of sections){
      const byId=counts[section],id=look[section] ?? '';
      byId.set(id,(byId.get(id) || 0)+1);
    }
  }
  const choices=sections.map(section=>(pool[section] || [])
    .filter(({id})=>(id || optional.has(section)) && (locks[section]==null || locks[section]===id))
    .map(({id})=>({id,count:counts[section].get(id) || 0,tie:random()}))
    .sort((a,b)=>a.count-b.count || a.tie-b.tie));
  if(choices.some(options=>!options.length))return null;

  // Try the least-seen options together first. If that combination was
  // rated, minimize the extra appearances across all six shelves. Stop
  // exploring a branch once it cannot improve the best unused look.
  const look={};
  let best=null,limit=Infinity;
  function visit(depth,cost){
    if(depth===sections.length){
      if(!seen.has(lookKey(look))){
        best={...look};
        limit=cost;
      }
      return;
    }
    const options=choices[depth];
    for(const {id,count} of options){
      const next=cost+count-options[0].count;
      if(next>=limit)break;
      look[sections[depth]]=id;
      visit(depth+1,next);
    }
  }
  visit(0,0);
  return best;
}

export function summarize(records){
  const parts=new Map(),pairs=new Map();
  function add(group,parts,score){
    const key=JSON.stringify(parts);
    if(!group.has(key))group.set(key,{parts,bad:0,total:0});
    const row=group.get(key);
    row.total++;
    if(score==='bad')row.bad++;
  }
  for(const {look,score} of records){
    if(!['bad','ok','good'].includes(score))continue;
    const worn=sections.filter(section=>look[section]).map(section=>({section,id:look[section]}));
    for(const [i,part] of worn.entries()){
      add(parts,[part],score);
      for(let j=i+1;j<worn.length;j++)add(pairs,[part,worn[j]],score);
    }
  }
  const rank=group=>[...group.values()].map(row=>({...row,ratio:row.bad/row.total}))
    .sort((a,b)=>b.bad-a.bad || b.ratio-a.ratio || b.total-a.total);
  return {parts:rank(parts),pairs:rank(pairs)};
}
