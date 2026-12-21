import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {MeshStandardMaterial,ShaderChunk,ShaderLib,Texture} from 'three';
import catalog from '../public/room3d/catalog.json';
import {createHome,moveFurniture,placementError,validateHome} from '../apps/room3d/model.js';
import {addShowroom,applyShowroomStyle} from '../apps/room3d/showrooms.js';
import {createRoomFinishes} from '../apps/room3d/finishMeshes.js';
import {applyChristmasMaterial} from '../apps/room3d/christmasShowroom.js';
import {applyRoomPalette} from '../apps/room3d/roomPalettes.js';
import {roomSeats,seatTransform} from '../apps/room3d/seating.js';
import {seatEntry} from '../apps/room3d/seatChange.js';
import {doorTarget,findWalkPath,walkingMap} from '../apps/room3d/navigation.js';

describe('Christmas furniture',()=>{
 it('reuses the original diffuse texel for emission before tinting the highlights',()=>{
  expect(ShaderChunk.map_fragment).toMatch(/vec4\s+sampledDiffuseColor\s*=\s*texture2D/);
  for(const id of ['tree','fireplace','window','sofa','bookcase']){
   const material=new MeshStandardMaterial({map:new Texture()});
   applyChristmasMaterial(material,'christmas_'+id);
   const shader={...ShaderLib.standard};
   material.onBeforeCompile(shader as never,undefined as never);
   const source=shader.fragmentShader;
   expect(source).toContain('#include <map_fragment>');
   expect(source.indexOf('totalEmissiveRadiance*=sampledDiffuseColor.rgb')).toBeGreaterThan(source.indexOf('#include <map_fragment>'));
   expect(material.emissiveMap).toBeNull();
   expect(source.includes('totalEmissiveRadiance+=rgb')).toBe(['tree','fireplace','window'].includes(id));
   material.map?.dispose();material.dispose();
  }
 });
 it('batches the two trim colors within each wall segment without bridging the door',()=>{
  const home=createHome(catalog),room=addShowroom(home,'christmas',catalog);
  const finishes=createRoomFinishes(),root=finishes.add(room,home,catalog,'flat');
  const panels=root.children.filter(o=>o.isGroup);
  expect(panels.filter(o=>o.userData.boundaryEdge==='front')).toHaveLength(2);
  for(const panel of panels){
   expect(panel.visible).toBe(['left','back'].includes(panel.userData.boundaryEdge));
   expect(panel.children).toHaveLength(1);
   const beam=panel.children[0];
   expect(beam.material.vertexColors).toBe(true);
   expect(beam.geometry.userData.owned).toBe(true);
   expect(beam.userData.roomId).toBe(room.id);
  }
  root.traverse(o=>o.geometry?.dispose());finishes.dispose();
 });
 it('ships ten paintable models and transparent catalog images within the mobile budget',()=>{
  const assets=catalog.filter(a=>a.id.startsWith('christmas_'));
  expect(assets).toHaveLength(10);
  let total=0;
  for(const asset of assets){
   const bytes=readFileSync('public/room3d/'+asset.url);
   expect(createHash('sha256').update(bytes).digest('hex').slice(0,12)).toBe(asset.revision);
   const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
   const materials=gltf.materials.map(m=>m.name);
   for(const part of asset.colorParts)expect(materials,asset.id).toContain(part.material);
   let triangles=0;
   for(const mesh of gltf.meshes)for(const p of mesh.primitives)triangles+=gltf.accessors[p.indices??p.attributes.POSITION].count/3;
   expect(triangles,asset.id).toBe(asset.triangles);
   expect(triangles,asset.id).toBeLessThanOrEqual(3000);
   const png=readFileSync('public/room3d/thumbnails/'+asset.id+'.png');
   expect([png.readUInt32BE(16),png.readUInt32BE(20),png[25]]).toEqual([128,100,6]);
   expect(png.length,asset.id).toBeLessThan(25*1024);
   total+=bytes.length+png.length;
  }
  expect(total).toBeLessThan(1_100_000);
 });
 it('round-trips the fixed palette, wall mounts, three gift colors and both supported props',()=>{
  const home=createHome(catalog),room=addShowroom(home,'christmas',catalog);
  expect(room.items).toHaveLength(14);
  expect(new Set(room.items.filter(i=>i.assetId==='christmas_gifts').map(i=>i.materialColors.holly)).size).toBe(3);
  for(const i of room.items)expect(placementError(i,room,catalog),i.assetId).toBe('');
  const original=structuredClone(room);
  applyRoomPalette(room,'blush',catalog);applyShowroomStyle(room,'bedroom');
  expect(room).toEqual(original);
  const item=id=>room.items.find(i=>i.assetId===id);
  expect(item('christmas_window').rotation).toBe(0);
  expect(item('christmas_wreath').rotation).toBe(90);
  expect(item('bedroom_table_lamp').supportId).toBe(item('christmas_fireplace').id);
  expect(item('daisy_mug').supportId).toBe(item('christmas_table').id);
  const x=item('daisy_mug').x;
  moveFurniture(room,item('christmas_table').id,{x:item('christmas_table').x+.3},catalog);
  expect(item('daisy_mug').x).toBeCloseTo(x+.3);
  expect(validateHome(JSON.parse(JSON.stringify(home)),catalog)).toEqual(home);
 });
 it('connects every seat to the front door for the large body',()=>{
  const home=createHome(catalog),room=addShowroom(home,'christmas',catalog);
  const map=walkingMap(home,room.level,catalog,{headWidth:1.8,walkClearance:true});
  const dx=room.x*9.3,dz=room.z*7.95,seats=roomSeats(room,catalog);
  expect(seats).toHaveLength(3);
  for(const seat of seats){
   const entry=seatEntry(seatTransform(room,catalog,seat,true),map,[dx,dz]);
   expect(entry,seat.label).toBeTruthy();
   expect(findWalkPath(map,[dx+entry[0],dz+entry[2]],doorTarget(home,room,'front')),seat.label).toBeTruthy();
  }
 });
});
