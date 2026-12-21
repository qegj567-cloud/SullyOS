import {describe,it,expect} from 'vitest';
import * as T from 'three';
import fs from 'node:fs';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import catalog from '../public/room3d/catalog.json';
import {createHome,validateHome,type HomeAsset} from '../apps/room3d/model.js';
import type {HomePet} from '../apps/room3d/types';
import {createPetLife,normalizePetLife} from '../apps/room3d/petLife.js';
import {attachPetHat,createPetHat} from '../apps/room3d/petHatModel.js';
const assets=catalog as HomeAsset[];
describe('pet wardrobe',()=>{
 it('keeps hats independent, persists through restore/undo, and rejects unknown imported hats',()=>{
  const home=createHome(assets),life=createPetLife({home:()=>home,catalog}),a=life.adopt('pet_hamster','圆圆'),b=life.adopt('pet_jellyfish','啵啵');
  a.hat='witch';b.hat='pumpkin';life.save();const saved=JSON.parse(JSON.stringify(home.petLife));life.restore(saved);expect(life.data.pets.map((p:HomePet)=>p.hat)).toEqual(['witch','pumpkin']);
  life.remove(a.id);expect(life.undoRemove().hat).toBe('witch');saved.pets[0].hat='remote-url';expect(normalizePetLife(saved,home,catalog).pets[0].hat).toBeNull();delete saved.pets[1].hat;expect(normalizePetLife(saved,home,catalog).pets[1].hat).toBeNull();
 });
 it('keeps the Santa hat to one untextured draw and fewer than 350 triangles',()=>{
  const hat=createPetHat('santa')!;
  expect(hat.children).toHaveLength(1);
  const mesh=hat.children[0] as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
  expect(mesh.geometry.index!.count/3).toBeLessThan(350);
  expect(mesh.material.map).toBeNull();expect(mesh.material.vertexColors).toBe(true);
  expect(mesh.geometry.attributes.color.count).toBe(mesh.geometry.attributes.position.count);
  const colors=mesh.geometry.getAttribute('color');
  const shades=Array.from({length:colors.count},(_,i)=>new T.Color().fromBufferAttribute(colors,i).getHexString());
  expect(new Set(shades)).toEqual(new Set(['cb203c','fff9e9']));
  expect(Array.from(mesh.geometry.attributes.normal.array).every(Number.isFinite)).toBe(true);
 });
 it('restores Santa hats and recolors on the new species without duplicating a converted ornament',()=>{
  const home=createHome(assets),room=home.rooms[0];
  room.items=[{id:'rabbit',assetId:'pet_rabbit',x:0,y:.15,z:0,rotation:0,color:'#ab9271',stored:false}];
  const life=createPetLife({home:()=>home,catalog});
  const rabbit=life.adopt('pet_rabbit','团子',[],'rabbit'),mouse=life.adopt('pet_mouse','吱吱');
  rabbit.hat='santa';mouse.hat='santa';life.save();
  const restored=validateHome(JSON.parse(JSON.stringify(home)),assets);
  expect(restored.rooms[0].items).toHaveLength(0);
  expect(restored.petLife?.pets).toMatchObject([{assetId:'pet_rabbit',hat:'santa',color:'#ab9271'},{assetId:'pet_mouse',hat:'santa'}]);
  life.restore(restored.petLife);life.remove(mouse.id);expect(life.undoRemove().hat).toBe('santa');
 });
 it('preserves individual palettes and hats alongside both slime varieties on restore',()=>{
  const home=createHome(assets);home.rooms[0].items=[];
  const life=createPetLife({home:()=>home,catalog});
  const expected=['pet_fawn','pet_dino','pet_goldfish','pet_star_slime','pet_slime'].map((assetId,i)=>{
   const a=catalog.find(a=>a.id===assetId)!;
   const p=life.adopt(assetId,a.name);
   p.hat=i===4?'witch':'santa';
   p.materialColors={...a.colorPresets![i+1].colors};
   return {assetId,hat:p.hat,materialColors:{...p.materialColors}};
  });
  life.save();
  const restored=validateHome(JSON.parse(JSON.stringify(home)),assets);
  expect(restored.petLife?.pets).toMatchObject(expected);
 });
 it('fits all hats above every real pet face and follows parent motion without altering source geometry',async()=>{
  for(const a of catalog.filter(a=>'petSpecies' in a))for(const id of ['witch','pumpkin','santa']){
   const bytes=fs.readFileSync('public/room3d/'+a.url),{scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
   scene.scale.setScalar(.75);const hat=attachPetHat(scene,id,a)!;expect(scene.scale.x).toBe(.75);expect(hat.parent).toBe(scene);
   const bounds=new T.Box3().setFromObject(hat),eyes=new T.Box3();scene.traverse((o:any)=>{if(o.isMesh&&o.material.name==='pet-eyes')eyes.union(new T.Box3().setFromObject(o));});
   expect(bounds.min.y,a.id+' '+id).toBeGreaterThan(eyes.max.y-.04);
   const before=hat.getWorldPosition(new T.Vector3());scene.position.set(2,3,4);scene.updateMatrixWorld(true);expect(hat.getWorldPosition(new T.Vector3()).sub(before).distanceTo(new T.Vector3(2,3,4))).toBeLessThan(1e-6);
   hat.traverse((o:any)=>{if(o.isMesh){expect(o.userData.petHat).toBe(true);expect(o.geometry.attributes.uv).toBeUndefined();}});
  }
 });
});
