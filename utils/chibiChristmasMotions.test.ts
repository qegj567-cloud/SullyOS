import {afterEach,expect,it,vi} from 'vitest';
import * as T from 'three';
import {serveWardrobeFromDisk} from './wardrobeDiskLoader';
import {bindBlankBody} from '../apps/room3d/chibi/blankRig';
import {createBlankBody,BLANK_SCALE} from '../apps/room3d/chibi/blankBody';
import {createBlankMotion} from '../apps/room3d/chibi/blankMotion';
import {dressApprovedWardrobe} from '../apps/room3d/chibi/approvedClothing';
import {christmasMotions} from '../apps/room3d/chibi/christmasMotions';
import {createSocialScene} from '../apps/room3d/chibi/selectedSocial';
import {homeSocialActionAllowed} from '../apps/room3d/homeRomance';
// @ts-expect-error Runtime JS module.
import {createPhotoSession} from '../apps/room3d/photoSession.js';
import type {ChibiVisitor} from '../apps/room3d/chibi/visitor';

afterEach(()=>vi.unstubAllGlobals());

function resident(height=1) {
 const root=new T.Group(),body=new T.Group(),hair=new T.Group();
 root.scale.setScalar(2.8/BLANK_SCALE);
 root.position.set(4,.18,-2);root.rotation.y=1.4;root.add(body);
 const skin=new T.Mesh(createBlankBody('skin',{bodyHeight:height}),new T.MeshBasicMaterial());
 body.add(skin,hair);
 const rig=bindBlankBody(skin,hair,true),animate=createBlankMotion(rig,body);
 const visitor={root,rig,motionScale:1,animate,finishPose(){root.updateWorldMatrix(true,true);rig.skeleton.update();}} as unknown as ChibiVisitor;
 visitor.animate(0,'idle');visitor.finishPose();
 return {root,body,visitor,rig};
}

it.each([.8,1,1.25])('keeps gifts between real wrists and snow over the palm at height %s',async height=>{
 const {visitor,root,body,rig}=resident(height);
 const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
 const runtime=createSocialScene([{id:'user',visitor}],{canInteract:(action,a,b)=>homeSocialActionAllowed({},action,a,b)});
 const point=(name:string)=>body.worldToLocal(rig.bones[name].getWorldPosition(new T.Vector3()));
 const original=body.children.length,hips=rig.bones.hips.position.clone(),position=root.position.clone();
 expect(rig.skeleton.bones).toHaveLength(48);
 for(const action of christmasMotions){
  await runtime.start(action.id,'user');
  runtime.seek(.6+action.defaultTime);
  expect(rig.skeleton.bones.every(b=>b.matrixWorld.elements.every(Number.isFinite))).toBe(true);
  if(action.id==='christmas-gift'){
   const box=body.getObjectByName('ChristmasPresent')!;
   expect(box.visible).toBe(true);
   for(const side of [-1,1]){
    const wrist=point(side===1?'L_hand':'R_hand');
    expect(wrist.distanceTo(box.position.clone().add(new T.Vector3(.472*side,-.04,-.116)))).toBeLessThan(.05);
   }
  }else if(action.id==='christmas-snow'){
   const flakes=body.getObjectByName('PalmSnow')!.children[0] as T.Mesh;
   const palm=point('L_hand').lerp(point('L_middle_tip'),.555);
   const position=flakes.geometry.attributes.position;
   expect(flakes.visible).toBe(true);
   // The midpoint of two opposite branches stays fixed as the flake spins.
   const center=(position.getY(0)+position.getY(3*21*3))/2;
   expect(center-palm.y).toBeCloseTo(.054+.18*height,4);
   runtime.seek(.6);expect(flakes.visible).toBe(false);
  }else{
   expect(rig.bones.hips.position.y).toBeLessThan(hips.y);
  }
  runtime.advance(20);
  expect(body.children).toHaveLength(original);
  expect(rig.bones.hips.position.equals(hips)).toBe(true);
  expect(root.position.equals(position)).toBe(true);
 }
 expect(fetch).not.toHaveBeenCalled();
});

