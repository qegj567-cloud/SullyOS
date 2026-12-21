import {isArtworkPng} from './customArtwork.js';
import {isVector,readVector} from './vectorArtwork.js';
import {loadRevisions,readStudioProject} from './legacyStyle.js';
import {mergeCloset,validateClosetRecord,visitCloset} from './personalCloset.js';

// A bounded, single-file transfer for the active work and this user's saved wardrobe.
// Larger collections use the system backup, which writes pages directly to disk.
const format='sully-studio-bundle';
const MB=1024*1024, maxSize=16*MB, maxExpanded=32*MB, maxItems=1000;
const fields=new Set(['png','texture','highlight','bodyPng']);
const oversized=()=>Error('造型或衣柜较大，请用系统设置里的整合备份迁移');
const invalid=()=>Error('造型包不完整或格式不正确，请重新打包');
const missing=()=>Error('缺少自制贴图，请先恢复对应的媒体备份');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function checkImage(png){
  if(isVector(png)){readVector(png);return;}
  if(!isArtworkPng(png) || !png.startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg'))throw invalid();
  const head=Uint8Array.from(atob(png.slice(22,54)),c=>c.charCodeAt(0));
  const view=new DataView(head.buffer);
  for(const pos of [16,20]){
    const size=view.getUint32(pos);
    if(!size || size>472)throw invalid();
  }
}
function checkClothes(state){
  for(const edit of Object.values(state?.edits || {})){
    if(edit.garmentArt && !edit.texture)throw missing();
  }
}
export async function makeBundle(project,figures){
  const ids=new Map(),items=[],utf8=new TextEncoder();
  let bytes=0,expanded=0,repeatedPngBytes=0;
  function pack(value){
    const json=JSON.stringify(value,(key,v)=>{
      if(!fields.has(key) || v===undefined || v===null || typeof v==='boolean')return v;
      if(v==='')throw missing();
      if(typeof v!=='string' || !v.startsWith('data:'))return v;
      if(!ids.has(v)){
        if(ids.size>=4096)throw oversized();
        checkImage(v);
        bytes+=v.length+3;
        ids.set(v,ids.size);
      }else repeatedPngBytes+=v.length;
      expanded+=v.length;
      if(bytes>maxSize || expanded>maxExpanded)throw oversized();
      return {$png:ids.get(v)};
    });
    const size=utf8.encode(json).length;
    bytes+=size;expanded+=size;
    if(bytes>maxSize || expanded>maxExpanded)throw oversized();
    return json;
  }
  for(const draft of [project,...Object.values(project.bodySlots || {})])checkClothes(draft.figure);
  const work=pack(project);
  const categories=await visitCloset((id,value,category)=>{
    if(items.length>=maxItems)throw oversized();
    if(!uuid.test(id))throw invalid();
    const record=validateClosetRecord(value,figures,{skipWithdrawn:true});
    if(!record)return;
    checkClothes(record.figure);
    items.push(pack({id,record,category}));
  });
  const blob=new Blob(['{"format":"'+format+'","version":1,"project":',work,',"closet":[',items.join(','),'],"categories":',pack(categories),',"images":',JSON.stringify([...ids.keys()]),'}'],{type:'application/json'});
  // Include the JSON envelope in the same expansion budget as the reader.
  if(blob.size>maxSize || blob.size+repeatedPngBytes>maxExpanded)throw oversized();
  return blob;
}
export async function openWork(file,catalog,figures,revisions){
  const read=async work=>readStudioProject(work,{catalog,figures},revisions || await loadRevisions(work));
  if(file.size>maxExpanded)throw oversized();
  let raw;
  try{raw=JSON.parse(await file.text());}catch{throw Error('请选择造型室保存的 JSON 作品或造型包');}
  if(raw?.format!==format)return {project:await read(raw)};
  if(file.size>maxSize)throw oversized();
  const {project,closet,images,categories=[]}=raw;
  if(!Array.isArray(categories) || categories.some(name=>typeof name!=='string' || !name || name.length>24 || name.trim()!==name || /[\u0000-\u001f]/.test(name)))throw invalid();
  const names=new Set(categories);
  if(names.size!==categories.length)throw invalid();
  if(raw.version!==1 || !Array.isArray(closet) || !Array.isArray(images) || !project)throw invalid();
  if(closet.length>maxItems || images.length>4096)throw oversized();
  const seen=new Set(),used=new Set();
  let expanded=file.size;
  for(const png of images){
    checkImage(png);
    expanded-=png.length;
  }
  function unpack(node,depth=0){
    if(depth>48)throw invalid();
    if(!node || typeof node!=='object')return;
    if(node.garmentArt && !node.texture)throw missing();
    for(const [key,v] of Object.entries(node)){
      if(v && typeof v==='object' && Object.hasOwn(v,'$png')){
        const i=v.$png;
        if(!fields.has(key) || Object.keys(v).length!==1 || !Number.isInteger(i) || i<0 || i>=images.length)throw invalid();
        expanded+=images[i].length;
        if(expanded>maxExpanded)throw oversized();
        used.add(i);node[key]=images[i];
      }else if(typeof v==='string' && fields.has(key) && v.startsWith('data:'))throw invalid();
      else unpack(v,depth+1);
    }
  }
  unpack(project);unpack(closet);
  if(used.size!==images.length)throw invalid();
  const restored=await read(project);
  for(const draft of [restored,...Object.values(restored.bodySlots || {})])checkClothes(draft.figure);
  const entries=closet.flatMap(({id,record,category})=>{
    if(category!==undefined && !names.has(category))throw invalid();
    if(typeof id!=='string' || !uuid.test(id) || seen.has(id))throw invalid();
    seen.add(id);
    const checked=validateClosetRecord(record,figures,{skipWithdrawn:true});
    if(!checked)return [];
    checkClothes(checked.figure);
    return {id,record:checked,category};
  });
  for(const png of images){
    const image=new Image();image.src=png;
    try{await image.decode();}catch{throw invalid();}
    finally{image.removeAttribute('src');}
  }
  return {project:restored,count:entries.length,categoryCount:categories.length,merge:()=>mergeCloset(entries,categories)};
}
