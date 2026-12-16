// New styles have their own source IDs even in pre-v3 works. Existing IDs
// retain their original artwork until a project explicitly uses v3.
const additions={
  back2_wisp10:'轻翘',back2_wisp22:'蓬卷',back2_wisp23:'细绺',
  back2_wisp24:'飞翘',back2_wisp28:'蓬松短碎',back2_wisp29:'垂鬓',
  back1_tuft31:'爱心',back1_tuft32:'长弯钩',back1_tuft33:'折角',
  back1_tuft34:'月牙',back1_tuft35:'双芽',back2_tail26:'尖碎短尾',
};
const revisions=new Set(['back1_01','back1_04','back2_01','back2_02','back2_03',
  'back2_04','back2_05','back2_08','back2_09','back2_014',
  'back2_retouch1','back2_retouch2','back2_retouch3','back2_retouch4']);
export const isAddedHair=id=>Object.hasOwn(additions,id);

// Don't load the studio's SVG library for a pet with unrelated assets.
// loadStudioAssets and loadPetAssets prepare it before the synchronous
// artwork version dispatcher is called. Do not write to the shared cache.
let paths;
export async function loadHair1216(catalog,manifest,selected,modern=true){
  const ids=selected?[...selected]:Object.keys(additions);
  if(!ids.some(id=>isAddedHair(id) || modern && revisions.has(id)))return;
  paths ??= (await import('./studioHair1216.paths.js')).hairPaths;
  for(const id of ids){
    if(!isAddedHair(id))continue;
    catalog[id]=[paths[id]];
    if(manifest)manifest.push({id,categoryKey:id.split('_')[0],name:additions[id]});
  }
}

export function applyHair1216(catalog){
  if(!paths)return;
  for(const id of revisions){
    if(!catalog[id])continue;
    const updates=paths[id];
    catalog[id]=catalog[id].map(shape=>updates[shape.key]?{...shape,...updates[shape.key]}:shape);
  }
}
