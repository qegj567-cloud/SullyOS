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

it('shares the refined face across bodies without moving their mounts or overwriting earlier artwork',async()=>{
  const {base,current}=await library();
  const figures=json('figureShapes');
  const {artworkForNewDesigns}=await load('studioArtworkV2');
  const {figurePath}=await load('figure');
  const {earPreview}=await load('head1216');
  const {hairMount}=await load('geometry');
  const before=artworkForNewDesigns(base,figures,3);
  const after=artworkForNewDesigns(base,figures,4);
  const head=(data:any,id:string)=>data.bodies[id].find((p:any)=>p.key==='head');
  for(const id of ['01','02']){
    const old=head(before,id),face=head(after,id);
    expect(face.bounds).toEqual(head(figures,id).bounds);
    expect(figurePath(face)).not.toBe(figurePath(old));
    expect(figurePath(face)).toBe(figurePath(head(after,'01')));
    expect(earPreview('point',undefined,face.facePath).lastElementChild.getAttribute('d')).toBe(face.facePath);
    expect(after.bodies[id].filter((p:any)=>p.key!=='head')).toEqual(before.bodies[id].filter((p:any)=>p.key!=='head'));
  }
  expect(before.catalog.back1_01).toEqual(current.back1_01);
  expect(after.catalog.back1_01).not.toEqual(before.catalog.back1_01);
  const {sampleRings}=await load('curves');
  const crown=sampleRings(after.catalog.back1_01[0].path)[0];
  const xs=crown.map(([x]:number[])=>x),ys=crown.map(([,y]:number[])=>y);
  expect(Math.max(...xs)-Math.min(...xs)).toBeCloseTo(320*1.02);
  expect(Math.min(...ys)).toBeCloseTo(44.19,1);
  expect(Math.max(...ys)).toBe(315);
  expect(after.catalog.back1_04).toEqual(before.catalog.back1_04);
  for(const version of [2,3,4,5,6,7,8,9,10,11,12,13,14,15,16])for(const category of ['fronthair','earhair','back1','back2']){
    const base={translate:vi.fn().mockReturnThis(),scale:vi.fn().mockReturnThis()};
    hairMount({artVersion:version},category,base);
    if(version>=8 && !category.startsWith('back')){
      const fringe=category==='fronthair';
      expect(base.translate.mock.calls).toEqual(fringe?[[238,46],[-238,-46]]:[[238,0],[-238,0]]);
      expect(base.scale).toHaveBeenCalledWith(.98*.98,fringe ? .97 : 1);
    }else if(version>=4 && !category.startsWith('back')){
      expect(base.translate.mock.calls).toEqual([[238,0],[-238,0]]);
      expect(base.scale).toHaveBeenCalledWith(.98,1);
    }else expect(base.scale).not.toHaveBeenCalled();
  }
});

it('v6 仅换两款头顶和中分 08 左右主片，保留原来的细发、呆毛与旧稿',async()=>{
  const {base}=await library();
  const figures=json('figureShapes');
  const {artworkForNewDesigns}=await load('studioArtworkV2');
  const {sampleRings}=await load('curves');
  const get=(v:number)=>artworkForNewDesigns(base,figures,v).catalog;
  const before=get(5),after=get(6);
  const changes:string[]=[];
  for(const id of Object.keys(before))for(const [i,part] of before[id].entries()){
    const newer=after[id][i];
    if(part.path===newer.path)continue;
    changes.push(id+'/'+part.key);
    const points=sampleRings(newer.path).flat();
    expect(points.flat().every(Number.isFinite)).toBe(true);
    if(id==='fronthair_centerpart2'){
      const [x,t,r,b]=part.bounds;
      expect(newer.bounds.slice(0,3)).toEqual([x,t,r]);
      expect((b-newer.bounds[3])*4*159.9/241).toBeCloseTo(22,0);
    }else{
      const minY=Math.min(...points.map((p:number[])=>p[1]));
      expect(minY).toBeCloseTo(id==='back1_01'?39.93:40.7,0);
    }
  }
  expect(changes.sort()).toEqual(['back1_01/whole','back1_03/crown','fronthair_centerpart2/left','fronthair_centerpart2/right']);
  expect(get(5)).toEqual(before);
});

