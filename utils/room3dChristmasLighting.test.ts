import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {createChristmasLighting} from '../apps/room3d/christmasLighting.js';
import {applyChristmasMaterial} from '../apps/room3d/christmasShowroom.js';
import {createRoomLightUniforms,updateRoomLightUniforms,ROOM_LIGHT_PHASES} from '../apps/room3d/roomLighting.js';
import {setCharacterIllustration,setCharacterRoomLighting} from '../apps/room3d/chibi/illustration';
import {addChristmasWindowSky} from '../apps/room3d/finishMeshes.js';

function compile(material:T.Material){
 const shader={...(material instanceof T.MeshBasicMaterial?T.ShaderLib.basic:T.ShaderLib.standard),uniforms:{} as Record<string,T.IUniform>};
 material.onBeforeCompile(shader as never,undefined as never);
 return shader;
}

describe('Christmas room lighting',()=>{
 it('shares the day cycle across the window, furniture and residents, then restores ordinary character shading',()=>{
  const lights=createRoomLightUniforms(),room=createChristmasLighting(new T.Scene(),lights);
  const window=new T.Group(),tree=new T.MeshStandardMaterial({map:new T.Texture()});
  addChristmasWindowSky(window,lights.skyNight);
  applyChristmasMaterial(tree,'christmas_tree');
  room.decorate(tree,'christmas_tree');
  const mesh=new T.Mesh(new T.PlaneGeometry(),new T.MeshStandardMaterial());
  setCharacterIllustration(mesh);
  setCharacterRoomLighting(mesh,lights);
  const base=compile(mesh.material),baseKey=mesh.material.customProgramCacheKey();
  setCharacterRoomLighting(mesh,lights,room.character);
  expect(mesh.material.customProgramCacheKey()).not.toBe(baseKey);
  const version=mesh.material.version;
  const surface=compile(tree),actor=compile(mesh.material),sky=compile((window.children[0] as T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>).material);
  expect(surface.fragmentShader).toContain('totalEmissiveRadiance+=rgb');
  expect(surface.uniforms.winterFire).toBe(actor.uniforms.winterFire);
  for(const phase of [ROOM_LIGHT_PHASES.night,ROOM_LIGHT_PHASES.day]){
   updateRoomLightUniforms(lights,phase);
   for(const shader of [surface,sky,actor])expect(shader.uniforms.winterNight.value).toBe(phase.night);
   setCharacterRoomLighting(mesh,lights,room.character);
   expect(mesh.material.version).toBe(version);
  }
  setCharacterRoomLighting(mesh,lights);
  expect(mesh.material.customProgramCacheKey()).toBe(baseKey);
  expect(compile(mesh.material).fragmentShader).toBe(base.fragmentShader);
  room.dispose();
 });
 it('moves and removes local lights with furniture, and skips both batches when effects are disabled',()=>{
  const scene=new T.Scene(),room=createChristmasLighting(scene,createRoomLightUniforms());
  const fire=new T.Group(),resident=new T.Group(),floor=new T.MeshStandardMaterial();
  room.decorate(floor);
  const source=compile(floor).uniforms.winterFire.value as T.Vector3;
  room.begin();
  room.track(fire,'christmas_fireplace');
  room.update(resident,false);
  expect(scene.children).toHaveLength(0);
  const local=source.clone();
  fire.position.set(-3.96,.15,-.094);
  fire.rotation.y=Math.PI/2;
  room.invalidate();
  room.update(resident,true);
  expect(source.distanceTo(fire.localToWorld(local))).toBeLessThan(1e-6);
  expect(scene.children).toHaveLength(2);
  room.update(resident,false);
  expect(scene.children.every(o=>!o.visible)).toBe(true);
  room.begin();
  resident.visible=false;
  room.update(resident,true);
  expect(source.distanceTo(fire.position)).toBeGreaterThan(10);
  expect(scene.children.every(o=>(o as T.InstancedMesh).count===0)).toBe(true);
  room.dispose();
  expect(scene.children).toHaveLength(0);
 });
});
