import {index} from './pieces/index.js';
import {isLegacyLook} from './geometry.js';
import {sullyHair} from './sullyParts.js';
import {createSullyEyes} from './eyes.js';

// Native editor paths, available on restore even when Sully is not the
// currently selected character. Only his own shelf advertises these styles.
const sullyCatalog={...sullyHair,eyes_sully:createSullyEyes()};

// This database has no personal data. Each key holds one replaceable built-in
// vector record, so a new release overwrites old versions instead of accumulating
// whole libraries. Only a studio or quick-wardrobe visit requests the catalog.
const headIds=new Set([...index.shapes,...index.hair]);
const garmentIds=new Set([...index.clothes,...index.retired]);
const allIds=['bodies',...headIds,...garmentIds,'studio'];
const pending=new Map();
// Multiple actors can share immutable templates without pinning the wardrobe.
const live=new Map();
let database,opening,pruned=false;

function openCache(){
  if(database)return database;
  database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('sully-vector-builtins',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('parts');
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>{db.close();database=null};
      db.onclose=()=>{database=null};
      resolve(db);
    };
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('Cache busy'));
  }).catch(()=>null);
  return database;
}
async function cache(ids,write){
  const result=new Map();
  try{
    const db=await openCache();
    if(!db)return result;
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('parts',write?'readwrite':'readonly');
      tx.onabort=()=>reject(tx.error);
      tx.oncomplete=resolve;
      const store=tx.objectStore('parts');
      // Only prune retired built-ins when refreshing this disposable cache.
      // User-created clothing, projects and backups live in other stores.
      if(write && !pruned){
        for(const id of ['fronthair_18','back1_cap9','cloth-296','cloth-297','cloth-298','cloth-299']){
          if(!headIds.has(id) && !garmentIds.has(id))store.delete(id);
        }
        tx.addEventListener('complete',()=>{pruned=true;});
      }
      const read=(id,entry)=>{
        if(entry?.revision!==index.revision)return;
        try{
          const data=JSON.parse(entry.json);
          if(data && typeof data==='object')result.set(id,data);
        }catch{/* Refetch damaged entries. */}
      };
      // The studio uses the whole built-in catalog. Fetch its keys and values
      // in the same transaction instead of scheduling hundreds of callbacks.
      // A desktop pet still reads only its own few pieces.
      if(ids===allIds && !write && store.getAllKeys && store.getAll){
        const keys=store.getAllKeys(),rows=store.getAll();
        rows.onsuccess=()=>{
          const ids=keys.result;
          rows.result.forEach((row,i)=>read(ids[i],row));
        };
        return;
      }
      for(const id of ids){
        if(write){
          store.put({revision:index.revision,json:JSON.stringify(write.get(id))},id);
        }else{
          const request=store.get(id);
          request.onsuccess=()=>read(id,request.result);
        }
      }
    });
  }catch{/* Private mode, quotas and cache eviction must not block a pet. */}
  return result;
}

async function loadJSON(path){
  for(let attempt=0;attempt<2;attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
    try{
      const url=new URL(path,import.meta.url);
      url.searchParams.set('v',index.revision);
      const response=await fetch(url,{signal:controller.signal,cache:attempt?'reload':'default'});
      if(!response.ok)throw Error('部件载入失败');
      return await response.json();
    }catch(error){if(attempt)throw error;}
    finally{clearTimeout(timer);}
  }
}

async function fullCatalog(){
  const rows=await cache(allIds);
  if(rows.has('studio')){
    await fillMissing(allIds,rows);
    const {manifest,sailor,looks,meta}=rows.get('studio');
    const pick=id=>rows.get(id);
    const dict=ids=>Object.fromEntries(ids.map(id=>[id,pick(id)]));
    return [dict(index.shapes),manifest,{...meta,bodies:pick('bodies'),clothes:index.clothes.map(pick),
      retiredClothes:index.retired.map(pick)},sailor,dict(index.hair),looks];
  }
  const data=await Promise.all(['shapes.json','../parts/manifest.json','figureShapes.json','harbor-sailor.json',
    'wardrobeHair.json','wardrobeLooks.json'].map(loadJSON));
  const [shapes,manifest,figures,sailor,hair,looks]=data;
  const {bodies,clothes,retiredClothes,...meta}=figures;
  const values=new Map([...Object.entries(shapes),...Object.entries(hair),['bodies',bodies],
    ...[...clothes,...retiredClothes].map(g=>[g.id,g]),['studio',{manifest,sailor,looks,meta}]]);
  await cache(values.keys(),values);
  return data;
}
export function loadStudioAssets(){
  if(!opening)opening=Promise.all([fullCatalog(),import('./animalParts.js')]).then(([data,{animalItems}])=>{
    Object.assign(data[0],sullyCatalog);
    data[2].clothes.push(...animalItems);
    return data;
  }).finally(()=>{opening=null});
  return opening;
}

function fetchPiece(id){
  if(!pending.has(id))pending.set(id,loadJSON('pieces/'+id+'.json').finally(()=>pending.delete(id)));
  return pending.get(id);
}
async function fillMissing(ids,rows){
  const missing=ids.filter(id=>!rows.has(id));
  if(!missing.length)return;
  await Promise.all(missing.map(async id=>rows.set(id,await fetchPiece(id))));
  await cache(missing,rows);
}

// Shipped with the editable curve models, not the JSON garment slices.
const animalIds=new Set([188,189,266,267,270,271,272,273,274,300,301,302,303,304,305,306,307].map(n=>'cloth-'+n));
export async function loadPetAssets(project){
  const selected={skin:'skin_01',...project?.selected};
  const clothes=new Set(),animals=new Set();
  // readProject validates edits on every loaded style (including Sully's),
  // and uses eyes_01 as its slot schema even when both eyes were removed.
  const heads=new Set(['eyes_01',...Object.keys(sullyCatalog)]);
  const add=id=>{if(headIds.has(id))heads.add(id)};
  for(const id of Object.values(selected))add(id);
  // Set iteration visits newly referenced styles once, even for A → B → A.
  for(const id of heads){
    for(const edit of Object.values(project?.edits?.[id] || {})){
      add(edit?.source);
      add(edit?.frame);
      if(isLegacyLook(project,'eyes') && typeof edit?.shine==='string')add('eyes_'+edit.shine);
    }
  }
  for(const id of Object.keys(sullyCatalog))heads.delete(id);
  for(const worn of Object.values(project?.figure?.clothes || {}).flat()){
    if(typeof worn!=='string')continue;
    const id=worn.split('-copy-')[0];
    if(garmentIds.has(id))clothes.add(id);
    if(animalIds.has(id))animals.add(id);
  }
  const ids=['bodies',...heads,...clothes];
  const rows=new Map();
  for(const id of ids){
    const record=live.get(id)?.deref();
    if(record)rows.set(id,record);
  }
  const needed=ids.filter(id=>!rows.has(id));
  if(needed.length){
    for(const [id,data] of await cache(needed))rows.set(id,data);
    await fillMissing(needed,rows);
    if(typeof WeakRef==='function'){
      for(const id of needed)live.set(id,new WeakRef(rows.get(id)));
    }
  }
  const catalog={...sullyCatalog};
  for(const id of heads)catalog[id]=rows.get(id).shapes || rows.get(id);
  const garments=[...clothes].map(id=>rows.get(id));
  if(animals.size){
    const {animalItems}=await import('./animalParts.js');
    garments.push(...animalItems.filter(g=>animals.has(g.id)));
  }
  return {catalog,figures:{bodies:rows.get('bodies'),clothes:garments}};
}
