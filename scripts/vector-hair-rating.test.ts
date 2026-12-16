import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {expect,it} from 'vitest';

const root=resolve('public/like520/vector-studio');
const load=(name:string)=>import(resolve(root,name+'.js').replaceAll('\\','/'));
const json=(name:string)=>JSON.parse(readFileSync(resolve(root,name+'.json'),'utf8'));
const rating=()=>load('../../../scripts/hair-rating/hairRatingData');
type Item={id:string,name:string};
type Look=Record<string,string>;
type Row={parts:{section:string,id:string}[],bad:number,total:number,ratio:number};
type Pool=Record<string,Item[]>;

async function studio(){
  const {appendCrownParts}=await load('hairSections');
  const {applyHair1216,loadHair1216}=await load('studioHair1216');
  const catalog=json('shapes'),items=json('../parts/manifest');
  appendCrownParts(catalog);
  await loadHair1216(catalog,items);
  for(const [id,{name,shapes}] of Object.entries<{name:string,shapes:unknown[]}>(json('wardrobeHair'))){
    catalog[id]=shapes;
    items.push({id,name,categoryKey:id.split('_')[0]});
  }
  applyHair1216(catalog,4);
  return {catalog,items};
}

it('uses all six studio shelves including the hand-drawn wardrobe and PSD styles, excluding uploads',async()=>{
  const {buildPool,sections,labels}=await rating();
  const {catalog,items}=await studio();
  catalog.fronthair_upload=catalog.fronthair_01;
  items.push({categoryKey:'fronthair',id:'fronthair_upload',name:'上传'},items.find((i:Item)=>i.id==='back2_01'));
  const pool:Pool=buildPool(items,catalog);
  expect(Object.keys(pool)).toEqual(sections);
  expect(sections.map((s:string)=>labels[s])).toEqual(['前发','耳发','头顶','呆毛','碎发','发尾']);
  expect(Object.values(pool).map(list=>list.length)).toEqual([8,6,4,9,6,22]);
  for(const [section,list] of Object.entries(pool)){
    expect(list.filter(item=>!item.id)).toEqual(['earhair','tuft'].includes(section)?[{id:'',name:'无'}]:[]);
    expect(new Set(list.map(item=>item.id)).size).toEqual(list.length);
  }
  expect(pool.fronthair).toContainEqual({id:'fronthair_centerpart2',name:'中分2'});
  expect(pool.fronthair.some(item=>item.id==='fronthair_upload')).toBe(false);
  expect(pool.tuft).toContainEqual({id:'back1_tuft35',name:'双芽'});
  expect(pool.wisps.some(item=>item.id==='back2_retouch2')).toBe(false);
  const {hairShelfStyles}=await load('hairSections');
  const archived=hairShelfStyles('wisps',items,catalog,{includeRetired:true});
  expect(archived.find((s:Item)=>s.id==='back2_retouch2')).toMatchObject({name:'两鬓',shapes:[{key:'right'}]});
  expect(pool.tails).toContainEqual({id:'back2_07',name:'高马尾'});
  expect(pool.fronthair).toContainEqual({id:'fronthair_07',name:'长斜分'});
  expect(pool.tails).toContainEqual({id:'back2_retouch2',name:'齐切中发'});
  expect(pool.tails).toContainEqual({id:'back2_tail26',name:'尖碎短尾'});
});

it('balances the actual shelves even when every random tie is identical',async()=>{
  const {buildPool,nextLook,lookKey}=await rating();
  const {catalog,items}=await studio();
  const pool:Pool=buildPool(items,catalog),records:{look:Look,score:string}[]=[];
  for(let i=0;i<99;i++){
    const look=nextLook(pool,records,{},()=>0);
    expect(look.wisps && look.tails).toBeTruthy();
    records.push({look,score:'ok'});
  }
  expect(new Set(records.map(({look})=>lookKey(look))).size).toBe(records.length);
  for(const [s,list] of Object.entries(pool)){
    const counts=list.map(({id})=>records.filter(r=>r.look[s]===id).length);
    expect(Math.max(...counts)-Math.min(...counts)).toBeLessThanOrEqual(1);
  }
});

it('locks explicit absences and finds the last unrated combination even under repeated ties',async()=>{
  const {buildPool,nextLook,lookKey}=await rating();
  const {catalog,items}=await studio();
  const pool:Pool=buildPool(items,catalog);
  pool.wisps=pool.wisps.slice(0,2);
  pool.tails=pool.tails.slice(0,3);
  const locks={fronthair:'fronthair_03',earhair:'',tuft:'',crown:'back1_01'};
  const records:{look:Look}[]=[];
  for(let i=0;i<6;i++){
    const look=nextLook(pool,records,locks,()=>0);
    expect(look).toMatchObject(locks);
    expect(records.map(r=>lookKey(r.look))).not.toContain(lookKey(look));
    records.push({look});
  }
  expect(nextLook(pool,records,locks)).toBeNull();
  expect(nextLook(pool,records,{...locks,tuft:'back1_tuft31'})).toBeTruthy();
  expect(nextLook(pool,[],{...locks,tails:''})).toBeNull();
  expect(nextLook({...pool,wisps:[]},[],locks)).toBeNull();
  const look=records[0].look;
  expect(lookKey(Object.fromEntries(Object.entries(look).reverse()))).toBe(lookKey(look));
  expect(lookKey({...look,earhair:'a|b',tuft:'c'})).not.toBe(lookKey({...look,earhair:'a',tuft:'b|c'}));
});

it('ranks singles and unordered pairs by bad count then ratio, retaining ok and good samples',async()=>{
  const {summarize}=await rating();
  const a={fronthair:'a',earhair:'',crown:'same',tuft:'same',wisps:'w',tails:'t'};
  const b={...a,fronthair:'b',tuft:''};
  const {parts,pairs}:{parts:Row[],pairs:Row[]}=summarize([
    {look:a,score:'bad'},{look:a,score:'bad'},{look:a,score:'good'},{look:a,score:'ok'},
    {look:b,score:'bad'},{look:{...b,fronthair:'c'},score:'ok'},{look:b},
  ]);
  const one=(section:string,id:string)=>({section,id});
  expect(parts.every(row=>row.parts[0].id)).toBe(true);
  expect(parts.map(row=>row.bad)).toEqual([3,3,3,2,2,1,0]);
  expect(parts).toContainEqual({parts:[one('fronthair','c')],bad:0,total:1,ratio:0});
  expect(pairs).toContainEqual({parts:[one('crown','same'),one('tuft','same')],bad:2,total:4,ratio:.5});
  expect(pairs.filter(row=>row.parts.some(p=>p.section==='earhair'))).toHaveLength(0);
  const tied=summarize([{look:a,score:'bad'},{look:a,score:'good'},{look:b,score:'bad'}]);
  expect(tied.parts.filter((r:Row)=>r.bad===1).map((r:Row)=>r.ratio)).toEqual([1,.5,.5]);
  expect(tied.pairs.filter((r:Row)=>r.bad===1).map((r:Row)=>r.ratio)).toEqual([1,1,1,.5,.5,.5,.5,.5,.5,.5]);
  expect(summarize([])).toEqual({parts:[],pairs:[]});
});
