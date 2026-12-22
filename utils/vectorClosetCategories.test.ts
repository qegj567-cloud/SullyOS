import path from 'node:path';
import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

const studio = path.resolve('public/like520/vector-studio');
const load = (name:string) => import(path.join(studio, name+'.js').split(path.sep).join('/'));
const saved = (slot='coat',piece='cloth-254')=>({clothes:{[slot]:piece},edits:{},trims:[]});
const space = () => 'u_' + crypto.randomUUID();

it('旧收藏中的下架款不阻断整包迁移，混搭保留其余单品，不改动原始记录',async()=>{
  const {pinClosetSpace,saveClosetOutfit,loadClosetIndex,readClosetEntry}=await load('personalCloset');
  const {makeBundle,openWork}=await load('studioBundle');
  const {newProject}=await load('geometry');
  const shapes=JSON.parse(readFileSync(path.join(studio,'shapes.json'),'utf8'));
  const figures=JSON.parse(readFileSync(path.join(studio,'figureShapes.json'),'utf8'));
  const a=space(),b=space();
  pinClosetSpace(a);
  const old=await saveClosetOutfit(saved('coat','cloth-299'),'旧收藏',a);
  const outfit={...saved(),clothes:{coat:['cloth-299','cloth-254'],sleeve:'cloth-298-copy-2'}};
  const mixed=await saveClosetOutfit(outfit,'混搭',a);
  expect((await loadClosetIndex(a)).rows).toMatchObject([{id:mixed,slots:['coat']}]);
  const blob=await makeBundle(newProject(),figures);
  const raw=JSON.parse(await blob.text());
  expect(raw.closet).toHaveLength(1);
  expect(raw.closet[0].record.figure.clothes).toEqual({coat:'cloth-254'});
  const untouched=await readClosetEntry({id:old},a);
  expect(untouched.figure.clothes).toEqual({coat:'cloth-299'});
  raw.closet.push({id:crypto.randomUUID(),record:untouched});
  raw.closet[0].record.figure=outfit;
  pinClosetSpace(b);
  const restored=await openWork(new Blob([JSON.stringify(raw)]),shapes,figures);
  expect(restored.count).toBe(1);
  expect(await restored.merge()).toBe(1);
  expect((await readClosetEntry({id:mixed},b)).figure.clothes).toEqual({coat:'cloth-254'});
});

it('本地衣柜支持个人分类与名称搜索，分类删除仅解除归属，贴图按需读取',async()=>{
  const {loadClosetIndex,saveClosetOutfit,readClosetEntry,updateClosetCategories,filterClosetRows}=await load('personalCloset');
  const a=space(),b=space();
  const texture='data:image/png;base64,eA==';
  const id=await saveClosetOutfit({...saved(),edits:{'cloth-254:whole':{texture}}},'蓝色外套',a);
  await saveClosetOutfit(saved(),'蓝色外套',a);
  await updateClosetCategories({action:'add',name:'下雨天',id},a);
  await updateClosetCategories({action:'add',name:'放假'},a);
  await expect(updateClosetCategories({action:'rename',name:'下雨天',newName:'放假'},a)).rejects.toThrow(/已存在/);
  await updateClosetCategories({action:'rename',name:'下雨天',newName:' 冬季 '},a);
  const first=await loadClosetIndex(a);
  expect(first.categories).toEqual(['冬季','放假']);
  const filtered=filterClosetRows(first.rows,{query:'蓝色',kind:'outfit',category:'冬季'});
  expect(filtered).toEqual([{name:'蓝色外套',id,slots:['coat'],kind:'outfit',category:'冬季'}]);
  expect(filterClosetRows(first.rows,{query:'冬季'})).toEqual(filtered);
  expect(filterClosetRows(first.rows,{category:''})).toHaveLength(1);
  expect(JSON.stringify(first)).not.toContain(texture);
  expect(await loadClosetIndex(b)).toEqual({categories:[],rows:[]});
  await expect(readClosetEntry(filtered[0],b)).rejects.toThrow(/变更/);
  await updateClosetCategories({action:'delete',name:'冬季'},a);
  const second=await loadClosetIndex(a);
  expect(second.categories).toEqual(['放假']);
  expect(filterClosetRows(second.rows,{category:''})).toHaveLength(2);
  const record=await readClosetEntry(filtered[0],a);
  expect(record.figure.edits['cloth-254:whole'].texture).toBe(texture);
  expect(record).not.toHaveProperty('category');
  await expect(saveClosetOutfit(saved(),'不应保存',a,'冬季')).rejects.toThrow(/变更/);
  expect((await loadClosetIndex(a)).rows).toHaveLength(2);
});

