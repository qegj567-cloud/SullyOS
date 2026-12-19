import {artworkTypes,clothingTypes,readArtImage,uploadedGarments,validBounds,validMount} from './customArtwork.js';
import {isVector} from './vectorArtwork.js';
import {artworkForSharing} from './artworkOutfits.js';

export const hairSlots=['back2','back1','tuft','earhair','fronthair'];
const hairKeys=[...hairSlots,'hairshine'];
const sizeLimit=8*1024*1024;
const packType='sully-studio-artwork';
const invalid=()=>Error('请选择从「分享素材包」导出的 JSON 文件');
const label=(value,fallback)=>(typeof value==='string' && value.trim().slice(0,60)) || fallback;

// One image per item, even when several images share a slot. A collection
// only references those items, so undo, deletion and backups cannot drift.
export function artworkCollections(project,kind){
  const sets=new Map();
  function add(key,art){
    if(!art.setId)return;
    if(!sets.has(art.setId))sets.set(art.setId,{kind,id:art.setId,name:art.setName,entries:[]});
    sets.get(art.setId).entries.push({key,art});
  }
  if(kind==='hair'){
    for(const key of hairKeys)for(const art of project.artwork?.[key]?.items || [])add(key,art);
  }else{
    for(const item of uploadedGarments(project.figure)){
      if(item.art.setId)add('cloth:'+item.art.group,artworkForSharing(project.figure,item));
    }
  }
  for(const set of sets.values())set.entries.sort((a,b)=>(a.art.setIndex??0)-(b.art.setIndex??0));
  return [...sets.values()].reverse();
}

export function wearingArtHair(project,id){
  for(const key of hairKeys){
    const shelf=project.artwork?.[key],items=shelf?.items || [];
    if(items.some(item=>item.setId===id)){
      if(items[shelf.selected]?.setId!==id)return false;
      if(key==='hairshine'){
        if(!project.hairHighlights || project.hairShineStyle!=='custom')return false;
      }else if(!shelf.layered)return false;
    }else if(key!=='hairshine' && (shelf?.selected!=null || project.selected[key]))return false;
  }
  return true;
}

// Return a new project rather than mutating a snapshot already in history.
export function wearArtHair(project,id,additions=[]){
  const artwork={...project.artwork},selected={...project.selected};
  let shine=false;
  for(const key of hairKeys){
    const newItems=additions.filter(e=>e.key===key).map(e=>e.art);
    const items=[...(artwork[key]?.items || []),...newItems];
    const index=items.reduce((last,item,i)=>item.setId===id?i:last,-1);
    if(key==='hairshine'){
      if(index<0)continue;
      shine=true;
    }else selected[key]=null;
    if(items.length)artwork[key]={items,selected:index<0?null:index,...(index>=0 && key!=='hairshine'?{layered:true}:{})};
  }
  return {...project,artwork,selected,hairHighlights:shine,...(shine?{hairShineStyle:'custom'}:{})};
}

export function withoutArtItem(shelf,index){
  const items=shelf.items.filter((_,i)=>i!==index);
  const current=shelf.items[shelf.selected];
  const next=shelf.selected===index
    ?(shelf.layered?items.filter(art=>art.setId===current?.setId).at(-1):null)
    :current;
  return {items,selected:next?items.indexOf(next):null,...(next && shelf.layered?{layered:true}:{})};
}

function checkEntries(kind,entries){
  if(!Array.isArray(entries) || !entries.length || entries.length>16 || !['hair','clothes','single'].includes(kind))throw invalid();
  if(kind==='single' && entries.length!==1)throw invalid();
  let total=0,shine=false;
  for(const {key,art} of entries){
    if(typeof key!=='string')throw invalid();
    const garment=key.startsWith('cloth:') && clothingTypes.includes(key.slice(6));
    if(kind==='clothes' && !garment || kind==='hair' && !hairKeys.includes(key) ||
       kind==='single' && !garment && !Object.hasOwn(artworkTypes,key))throw invalid();
    if(key==='hairshine'){
      if(shine)throw invalid();
      shine=true;
    }
    if(!validBounds(art?.bounds) || !validMount(art.mount) || typeof art.png!=='string')throw invalid();
    const [a,b,c,d]=art.mount;
    if(!Number.isFinite(a*d-b*c) || a*d===b*c)throw invalid();
    if((total+=art.png.length)>sizeLimit)throw Error('素材包超过 8 MB，请分开导出');
  }
}

// Deliberately omit the project, wearer, catalogue IDs, file paths and
// original item IDs. Recipients get fresh IDs so two works can share a name.
export function artworkPack({kind,name,entries}){
  checkEntries(kind,entries);
  const layers=entries.map(({key,art:{name,bounds,mount,png}})=>({key,name:label(name,'图层'),bounds,mount,png}));
  return new Blob([JSON.stringify({type:packType,version:1,kind,name:label(name,'自制素材'),layers})],{type:'application/json'});
}
export async function readArtworkPack(file){
  if(!file?.size || file.size>9*1024*1024)throw Error('文件为空或过大，请选择单个素材包');
  let data;
  try{data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}catch{throw invalid();}
  if(data?.type!==packType || data.version!==1 || !Array.isArray(data.layers) || data.layers.length>16)throw invalid();
  const entries=data.layers.map(layer=>({key:layer?.key,art:layer}));
  checkEntries(data.kind,entries);
  for(const entry of entries){
    const {name,png,bounds,mount}=entry.art;
    const src=readArtImage(png);
    if(!isVector(src)){
      // A clothing image replaced in the inspector is saved by partImage()
      // on the full 472px canvas, while initial uploads are tightly cropped.
      const header=atob(src.slice(src.indexOf(',')+1).slice(0,32));
      const size=i=>header.charCodeAt(i)*256+header.charCodeAt(i+1);
      const cropped=size(18)===bounds[2]-bounds[0] && size(22)===bounds[3]-bounds[1];
      const replacement=entry.key.startsWith('cloth:') && size(18)===472 && size(22)===472;
      if(!src.startsWith('data:image/png;base64,iVBORw0KGgo') || size(16) || size(20) || !(cropped || replacement))throw invalid();
    }
    entry.art={name:label(name,'图层'),bounds,mount,png:src};
  }
  return {kind:data.kind,name:label(data.name,'自制素材'),entries};
}
