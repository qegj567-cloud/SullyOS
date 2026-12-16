import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {expect,it} from 'vitest';

const root=resolve('public/like520/vector-studio');
const studio=(name:string)=>import(resolve(root,name+'.js').replaceAll('\\','/'));
const json=(name:string)=>JSON.parse(readFileSync(resolve(root,name+'.json'),'utf8'));
const figures=json('figureShapes');
const png='data:image/png;base64,AAAA';
const art={name:'手绘',bounds:[0,0,100,80],mount:[1,0,0,1,12,6]};
const upload='cloth-9'+'0'.repeat(39);

async function library(){
  const {appendCrownParts}=await studio('hairSections');
  const {loadHair1216,applyHair1216}=await studio('studioHair1216');
  const catalog=json('shapes');
  appendCrownParts(catalog);
  const items=json('../parts/manifest').filter(({id}:{id:string})=>Object.hasOwn(catalog,id));
  for(const [id,hair] of Object.entries<{shapes:unknown[]}>(json('wardrobeHair'))){
    catalog[id]=hair.shapes;
    items.push({id,categoryKey:id.split('_')[0]});
  }

  await loadHair1216(catalog,items);
  applyHair1216(catalog);
  return {catalog,items};
}

it('随机从闭眼换回睁眼时整眼与内置部件均恢复默认大小，保留眉毛和其余微调',async()=>{
  const {randomLook}=await studio('randomLook');
  const {newProject,readProject}=await studio('geometry');
  const {catalog,items}=await library();
  const project=newProject();
  const slots=project.edits.eyes_01;
  for(const {key} of catalog.eyes_01){
    slots[key]={...slots[key],width:41,height:60,x:3,angle:2,color:'#583320'};
  }
  const original=structuredClone(project);
  const closed=randomLook(project,figures,items,catalog,()=>.5);
  expect(closed.edits.eyes_01['left-iris'].visible).toBe(false);
  const reopened=readProject(JSON.parse(JSON.stringify(closed)),catalog);
  const open=randomLook(reopened,figures,items,catalog,()=>0);
  expect(open.edits.eyes_01['left-iris'].visible).toBe(true);
  for(const result of [closed,reopened,open]){
    for(const {key} of catalog.eyes_01){
      const edit=result.edits.eyes_01[key];
      expect(edit).toMatchObject({x:3,angle:2});
      if(!key.endsWith('-iris'))expect(edit.color).toBe('#583320');
      if(key.endsWith('-brow')){
        expect(edit).toMatchObject({width:41,height:60});
      }else{
        expect(edit).not.toHaveProperty('width');
        expect(edit).not.toHaveProperty('height');
      }
    }
  }
  expect(project).toEqual(original);
});

it('连续随机时保留独立上传的眼珠纹理、高光、上睫毛和各自的颜色与微调',async()=>{
  const {randomLook}=await studio('randomLook');
  const {newProject,readProject}=await studio('geometry');
  const {catalog,items}=await library();
  let current=newProject();
  const painted={
    'left-iris':{texture:png,width:130,height:90,x:5,color:'#724032'},
    'right-iris':{highlight:png,width:127,height:111,y:7,shineX:4,color:'#614293'},
    'left-upper':{texture:png,width:108,height:107,angle:5,color:'#472310'},
  };
  Object.assign(current.edits.eyes_01,painted,{'right-upper':{width:35,height:32}});
  for(const value of [.2,.5,.9]){
    const before=structuredClone(current);
    const next=randomLook(current,figures,items,catalog,()=>value);
    expect(current).toEqual(before);
    current=readProject(JSON.parse(JSON.stringify(next)),catalog);
    expect(current.edits.eyes_01).toMatchObject(painted);
    expect(current.edits.eyes_01['right-upper']).not.toHaveProperty('width');
    expect(current.edits.eyes_01['right-upper']).not.toHaveProperty('height');
  }
});

