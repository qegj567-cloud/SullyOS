import path from 'node:path';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {restorePetMedia} from './desktopPet/media';
import {userProfileMedia} from './userProfileMedia';

const root=path.resolve('public/like520/vector-studio');
const load=(name:string)=>import(path.join(root,name+'.js').split(path.sep).join('/'));
const json=(name:string)=>JSON.parse(readFileSync(path.join(root,name+'.json'),'utf8'));
const assets={catalog:json('shapes'),figures:json('figureShapes')};
const copy=(value:any)=>JSON.parse(JSON.stringify(value));

async function setup(version=18,early=false){
  const {newProject}=await load('geometry');
  const api=await load('legacyStyle');
  const tools=await api.loadRevisions(null,true);
  const raw=newProject();
  raw.version=version;
  if(early)delete raw.rearHairLight;
  raw.figure.body='01';
  raw.figure.clothes={coat:'cloth-165',sleeve:'cloth-53',headwear:'cloth-119'};
  raw.figure.edits={'cloth-53:whole':{color:'#765432'},'cloth-255:whole':{color:'#334455'}};
  Object.assign(raw.selected,{fronthair:'fronthair_03',back2:'back2_03'});
  raw.edits.fronthair_03={group:{y:12}};
  raw.edits.earhair_02={left:{x:5}};
  return {raw,tools,api,open:(data:any)=>api.readStudioProject(data,assets,tools)};
}

it.each([[17,true],[18,true],[18,false]] as const)('打开 v%i（早期脸 %s）换衣再保存，原发型、脸、旧衣分片及原稿各自独立',async(version,early)=>{
  const {raw,api,tools,open}=await setup(version,early);
  const {readSavedProject}=await load('geometry');
  const {garmentTemplate}=await load('figure');
  const {wearGarments}=await load('personalCloset');
  const before=copy(raw),old=api.resolveStyle(assets,raw,tools);
  const project=open(raw),archive=project.legacyStyle;
  expect(raw).toEqual(before);
  expect(archive.version).toBe(version);
  expect(archive.figure.edits['cloth-255:whole']).toBeUndefined();
  expect(archive.edits.earhair_02).toBeUndefined();
  expect(project.edits.earhair_02).toBeDefined();
  expect(project.hairBase).toBe(false);
  expect(project.hairGradientStrength).toBe(version===18?35:undefined);
  const active=api.resolveStyle(assets,project,tools);
  expect(active.catalog.fronthair_03).toEqual(old.catalog.fronthair_03);
  expect(active.catalog.back2_03).toEqual(old.catalog.back2_03);
  expect(active.figures.bodies['01']).toEqual(old.figures.bodies['01']);
  expect(active.drawEyeLayer).toBe(old.drawEyeLayer);
  expect(garmentTemplate(active.figures,'cloth-53',project.figure)).toBe(tools.previous.earlierClothes['cloth-53']);
  project.figure.edits['cloth-53:whole'].color='#123456';
  project.figure=wearGarments(project.figure,{clothes:{sleeve:'cloth-255'},edits:{},trims:[]},'outfit').figure;
  const second=open(copy(project));
  expect(second.figure.clothes.sleeve).toBe('cloth-255');
  expect(second.legacyStyle.figure.edits['cloth-53:whole']).toMatchObject({previousStyle:true,color:'#765432'});
  expect(second.legacyStyle.figure.clothes.sleeve).toBe('cloth-53');
  expect(second.legacyStyle.legacyStyle).toBeUndefined();
  expect(copy(open(copy(second)))).toEqual(copy(second));
  const renderOnly=readSavedProject(second,active.catalog,false);
  expect(renderOnly.previousStyle).toEqual(second.previousStyle);
  expect(renderOnly.legacyStyle).toBeUndefined();
});