it('头顶、六款碎发和披下来的中长发缩到 96%，保留呆毛、发束、短发与旧稿',async()=>{
  const {base}=await library();
  const {sullyHair}=await load('sullyParts');
  Object.assign(base,sullyHair);
  const {artworkForNewDesigns}=await load('studioArtworkV2');
  const {sampleRings}=await load('curves');
  const get=(v:number)=>artworkForNewDesigns(base,json('figureShapes'),v).catalog;
  const old=get(6),current=get(7),changed:string[]=[];
  for(const id of Object.keys(old))for(const [i,shape] of old[id].entries()){
    const next=current[id][i];
    if(next.path===shape.path)continue;
    changed.push(id+'/'+shape.key);
    const [l,t,r,b]=id==='back1_01'?[71.575,39.929,403.682,323.869]:shape.bounds;
    const [x,y,right,bottom]=next.bounds;
    expect((right-x)/(r-l)).toBeCloseTo(.96,5);
    expect((bottom-y)/(b-t)).toBeCloseTo(.96,5);
    const rings=sampleRings(next.path);
    expect(rings.flat(2).every(Number.isFinite)).toBe(true);
    if(id==='back1_01')expect(rings).toHaveLength(3);
    if(shape.hairTone)expect(next.hairTone.path).not.toBe(shape.hairTone.path);
    if(shape.sullyTones)expect(next.sullyTones[0].path).not.toBe(shape.sullyTones[0].path);
  }
  expect(changed.sort()).toEqual([
    'back1_01/whole','back1_02/crown','back1_03/crown','back1_04/crown','back1_sully/whole',
    ...wisps.map(id=>id+'/whole'),'back2_04/whole','back2_retouch2/whole','back2_retouch3/whole','back2_retouch4/whole',
  ].sort());
  expect(get(6)).toEqual(old);
});

it('v9 下移圆弧和六款碎发，左右耳发分别内移 3 点，尺寸、其他发片与旧稿不动',async()=>{
  const {base}=await library();
  const {sullyHair}=await load('sullyParts');
  Object.assign(base,sullyHair);
  const {artworkForNewDesigns}=await load('studioArtworkV2');
  const get=(v:number)=>artworkForNewDesigns(base,json('figureShapes'),v).catalog;
  const old=get(8),current=get(9),moved:string[]=[],ears:string[]=[];
  for(const id of Object.keys(old))for(const [i,part] of old[id].entries()){
    const next=current[id][i];
    if(next.path===part.path){
      expect(next).toEqual(part);
      continue;
    }
    const [l,t,r,b]=part.bounds;
    if(id.startsWith('earhair_')){
      ears.push(id+'/'+part.key);
      const dx=part.key==='left'?3:-3;
      const [left,top,right,bottom]=next.bounds;
      expect([top,bottom]).toEqual([t,b]);
      expect((left-l)*.98*.98).toBeCloseTo(dx,6);
      expect((right-r)*.98*.98).toBeCloseTo(dx,6);
      const shift=(path:string)=>path.replace(/(-?[\d.]+),(-?[\d.]+)/g,(_:string,x:string,y:string)=>
        Number((Number(x)+dx/(.98*.98)).toFixed(3))+','+Number(y));
      expect(next.path).toBe(shift(part.path));
      if(part.sullyTones)expect(next.sullyTones.map((s:any)=>s.path)).toEqual(part.sullyTones.map((s:any)=>shift(s.path)));
      continue;
    }
    moved.push(id+'/'+part.key);
    expect(next.bounds).toEqual([l,t+3,r,b+3]);
    const shifted=part.path.replace(/,(-?[\d.]+)/g,(_:string,y:string)=>','+Number((Number(y)+3).toFixed(3)));
    expect(next.path).toBe(shifted);
  }
  expect(moved.sort()).toEqual(['back1_01',...wisps].map(id=>id+'/whole').sort());
  expect(ears.sort()).toEqual(['01','02','03','04','05','sully'].flatMap(n=>['left','right'].map(side=>'earhair_'+n+'/'+side)));
  expect(get(8)).toEqual(old);
});

