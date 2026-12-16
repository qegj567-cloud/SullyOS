import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {writePsdBuffer} from 'ag-psd';

const load=(path:string)=>import(resolve(path).replaceAll('\\','/'));
const studio='public/like520/vector-studio/';

it('seeds the midpoint skin on fresh bodies only and keeps the same tone across body changes',async()=>{
  const {readFileSync}=await import('node:fs');
  const catalog=JSON.parse(readFileSync(studio+'shapes.json','utf8'));
  const figures=JSON.parse(readFileSync(studio+'figureShapes.json','utf8'));
  const {newProject,readProject}=await load(studio+'geometry.js');
  const {newFigure,switchProjectBody,setSkinTone}=await load(studio+'figure.js');
  const {eyeColor}=await load(studio+'eyes.js');
  const {skinTones}=await load(studio+'mobileWorkbench.js');
  expect(skinTones.slice(0,3)).toEqual([['初雪','#fff5ee'],['奶杏','#ffefe5'],['原色','#ffe8dc']]);
  const fresh=newProject();
  const switched=switchProjectBody(figures,fresh,'02');
  expect(switched.figure).toEqual(newFigure('02'));
  for(const work of [fresh,switched]){
    const {body,edits}=work.figure;
    for(const part of figures.bodies[body])expect(edits[body+':'+part.key].color).toBe('#ffefe5');
    expect(readProject(JSON.parse(JSON.stringify(work)),catalog).figure.edits).toEqual(edits);
  }
  const lid={key:'left-lid'};
  const old=readProject({...fresh,figure:{...fresh.figure,edits:{}}},catalog);
  expect(old.figure.edits).toEqual({});
  expect(eyeColor(lid,{},old)).not.toBe(eyeColor(lid,{},fresh));
  const dyed={...fresh,figure:setSkinTone(figures,fresh.figure,'#ffe8dc')};
  expect(eyeColor(lid,{},dyed)).toBe(eyeColor(lid,{},old));
  expect(newFigure('original').edits).toEqual({});
});

it('isolates the new root tint and starter eyes from old designs, textures and manual dyes',async()=>{
  const {readFileSync}=await import('node:fs');
  const catalog=JSON.parse(readFileSync(studio+'shapes.json','utf8'));
  const {artworkForNewDesigns}=await load(studio+'studioArtworkV2.js');
  const {appendCrownParts}=await load(studio+'hairSections.js');
  const {hairFill,newProject,readProject}=await load(studio+'geometry.js');
  const fresh=newProject();
  expect(fresh.figure.body).toBe('01');
  expect(fresh.edits.eyes_01['left-iris']).toMatchObject({shine:'dot',color:'#916551'});
  const png='data:image/png;base64,AAAA';
  const old={
    format:fresh.format,version:16,figure:fresh.figure,
    selected:{...fresh.selected,back1:'back1_02'},
    artwork:{earhair:{selected:0,items:[{name:'my art',png,bounds:[0,0,25,25],mount:[1,0,0,1,13,-4]}]}},
    edits:{fronthair_01:{left:{color:'#6a2112'},'root-left':{texture:png}},eyes_01:{'left-white':{x:7}}},
  };
  const baseline=readProject(old,catalog);
  const library={...catalog};
  appendCrownParts(library);
  const revised=artworkForNewDesigns(library,{bodies:{}}).catalog;
  const restored=readProject(old,revised);
  expect(restored).toEqual(baseline);
  expect(restored.artVersion).toBeUndefined();
  expect(restored.artwork).toEqual(old.artwork);
  expect(restored.edits.eyes_01).toEqual(old.edits.eyes_01);
  expect(readProject(JSON.parse(JSON.stringify(fresh)),revised).edits).toEqual(fresh.edits);
  const root=(data:any)=>data.fronthair_01.find((s:any)=>s.key==='root-left');
  const paint=(data:any,edit={})=>hairFill(null,'root',root(data),'#b47864','flat',edit);
  expect(paint(catalog)).toBe('#b47864');
  expect(paint(revised)).toBe('#845849');
  for(const edit of [{explicitTint:true},{texture:png},{highlight:png}])expect(paint(revised,edit)).toBe(paint(catalog,edit));
});

// A small analytic mask can detect stair-stepped polylines and lost holes
// without including the artist's layered PSD in the application.
function oval(name:string,left:number,top:number,w:number,h:number,hole=false){
  const data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const r=Math.hypot((x+.5)*2/w-1,(y+.5)*2/h-1);
    data[4*(y*w+x)+3]=255*h/2*Math.min(1-r,hole?r-.45:1);
  }
  return {name,left,top,imageData:{width:w,height:h,data}};
}

it('fits smooth, editable layers in the original head mount and leaves the V1 catalog intact',async()=>{
  const {convertStudioArtwork}=await load('scripts/studio-artwork-v2.mjs');
  const {applyStudioArtworkV2}=await load(studio+'studioArtworkV2.js');
  const {studioPaths}=await load(studio+'studioArtworkV2.paths.js');
  const {figurePath}=await load(studio+'figure.js');
  const bytes=writePsdBuffer({width:2048,height:2048,children:[
    oval('头部 · head',600,280,800,640),
    {name:'前发 01 · fronthair_01',hidden:true,children:[oval('中片 · center',818,194,280,426,true)]},
  ]});
  const {paths,report}=convertStudioArtwork(bytes);
  expect(report).toHaveLength(2);
  for(const row of report){
    expect(Number(row.fitted)).toBeGreaterThan(.98);
    expect(row.curves).toBeLessThan(40);
  }
  expect(paths.hair.fronthair_01.center.path.match(/M/g)).toHaveLength(2);
  const originalHead={key:'head',bounds:[128.5,29.95,338.45,189.85],rings:[],smooth:true};
  const originalBodies={'01':[originalHead],'02':[originalHead]};
  const figures={bodies:originalBodies};
  const originalHair=[{key:'center',path:'old',color:'#aaaaaa'},{key:'left',path:'keep'}];
  const catalog={fronthair_01:originalHair};
  const previous={...studioPaths};
  try{
    Object.assign(studioPaths,paths);
    applyStudioArtworkV2(catalog,figures);
    for(const id of ['01','02'] as const){
      const rendered=figures.bodies[id][0];
      expect(rendered.bounds).toEqual(originalHead.bounds);
      expect(figurePath(rendered,{})).toBe(paths.head);
      expect(originalBodies[id][0].rings).toEqual([]);
    }
    expect(catalog.fronthair_01[0]).toMatchObject({color:'#aaaaaa',path:paths.hair.fronthair_01.center.path});
    expect(catalog.fronthair_01[1]).toBe(originalHair[1]);
    expect(originalHair[0].path).toBe('old');
  }finally{Object.assign(studioPaths,previous);}
});