it('切换同名新版只影响选中的部位，整套和独立发片能反复还原，草稿互不影响',async()=>{
  const {raw,api,tools,open}=await setup();
  raw.bodySlots={'02':{...copy(raw),version:17,hairColor:'#775533'}};
  const p=open(raw);
  expect(p.bodySlots['02'].legacyStyle).toMatchObject({version:17,hairColor:'#775533'});
  expect(api.wearingPrevious(p,'hair')).toBe(true);
  api.useCurrentStyle(p,['back2']);
  p.hairColor='#123456';
  const modern=api.resolveStyle(assets,p,tools);
  expect(modern.catalog.back2_03).toBe(assets.catalog.back2_03);
  expect(api.wearingPrevious(p,'hair')).toBe(false);
  expect(api.wearingPrevious(p,'fronthair')).toBe(true);
  const one=api.restorePrevious(open(copy(p)),'back2');
  expect(one.hairColor).toBe('#123456');
  expect(api.wearingPrevious(one,'back2')).toBe(true);
  const all=api.restorePrevious(one,'hair');
  expect(all.hairColor).toBe(raw.hairColor);
  expect(api.wearingPrevious(all,'hair')).toBe(true);
  expect(all.bodySlots['02'].legacyStyle.version).toBe(17);
});

it('旧 JSON 与造型衣柜整合包使用同一条迁移路径，缺图阻止覆盖且不会恢复下架款',async()=>{
  const {raw,open}=await setup();
  const {makeBundle,openWork}=await load('studioBundle');
  const {pinClosetSpace}=await load('personalCloset');
  pinClosetSpace('u_'+crypto.randomUUID());
  raw.selected.fronthair='fronthair_18';
  raw.figure.clothes.coat=['cloth-296','cloth-165'];
  const {project}=await openWork(new Blob([JSON.stringify(raw)]),assets.catalog,assets.figures);
  expect(project.legacyStyle.selected.fronthair).toBeNull();
  expect(project.legacyStyle.figure.clothes.coat).toBe('cloth-165');
  const blob=await makeBundle(project,assets.figures);
  const result=await openWork(blob,assets.catalog,assets.figures);
  expect(result.project.legacyStyle.figure.clothes).toEqual(project.figure.clothes);
  expect(result.project.previousStyle).toEqual(project.previousStyle);
  result.project.legacyStyle.figure.edits['cloth-53:whole'].texture='';
  expect(()=>open(result.project)).toThrow(/缺少自制贴图/);
});

it('新作品不自动创建旧款，也不加载旧版渲染资源',async()=>{
  const {raw,api,open}=await setup(19);
  expect(open(raw)).not.toHaveProperty('legacyStyle');
  expect(await api.loadRevisions(raw)).toEqual({previous:null,legacy:null,eyes:null});
});

it('旧发型混搭自制贴图，文字与媒体分开备份只补同一版，重穿不会新增重复贴图',async()=>{
  const {raw,api,open}=await setup();
  const png='data:image/png;base64,iVBORw0KGgo=';
  const item={name:'耳发',bounds:[55,180,186,278],mount:[1,0,0,1,0,0],png};
  raw.artwork={earhair:{selected:0,items:[item,{...item,name:'未使用'}]}};
  const project=open(raw);
  expect(project.legacyStyle.artwork.earhair.items).toHaveLength(1);
  expect(api.wearingPrevious(project,'hair')).toBe(true);
  const slot={project,img:png,updatedAt:1};
  const media=userProfileMedia({chibiStudio:{vectorPet:slot}}).chibiStudio!.vectorPet!;
  const text=JSON.parse(JSON.stringify(slot,(_,v)=>v===png?'':v));
  expect(restorePetMedia(text,{...media,updatedAt:2})).toBe(text);
  expect(()=>open(text.project)).toThrow(/缺少自制贴图/);
  const restored=open(restorePetMedia(text,media)!.project);
  restored.artwork.earhair.selected=null;
  expect(api.wearingPrevious(restored,'hair')).toBe(false);
  const worn=api.restorePrevious(restored,'hair');
  expect(worn.artwork.earhair.items).toHaveLength(2);
  expect(api.wearingPrevious(worn,'hair')).toBe(true);
});
