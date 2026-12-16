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

// A shallow parting and tapered locks keep the short crown readable even
// when the wearer has manually removed both side wisps and the tail.
const shortCrown={
  // Widen to 102% around x=238, retaining the original root height.
  path:'M235.96,48 C263.5,38 302.26,49 322.66,65 C328.78,70 333.88,73 340,75 C335.92,75 331.84,74 327.76,73 C361.42,89 383.86,119 388.96,155 C393.04,171 394.06,188 392.02,207 C391,223 394.06,234 400.18,243 C394.06,242 387.94,238 384.88,232 C383.86,259 371.62,282 353.26,291 C356.32,284 356.32,279 355.3,274 C335.92,295 290.02,315 236.98,315 C183.94,315 138.04,295 118.66,274 C117.64,279 117.64,284 120.7,291 C101.32,282 91.12,259 90.1,235 C86.02,241 79.9,245 73.78,246 C79.9,238 83.98,223 82.96,208 C78.88,180 83.98,144 97.24,120 C108.46,99 127.84,81 151.3,70 C146.2,71 140.08,72 134.98,71 C144.16,69 149.26,66 156.4,61 C177.82,48 209.44,40 235.96,48Z',
  bounds:[73.78,44.18,400.18,315],
};

export function applyHair1216(catalog,version=3){
  if(!paths)return;
  for(const id of revisions){
    if(!catalog[id])continue;
    const updates=version===4 && id==='back1_01'?{whole:shortCrown}:paths[id];
    catalog[id]=catalog[id].map(shape=>updates[shape.key]?{...shape,...updates[shape.key]}:shape);
  }
}