it('v11 只将圆弧头顶从顶部压低 2%，底边、宽度和其余发片保持原位',async()=>{
  const {base}=await library();
  Object.assign(base,(await load('sullyParts')).sullyHair);
  const {artworkForNewDesigns}=await load('studioArtworkV2');
  const figures=json('figureShapes');
  const get=(version:number)=>artworkForNewDesigns(base,figures,version);
  const old=get(10),current=get(11);
  expect(current.bodies).toEqual(old.bodies);
  const part=old.catalog.back1_01[0],next=current.catalog.back1_01[0];
  const [l,t,r,b]=part.bounds;
  expect(next.bounds).toEqual([l,expect.closeTo(b-(b-t)*.98,6),r,b]);
  const coords=(d:string)=>Array.from(d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g),m=>[+m[1],+m[2]]);
  const from=coords(part.path),to=coords(next.path);
  expect(to.length).toBeGreaterThan(0);
  expect(to.map(p=>p[0])).toEqual(from.map(p=>p[0]));
  for(const [i,[,y]] of to.entries())expect(y).toBeCloseTo(b+(from[i][1]-b)*.98,2);
  expect({...current.catalog,back1_01:old.catalog.back1_01}).toEqual(old.catalog);
  expect(get(10).catalog.back1_01).toEqual(old.catalog.back1_01);
});

it.each([13,14,15,16])('v%i 初始圆弧等于 v12 试样的 99% × 98% 和下移 4 格，换回、存取不叠加微调',async artVersion=>{
  const {base,put}=await library();
  const {newProject,readProject,hairShape}=await load('geometry');
  const {artworkForNewDesigns}=await load('studioArtworkV2');
  const get=(v:number)=>artworkForNewDesigns(base,json('figureShapes'),v).catalog;
  const legacy=get(12),current=get(artVersion);
  const old=legacy.back1_01[0],next=current.back1_01[0];
  const [l,t,r,b]=old.bounds,cx=(l+r)/2,cy=t+.23*(b-t);
  const x=(u:number)=>cx+(u-cx)*.99,y=(v:number)=>cy+(v-cy)*.98+4;
  expect(next.bounds).toEqual([x(l),y(t),x(r),y(b)]);
  const path=old.path.replace(/(-?[\d.]+),(-?[\d.]+)/g,(_:string,u:string,v:string)=>
    Number(x(+u).toFixed(3))+','+Number(y(+v).toFixed(3)));
  expect(next.path).toBe(path);
  const work={...newProject(),artVersion},initial=JSON.stringify(work);
  const saved={...work,artVersion:12,edits:{...work.edits,back1_01:{whole:{width:99,height:98,y:4}}}};
  put(work,'crown','back1_02');
  put(work,'crown','back1_01');
  for(const json of [initial,JSON.stringify(work)]){
    const project=readProject(JSON.parse(json),current);
    expect(project.artVersion).toBe(artVersion);
    expect(project.selected.back1).toBe('back1_01');
    const edits=project.edits.back1_01 || {};
    expect(Object.keys(edits.whole || {}).filter(k=>['width','height','y'].includes(k))).toEqual([]);
    expect(hairShape(current,'back1_01',edits,'whole').path).toBe(path);
  }
  const reopened=readProject(JSON.parse(JSON.stringify(saved)),current);
  expect(reopened.artVersion).toBe(12);
  expect(reopened.edits.back1_01).toEqual(saved.edits.back1_01);
  expect(get(12).back1_01).toEqual(legacy.back1_01);
});

it.each([13,14])('v%i 较上一版只将斜分与齐刘海的左右发窝各下移三格，保留其他前发及配色',async version=>{
  const {base}=await library();
  const {artworkForNewDesigns}=await load('studioArtworkV2');
  const get=(v:number)=>artworkForNewDesigns(base,json('figureShapes'),v).catalog;
  const old=get(version-1),current=get(version),changes=[];
  for(const id of Object.keys(old).filter(id=>id.startsWith('fronthair_'))){
    for(const [i,s] of old[id].entries()){
      const next=current[id][i];
      if(s.path===next.path){expect(next).toEqual(s);continue;}
      changes.push(id+'/'+s.key);
      const [l,t,r,b]=s.bounds;
      const path=s.path.replace(/(-?[\d.]+),(-?[\d.]+)/g,(_:string,x:string,y:string)=>Number(x)+','+Number((+y+3).toFixed(3)));
      expect(next).toEqual({...s,bounds:[l,t+3,r,b+3],path});
    }
  }
  expect(changes.sort()).toEqual(['fronthair_01','fronthair_02'].flatMap(id=>[id+'/root-left',id+'/root-right']));
});

