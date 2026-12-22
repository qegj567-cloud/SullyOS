import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {Box3,Mesh,Vector3} from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {applyPetMotion} from '../apps/room3d/petMotion';
import catalog from '../public/room3d/catalog.json';
import {applyFurnitureColorPreset,setFurniturePrimaryColor,resetFurnitureColors,furniturePartColor} from '../apps/room3d/furniturePaint.js';
import {createHome,validateHome,type HomeAsset} from '../apps/room3d/model.js';
import {paintPanel} from '../apps/room3d/paintPanel.js';
const pets=catalog.filter(a=>'petSpecies' in a);
const read=(a:any)=>{const b=fs.readFileSync('public/room3d/'+a.url);return JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString());};
describe('solid-color pet assets',()=>{
 it.each(['rabbit','mouse','fawn','dino','goldfish','star_slime'])('matches the %s model to its floor footprint, face and palette',async species=>{
  const a=pets.find(p=>p.id==='pet_'+species)!;
  expect(a.petSpecies).toBe(species);
  const bytes=fs.readFileSync('public/room3d/'+a.url);
  expect(createHash('sha256').update(bytes).digest('hex').slice(0,12)).toBe(a.revision);
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
  const bounds=new Box3().setFromObject(scene),size=bounds.getSize(new Vector3());
  expect(size.toArray().map(v=>Number(v.toFixed(6)))).toEqual(a.size);
  expect(bounds.min.y).toBeCloseTo(0,5);
  const eyes=new Box3(),body=new Box3(),mouth=new Box3(),colors:Record<string,string>={};
  scene.traverse(node=>{
   if(!(node instanceof Mesh))return;
   const material=node.material;
   if(material.name==='pet-eyes')eyes.union(new Box3().setFromObject(node));
   if(material.name==='pet-body')body.union(new Box3().setFromObject(node));
   if(material.name==='pet-mouth')mouth.union(new Box3().setFromObject(node));
   colors[material.name]='#'+material.color.getHexString();
  });
  expect(eyes.isEmpty()).toBe(false);
  expect(body.isEmpty()||mouth.isEmpty()).toBe(false);
  const eyeCenter=eyes.getCenter(new Vector3());
  // A curved tail shifts the bounds of the entire model, but not the face.
  expect(Math.abs(eyeCenter.x-body.getCenter(new Vector3()).x)).toBeLessThan(body.getSize(new Vector3()).x*.025);
  expect(eyeCenter.x).toBeCloseTo(mouth.getCenter(new Vector3()).x,3);
  expect(eyeCenter.y).toBeGreaterThan(mouth.max.y);
  expect(eyes.min.z).toBeGreaterThan(0);
  expect(colors).toEqual(a.colorPresets![0].colors);
  if(species==='mouse')expect(colors).toHaveProperty('pet-tail');
  if(species==='rabbit')expect(new Box3().setFromObject(scene.getObjectByName('pet-ears')!).min.y).toBeGreaterThan(eyes.max.y);
  if(species==='fawn')expect(Object.keys(colors)).toEqual(expect.arrayContaining(['pet-antlers','pet-spots','pet-hooves']));
  if(species==='dino')expect(colors).toHaveProperty('pet-spines');
  if(species==='goldfish'){
   const tail=scene.getObjectByName('pet-tail') as Mesh;
   expect(tail).toBeDefined();
   const joint=tail.position.clone(),tip=new Vector3(),vertices=tail.geometry.getAttribute('position');
   expect(body.containsPoint(joint)).toBe(true);
   for(let i=0;i<vertices.count;i++)if(vertices.getZ(i)<tip.z)tip.fromBufferAttribute(vertices,i);
   const turns=[1/6,.5].map(phase=>{
    applyPetMotion(scene,tail,a.id,{kind:'wander',phase,path:[[1,1]]},true);
    expect(tail.position.equals(joint)).toBe(true);
    return scene.worldToLocal(tail.localToWorld(tip.clone())).x;
   });
   expect(Math.abs(turns[0]-turns[1])).toBeGreaterThan(.15);
   applyPetMotion(scene,tail,a.id,undefined,false);
   expect(tail.rotation.y).toBeCloseTo(0);
  }
  if(species==='star_slime'){
   expect(colors).toHaveProperty('pet-cheeks');
   expect(size.z).toBeLessThan(size.x*.65);
  }
  const thumb=fs.readFileSync('public/room3d/thumbnails/'+a.id+'.png');
  expect([thumb.readUInt32BE(16),thumb.readUInt32BE(20)]).toEqual([128,100]);
  expect(thumb[25]).toBe(6);
 });
 it('ships a compact round hamster and a jellyfish without a mouth material',()=>{
  const hamster=pets.find(p=>p.id==='pet_hamster')!,jelly=pets.find(p=>p.id==='pet_jellyfish')!;
  expect(hamster.size[2]/hamster.size[0]).toBeLessThan(1);expect(hamster.size[1]/hamster.size[0]).toBeGreaterThan(.8);
  expect(read(jelly).materials.some((m:any)=>m.name==='pet-mouth')).toBe(false);expect(jelly.colorParts!.some(p=>p.material==='pet-mouth')).toBe(false);
 });
 it('ships each entire pet below 4000 triangles without images, UVs or vertex colors',()=>{
  expect(pets).toHaveLength(15);
  for(const a of pets){
   const g=read(a),primitives=g.meshes.flatMap((m:any)=>m.primitives);
   expect(primitives.reduce((sum:number,p:any)=>sum+g.accessors[p.indices].count/3,0),a.id).toBeLessThan(4000);
   expect(g.images||[]).toHaveLength(0);expect(g.textures||[]).toHaveLength(0);
   for(const p of primitives){expect(Object.keys(p.attributes).sort()).toEqual(['NORMAL','POSITION']);expect(g.accessors[p.indices].count%3).toBe(0);}
   const materials=g.materials.map((m:any)=>m.name);
   for(const p of a.colorParts!)expect(materials,a.id).toContain(p.material);
   expect(a.colorPresets).toHaveLength(8);
   for(const preset of a.colorPresets!){expect(Object.keys(preset.colors).sort()).toEqual(a.colorParts!.map(p=>p.material).sort());expect(Object.values(preset.colors).every(c=>/^#[0-9a-f]{6}$/i.test(c))).toBe(true);}
  }
 });
 it('authors exactly two named eyes on the repaired turtle',()=>{
  const g=read(pets.find(p=>p.id==='pet_turtle'));
  expect(g.nodes.filter((n:any)=>/^Eye /.test(n.name)).map((n:any)=>n.name).sort()).toEqual(['Eye left','Eye right']);
 });
 it('preserves per-instance colors through save/import and keeps cloned palettes independent',()=>{
  const assets=catalog as HomeAsset[],home=createHome(assets),room=home.rooms[0];
  const a=pets.find(p=>p.id==='pet_cat')!,preset=a.colorPresets![1];
  const item={id:'pet-instance',assetId:a.id,x:0,y:.15,z:0,rotation:0,color:null,stored:false};
  room.items=[item];expect(applyFurnitureColorPreset(item,a,preset.id)).toBe(true);
  const loaded=validateHome(JSON.parse(JSON.stringify(home)),assets).rooms[0].items[0];expect(loaded).toEqual(item);
  const other=structuredClone(loaded);setFurniturePrimaryColor(other,a,'#123456');
  if(!loaded.materialColors||!other.materialColors)throw Error('Missing pet palette');
  expect(loaded.materialColors['pet-body']).toBe('#383b40');expect(other.materialColors['pet-body']).toBeUndefined();
  expect(other.materialColors['pet-eyes']).toBe(loaded.materialColors['pet-eyes']);
  expect(furniturePartColor(other,a,a.colorParts![0])).toBe('#123456');
  expect(preset.colors).toHaveProperty('pet-body','#383b40');
  resetFurnitureColors(other);expect(other.color).toBeNull();expect(other.materialColors).toBeUndefined();
 });
 it('rejects foreign preset colors and exposes accurate controls after a preset',()=>{
  const a=pets[0],item={color:null};
  expect(applyFurnitureColorPreset(item,a,'no-such-preset')).toBe(false);
  const bad={...a,colorPresets:[{id:'bad',colors:{'not-a-material':'#aabbcc'}}]};
  expect(applyFurnitureColorPreset(item,bad,'bad')).toBe(false);expect(item).toEqual({color:null});
  applyFurnitureColorPreset(item,a,a.colorPresets![1].id);
  const html=paintPanel(item,a,'#ffffff');expect(html).toContain('value="#a6a9ad"');expect(html).toContain('全部恢复原色');expect(html).not.toContain('枕头');
 });
});