it.each(['01','02'])('素体 %s 随机可穿脱四种玻璃腿，保留鞋和双腿、袜子的历史微调',async body=>{
  const {randomLook}=await studio('randomLook');
  const {newProject,readProject}=await studio('geometry');
  const {newFigure}=await studio('figure');
  const {legwearItems}=await studio('glassLeg');
  const {catalog,items}=await library();
  const project=newProject();
  project.figure=newFigure(body);
  project.figure.clothes.sock='cloth-19';
  const edits={
    'cloth-19:left':{color:'#613b28',x:4},
    'cloth-261:left':{color:'#741733',glass:{level:92,opacity:33}},
    'cloth-261:right':{removed:true},
  };
  Object.assign(project.figure.edits,edits);
  const original=structuredClone(project);
  const seen=new Set<string>();
  let seed=1216;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  for(let i=0;i<150 && seen.size<legwearItems.length;i++){
    const next=randomLook(project,figures,items,catalog,i?random:()=>0);
    if(!next.figure.clothes.legwear)continue;
    expect(next.figure.clothes.sock).toBeUndefined();
    expect(next.figure.clothes.shoe).toBeTruthy();
    expect(next.figure.edits).toMatchObject(edits);
    const restored=readProject(JSON.parse(JSON.stringify(next)),catalog);
    expect(restored).toEqual(next);
    seen.add(restored.figure.clothes.legwear);
    const plain=randomLook(restored,figures,items,catalog,()=>.5);
    expect(plain.figure.clothes.legwear).toBeUndefined();
    expect(plain.figure.edits['cloth-261:left']).toEqual(edits['cloth-261:left']);
  }
  expect(seen).toEqual(new Set(legwearItems.map(({id}:{id:string})=>id)));
  expect(project).toEqual(original);
});

it.each(['01','02','original'])('连续随机造型、保存和重开保留 %s 的肤色、自制素材和另一套衣柜',async body=>{
  const {randomLook}=await studio('randomLook');
  const {newProject,readProject}=await studio('geometry');
  const {newFigure,switchProjectBody,setSkinTone,outfitFitsBody}=await studio('figure');
  const {wornInSection,matchesShelfCard,hairShelfStyles}=await studio('hairSections');
  const {catalog,items}=await library();
  const base=newProject();
  base.figure=newFigure(body==='original'?'01':'original');
  base.figure.clothes.coat=body==='original'?'cloth-160':'cloth-140';
  let current=switchProjectBody(figures,base,body);
  const color='#de9678';
  if(body==='original')current.edits.skin_01={head:{color},body:{color}};
  else{
    current.figure=setSkinTone(figures,current.figure,color);
    current.figure.clothes.legwear='cloth-261';
  }
  current.artwork={skin:{items:[{...art,png}],selected:0},earhair:{items:[{...art,png}],selected:0}};
  current.edits.eyes_01['left-iris']={texture:png,highlight:png};
  current.figure.clothes.coat=upload;
  current.figure.edits[upload+':whole']={texture:png,garmentArt:{...art,body,group:'coat'}};
  const original=structuredClone(current);
  let seed=1216;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  for(let i=0;i<12;i++){
    const before=structuredClone(current);
    const next=randomLook(current,figures,items,catalog,random);
    expect(current).toEqual(before);
    expect(next.hairColor).not.toBe(before.hairColor);
    expect(next.figure.clothes.coat).toBeTruthy();
    expect(outfitFitsBody(figures,next.figure.clothes,body)).toBe(true);
    current=readProject(JSON.parse(JSON.stringify(next)),catalog);
    expect(current).toEqual(next);
    for(const section of ['wisps','tails']){
      const worn=wornInSection(current,catalog,section);
      expect(worn.length).toBeGreaterThan(0);
      expect(hairShelfStyles(section,items,catalog).some((card:unknown)=>matchesShelfCard(worn,card))).toBe(true);
    }
    expect(current.figure).toMatchObject({body,edits:original.figure.edits});
    if(body==='original'){
      expect(current.edits.skin_01).toEqual(original.edits.skin_01);
      expect(current.figure.clothes.legwear).toBeUndefined();
    }
    expect(current.bodySlots).toEqual(original.bodySlots);
    expect(current.artwork.skin).toEqual(original.artwork.skin);
    expect(current.artwork.earhair.items).toEqual(original.artwork.earhair.items);
    expect(current.edits.eyes_01['left-iris']).toMatchObject({texture:png,highlight:png});
  }
});
