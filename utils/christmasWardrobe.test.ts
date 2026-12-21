import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {approvedGarments,approvedPresets,wardrobePacks} from '../apps/room3d/chibi/approvedWardrobe';
import {applyOutfit,makeOutfit,exportOutfit,importOutfit} from '../apps/room3d/chibi/outfitLibrary';
import {adjustWardrobeFits,fitForGarment} from '../apps/room3d/chibi/garmentFit';
import {bodyHeightY,crownOffset} from '../apps/room3d/chibi/bodyHeight';
import {BLANK_SCALE} from '../apps/room3d/chibi/blankBody';
import packs from '../apps/room3d/resourcePacks.generated.json';

const garments=approvedGarments.filter(g=>g.collection==='christmas');
const outfits=Object.entries(approvedPresets).filter(([,p])=>p.collection==='christmas');
it('ships six complete looks using all 33 Christmas items from a single optional pack',()=>{
 expect(garments).toHaveLength(33);
 expect(outfits).toHaveLength(6);
 const worn=new Set(outfits.flatMap(([,p])=>Object.values(p.items)));
 const files=packs.find(p=>p.id==='christmas')!.files;
 for(const garment of garments){
  expect(worn.has(garment.id),garment.id).toBe(true);
  for(const path of ['room3d/wardrobe/'+garment.asset,'room3d/wardrobe/thumbnails/'+garment.id+'.png']){
   const bytes=readFileSync('public/'+path);
   const hash=createHash('sha256').update(bytes).digest('hex');
   expect(files.find(f=>f.path===path),path).toMatchObject({sha256:hash,bytes:bytes.length});
   if(path.endsWith('.glb'))expect(garment.revision).toBe(hash.slice(0,12));
  }
 }
 expect(wardrobePacks(approvedPresets.original.items)).toEqual([]);
});
it('round-trips all seasonal looks, their colors and masks without changing the avatar',()=>{
 for(const [id,p] of outfits){
  expect(wardrobePacks(p.items)).toEqual(['christmas']);
  const original=applyOutfit({layers:{},extras:[],headSize:1.2,bodyHeight:.9},{id,name:p.label,clothes:p.clothes!});
  expect(original).toMatchObject({headSize:1.2,bodyHeight:.9,wardrobe:p.items,wardrobeLayering:false});
  const saved=makeOutfit(p.label,original);
  expect(importOutfit(exportOutfit(saved)).clothes).toEqual(saved.clothes);
  for(const item of Object.values(p.items))if(garments.some(g=>g.id===item)){
   expect(fitForGarment(item)).toEqual(original.wardrobeFits![item]);
  }
 }
 expect(fitForGarment('school-loafers').scale).toBe(100);
});
it('keeps the bridal train at the high waist and leaves unrelated garments alone',()=>{
 const items=approvedPresets['noel-bridal'].items;
 const skirt=items.bottom!,train=items.outer!;
 const fits=adjustWardrobeFits(items,{[train]:{autoHide:false,offsetX:3}},skirt,{length:90,width:110,depth:97});
 expect(fits[train]).toMatchObject({length:90,width:110,depth:97,offsetY:-6,offsetX:3,autoHide:false});
 expect(fits[skirt]).toMatchObject({length:90,width:110,depth:97,offsetY:0,autoHide:false,hide:['hips']});
 expect(adjustWardrobeFits(items,fits,train,{length:100})[skirt].length).toBe(100);
 expect(adjustWardrobeFits({bottom:skirt},fits,skirt,{length:100})[train]).toEqual(fits[train]);
 const saved=makeOutfit('花嫁',{layers:{},extras:[],wardrobe:items,wardrobeFits:fits,wardrobeColors:{[train]:{fabric:'#884422'}}});
 expect(importOutfit(exportOutfit(saved)).clothes).toEqual(saved.clothes);
});
it('restores the calf mask when full-length trousers are restored',()=>{
 for(const id of ['noel-mocha','christmas-deer']){
  const fits=adjustWardrobeFits({}, {},id,{length:90});
  expect(fits[id].hide).not.toContain('calves');
  expect(adjustWardrobeFits({},fits,id,{length:100})[id].hide).toContain('calves');
 }
});
it('holds headwear at a fixed distance from the head pivot at both height limits',()=>{
 const pivot=.65*BLANK_SCALE,crown=4.91;
 for(const height of [.8,1,1.25]){
  const distance=bodyHeightY(crown+crownOffset(height)/100,height)-bodyHeightY(pivot,height);
  expect(Math.abs(distance-(crown-pivot))).toBeLessThan(.006);
 }
});
