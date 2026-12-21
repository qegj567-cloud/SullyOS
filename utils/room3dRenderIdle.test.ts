import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {createResidentSortBounds,detailedRooms} from '../apps/room3d/roomRendering.js';
import {BoxGeometry,SkinnedMesh,Sphere} from 'three';
import {idleResidentsKeepDrawing} from '../apps/room3d/renderQuality.js';

const editor=readFileSync(new URL('../apps/room3d/editor.js',import.meta.url),'utf8');

describe('room idle drawing',()=>{
 it('lets power-saving and reduced-motion scenes stop drawing while other residents only stand idle',()=>{
  expect(idleResidentsKeepDrawing(true,false,false,false)).toBe(false);
  expect(idleResidentsKeepDrawing(true,false,true,true)).toBe(false);
 });
 it('keeps drawing while a resident still has an unfinished action',()=>{
  expect(idleResidentsKeepDrawing(true,true,false,false)).toBe(true);
  expect(idleResidentsKeepDrawing(true,true,true,true)).toBe(true);
 });
 it('keeps Balanced and Clear breathing whenever another resident is present',()=>{
  for(const busy of [false,true]){
   expect(idleResidentsKeepDrawing(true,busy,true,false)).toBe(true);
   expect(idleResidentsKeepDrawing(false,busy,true,false)).toBe(false);
  }
  expect(idleResidentsKeepDrawing(false,true,false,false)).toBe(false);
 });
 // editor.js 的渲染循环在闭包里，只能按源码形态钉住这两道闸。
 it('routes the frame loop through the quality-aware check',()=>{
  const tick=editor.slice(editor.indexOf('function tick('),editor.indexOf("document.addEventListener('visibilitychange'"));
  expect(tick).not.toContain('hasIdleResidents()');
  expect(tick.match(/idleResidentsLive\(/g)).toHaveLength(2);
 });
 it('releases the WebGL context when the room is disposed',()=>{
  expect(editor).toMatch(/renderer\.dispose\(\);[^;]*renderer\.forceContextLoss\(\);/);
  expect(editor).toContain('function renderScene(){if(destroyed)return;');
 });
 it('reuses sorting bounds for visible residents and preserves culling, picking and photos',()=>{
  const bounds=createResidentSortBounds();
  const create=(culled=false)=>{const mesh=new SkinnedMesh(new BoxGeometry());mesh.frustumCulled=culled;return {rig:{mesh}};};
  const a=create(),b=create(),culled=create(true),posed=create(),exact=posed.rig.mesh.boundingSphere=new Sphere();
  for(const actor of [a,b,culled,posed,a])bounds.prepare(actor);
  expect(a.rig.mesh.boundingSphere).not.toBeNull();
  expect(b.rig.mesh.boundingSphere).toBe(b.rig.mesh.geometry.boundingSphere);
  expect(culled.rig.mesh.boundingSphere).toBeNull();
  bounds.restore();
  expect(posed.rig.mesh.boundingSphere).toBe(exact);
  expect(a.rig.mesh.boundingSphere).toBeNull();
  expect(b.rig.mesh.boundingSphere).toBeNull();
  const render=editor.slice(editor.indexOf('function renderScene('),editor.indexOf('const controls=new OrbitControls'));
  expect(render).toMatch(/try\{\s*if\(!photoSession\)\{[\s\S]*sortBounds.prepare\(visitor\)[\s\S]*homelyForeground\.capture[\s\S]*renderer\.render\(scene,camera\)[\s\S]*finally\{[\s\S]*sortBounds\.restore\(\)/);
  expect(editor).toContain('if(o.isSkinnedMesh)o.computeBoundingSphere()');
 });
 it('loads only visible detailed rooms and still follows occupants beyond the phone budget',()=>{
  const visible=Array.from({length:6},(_,x)=>({id:String(x),x,z:0,level:0,items:[{id:'item'+x}],activityRoom:x===1?'christmas':undefined}));
  const options={active:visible[0],overview:false,phone:true,budget:2,installed:new Set<string>(),location:{x:27.9,z:0,level:0},itemIds:['item4']};
  expect([...detailedRooms(visible,options)]).toEqual(['0','3','4']);
  expect([...detailedRooms(visible,{...options,overview:true})]).toEqual(['0']);
  options.installed.add('christmas');
  expect([...detailedRooms(visible,{...options,overview:true})]).toEqual(['0','1']);
  expect([...detailedRooms(visible,{...options,phone:false})]).toEqual(['0','1','2','3','4']);
 });
 it('skips the hidden portrait rail before collecting avatar and pet data',()=>{
  expect(editor).toContain('portraitRail.hidden=firstPerson;');
  expect(editor).toMatch(/function syncPortraitRail\(\)\{\s*if\(firstPerson\)return;/);
 });
});
