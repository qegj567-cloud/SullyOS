import React,{useEffect,useRef,useState} from 'react';
import type {HairSettings,Parts} from '../../apps/room3d/chibi/types';
import {wardrobePacks} from '../../apps/room3d/chibi/approvedWardrobe';
import {outfitClothes} from '../../apps/room3d/chibi/outfitLibrary';
import {PackImage,useResourcePackInstalled} from '../../apps/room3d/ResourcePackPanel';

/** Only visible outfits enter the single-renderer queue, including imported outfits. */
export function OutfitPreview({hair,parts,name}:{hair:HairSettings;parts?:Parts;name:string}) {
 const halloweenInstalled=useResourcePackInstalled('halloween-wardrobe'),christmasInstalled=useResourcePackInstalled('christmas');
 const wardrobe=hair.wardrobe??{},packs=wardrobePacks(wardrobe);
 const locked=(packs.includes('halloween-wardrobe')&&!halloweenInstalled)||(packs.includes('christmas')&&!christmasInstalled);
 const previewItem=wardrobe.onepiece??wardrobe.outer??wardrobe.top??wardrobe.bottom??Object.values(wardrobe)[0];
 const host=useRef<HTMLSpanElement>(null);
 const [visible,setVisible]=useState(false),[image,setImage]=useState(''),[error,setError]=useState(false);
 const key=JSON.stringify([outfitClothes(hair),hair.headSize,hair.bodyHeight,hair.skinColor]);
 useEffect(()=>{
  if(typeof IntersectionObserver==='undefined')return;
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'80px'});
  observer.observe(host.current!);return()=>observer.disconnect();
 },[]);
 useEffect(()=>{
  if(!visible||!parts||locked)return;
  const controller=new AbortController();setImage('');setError(false);
  import('./outfitThumbnail').then(({renderOutfitThumbnail})=>renderOutfitThumbnail(hair,parts,controller.signal)).then(src=>{if(!controller.signal.aborted)setImage(src);}).catch(()=>{if(!controller.signal.aborted)setError(true);});
  return()=>controller.abort();
 },[key,parts,visible,locked]);
 return <span ref={host} className="outfit-preview outfit-worn-preview" data-pack-locked={locked} aria-label={`${name}整套穿着预览`}>
  {locked?<PackImage className="outfit-pack-preview" src={`${import.meta.env.BASE_URL}room3d/wardrobe/thumbnails/${previewItem}.png`} alt={name}/>:image?<img src={image} alt={`${name} · 实际配色与版型`}/>:<span role="status">{error?'预览暂不可用':'准备试衣预览…'}</span>}
 </span>;
}