it('桌宠单件收藏按造型室衣架显示和搜索，保留原始挂载部位及自制款贴图',async()=>{
  const {pinClosetSpace,mergeCloset,loadClosetIndex,filterClosetRows,readClosetEntry}=await load('personalCloset');
  const a=space();
  pinClosetSpace(a);
  const upload='cloth-9'+'2'.repeat(39)+'-copy-2',texture='data:image/png;base64,eA==';
  const item=(name:string,figure:ReturnType<typeof saved>)=>({
    id:crypto.randomUUID(),record:{version:1,kind:'item',name,figure},
  });
  const entries=[
    item('披肩',saved('coat','cloth-351-copy-2')),
    item('长风衣',saved('coat','cloth-320')),
    item('风衣袖',saved('sleeve','cloth-321')),
    item('金扣袖',saved('sleeve','cloth-353')),
    item('旧裙',saved('coat','cloth-142')),
    item('私藏',{...saved('coat',upload),edits:{[upload+':whole']:{texture,garmentArt:{
      name:'私藏',group:'outer',body:'01',bounds:[10,10,40,40],mount:[1,0,0,1,0,0],
    }}}}),
  ];
  await mergeCloset(entries);
  const {rows}=await loadClosetIndex(a);
  const matches=(query:string)=>filterClosetRows(rows,{query,kind:'item'});
  expect(matches('外套').map((row:{name:string})=>row.name).sort()).toEqual(['披肩','长风衣','风衣袖','私藏'].sort());
  expect(matches('上装')).toMatchObject([{name:'金扣袖',slots:['sleeve'],shelfLabel:'上装'}]);
  expect(matches('下装')).toMatchObject([{name:'旧裙',slots:['coat'],shelfLabel:'下装'}]);
  expect(JSON.stringify(rows)).not.toContain(texture);
  expect((await readClosetEntry(matches('私藏')[0],a)).figure).toEqual(entries.at(-1)!.record.figure);
});

it('造型包合入分类和空分类，重复导入保留本机归属，旧包中省略分类也可导入',async()=>{
  const {pinClosetSpace,saveClosetOutfit,loadClosetIndex,updateClosetCategories}=await load('personalCloset');
  const {makeBundle,openWork}=await load('studioBundle');
  const {newProject}=await load('geometry');
  const shapes=JSON.parse(readFileSync(path.join(studio,'shapes.json'),'utf8'));
  const figures=JSON.parse(readFileSync(path.join(studio,'figureShapes.json'),'utf8'));
  const a=space(),b=space();
  pinClosetSpace(a);
  await updateClosetCategories({action:'add',name:'归档'});
  await updateClosetCategories({action:'add',name:'空分类'});
  const id=await saveClosetOutfit(saved(),'收藏',a,'归档');
  const blob=await makeBundle(newProject(),figures);
  pinClosetSpace(b);
  const imported=await openWork(blob,shapes,figures);
  expect(await imported.merge()).toBe(1);
  expect(await loadClosetIndex(b)).toMatchObject({categories:['归档','空分类'],rows:[{id,category:'归档'}]});
  await updateClosetCategories({action:'assign',name:'空分类',id});
  expect(await imported.merge()).toBe(0);
  expect((await loadClosetIndex(b)).rows[0].category).toBe('空分类');
  const raw=JSON.parse(await blob.text());
  const oldSpace=space();
  pinClosetSpace(oldSpace);
  delete raw.categories;
  await expect(openWork(new Blob([JSON.stringify(raw)]),shapes,figures)).rejects.toThrow();
  delete raw.closet[0].category;
  const old=await openWork(new Blob([JSON.stringify(raw)]),shapes,figures);
  expect(await old.merge()).toBe(1);
  expect(await loadClosetIndex(oldSpace)).toMatchObject({categories:[],rows:[{id,category:''}]});
});
