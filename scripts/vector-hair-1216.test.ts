// @vitest-environment jsdom
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';

const root=resolve('public/like520/vector-studio');
const load=(name:string)=>import(resolve(root,name+'.js').replaceAll('\\','/'));
const json=(name:string)=>JSON.parse(readFileSync(resolve(root,name+'.json'),'utf8'));
const wisps=[10,22,23,24,28,29].map(n=>'back2_wisp'+n);
const tufts=[31,32,33,34,35].map(n=>'back1_tuft'+n);
const tail='back2_tail26';

afterEach(()=>vi.unstubAllGlobals());
async function library(){
  const {loadHair1216,applyHair1216}=await load('studioHair1216');
  const {appendCrownParts,hairShelfStyles,wearSection}=await load('hairSections');
  const base=json('shapes');
  for(const [id,h] of Object.entries<{shapes:unknown[]}>(json('wardrobeHair')))base[id]=h.shapes;
  appendCrownParts(base);
  const items=Object.keys(base).map(id=>({id,categoryKey:id.split('_')[0],name:id}));
  await loadHair1216(base,items);
  const current={...base};
  applyHair1216(current);
  const shelf=(section:string)=>hairShelfStyles(section,items,current);
  function put(project:any,section:string,id:string){
    const card=shelf(section).find((s:{id:string})=>s.id===id);
    expect(card).toBeDefined();
    wearSection(project,current,section,card);
  }
  return {base,current,shelf,put};
}

it('adds complete drawn locks, splits the revised curl, and leaves all shared legacy shapes intact',async()=>{
  const {base,current,shelf}=await library();
  const {sampleRings}=await load('curves');
  const sections={wisps,tuft:tufts,tails:[tail]};
  for(const [tab,ids] of Object.entries(sections)){
    const choices=shelf(tab).filter((card:{id:string})=>ids.includes(card.id));
    expect(choices.map((c:{id:string})=>c.id)).toEqual(ids);
    for(const {shapes:[part]} of choices){
      expect(sampleRings(part.path).flat(2).every(Number.isFinite)).toBe(true);
      expect(part.path).toContain('C');
    }
  }
  for(const id of ['back1_01','back1_04','back2_retouch4']){
    for(const original of base[id]){
      const next=current[id].find((p:{key:string})=>p.key===original.key);
      expect(next.path).not.toBe(original.path);
      expect(sampleRings(next.path).flat(2).every(Number.isFinite)).toBe(true);
    }
  }
  expect(base.back1_01).toEqual(json('shapes').back1_01);
  expect(current.back1_02).toBe(base.back1_02);
  expect(base.back2_01[0].hairTone).toBeUndefined();
  expect(current.back2_01[0].hairTone.mix).toBeCloseTo(26/85);
  for(const id of ['back2_05','back2_014']){
    expect(current[id].map((s:any)=>Math.sign(s.hairTone.mix))).toEqual([-1,-1]);
    expect(base[id][0].hairTone).toBeUndefined();
  }
});

it('restores borrowed styles from a partial pet catalog even in an older work, without migrating it',async()=>{
  const {put}=await library();
  const {readProject,newProject}=await load('geometry');
  const {loadPetAssets}=await load('vectorAssets');
  const {wornInSection}=await load('hairSections');
  vi.stubGlobal('fetch',async (url:URL)=>new Response(readFileSync(resolve(root,'pieces',url.pathname.split('/').pop()!),'utf8')));
  for(const version of [undefined,2,3]){
    const project=newProject();
    if(version!==3){delete project.earStyle;delete project.rearHairLight;}
    if(version)project.artVersion=version;else delete project.artVersion;
    put(project,'wisps',wisps[0]);
    put(project,'tails',tail);
    put(project,'tuft',tufts[1]);
    const {catalog}=await loadPetAssets(project);
    expect(catalog[wisps[1]]).toBeUndefined();
    const restored=readProject(JSON.parse(JSON.stringify(project)),catalog);
    expect(restored).toEqual(project);
    expect(wornInSection(restored,catalog,'wisps')[0].source).toBe(wisps[0]);
    expect(wornInSection(restored,catalog,'tails')[0].source).toBe(tail);
    expect(wornInSection(restored,catalog,'tuft')[0].source).toBe(tufts[1]);
  }
});

it('attaches the inner tint to the lock, warps it with both kinds of contour pins and skips hand-painted pieces',async()=>{
  const {current}=await library();
  const {hairShape,drawHairTone,svg}=await load('geometry');
  const id='back2_02';
  const original=current[id][0];
  for(const edit of [{contour:[[6,2],[0,0],[0,0],[0,0]]},
    {contourNodes:[{ring:0,at:0,dx:4,dy:3},{ring:0,at:.5,dx:0,dy:0}]}]){
    const piece=hairShape(current,id,{whole:edit},'whole');
    const root=svg('g');
    drawHairTone(root,'shade',piece,edit);
    const tone=root.querySelector('[data-hair-tone]');
    expect(tone.getAttribute('d')).not.toBe(original.hairTone.path);
    expect(tone.getAttribute('d')).not.toMatch(/NaN|Infinity/);
    expect(root.querySelector('clipPath path').getAttribute('d')).toEqual(piece.path);
    expect(tone.getAttribute('stroke')).toBeNull();
    root.replaceChildren();
    drawHairTone(root,'shade',piece,{...edit,texture:'custom'});
    expect(root.childElementCount).toBe(0);
    drawHairTone(root,'shade',piece,edit,false);
    expect(root.childElementCount).toBe(0);
    drawHairTone(root,'shade',current.back2_05[0],{},false);
    expect(root.querySelector('[data-hair-tone]')).toBeTruthy();
  }
});

it('draws tail, crown, raised side locks and tufts below the head with unique outline targets',async()=>{
  const {current,put}=await library();
  const {newProject}=await load('geometry');
  const {createPetScene}=await load('petScene');
  class Matrix{
    translate(){return this;} rotate(){return this;} scale(){return this;}
    toString(){return 'matrix(1 0 0 1 0 0)';}
  }
  vi.stubGlobal('DOMMatrix',Matrix);
  const project=newProject();
  project.figure=undefined;
  project.selected.eyes=project.selected.fronthair=project.selected.earhair=null;
  project.nose.style=project.mouthStyle='none';
  project.groupOutlines.hair=true;
  put(project,'tuft',tufts[0]);
  put(project,'wisps',wisps[3]);
  put(project,'tails',tail);
  const root=createPetScene({project,catalog:current}).scene();
  const layers=[...root.querySelectorAll('[id^="studio-back"],[data-piece="head"]')];
  expect(layers.map(n=>n.id || n.dataset.piece)).toEqual([
    'studio-back2','studio-back1','studio-back2-wisps','studio-back1-tuft','head']);
  const ids=[...root.querySelectorAll('[id]')].map(n=>n.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(layers[0].querySelector('[data-hair-tone]')).toBeTruthy();
  project.rearHairLight=false;
  expect(createPetScene({project,catalog:current}).scene().querySelector('[data-hair-tone]')).toBeNull();
});