it('v15 斜分与齐刘海发窝默认微调高低为 10，复用 v14 轮廓并保留手调、借用和贴图',async()=>{
  const {base}=await library();
  const {newProject,readProject,effectiveEdit,placementDefaults}=await load('geometry');
  const {artworkForNewDesigns}=await load('studioArtworkV2');
  const get=(v:number)=>artworkForNewDesigns(base,json('figureShapes'),v).catalog;
  const old=get(14),catalog=get(15),work={...newProject(),artVersion:15};
  for(const id of ['fronthair_01','fronthair_02']){
    expect(catalog[id]).toEqual(old[id]);
    for(const key of ['root-left','root-right']){
      expect(effectiveEdit(work,id,key)).toEqual({y:10});
      expect(placementDefaults(work,id,key,{y:0}).y).toBe(10);
      expect(effectiveEdit({...work,artVersion:14},id,key)).toEqual({});
      expect(effectiveEdit(work,id,key,{texture:'custom'})).toEqual({texture:'custom'});
    }
    expect(effectiveEdit(work,id,'center')).toEqual({});
    expect(work.edits[id]).toBeUndefined();
  }
  const borrowed={source:'fronthair_02',shapeKey:'root-right',x:-4};
  work.edits.fronthair_03={'extra-1':borrowed};
  work.edits.fronthair_01={'root-left':{y:0,angle:8},'root-right':{y:17}};
  const saved=JSON.stringify(work),restored=readProject(JSON.parse(saved),catalog);
  expect(effectiveEdit(restored,'fronthair_03','extra-1')).toEqual({...borrowed,y:10});
  expect(effectiveEdit(restored,'fronthair_01','root-left')).toEqual({y:0,angle:8});
  expect(effectiveEdit(restored,'fronthair_01','root-right')).toEqual({y:17});
  expect(restored.edits).toEqual(JSON.parse(saved).edits);
});

