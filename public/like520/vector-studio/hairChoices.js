// Roll whole styles, never unrelated loose pieces. Keep the old IDs readable
// for saved work, including edits that use another rear style as a source.
const names={
  back1:['圆顶','侧翘','双翘','碎层'],
  fronthair:['碎齐刘海','齐刘海','短中分','侧分','斜刘海','碎短发','轻薄刘海'],
  earhair:['长鬓','卷鬓','短碎鬓','细长鬓','短直鬓'],
  back2:['外翘短尾','齐短尾','碎短尾','披肩','双丸子','侧丸子','侧马尾','内扣','及肩碎发','单高束','双高束','侧短束','侧卷','猫耳发包'],
};
export function hairName({id,categoryKey,name}){
  return names[categoryKey]?.[Number(id.split('_')[1])-1] || name;
}
const tails={
  short:['crop','01','02','03','09','retouch1','retouch7'],
  long:['ribbon','wave','04','08','retouch2','retouch3','retouch4'],
  tied:['05','06','07','010','011','012','013','014','retouch5','retouch6'],
};
export function tailType(id){
  return Object.keys(tails).find(k=>tails[k].includes(id.slice(6)));
}
export function isLowerTail(id){
  if(!id?.startsWith('back2_'))return false;
  // Two small side locks live on the tied shelf but sit below the ears.
  const type=tailType(id);
  return type==='short' || type==='long' || id==='back2_012' || id==='back2_013';
}
export function availableHair(item,segmented,current){
  if(current===item.id)return true;
  if(item.categoryKey!=='back1')return true;
  return segmented?!/^back1_0[1-4]$/.test(item.id):!item.id.startsWith('back1_cap');
}
export function rollHair(selected,mode,category,styles,random=Math.random,segmented=true){
  const pick=list=>list[Math.floor(random()*list.length)];
  const choose=(cat,predicate=()=>true)=>{
    const choices=styles.filter(s=>s.categoryKey===cat && predicate(s.id) && s.id!==selected[cat]);
    return pick(choices)?.id || selected[cat];
  };
  if(mode==='part')return {[category]:choose(category)};
  const type=mode==='all'?pick(['short','long','tied']):mode;
  const manual=['back2_012','back2_013','back2_014'];
  const tail=choose('back2',id=>tailType(id)===type && !manual.includes(id));
  // Short outer tufts work with an airy crown. Keep the sides clean around buns.
  const cap=choose('back1',id=>segmented
    ? id.startsWith('back1_cap') && (type!=='tied' || /[1247]$/.test(id))
    : /^back1_0[1-4]$/.test(id));
  const fringe=choose('fronthair',id=>!id.endsWith('_sully'));
  const short=['earhair_03','earhair_05','earhair_06','earhair_07','earhair_08','earhair_10','earhair_14','earhair_17'];
  const locks=styles.filter(s=>s.categoryKey==='earhair' && !s.id.endsWith('_sully') && (type!=='short' || short.includes(s.id)));
  const ear=random()<.25?null:pick(locks)?.id ?? null;
  // Both spiked crowns already include raised locks. Independent tufts
  // remain available for manual layering.
  const addTuft=segmented && tail!=='back2_07' && cap!=='back1_cap8' && cap!=='back1_cap9' && random()<.45;
  return {back1:cap,back2:tail,fronthair:fringe,earhair:ear,tuft:addTuft?choose('tuft'):null};
}