it('lifts bridal skirt and roses together, then returns the original garment geometries on cancel',async()=>{
 const {visitor,rig}=resident();
 serveWardrobeFromDisk();
 const outfit=await dressApprovedWardrobe(rig,{bottom:'noel-bridal-skirt',outer:'noel-bridal-roses'},{},{},false);
 const original=outfit.meshes.map(m=>m.geometry),hip=rig.bones.hips.position.clone();
 const runtime=createSocialScene([{id:'user',visitor}]);
 await runtime.start('christmas-curtsy','user');runtime.seek(2.85);
 expect(new Set(outfit.meshes.map(m=>m.userData.garmentId))).toEqual(new Set(['noel-bridal-skirt','noel-bridal-roses']));
 expect(outfit.meshes.some((m,j)=>m.geometry.attributes.position.array.some((x:number,i:number)=>x!==original[j].attributes.position.array[i]))).toBe(true);
 outfit.meshes.forEach((m,j)=>expect(m.geometry).not.toBe(original[j]));
 runtime.cancel();
 outfit.meshes.forEach((m,j)=>expect(m.geometry).toBe(original[j]));
 expect(rig.bones.hips.position.equals(hip)).toBe(true);
 outfit.dispose();
});

it('cleans up props when scrubbing, switching and closing a photo session',async()=>{
 const {visitor,root,body,rig}=resident();
 const camera=new T.OrthographicCamera(-3,3,3,-3);
 const photo=createPhotoSession({actors:[{id:'a',label:'A',person:visitor,root}],camera,controls:{target:new T.Vector3()},invalidate:vi.fn()});
 const head=rig.bones.head.quaternion.clone();
 expect(photo.actors[0].rigged).toBe(true);
 await photo.pose('a','christmas-gift',2.6);
 const gift=body.getObjectByName('ChristmasPresent')!;
 await photo.pose('a','christmas-gift',2.7);
 expect(body.getObjectByName('ChristmasPresent')).toBe(gift);
 await photo.pose('a','christmas-snow',3.25);
 expect(gift.parent).toBeNull();
 expect(body.getObjectByName('PalmSnow')).toBeTruthy();
 photo.restore();
 expect(body.getObjectByName('PalmSnow')).toBeUndefined();
 expect(rig.bones.head.quaternion.angleTo(head)).toBeLessThan(1e-6);
});

it('stages a different photo pose without duplicating the live gift and restores it on close',async()=>{
 const {visitor,root,body}=resident();
 const runtime=createSocialScene([{id:'a',visitor}]);
 await runtime.start('christmas-gift','a');runtime.seek(3.25);
 const gift=body.getObjectByName('ChristmasPresent')!;
 const camera=new T.OrthographicCamera(-3,3,3,-3);
 const photo=createPhotoSession({actors:[{id:'a',label:'A',person:visitor,root}],camera,controls:{target:new T.Vector3()},invalidate:vi.fn()});
 expect(gift.visible).toBe(true);
 await photo.pose('a','christmas-snow',3.25);
 expect(gift.visible).toBe(false);
 photo.restore();
 expect(gift.visible).toBe(true);
 expect(body.getObjectByName('PalmSnow')).toBeUndefined();
 runtime.cancel();
 expect(gift.parent).toBeNull();
});

it('rejects unsupported bodies and invalidates a pending animation on cancel',async()=>{
 const {visitor,body}=resident();
 const classic=createSocialScene([{id:'a',visitor:{...visitor,rig:undefined} as ChibiVisitor}]);
 await expect(classic.start('christmas-gift','a')).rejects.toThrow('修长体型');
 const runtime=createSocialScene([{id:'a',visitor}]);
 const start=runtime.start('christmas-gift','a');runtime.cancel();
 expect(await start).toBe(false);
 expect(body.getObjectByName('ChristmasPresent')).toBeUndefined();
});