it('v16 前发发窝渐变只在阴影与主色间过渡，保留分色、贴图、旧作和后发',async()=>{
  const {base}=await library();
  const {artworkForNewDesigns}=await load('studioArtworkV2');
  const {hairFill,svg}=await load('geometry');
  const figures=json('figureShapes');
  const old=artworkForNewDesigns(base,figures,15).catalog;
  const next=artworkForNewDesigns(base,figures,16).catalog;
  function colors(shape:any,color:string,mode='darkTop',gradientStrength=70){
    const group:SVGGElement=svg('g');
    const fill=hairFill(group,'test',shape,color,mode,{gradientStrength});
    const stops=Array.from(group.querySelectorAll('stop'),s=>s.getAttribute('stop-color')!);
    return stops.length?stops:[fill];
  }
  for(const id of ['fronthair_01','fronthair_02','fronthair_05','fronthair_07','fronthair_centerpart2']){
    const roots=next[id].filter((p:any)=>p.key.startsWith('root-'));
    expect(roots).toHaveLength(id==='fronthair_centerpart2'?3:2);
    for(const root of roots){
      expect(hairFill(null,'',root,'#804020','flat')).toBe('#5e2f17');
      for(const edit of [{explicitTint:true},{texture:'custom'},{highlight:'custom'}]){
        expect(hairFill(null,'',root,'#804020','flat',edit)).toBe('#804020');
      }
      for(const mode of ['darkTop','lightTop'])for(const amount of [70,100]){
        const stops=colors(root,'#804020',mode,amount);
        expect(new Set(stops).size).toBeGreaterThan(1);
        expect(stops).toContain('#5e2f17');
        for(const color of stops){
          const channels=color.slice(1).match(/../g).map((v:string)=>parseInt(v,16));
          expect(channels.every((n:number,i:number)=>n>=[94,47,23][i] && n<=[128,64,32][i])).toBe(true);
        }
        expect(new Set(colors(root,'#000000',mode,amount))).toEqual(new Set(['#000000']));
        const css=colors(root,'var(--hair-preview)',mode,amount).join(' ');
        expect(css).toContain('color-mix(');
        expect(css).toContain('var(--hair-preview)');
        expect(css).not.toMatch(/white|#fff/i);
      }
    }
  }
  for(const part of [old.fronthair_01,old.back2_retouch5,next.back2_retouch5]){
    expect(colors(part.find((p:any)=>p.key==='root-left'),'#000000')).toContain('#5d5d5d');
  }
});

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
  for(const version of [undefined,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]){
    const project=newProject();
    if(!version || version<3){delete project.earStyle;delete project.rearHairLight;}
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

it('双螺旋卷的两侧暗面跟随新作品染发，借用发片、单独上色和旧作品各自保留颜色',async()=>{
  const {base}=await library();
  const {applyHair1216}=await load('studioHair1216');
  const {hairShape,hairFill,svg}=await load('geometry');
  const id='back2_retouch5',owner=wisps[0];
  const modern={...base},previous={...base};
  applyHair1216(modern,10);
  applyHair1216(previous,9);
  for(const side of ['left','right']){
    const key='root-'+side;
    const borrowed={'extra-1':{source:id,shapeKey:key}};
    const shade=hairShape(modern,owner,borrowed,'extra-1');
    expect(hairFill(null,'',shade,'#a8a8a8','flat')).toBe('#858585');
    expect(hairFill(null,'',hairShape(modern,id,{},side),'#a8a8a8','flat')).toBe('#a8a8a8');
    for(const data of [base,previous]){
      expect(hairFill(null,'',hairShape(data,id,{},key),'#a8a8a8','flat')).toBe('#a8a8a8');
    }
    for(const edit of [{explicitTint:true},{texture:'custom'},{highlight:'custom'}]){
      expect(hairFill(null,'',shade,'#745048','flat',edit)).toBe('#745048');
    }
    const gradient=svg('g');
    hairFill(gradient,'test',shade,'#745048','darkTop',{gradientStrength:50});
    expect(gradient.querySelector('stop:last-child').getAttribute('stop-color')).toBe('#5c3f39');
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

async function rearScene(){
  const {current,put}=await library();
  const {newProject}=await load('geometry');
  const {createPetScene}=await load('petScene');
  class Matrix{
    translate(){return this;} rotate(){return this;} scale(){return this;} multiply(){return this;}
    inverse(){return this;}
    toString(){return 'matrix(1 0 0 1 0 0)';}
  }
  vi.stubGlobal('DOMMatrix',Matrix);
  const project=newProject();
  expect(project.artVersion).toBe(16);
  project.figure=undefined;
  project.selected.eyes=project.selected.fronthair=project.selected.earhair=null;
  project.nose.style=project.mouthStyle='none';
  project.groupOutlines.hair=true;
  put(project,'tuft',tufts[0]);
  const draw=()=>createPetScene({project,catalog:current}).scene();
  const order=(root:DocumentFragment)=>Array.from(root.querySelectorAll('[id^="studio-back"],[data-piece="head"]'),n=>n.id || n.getAttribute('data-piece'));
  return {project,put,draw,order,current};
}

it('preserves the v3 stacking order and keeps outline targets unique',async()=>{
  const {project,put,draw,order}=await rearScene();
  project.artVersion=3;
  expect(order(draw())).toEqual(['studio-back1','head']);
  put(project,'wisps',wisps[3]);
  put(project,'tails',tail);
  const root=draw();
  expect(order(root)).toEqual([
    'studio-back2','studio-back1','studio-back2-wisps','studio-back1-tuft','head']);
  const ids=[...root.querySelectorAll('[id]')].map(n=>n.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(root.querySelector('#studio-back2 [data-hair-tone]')).toBeTruthy();
  project.rearHairLight=false;
  expect(draw().querySelector('[data-hair-tone]')).toBeNull();
});

it('puts all independent tufts first in v4, with and without other hair planes',async()=>{
  const {project,current,put,draw,order}=await rearScene();
  const behind='studio-back1-tuft';
  expect(order(draw())).toEqual([behind,'studio-back1','head']);
  put(project,'tails',tail);
  expect(order(draw())).toEqual([behind,'studio-back2','studio-back1','head']);
  put(project,'wisps',wisps[3]);
  project.edits.back1_01['extra-9']={source:tufts[4],shapeKey:'tuft',x:10,visible:true};
  const scene=draw();
  expect(order(scene)).toEqual([behind,'studio-back2','studio-back1','studio-back2-wisps','head']);
  expect(scene.querySelectorAll('[data-rear-tuft] > [data-piece]')).toHaveLength(2);
  expect(scene.querySelector('[data-rear-tuft]').dataset.hairOwner).toBe('back1');
  const ids=[...scene.querySelectorAll('[id]')].map(n=>n.id);
  expect(new Set(ids).size).toBe(ids.length);
  const {wearSection}=await load('hairSections');
  wearSection(project,current,'tails',null);
  expect(order(draw())).toEqual([behind,'studio-back2','studio-back1','studio-back2-wisps','head']);
  wearSection(project,current,'tuft',null);
  expect(draw().querySelector('[data-rear-tuft]')).toBeNull();
});
