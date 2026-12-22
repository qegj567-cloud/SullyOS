import {FigureSlider as FitSlider} from './FigureSlider';
import {OutfitPreview} from './OutfitPreview';
import React,{useEffect,useRef,useState} from 'react';
import {MyWardrobe} from './MyWardrobe';
import {HalloweenWardrobe} from './HalloweenWardrobe';
import {PackImage,confirmResourcePack,useResourcePackInstalled} from '../../apps/room3d/ResourcePackPanel';
import {applyOutfit,outfitClothes} from '../../apps/room3d/chibi/outfitLibrary';
import {approvedGarments,approvedPresets,wardrobePacks,wardrobeSlots,cleanApprovedWardrobe,type WardrobeSlot} from '../../apps/room3d/chibi/approvedWardrobe';
import type {HairSettings} from '../../apps/room3d/chibi/types';
import {GarmentColors} from './GarmentColors';
import type {LayeringReport} from '../../apps/room3d/chibi/garmentLayering';
import './garment-layering.css';
import {fitForGarment,scopeLegacyHemFits,adjustWardrobeFits,isBridalPair,fitLimits,maskRegions,type FitKey,type GarmentFit,type MaskRegion} from '../../apps/room3d/chibi/garmentFit';
const fitLabels:Record<FitKey,string>={scale:'整体大小',width:'横向宽度',depth:'前后宽松',length:'衣物长度',hemOpening:'下摆张开',neckline:'圆领 → V领',sleeveLength:'袖子长度',sleeveWidth:'袖筒宽松',sleeveUpperWidth:'袖子上段宽松',sleeveLowerWidth:'袖子下段宽松',sleeveOpening:'袖口张开',clearance:'离身间距',sleeveClearance:'袖子离身',offsetX:'左右位置',offsetY:'上下位置',offsetZ:'前后位置',rotateX:'前后倾斜',rotateY:'左右转向',rotateZ:'左右倾斜'};
export function WardrobePicker({parts,hair,onChange,onBegin,onEnd,layeringReport,previewBare=false}:{parts?:import('../../apps/room3d/chibi/types').Parts;hair:HairSettings;onChange:(v:HairSettings)=>void;onBegin?:()=>void;onEnd?:()=>void;layeringReport?:LayeringReport;previewBare?:boolean}){
 const packDialogLifetime=useRef<AbortController>();
 useEffect(()=>{const controller=new AbortController();packDialogLifetime.current=controller;return()=>controller.abort();},[]);
 const halloweenInstalled=useResourcePackInstalled('halloween-wardrobe');
 const christmasInstalled=useResourcePackInstalled('christmas');
 const [packError,setPackError]=useState('');
 const withPack=async(wardrobe:typeof hair.wardrobe,apply:()=>void)=>{
  const signal=packDialogLifetime.current?.signal;
  setPackError('');
  try{
   for(const pack of wardrobePacks(wardrobe)){
    if(!await confirmResourcePack(pack,signal)||signal?.aborted)return false;
   }
  }catch(error){if(!signal?.aborted){console.warn('[衣橱] 资源包打开失败',error);setPackError('资源包暂时无法打开，请再点一次重试。');}return false;}
  apply();return true;
 };
 const [slot,setSlot]=useState<WardrobeSlot | 'sets' | 'mine' | 'halloween' | 'christmas'>('sets'),items=cleanApprovedWardrobe(hair.wardrobe??approvedPresets.original.items);
 const accessorySlot=['headwear','accessory','ears','tail'].includes(slot),positionSlot=['headwear','ears','tail'].includes(slot);
 const scopedFits=scopeLegacyHemFits(hair.wardrobeFits,items),partner=items.bottom??items.onepiece;
 const selected=approvedGarments.find(g=>g.id===items[slot as WardrobeSlot]),fit=fitForGarment(selected?.id??'',selected?scopedFits[selected.id]:undefined,partner);
 const canLayer=hair.wardrobe!==undefined&&((!!items.outer&&!!(items.top||items.onepiece||items.bottom))||(!!items.top&&!!items.bottom)),layering=hair.wardrobeLayering!==false;
 const adjust=(patch:Partial<GarmentFit>)=>{if(selected)onChange({...hair,wardrobeFits:adjustWardrobeFits(items,scopedFits,selected.id,patch)});};
 const changeWardrobe=(wardrobe:typeof hair.wardrobe)=>withPack(wardrobe,()=>onChange({...hair,bodyShape:'blank',wardrobe,wardrobeFits:scopedFits}));
 const choose=(id?:string)=>{const next={...items};if(id){next[slot as WardrobeSlot]=id;if(slot==='onepiece'){delete next.top;delete next.bottom;}else if(slot==='top'||slot==='bottom')delete next.onepiece;}else delete next[slot as WardrobeSlot];changeWardrobe(next);};
 return <>
 {packError&&<p role="alert">{packError}</p>}
 <nav className="garment-slots" aria-label="服装分类"><button aria-pressed={slot==='mine'} onClick={()=>setSlot('mine')}>我的衣柜</button><button aria-pressed={slot==='sets'} onClick={()=>setSlot('sets')}>套装</button><button aria-pressed={slot==='christmas'} onClick={()=>setSlot('christmas')}>圣诞节专属衣柜</button><button aria-pressed={slot==='halloween'} onClick={()=>setSlot('halloween')}>万圣节专属衣柜</button>{Object.entries(wardrobeSlots).map(([id,label])=><button key={id} aria-pressed={slot===id} onClick={()=>setSlot(id as WardrobeSlot)}>{label}{items[id as WardrobeSlot]?' ·':''}</button>)}</nav>
 {slot==='mine'&&<MyWardrobe parts={parts} hair={hair} onChange={next=>withPack(next.wardrobe,()=>onChange(next))}/>}
 {slot==='halloween'&&<HalloweenWardrobe parts={parts} hair={hair} installed={halloweenInstalled} onSelect={next=>withPack(next.wardrobe,()=>onChange(next))}/>}
 {(slot==='sets'||slot==='christmas')&&<div className="wardrobe-items garment-grid outfit-grid" aria-label={slot==='christmas'?'圣诞节套装款式':'套装款式'}>{Object.entries(approvedPresets).filter(([,p])=>slot==='christmas'?p.collection==='christmas':!p.collection).map(([id,p])=>{
 const active=Object.entries(p.items).every(([key,value])=>items[key as WardrobeSlot]===value)&&Object.keys(items).length===Object.keys(p.items).length&&(!p.clothes||JSON.stringify(outfitClothes(hair))===JSON.stringify(outfitClothes(p.clothes)));
 return <button className="garment-tile" data-pack-locked={p.collection==='christmas'&&!christmasInstalled} key={id} aria-label={p.label} aria-pressed={active} onClick={()=>withPack(p.items,()=>p.clothes?onChange(applyOutfit(hair,{id,name:p.label,clothes:p.clothes})):onChange({...hair,bodyShape:'blank',wardrobe:{...p.items},wardrobeFits:scopedFits}))}><OutfitPreview name={p.label} parts={parts} hair={p.clothes?applyOutfit(hair,{id,name:p.label,clothes:p.clothes}):{...hair,wardrobe:p.items}}/><small>{p.label}</small>{active&&<b aria-label="已穿">✓</b>}</button>;
 })}</div>}
 {slot!=='sets'&&slot!=='mine'&&slot!=='halloween'&&slot!=='christmas'&&<div className="wardrobe-items garment-grid" aria-label={`${wardrobeSlots[slot as WardrobeSlot]}款式`}><button className="garment-tile garment-none" aria-label={`不穿${wardrobeSlots[slot as WardrobeSlot]}`} aria-pressed={hair.wardrobe!==undefined&&!items[slot as WardrobeSlot]} onClick={()=>choose()}><span aria-hidden="true">∅</span><small>不穿{wardrobeSlots[slot as WardrobeSlot]}</small></button>{approvedGarments.filter(g=>g.slot===slot).map(g=><button className="garment-tile" data-pack-locked={(g.collection==='halloween'&&!halloweenInstalled)||(g.collection==='christmas'&&!christmasInstalled)} key={g.id} aria-label={g.label} aria-pressed={items[slot as WardrobeSlot]===g.id} onClick={()=>choose(g.id)}><PackImage src={`${import.meta.env.BASE_URL}room3d/wardrobe/thumbnails/${g.id}.png?v=${g.revision??'standing-pose-1'}`} alt="" loading="lazy"/><small>{g.label}</small>{items[slot as WardrobeSlot]===g.id&&<b aria-label="已穿">✓</b>}</button>)}</div>}
 {slot!=='mine'&&<details className="garment-layering" aria-label="叠穿辅助整理"><summary>叠穿整理</summary><div><strong>叠穿整理</strong><button disabled={!canLayer||layering} onClick={()=>onChange({...hair,bodyShape:'blank',wardrobeLayering:true})}>{layering?'已开启':'一键整理叠穿'}</button>{layering&&<button onClick={()=>onChange({...hair,wardrobeLayering:false})}>恢复整理前</button>}</div><p role="status">{!canLayer?'搭配外套与内搭，或上衣与下装后可整理。':layering?(previewBare?'已开启，穿回衣服后自动整理。':layeringReport?(layeringReport.affectedGarments?`已整理 ${layeringReport.affectedGarments} 件衣物，换装后自动更新。`:'未找到可整理的重叠区域。'):'正在准备整理结果…'):'收拢外套内的衣料，并为裤腰、裙腰留出下摆空间。'}</p>{layering&&canLayer&&<p>领口、袖口与开襟处保留余量。可随时恢复，结果随搭配保存。{layeringReport?.hemAdjustedGarments?`已为 ${layeringReport.hemAdjustedGarments} 件衣摆自动留量。`:''}{layeringReport?.skippedMaterials?'透明或贴图外套暂不参与遮挡。':''}</p>}</details>}
 {selected&&<details className="creator-refinement"><summary>配色</summary><GarmentColors parts={parts} key={selected.id} id={selected.id} hair={hair} onChange={onChange} onBegin={onBegin} onEnd={onEnd}/></details>}
 {selected&&<details className="garment-adjustment" aria-label="衣服调整"><summary>版型微调</summary><div className="garment-title"><strong>{selected.label} · {accessorySlot?'位置与大小':'版型'}</strong><button onClick={()=>adjust(fitForGarment(selected.id))}>重置版型</button></div>
 {isBridalPair(items,selected.id)&&<p>双层裙摆的长度、宽度和前后宽松同步调整。</p>}
 {(Object.keys(fitLimits) as FitKey[]).filter(key=>{if(key==='sleeveWidth')return false;if(key==='hemOpening')return slot==='top'||slot==='outer';if(key==='scale')return accessorySlot;if(key==='neckline')return selected.morph==='VNeck';if(key.startsWith('sleeve'))return (slot==='top'||slot==='outer'||slot==='onepiece'||selected.sleeveOnly)&&!selected.sleeveless;if(key==='offsetX'||key.startsWith('rotate'))return positionSlot;return !positionSlot||key!=='clearance';}).map(key=>{const limitOffset=!positionSlot&&key.startsWith('offset'),label=key==='clearance'&&(slot==='top'||slot==='outer')?'衣身离身':key==='length'&&positionSlot?'纵向高度':fitLabels[key];return <FitSlider key={`${selected.id}:${key}`} label={label} min={limitOffset?-12:fitLimits[key][0]} max={limitOffset?12:fitLimits[key][1]} value={fit[key]} unit={fitLimits[key][2]===100||key==='neckline'||key==='sleeveOpening'||key==='hemOpening'?'%':key.startsWith('rotate')?'°':''} onBegin={onBegin} onEnd={onEnd} onChange={v=>adjust({[key]:v})}/>;})}
 {(slot==='top'||slot==='outer')&&<p>下摆张开按「{approvedGarments.find(g=>g.id===partner)?.label??'无下装'}」单独记住，0% 保留原样。重置版型会保留其他搭配的下摆值。自动整理只处理实际重叠。</p>}
 {!selected.sleeveless&&(slot==='top'||slot==='outer'||slot==='onepiece'||selected.sleeveOnly)&&<p>袖子上段靠肩，下段靠袖口。袖口张开 0% 保留原样，往右逐渐外张。</p>}
 {(accessorySlot)&&<p>整体大小等比缩放，100% 为原始大小。{selected.sleeveOnly?'左右手袖分别缩放，保持各自位置。':''}</p>}
 {positionSlot?<p>{slot==='tail'?'尾巴跟随腰部':'位置和旋转跟随头部'}；也可以直接输入数值精调。</p>:<><p>离身间距：正值向外放松，负值向内收。衣身与袖子分开调整。</p><details className="skin-mask"><summary>皮肤穿模处理</summary><label><input type="checkbox" checked={fit.autoHide} onChange={e=>adjust({autoHide:e.target.checked})}/>自动隐藏衣服内的皮肤</label><p>仍有穿模时，额外隐藏对应部位。露肤款请留意开口；脱下这件衣服会自动恢复。</p><div>{(Object.keys(maskRegions) as MaskRegion[]).map(key=><label key={key}><input type="checkbox" checked={fit.hide.includes(key)} onChange={e=>adjust({hide:e.target.checked?[...fit.hide,key]:fit.hide.filter(v=>v!==key)})}/>{maskRegions[key]}</label>)}</div></details></>}<p>每件单独记住参数，换回来仍会保留。</p></details>}
</>;
}
