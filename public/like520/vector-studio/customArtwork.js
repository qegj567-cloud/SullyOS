import {cropVector,isSvgFile,isVector,readVector,vectorFile} from './vectorArtwork.js';
const partTypes={fronthair:'前发',earhair:'耳发',back1:'头顶',back2:'发尾',tuft:'呆毛',hairshine:'发丝高光',eyes:'整眼',mouth:'嘴巴',skin:'素体'};
export const artworkTypes=Object.freeze(partTypes);
export const clothingTypes=['headwear','face','collar','bow','sleeve','coat','outer','bottom','sock','shoe','bag','back'];
export const isArtworkPng=value=>typeof value==='string' && value.length<=2_000_000 && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value);
// Keep the existing media slots for legacy saves and text + media restores.
export function readArtImage(value){
  if(isVector(value))return readVector(value);
  if(isArtworkPng(value))return value;
  throw Error('作品中有无法读取的自制贴图');
}
export function validBounds(b){
  return Array.isArray(b) && b.length===4 && b.every(v=>Number.isInteger(v) && v>=0 && v<=472) && b[2]>b[0] && b[3]>b[1];
}
export function validMount(m){
  return Array.isArray(m) && m.length===6 && m.every(v=>Number.isFinite(v) && Math.abs(v)<100000);
}
// Work from the pointer-down matrix. Screen zoom and the head pose have
// already been removed from both points, so edits stay local to the layer.
export function transformArtwork(art,action,start,point){
  const [l,t,r,b]=art.bounds,cx=(l+r)/2,cy=(t+b)/2;
  const original=new DOMMatrix(art.mount);
  let next;
  if(action==='move'){
    next=new DOMMatrix().translate(point.x-start.x,point.y-start.y).multiply(original);
  }else if(action==='rotate' || action==='scale'){
    const center=new DOMPoint(cx,cy).matrixTransform(original);
    const x=start.x-center.x,y=start.y-center.y,u=point.x-center.x,v=point.y-center.y;
    const delta=new DOMMatrix().translate(center.x,center.y);
    if(action==='rotate')delta.rotateSelf((Math.atan2(v,u)-Math.atan2(y,x))*180/Math.PI);
    else delta.scaleSelf(Math.max(.02,Math.hypot(u,v)/Math.max(.01,Math.hypot(x,y))));
    next=delta.translate(-center.x,-center.y).multiply(original);
  }else{
    const inverse=original.inverse(),from=start.matrixTransform(inverse),to=point.matrixTransform(inverse);
    const horizontal=action.startsWith('width'),reverse=action.endsWith('-left') || action.endsWith('-top');
    const anchorX=horizontal?(reverse?r:l):cx,anchorY=horizontal?cy:(reverse?b:t);
    const scale=Math.max(.02,1+(reverse?-1:1)*(horizontal?(to.x-from.x)/(r-l):(to.y-from.y)/(b-t)));
    next=original.translate(anchorX,anchorY).scale(horizontal?scale:1,horizontal?1:scale).translate(-anchorX,-anchorY);
  }
  const values=[next.a,next.b,next.c,next.d,next.e,next.f];
  return validMount(values) && Math.hypot(next.a,next.b)*(r-l)>=.01 && Math.hypot(next.c,next.d)*(b-t)>=.01?values:null;
}
// Metadata only. The artwork itself stays in the existing media slots.
function setInfo(item){
  if(typeof item.setId!=='string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(item.setId))return {};
  const setName=typeof item.setName==='string'?item.setName.trim().slice(0,60):'';
  if(!setName)return {};
  const {setId,setIndex}=item;
  return {setId,setName,...(Number.isInteger(setIndex) && setIndex>=0 && setIndex<16?{setIndex}:{})};
}
export function artworkLayers(shelf){
  const item=shelf?.items[shelf.selected];
  if(!item)return [];
  if(!item.setId || !shelf.layered)return [item];
  return shelf.items.filter(x=>x.setId===item.setId);
}
export function readArtwork(value){
  const result={};
  for(const key of Object.keys(artworkTypes)){
    const shelf=value?.[key];if(!shelf)continue;
    if(!Array.isArray(shelf.items))throw Error('作品中的自制素材目录无效');
    const items=shelf.items.map(item=>{
      if(!validBounds(item?.bounds) || !validMount(item.mount))throw Error('作品中有无法读取的自制贴图');
      return {name:String(item.name || '自制贴图').slice(0,80),png:readArtImage(item.png),bounds:item.bounds,mount:item.mount,...setInfo(item)};
    });
    const selected=Number.isInteger(shelf.selected) && items[shelf.selected]?shelf.selected:null;
    const layered=items[selected]?.setId && shelf.layered===true && ['fronthair','earhair','back1','back2','tuft'].includes(key);
    result[key]={items,selected,...(layered?{layered:true}:{})};
  }
  return result;
}
export function readGarmentArt(meta){
  if(!meta || !clothingTypes.includes(meta.group) || !['original','01','02'].includes(meta.body) || !validBounds(meta.bounds) || !validMount(meta.mount))throw Error('作品中的自制衣服信息无效');
  return {name:String(meta.name || '自制衣物').slice(0,80),group:meta.group,body:meta.body,bounds:meta.bounds,mount:meta.mount,...setInfo(meta)};
}
const catalogCache=new WeakMap();
export function uploadedGarments(state){
  const edits=state?.edits;
  if(!edits)return [];
  if(catalogCache.has(edits))return catalogCache.get(edits);
  const byId=new Map();
  for(const [key,edit] of Object.entries(edits)){
    if(!edit.garmentArt)continue;
    const instanceId=key.split(':')[0],id=instanceId.split('-copy-')[0];
    if(byId.has(id) && instanceId!==id)continue;
    const meta=edit.garmentArt,[l,t,r,b]=meta.bounds;
    const part={key:'whole',name:meta.name,color:'#ffffff',bounds:meta.bounds,rings:[[[l,t],[r,t],[r,b],[l,b]]],bends:[0,0,0,0]};
    byId.set(id,{id,instanceId,name:meta.name,png:edit.texture,slot:meta.group==='outer'?'coat':meta.group,shelf:meta.group==='sleeve'?'coat':meta.group,art:meta,parts:[part]});
  }
  const list=[...byId.values()];catalogCache.set(edits,list);return list;
}
// Preserve placement on the template, trimming transparent margins.
export async function readCanvasArt(file){
  const vector=isSvgFile(file);
  if(!vector && !['image/png','image/webp','image/jpeg'].includes(file.type))throw Error('请选择 SVG、PNG、WebP 或 JPG 图片');
  const url=vector?await vectorFile(file):URL.createObjectURL(file);
  try{
    const image=new Image();image.src=url;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=canvas.height=472;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const scale=472/Math.max(image.width,image.height),w=image.width*scale,h=image.height*scale;
    ctx.drawImage(image,(472-w)/2,(472-h)/2,w,h);
    const pixels=ctx.getImageData(0,0,472,472).data;
    let l=472,t=472,r=0,b=0;
    for(let y=0;y<472;y++)for(let x=0;x<472;x++)if(pixels[(y*472+x)*4+3]){
      l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+1);b=Math.max(b,y+1);
    }
    if(r<=l)throw Error('图片完全透明，请选择画有内容的图层');
    // Alpha sampling only measures the mounting rectangle. Preserve the paths
    // and crop with a viewBox, never with the pixels from the measurement.
    const name=file.name.replace(/\.[^.]+$/,'').slice(0,80) || '自制贴图',bounds=[l,t,r,b];
    if(vector)return {name,bounds,png:cropVector(url,bounds)};
    const cropped=document.createElement('canvas');cropped.width=r-l;cropped.height=b-t;
    cropped.getContext('2d').drawImage(canvas,l,t,r-l,b-t,0,0,r-l,b-t);
    return {name,bounds,png:cropped.toDataURL('image/png')};
  }finally{if(!vector)URL.revokeObjectURL(url);}
}
