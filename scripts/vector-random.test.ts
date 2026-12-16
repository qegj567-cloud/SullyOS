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

it.each(['01','02','original'])('连续随机造型、保存和重开保留 %s 的肤色、自制素材和另一套衣柜',async body=>{
  const {randomLook}=await studio('randomLook');
  const {newProject,readProject}=await studio('geometry');
  const {newFigure,switchProjectBody,setSkinTone,outfitFitsBody}=await studio('figure');
  const {appendCrownParts,wornInSection,matchesShelfCard,hairShelfStyles}=await studio('hairSections');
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
    if(body==='original')expect(current.edits.skin_01).toEqual(original.edits.skin_01);
    else expect(current.figure.clothes.legwear).toBe('cloth-261');
    expect(current.bodySlots).toEqual(original.bodySlots);
    expect(current.artwork.skin).toEqual(original.artwork.skin);
    expect(current.artwork.earhair.items).toEqual(original.artwork.earhair.items);
    expect(current.edits.eyes_01['left-iris']).toMatchObject({texture:png,highlight:png});
  }
});
