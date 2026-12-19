import {showCloset} from './closetPage.js';
import {isLegwearPart} from './glassLeg.js';
import {drawFigure,figureParts,garmentShelf,garmentTemplate,outfitFitsBody,readFigure,wornCombinations,wornStyles} from './figure.js';
import {svg} from './geometry.js';
import {shareFigureImages} from './partImages.js';

const records='vector_closet_v1_';
const pictures='vector_closet_image_v1_';
// Match SullyOS's per-space assets store and pin the space for this page session.
let space;
try{space=localStorage.getItem('sully_active_user_space_v1') || 'default';}catch{}
// Embedded editors belong to the opening tab, even after a different tab switches users.
export function pinClosetSpace(id){space=id;}
function runStore(mode,operation){
  return new Promise((resolve,reject)=>{
    if(!/^(default|u_[\w-]+)$/.test(space) || JSON.parse(localStorage.getItem('sully_space_deletions_v1') || '{}')[space]){
      throw new Error('当前用户空间不可用');
    }
    const request=indexedDB.open(space==='default'?'AetherOS_Data':'AetherOS_Data__'+space);
    request.onupgradeneeded=()=>request.result.createObjectStore('assets',{keyPath:'id'});
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      try{
        const tx=db.transaction('assets',mode),result=operation(tx.objectStore('assets'));
        tx.oncomplete=()=>{db.close();resolve(result?.result);};
        tx.onabort=()=>{db.close();reject(tx.error || new Error('衣柜读写中断'));};
      }catch(error){db.close();reject(error);}
    };
  });
}
const range=prefix=>IDBKeyRange.bound(prefix,prefix+'\uffff');
const owners=clothes=>new Set(Object.values(clothes).flatMap(wornStyles));
const owner=key=>key.split(':')[0];
// Catalog items can be worn again with their last edits. A removed copy has
// no catalog entry, so keep its pixels and attachments only in undo history.
export function withWornClothes(state,clothes){
  const worn=owners(clothes);
  const discarded=id=>id.includes('-copy-') && !worn.has(id);
  const removed=new Set((state.trims || []).filter(t=>discarded(owner(t.host))).map(t=>t.id));
  const edits=Object.fromEntries(Object.entries(state.edits).filter(([key])=>!discarded(owner(key)) && !removed.has(owner(key))));
  for(const [key,value] of Object.entries(edits)){
    if(value.removed && !isLegwearPart(key) && !worn.has(owner(key))){
      edits[key]={...value};delete edits[key].removed;
    }
  }
  return {...state,clothes,edits,...(state.combinations && {combinations:wornCombinations(state.combinations,clothes)}),...(removed.size?{trims:state.trims.filter(t=>!removed.has(t.id))}:{})};
}
export function garmentSnapshot(state,clothes){
  const ids=owners(clothes);
  const trims=(state.trims || []).filter(t=>ids.has(owner(t.host)));
  const trimIds=new Set(trims.map(t=>t.id));
  const edits=Object.fromEntries(Object.entries(state.edits).filter(([id])=>ids.has(owner(id)) || trimIds.has(owner(id))));
  return structuredClone({clothes,edits,trims,...(clothes.headwear && {headwearVersion:1}),...(state.combinations && {combinations:wornCombinations(state.combinations,clothes)})});
}
// Use only live slots. Edits and trims can also describe catalog items that
// were taken off earlier. A supplied slot replaces its entire stack, in order.
export function outfitClothes(current,incoming){
  const clothes={...current};
  for(const id of wornStyles(incoming.coat)){
    // The full dress and the cuttable bodysuit occupy more than the coat slot.
    const base=id.split('-copy-')[0];
    if(base==='cloth-160' || base==='cloth-185')delete clothes.bottom;
    if(base==='cloth-185')delete clothes.sleeve;
  }
  for(const [slot,value] of Object.entries(incoming)){
    if(wornStyles(value).length)clothes[slot]=Array.isArray(value)?[...value]:value;
    else delete clothes[slot];
  }
  return clothes;
}
export function wearGarments(state,saved,kind){
  const ids=owners(saved.clothes),first=[...ids][0];
  const slot=Object.keys(saved.clothes)[0];
  const remap=new Map(),replaced=kind==='outfit'?ids:new Set();
  let clothes={...saved.clothes},selected=first;
  if(kind==='item' && slot==='legwear'){
    // Glass occupies the leg silhouette, so only one pair can be fitted.
    const {legwear,...rest}=state.clothes;
    state=withWornClothes(state,rest);
  }
  if(kind==='item'){
    const used=owners(state.clothes);
    for(const key of Object.keys(state.edits))used.add(owner(key));
    for(const trim of state.trims || [])used.add(owner(trim.host));
    const base=first.split('-copy-')[0];
    selected=base;
    for(let n=2;used.has(selected);n++)selected=base+'-copy-'+n;
    remap.set(first,selected);
    const worn=wornStyles(state.clothes[slot]);
    clothes={...state.clothes,[slot]:worn.length?[...worn,selected]:selected};
  }
  if(kind==='outfit'){
    // Some jacket panels use neck anchors. Retire only the linked instances
    // when the next outfit supplies a top, leaving independent accessories.
    if(state.combinations?.length && wornStyles(saved.clothes.coat).length){
      const linked=new Set(state.combinations.flatMap(group=>group.source==='set-coat-details'?group.members:[]));
      const details=[...wornStyles(state.clothes.collar),...wornStyles(state.clothes.bow)].filter(id=>linked.has(id));
      if(details.length)state=removeWorn(state,new Set(details));
    }
    clothes=outfitClothes(state.clothes,saved.clothes);
    // A replacement can reuse a catalog id, but must not inherit membership
    // in the old set. Keep the other worn members grouped as before.
    const combinations=state.combinations || saved.combinations ? [
      ...(saved.combinations || []),
      ...(state.combinations || []).map(group=>({...group,members:group.members.filter(id=>!ids.has(id))})),
    ]:undefined;
    state=withWornClothes({...state,combinations},clothes);
  }
  const removed=(state.trims || []).filter(t=>replaced.has(owner(t.host)));
  const trims=(state.trims || []).filter(t=>!replaced.has(owner(t.host)));
  if(trims.length+saved.trims.length>128)throw new Error('穿上后辅料将超过 128 个，请先取下一些辅料');
  const excluded=new Set([...replaced,...removed.map(t=>t.id)]);
  const edits=Object.fromEntries(Object.entries(state.edits).filter(([key])=>!excluded.has(owner(key))));
  const used=new Set(trims.map(t=>t.id));
  let serial=1;
  for(const trim of saved.trims){
    while(used.has('trim-'+serial))serial++;
    remap.set(trim.id,'trim-'+serial++);
  }
  for(const {peer,...trim} of saved.trims){
    const [host,key]=trim.host.split(':');
    trims.push({...structuredClone(trim),host:(remap.get(host) || host)+':'+key,id:remap.get(trim.id),...(remap.has(peer)?{peer:remap.get(peer)}:{})});
  }
  for(const [key,edit] of Object.entries(saved.edits)){
    const [id,part]=key.split(':');
    edits[(remap.get(id) || id)+':'+part]=structuredClone(edit);
  }
  return {figure:{...state,clothes,edits,trims},id:selected};
}
// Complete matches also recover group membership in older, untagged works.
export function outfitCombinations(data,state){
  if(state.combinations)return state.combinations;
  const worn=owners(state.clothes);
  const matches=[];
  for(const outfit of data.outfits.filter(o=>o.source)){
    const members=[...owners(outfit.figure.clothes)];
    if(members.every(id=>worn.has(id)))matches.push({source:outfit.source,members});
  }
  return wornCombinations(matches,state.clothes);
}
export function removeWorn(state,ids){
  const clothes={};
  for(const [slot,values] of Object.entries(state.clothes)){
    const remaining=wornStyles(values).filter(id=>!ids.has(id));
    if(remaining.length)clothes[slot]=remaining.length===1?remaining[0]:remaining;
  }
  return withWornClothes(state,clothes);
}
// Remove a project upload and its worn instances, never the independent
// snapshots saved to the personal closet.
export function deleteUploadedGarment(state,id){
  const matches=key=>owner(key).split('-copy-')[0]===id;
  const worn=removeWorn(state,new Set([...owners(state.clothes)].filter(matches)));
  const attached=new Set((worn.trims || []).filter(t=>matches(t.host)).map(t=>t.id));
  const edits=Object.fromEntries(Object.entries(worn.edits).filter(([key])=>!matches(key) && !attached.has(owner(key))));
  return {...worn,edits,...(attached.size && {trims:worn.trims.filter(t=>!attached.has(t.id))})};
}
export function setShelf(data,outfit){
  return outfit?.shelf || garmentShelf(garmentTemplate(data,outfit?.source));
}
export function wearCombination(data,state,outfit,previous,activeId,stack){
  const targetShelf=setShelf(data,outfit);
  const pieces=outfit.figure.clothes,presetEdits=outfit.figure.edits || {};
  const drop=new Set();
  if(!stack){
    if(previous)previous.members.forEach(id=>drop.add(id));
    else for(const slot of Object.keys(pieces)){
      const candidates=wornStyles(state.clothes[slot]).filter(id=>garmentShelf(garmentTemplate(data,id))===targetShelf);
      const id=candidates.includes(activeId)?activeId:candidates.at(-1);
      if(id)drop.add(id);
    }
  }
  let figure=removeWorn({...state,combinations:outfitCombinations(data,state)},drop);
  if(!stack && previous?.source?.startsWith('set-') && previous.source!==outfit.source){
    figure={...figure,edits:Object.fromEntries(Object.entries(figure.edits).filter(([k])=>!drop.has(owner(k))))};
  }
  const members=[];
  for(const [slot,ids] of Object.entries(pieces))for(const id of wornStyles(ids)){
    const worn=wornStyles(figure.clothes[slot]);
    const ownEdits=Object.entries(presetEdits).filter(([k])=>owner(k)===id);
    if(worn.includes(id)){
      const snap=ownEdits.length?{clothes:{[slot]:id},edits:Object.fromEntries(ownEdits),trims:[]}:garmentSnapshot(state,{[slot]:id});
      const copy=wearGarments(figure,snap,'item');
      figure=copy.figure;members.push(copy.id);
    }else{
      const edits=ownEdits.length?{...figure.edits,...Object.fromEntries(ownEdits.map(([k,v])=>[k,structuredClone(v)]))}:figure.edits;
      figure={...figure,clothes:{...figure.clothes,[slot]:worn.length?[...worn,id]:id},edits};
      members.push(id);
    }
  }
  return {figure:{...figure,combinations:[...figure.combinations,{source:outfit.source,members}]},id:members[0]};
}
function addRecord(store,id,record){
  const copy=structuredClone(record);
  for(const [key,edit] of Object.entries(copy.figure.edits)){
    if(!edit.texture)continue;
    (copy.imageParts ||= []).push(key);
    store.add({id:pictures+id+'_'+key,data:edit.texture});delete edit.texture;
  }
  store.add({id:records+id,data:JSON.stringify(copy)});
}
async function storeRecord(record){
  const id=crypto.randomUUID();
  await runStore('readwrite',store=>addRecord(store,id,record));
  return records+id;
}
// Only the exact saved row owns this texture prefix. No need to decode its
// pictures (even an incomplete text-only restore can be removed).
export async function deleteClosetRecord(row){
  const id=row.id.slice(records.length);
  if(!row.id.startsWith(records) || !/^[0-9a-f-]{36}$/.test(id) || typeof row.data!=='string')throw Error('无效的衣柜收藏');
  const current=await runStore('readwrite',store=>{
    const read=store.get(row.id);
    read.onsuccess=()=>{
      if(read.result?.data!==row.data)return;
      store.delete(row.id);
      store.delete(range(pictures+id+'_'));
    };
    return read;
  });
  if(current?.data!==row.data)throw Error('收藏已变更，请重新打开衣柜。');
}
// Visit one saved look and its textures at a time in a single consistent snapshot.
export async function visitCloset(visit){
  let problem;
  try{
    await runStore('readonly',store=>{
      const cursor=store.openCursor(range(records));
      cursor.onsuccess=()=>{
        const row=cursor.result;
        if(!row)return;
        const fail=error=>{problem=error;store.transaction.abort();};
        try{
          const id=row.key.slice(records.length),record=JSON.parse(row.value.data);
          const {imageParts=[],...value}=record;
          let index=0;
          function next(){
            if(index===imageParts.length){visit(id,value);row.continue();return;}
            const key=imageParts[index++],request=store.get(pictures+id+'_'+key);
            request.onsuccess=()=>{
              try{
                if(!request.result?.data)throw Error('衣柜缺少贴图，请先恢复对应的媒体备份');
                value.figure.edits[key].texture=request.result.data;
                next();
              }catch(error){fail(error);}
            };
          }
          next();
        }catch(error){fail(error);}
      };
    });
  }catch(error){throw problem || error;}
}
// Save all additions atomically. Reimporting a bundle never overwrites local items.
export async function mergeCloset(entries){
  let added=0;
  if(entries.length)await runStore('readwrite',store=>{
    for(const {id,record} of entries){
      const query=store.getKey(records+id);
      query.onsuccess=()=>{
        if(query.result!==undefined)return;
        addRecord(store,id,record);
        added++;
      };
    }
  });
  return added;
}
async function withPictures(row){
  const id=row.id.slice(records.length),prefix=pictures+id+'_',record=JSON.parse(row.data);
  const images=await runStore('readonly',store=>store.getAll(range(prefix)));
  for(const image of images){
    const edit=record.figure.edits[image.id.slice(prefix.length)];
    if(edit)edit.texture=image.data;
  }
  delete record.imageParts;
  return record;
}
// Category imports try on just one item. Whole outfits go through the
// collection so the user can preview them before replacing a full look.
export async function readGarmentStyle(file,data){
  if(file.size>16*1024*1024)throw Error('款式文件超过 16 MB，请拆成单件后导入');
  let raw;
  try{raw=JSON.parse(await file.text());}catch{throw Error('请选择「导出款式」保存的 JSON 文件');}
  if(raw?.kind==='outfit')throw Error('这是整套穿搭，请到「我的衣柜」导入衣柜素材');
  if(raw?.kind!=='item')throw Error('请选择单件款式 JSON，完整造型请用「打开作品」');
  const item=validateClosetRecord(raw,data);
  const [slot]=Object.keys(item.figure.clothes);
  const [id]=wornStyles(item.figure.clothes[slot]);
  if((raw.slot && raw.slot!==slot) || (raw.sourceId && raw.sourceId!==id.split('-copy-')[0])){
    throw Error('款式与衣物分类不匹配');
  }
  if(raw.imageParts?.length)throw Error('款式缺少贴图，请重新导出');
  for(const [key,edit] of Object.entries(item.figure.edits)){
    if((edit.garmentArt || raw.figure.edits[key]?.texture) && !edit.texture)throw Error('款式缺少贴图，请重新导出');
    if(!edit.texture)continue;
    const img=new Image();img.src=edit.texture;
    try{await img.decode();}catch{throw Error('款式贴图无法读取，请重新导出');}
  }
  return item;
}
export function wearClosetRecord(data,state,item){
  if(!outfitFitsBody(data,item.figure.clothes,state.body,item.figure))throw new Error('请先换到这件衣服对应的素体');
  return wearGarments(state,item.figure,item.kind);
}
export function validateClosetRecord(record,data){
  if(record?.version!==1 || !['item','outfit'].includes(record.kind) || typeof record.name!=='string' || !record.name.trim())throw new Error('请选择从我的衣柜导出的素材');
  const clean=readFigure({...record.figure,body:'01'},{saved:true});
  const entries=Object.entries(clean.clothes);
  if(!entries.length || (record.kind==='item' && owners(clean.clothes).size!==1) || entries.some(([slot,ids])=>wornStyles(ids).some(id=>garmentTemplate(data,id,clean)?.slot!==slot)))throw new Error('无法识别衣服款式');
  return {version:1,name:record.name.trim().slice(0,60),kind:record.kind,figure:garmentSnapshot(clean,clean.clothes)};
}
// A texture can have a much larger SVG box than its painted, clipped area.
// Sample alpha only on the save screen, then keep the original vector image.
function fitSavePreview(image,drawing){
  const view=drawing.viewBox.baseVal,scale=448/Math.max(view.width,view.height);
  if(!Number.isFinite(scale))return;
  const canvas=document.createElement('canvas');
  const w=canvas.width=Math.max(1,Math.round(view.width*scale));
  const h=canvas.height=Math.max(1,Math.round(view.height*scale));
  const context=canvas.getContext('2d');
  if(!context)return;
  let rgba;
  try{
    context.drawImage(image,0,0,w,h);
    rgba=context.getImageData(0,0,w,h).data;
  }catch{return;} // Keep the original bounds if pixel reads are unavailable.
  let left=w,top=h,right=0,bottom=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(!rgba[4*(y*w+x)+3])continue;
    left=Math.min(left,x);top=Math.min(top,y);
    right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
  }
  if(right<=left || bottom<=top)return;
  const pad=Math.ceil(Math.max(right-left,bottom-top)*.045)+2;
  drawing.setAttribute('viewBox',[view.x+(left-pad)/scale,view.y+(top-pad)/scale,
    (right-left+2*pad)/scale,(bottom-top+2*pad)/scale].join(' '));
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(drawing));
}
export function wardrobeThumbnail(data,figure,body,savePreview=false){
  const image=document.createElement('img');image.alt='';
  const drawing=svg('svg',{});
  const state={edits:{},...figure,body},parts=figureParts(data,state);
  for(const plane of ['back','clothes','front'])drawing.append(drawFigure(data,state,null,'clothes',plane,parts,false));
  // Measure the edited garment in its fitted coordinates before isolating SVG clip IDs.
  drawing.style.cssText='position:fixed;visibility:hidden;pointer-events:none';document.body.append(drawing);
  const box=drawing.getBBox();drawing.remove();drawing.removeAttribute('style');
  const pad=Math.max(box.width,box.height)*.08+1;
  drawing.setAttribute('viewBox',[box.x-pad,box.y-pad,box.width+2*pad,box.height+2*pad].join(' '));
  shareFigureImages(drawing);
  if(savePreview)image.addEventListener('load',()=>{
    if(image.isConnected)fitSavePreview(image,drawing);
  },{once:true});
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(drawing));
  return image;
}
export function openCloset({data,get,activeId,onWear,requestClosetDeletion,saveOutfit=false}){
  showCloset({
    data,get,activeId,saveOutfit,requestClosetDeletion,remove:deleteClosetRecord,
    list:()=>runStore('readonly',store=>store.getAll(range(records))),
    save:record=>storeRecord(validateClosetRecord(record,data)),
    snapshot:clothes=>garmentSnapshot(get(),clothes),
    preview:(figure,body,savePreview)=>{
      // Older rows can be previewed directly from the closet before import.
      const source=figure.clothes.headwear && !figure.headwearVersion
        ? readFigure({...figure,body},{saved:true}) : figure;
      return wardrobeThumbnail(data,source,body,savePreview);
    },
    load:withPictures,
    wear:record=>{
      const {figure,id}=wearClosetRecord(data,get(),validateClosetRecord(record,data));
      onWear(figure,id);
    }
  });
}
