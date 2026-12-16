// @vitest-environment jsdom
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {afterEach, expect, it, vi} from 'vitest';

const studio = resolve('public/like520/vector-studio');
const load = (name: string) => import(resolve(studio, name + '.js').replaceAll('\\', '/'));

// jsdom has no SVG geometry engine. Keep the real paint, clipping, asset
// loading and XML serialization paths, ignoring placement for this test.
class Matrix {
  a=1; b=0; c=0; d=1; e=0; f=0;
  translate(){return this;}
  scale(){return this;}
  rotate(){return this;}
  multiply(){return this;}
  inverse(){return this;}
  transformPoint(point: DOMPoint){return point;}
  toString(){return 'matrix(1 0 0 1 0 0)';}
}
class Point {
  constructor(public x: number, public y: number) {}
  matrixTransform(){return this;}
}

afterEach(() => {vi.restoreAllMocks();vi.unstubAllGlobals();});

function mockStudio() {
  vi.stubGlobal('DOMMatrix', Matrix);
  vi.stubGlobal('DOMPoint', Point);
  const png = readFileSync('public/room3d/face/highlight-original-02.png');
  const highlight = vi.fn(async () => new Blob([new Uint8Array(png)], {type:'image/png'}));
  vi.stubGlobal('fetch', async (url: URL | string) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/room3d/face/highlight-original-02.png')) return {ok:true, blob:highlight};
    const data = readFileSync(resolve(studio, 'pieces', path.split('/').pop()!), 'utf8');
    return {ok:true, json:async () => JSON.parse(data)};
  });
  return {highlight, png};
}

it.each([false, true])('keeps brown irises and embeds both original highlights from older looks in thumbnail and sticker SVGs (dog ears %s)', async ears => {
  const {highlight, png} = mockStudio();
  const {newProject} = await load('geometry');
  const {exportPetThumbnail, stickerLayers} = await load('petRuntime');
  const project = newProject();
  delete project.artVersion;
  project.figure.body = '01';
  if (ears) project.figure.clothes.headwear = 'cloth-120';
  const iris = {color:'#946c4e', irisArt:'arc', shine:'02'};
  project.edits.eyes_01 = {'left-iris':{...iris, source:'eyes_02'}, right:{frame:'eyes_03'}, 'right-iris':iris};

  // Stop at the canvas boundary and inspect the actual image document.
  let thumbnail = '';
  const serialize = XMLSerializer.prototype.serializeToString;
  vi.spyOn(XMLSerializer.prototype, 'serializeToString').mockImplementationOnce(function(this: XMLSerializer, root: Node) {
    thumbnail = serialize.call(this, root);
    throw Error('jsdom cannot rasterize SVG');
  });
  Object.defineProperty(SVGSVGElement.prototype, 'getScreenCTM', {configurable:true, value:()=>null});
  try {
    await exportPetThumbnail(project, {optional:true});
  } finally {
    Reflect.deleteProperty(SVGSVGElement.prototype, 'getScreenCTM');
  }
  const {sources, eyeColors} = await stickerLayers(project);
  expect(eyeColors).toEqual([iris.color, iris.color]);
  expect(highlight).toHaveBeenCalledTimes(2); // Once per export, shared by both eyes.
  for (const xml of [thumbnail, sources.eyes]) {
    const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
    for (const side of ['left', 'right']) {
      const paint = doc.querySelector(`[data-piece="${side}-iris"] [data-iris-paint]`)!;
      expect(Array.from(paint.children, p => p.getAttribute('fill'))).toEqual([iris.color, '#38291e', '#cab6a7']);
      const shine = doc.querySelector(`[data-eye-shine="${side}"] image`)!;
      expect(shine.getAttribute('href')).toBe('data:image/png;base64,' + png.toString('base64'));
    }
  }
});

it('uses the revised curves and self-contained glints only on new looks', async () => {
  const {highlight}=mockStudio();
  const {newProject,readProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const {eyePart,eyeColor,drawEyes,eyePreview}=await load('eyes');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const project=newProject();
  expect(project.artVersion).toBe(16);
  const old={...project};
  delete old.artVersion;
  const reference=catalog.eyes_01.find((s:any)=>s.key==='left-iris');
  const current=eyePart(catalog,'eyes_01',{},'left-iris',project).shape;
  expect(current.path).not.toEqual(reference.path);
  expect(eyePart(catalog,'eyes_01',{},'left-iris',readProject(old,catalog)).shape).toBe(reference);
  for(const id of ['eyes_01','eyes_02','eyes_03','eyes_05','eyes_06','eyes_07']){
    for(const side of ['left','right']){
      const [l,t,r,b]=eyePart(catalog,id,{},side+'-iris',project).shape.bounds;
      expect((l+r)/2).toBeCloseTo(side==='left'?180:295,1);
      expect((t+b)/2).toBeCloseTo(269,1);
    }
  }
  const layer=(kind:string)=>eyePart(catalog,'eyes_01',{},'left-'+kind,project).shape;
  project.hairColor='#22beff';
  expect(eyeColor(layer('upper'),{},project)).toBe('#48302d');
  expect(eyeColor(layer('lower'),{},project)).toBe('#48302d');
  expect(eyeColor(layer('brow'),{},project)).toBe(project.hairColor);
  const originalTone=eyeColor(layer('lid'),{},project);
  project.figure.edits['01:head']={color:'#995544'};
  expect(eyeColor(layer('lid'),{},project)).not.toBe(originalTone);
  expect(eyeColor(layer('lid'),{color:'#445566'},project)).toBe('#445566');
  const white=(edits:any)=>drawEyes('eyes_01',catalog,edits,null,project.hairColor,{},project)
    .querySelector('[data-piece="left-white"] path')?.getAttribute('d');
  expect(white({})).toBeTruthy();
  expect(white({'left-upper':{source:'eyes_03'}})).not.toBe(white({}));
  expect(white({'left-upper':{source:'eyes_04'}})).toBeUndefined();
  expect(white({'left-iris':{x:15},'left-white':{visible:false}})).toBe(white({}));
  const cards=['eyes_01','eyes_02','eyes_03'].map(id=>eyePreview(catalog,id,'left-iris',project));
  const ids=cards.flatMap(card=>Array.from(card.querySelectorAll('[id]'),(node:any)=>node.id));
  expect(ids.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
  const iris={color:'#764638',shine:'02'};
  project.edits.eyes_01={'left-iris':iris,'right-iris':iris};
  const {sources}=await stickerLayers(project);
  expect(sources.eyes).not.toContain('<image');
  expect(sources.eyes).toContain('data-eye-shine="left"');
  expect(sources.eyes).toContain('data-eye-shine="right"');
  expect(highlight).not.toHaveBeenCalled();
});

it('aligns the new lids behind the lashes and mirrors built-in highlights inwards from the lash edge',async()=>{
  mockStudio();
  const {newProject,originalShines,shineNames}=await load('geometry');
  const {eyeLights}=await load('drawnFinishes');
  const {eyePart,drawEyes,eyePreview,createSullyEyes}=await load('eyes');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  catalog.eyes_sully=createSullyEyes();
  const project=newProject();
  for(const id of Object.keys(catalog).filter(id=>/^eyes_0/.test(id))){
    const [l,t,r,b]=eyePart(catalog,id,{},'left-lid',project).shape.bounds;
    expect(Math.abs((l+r)/2-189)).toBeLessThan(1);
    expect(Math.abs((t+b)/2-239)).toBeLessThan(1);
  }
  const draw=(iris:object,upper='eyes_01')=>drawEyes('eyes_01',catalog,{
    'left-iris':iris,'right-iris':iris,'left-upper':{source:upper},'right-upper':{source:upper},
  },null,project.hairColor,{},project);
  const pose=(root:Element,side:string)=>{
    const node=root.querySelector('[data-eye-shine="'+side+'"] > g')!;
    return node.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number);
  };
  for(const shine of [...originalShines,...Object.keys(shineNames),...Object.keys(eyeLights)]){
    const root=draw({shine});
    const layers=Array.from(root.querySelectorAll('[data-piece]'),(el:any)=>el.dataset.piece);
    expect(layers.indexOf('left-lid')).toBeGreaterThan(-1);
    expect(layers.indexOf('left-lid')).toBeLessThan(layers.indexOf('left-upper'));
    const [lx,ly,,sx]=pose(root,'left'),[rx,ry,,tx]=pose(root,'right');
    expect(lx).toBeGreaterThan(180);
    expect(rx+lx).toBeCloseTo(475);
    expect(ly).toBeCloseTo(ry);
    expect(sx).toBeCloseTo(-tx);
    expect(pose(eyePreview(catalog,shine,'left-shine',project),'left')).toEqual(pose(root,'left'));
    if(originalShines.includes(shine)){
      const anchor=root.querySelector('[data-eye-shine="left"] path')!.getAttribute('transform')!;
      const offset=Number(anchor.match(/-?[\d.]+/g)![1]);
      // The lash rim is near 262 in 01. 03 is several pixels higher.
      expect(Math.abs(ly+offset*sx-263)).toBeLessThan(1);
      expect(pose(draw({shine},'eyes_03'),'left')[1]).toBeLessThan(ly-3);
      if(['05','06'].includes(shine))expect(-2*offset).toBeGreaterThanOrEqual(24);
    }
  }
  const [x,y]=pose(draw({shine:'05'}),'left');
  const moved=pose(draw({shine:'05',shineIn:2,shineY:3,shineSize:120}),'left');
  expect(moved).toEqual([x+2,y+3,0,1.2,1.2]);
  const custom='data:image/png;base64,AAAA';
  const image=draw({highlight:custom}).querySelector('[data-eye-shine="left"] image');
  expect(image.getAttribute('href')).toBe(custom);
  expect(image.parentNode.getAttribute('transform')).toContain('translate(180 269)');
});

it('只隐藏眼睛时保留眉毛、嘴巴、鼻子和面饰，反向隐藏仍能显示眼睛', async () => {
  mockStudio();
  const {newProject,setHiddenFeatures}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const project=newProject();
  project.figure.body='01';
  project.figure.clothes.face='cloth-111';
  setHiddenFeatures(project,{eyes:true,private:true,mouth:'true'});
  expect(project.hiddenFeatures).toEqual({eyes:true});
  const {sources}=await stickerLayers(JSON.parse(JSON.stringify(project)));
  expect(sources).not.toHaveProperty('eyes');
  expect(sources.brows).toContain('left-brow');
  expect(sources.mouth).toContain('data-category="mouth"');
  expect(sources.skin).toContain('data-category="nose"');
  expect(sources.faceWear).toContain('cloth-111:whole');
  setHiddenFeatures(project,{mouth:true,nose:true,brows:true,effects:true});
  const reverse=(await stickerLayers(project)).sources;
  expect(reverse.eyes).toContain('left-iris');
  expect(reverse.eyes).toContain('data-hide-effects');
  expect(reverse.skin).not.toContain('data-category="nose"');
  expect(reverse).not.toHaveProperty('mouth');
  expect(reverse).not.toHaveProperty('brows');
  setHiddenFeatures(project,{eyes:true,brows:true,nose:true,mouth:true,effects:true});
  expect(project.hideFace).toBe(true);
  expect(project.hiddenFeatures).toBeUndefined();
  setHiddenFeatures(project,{eyes:true,brows:true,nose:true,effects:true});
  const mouthOnly=(await stickerLayers(JSON.parse(JSON.stringify(project)))).sources;
  expect(mouthOnly.mouth).toContain('data-category="mouth"');
  expect(mouthOnly).not.toHaveProperty('eyes');
  expect(mouthOnly).not.toHaveProperty('brows');
  expect(mouthOnly.skin).not.toContain('data-category="nose"');
  setHiddenFeatures(project,{});
  expect(project.hideFace).toBe(false);
  expect((await stickerLayers(project)).sources.eyes).toContain('left-iris');
});

it('hides built-in and uploaded features without losing a mask or changing the original eyes', async () => {
  mockStudio();
  const {newProject} = await load('geometry');
  const {stickerLayers} = await load('petRuntime');
  const project = newProject();
  expect(project.hideFace).toBe(false);
  project.figure.body = '01';
  project.figure.clothes.face = 'cloth-111';
  const before = await stickerLayers(project);
  expect(before.sources.eyes).toContain('data-eye=');
  expect(before.sources.skin).toContain('data-category="nose"');
  const png = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 0h8v8z"/></svg>');
  const image = {name:'五官', png, bounds:[0,0,8,8], mount:[1,0,0,1,0,0]};
  const shelf = {items:[image], selected:0};
  const art={eyes:shelf,mouth:shelf};
  const noEyes=(await stickerLayers({...project,hiddenFeatures:{eyes:true},artwork:art})).sources;
  expect(noEyes).not.toHaveProperty('eyes');
  expect(noEyes.mouth).toContain('data-artwork="mouth"');
  const noMouth=(await stickerLayers({...project,hiddenFeatures:{mouth:true},artwork:art})).sources;
  expect(noMouth).not.toHaveProperty('mouth');
  expect(noMouth.eyes).toContain('data-artwork="eyes"');
  for (const artwork of [{}, {eyes:shelf, mouth:shelf}]) {
    const {sources} = await stickerLayers({...project, hideFace:true, artwork});
    expect(sources.faceWear).toContain('cloth-111:whole');
    expect(sources.skin).not.toContain('data-category="nose"');
    for (const key of ['eyes','brows','mouth']) expect(sources).not.toHaveProperty(key);
  }
  const restored = await stickerLayers({...project, hideFace:'true'});
  expect(restored.sources.eyes).toEqual(before.sources.eyes);
});

it.each(['cross','ink-cross'])('v6 的 %s 十字向下延长，保留上沿、预览和旧稿',async shine=>{
  mockStudio();
  const {drawEyes,eyePreview}=await load('eyes');
  const {newProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const work=newProject(),slots=work.edits.eyes_01;
  for(const side of ['left','right'])slots[side+'-iris'].shine=shine;
  const draw=(artVersion:number)=>drawEyes('eyes_01',catalog,slots,null,work.hairColor,{},{...work,artVersion});
  const old=draw(5),updated=draw(6),{sources}=await stickerLayers(work);
  for(const side of ['left','right']){
    const select='[data-eye-shine="'+side+'"] > g';
    const measure=(root:Element)=>{
      const group=root.querySelector(select)!;
      const [,y,,,scale]=group.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number);
      const mark=group.querySelector('path')!;
      const transform=mark.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number);
      const half=Math.abs(transform.at(-1)!)*scale;
      return {top:y-half,height:half*2,path:mark.getAttribute('d')};
    };
    const before=measure(old),after=measure(updated);
    expect(after.top).toBeCloseTo(before.top,4);
    expect(after.height).toBeGreaterThanOrEqual(before.height*1.49);
    expect(after.path).not.toBe(before.path);
    expect(measure(eyePreview(catalog,shine,side+'-shine',work))).toEqual(after);
    expect(measure(draw(5))).toEqual(before);
    expect(sources.eyes).toContain(after.path);
  }
});

it('v11 只收拢眼珠 06 下缘，预览和导出一致，保留上缘、旧稿、05 和手绘眼珠',async()=>{
  mockStudio();
  const {newProject,readProject}=await load('geometry');
  const {eyePart,eyePreview}=await load('eyes');
  const {stickerLayers}=await load('petRuntime');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const project=newProject(),slots=project.edits.eyes_01;
  for(const side of ['left','right'])Object.assign(slots[side+'-iris'],{source:'eyes_06',shineX:4,shineY:3});
  const restored=readProject(JSON.parse(JSON.stringify(project)),catalog);
  expect(restored).toEqual(project);
  const {sources}=await stickerLayers(restored);
  for(const side of ['left','right']){
    const key=side+'-iris';
    const iris=(artVersion:number,source='eyes_06',texture?:string)=>
      eyePart(catalog,'eyes_01',{[key]:{source,texture}},key,{artVersion}).shape;
    const old=iris(10),current=iris(11);
    expect(current.bounds).toEqual(old.bounds);
    expect(current.path.split('C').slice(0,3)).toEqual(old.path.split('C').slice(0,3));
    expect(current.path).toContain(side==='left'?'194,293 183,293':'281,293 292,293');
    expect(iris(11,'eyes_06','paint')).toBe(old);
    expect(iris(11,'eyes_05')).toBe(iris(10,'eyes_05'));
    expect(iris(10)).toBe(old);
    const card=eyePreview(catalog,'eyes_06',key,project);
    expect(card.querySelector('[data-piece="'+key+'"] > path').getAttribute('d')).toBe(current.path);
    expect(sources.eyes).toContain(current.path);
  }
});

it('仅新版内置上睫毛 06 加厚加长，混搭、旧稿与上传图不串用轮廓',async()=>{
  mockStudio();
  const {newProject}=await load('geometry');
  const {eyePart,drawEyes,eyePreview}=await load('eyes');
  const {stickerLayers}=await load('petRuntime');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const work=newProject(),slots=work.edits.eyes_01;
  const layer=(key:string,artVersion:number,texture?:string,source='eyes_06')=>
    eyePart(catalog,'eyes_01',{[key]:{source,texture}},key,{artVersion}).shape;
  for(const side of ['left','right']){
    const key=side+'-upper';
    slots[key]={source:'eyes_06'};
    const old=layer(key,4),updated=layer(key,5),thick=layer(key,6);
    for(const axis of [0,1]){
      const span=({bounds:b}: {bounds:number[]})=>b[axis+2]-b[axis];
      const centre=({bounds:b}: {bounds:number[]})=>(b[axis+2]+b[axis])/2;
      expect(span(updated)/span(old)).toBeCloseTo(1.03,4);
      expect(centre(updated)).toBeCloseTo(centre(old),3);
      expect(span(thick)/span(updated)).toBeCloseTo(axis?1.12:1.04,4);
      expect(centre(thick)).toBeCloseTo(centre(old),3);
    }
    expect(layer(key,5,'custom')).toBe(old);
    expect(layer(key,6,'custom')).toBe(old);
    expect(layer(key,5)).toBe(updated);
    expect(layer(key,6,undefined,'eyes_03')).toBe(layer(key,5,undefined,'eyes_03'));
    expect(layer(key,4)).toBe(old);
    expect(layer(key,5,undefined,'eyes_03')).toBe(layer(key,4,undefined,'eyes_03'));
    for(const kind of ['iris','lid','lower','brow']){
      expect(layer(side+'-'+kind,5)).toBe(layer(side+'-'+kind,4));
      expect(layer(side+'-'+kind,6)).toBe(layer(side+'-'+kind,5));
    }
  }
  const pair=drawEyes('eyes_01',catalog,slots,null,work.hairColor,{},work);
  const {sources}=await stickerLayers(work);
  for(const side of ['left','right']){
    const card=eyePreview(catalog,'eyes_06',side+'-upper',work);
    for(const selector of ['[data-piece="'+side+'-upper"] > path','[data-piece="'+side+'-white"] path','[data-eye="'+side+'"] [data-opening-edge]']){
      const path=pair.querySelector(selector).getAttribute('d');
      expect(card.querySelector(selector).getAttribute('d')).toBe(path);
      expect(sources.eyes).toContain(path);
    }
  }
});

it('从 v4 起收短上睫毛 08 的内侧，镜像、眼白和高光与预览及导出一致',async()=>{
  mockStudio();
  const {newProject}=await load('geometry');
  const {extraProfiles}=await load('eyeProfilesV3');
  const {eyePart,drawEyes,eyePreview}=await load('eyes');
  const {stickerLayers}=await load('petRuntime');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const work=newProject(),slots=work.edits.eyes_01;
  for(const side of ['left','right']){
    slots[side+'-upper']={source:'eyes_upper08'};
    slots[side+'-iris'].shine='05';
  }
  const lash=(side:string,artVersion:number,source='eyes_upper08',texture?:string)=>{
    const key=side+'-upper';
    return eyePart(catalog,'eyes_01',{[key]:{source,texture}},key,{artVersion}).shape;
  };
  const left=lash('left',4),original=lash('left',3),right=lash('right',4);
  expect(original.path).toBe(extraProfiles.eyes_upper08.upper);
  expect(lash('left',4,'eyes_upper08','custom').path).toBe(original.path);
  expect(lash('left',4,'eyes_03').path).toBe(lash('left',3,'eyes_03').path);
  expect(left.bounds[0]).toBe(original.bounds[0]);
  expect(left.bounds[2]-180).toBeCloseTo(.8*(original.bounds[2]-180),3);
  expect(right.bounds[0]+left.bounds[2]).toBeCloseTo(475,4);
  expect(right.bounds[2]+left.bounds[0]).toBeCloseTo(475,4);
  const draw=(artVersion:number)=>drawEyes('eyes_01',catalog,slots,null,work.hairColor,{},{...work,artVersion});
  const pair=draw(work.artVersion),old=draw(3),{sources}=await stickerLayers(work);
  for(const side of ['left','right']){
    const card=eyePreview(catalog,'eyes_upper08',side+'-upper',work);
    const white='[data-piece="'+side+'-white"] path';
    expect(pair.querySelector(white).getAttribute('d')).not.toBe(old.querySelector(white).getAttribute('d'));
    for(const selector of [white,'[data-piece="'+side+'-upper"] > path','[data-eye="'+side+'"] [data-opening-edge]']){
      const path=pair.querySelector(selector).getAttribute('d');
      expect(card.querySelector(selector).getAttribute('d')).toBe(path);
      expect(sources.eyes).toContain(path);
    }
    const shine='[data-eye-shine="'+side+'"] > g';
    const position=pair.querySelector(shine).getAttribute('transform');
    expect(card.querySelector(shine).getAttribute('transform')).toBe(position);
    expect(sources.eyes).toContain(position);
  }
});

it('v12 仅纵向拉高内置上睫毛 12，固定下缘，预览、舞台和导出同步使用新眼框',async()=>{
  mockStudio();
  const {newProject}=await load('geometry');
  const {eyePart,drawEyes,eyePreview}=await load('eyes');
  const {stickerLayers}=await load('petRuntime');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const work={...newProject(),artVersion:12},slots=work.edits.eyes_01;
  for(const side of ['left','right'])slots[side+'-upper']={source:'eyes_upper12'};
  const draw=(artVersion:number)=>drawEyes('eyes_01',catalog,slots,null,work.hairColor,{},{...work,artVersion});
  const pair=draw(12),old=draw(11),{sources}=await stickerLayers(work);
  for(const side of ['left','right']){
    const key=side+'-upper';
    const lash=(artVersion:number,source='eyes_upper12',texture?:string)=>
      eyePart(catalog,'eyes_01',{[key]:{source,texture}},key,{artVersion}).shape;
    const base=lash(11),before=base.bounds,after=lash(12).bounds;
    for(const index of [0,2,3])expect(after[index]).toBeCloseTo(before[index],2);
    expect((after[3]-after[1])/(before[3]-before[1])).toBeCloseTo(1.08,3);
    expect(lash(12,'eyes_upper12','custom')).toBe(base);
    expect(lash(12,'eyes_upper11')).toBe(lash(11,'eyes_upper11'));
    const card=eyePreview(catalog,'eyes_upper12',key,work);
    const white='[data-piece="'+side+'-white"] path';
    expect(pair.querySelector(white).getAttribute('d')).not.toBe(old.querySelector(white).getAttribute('d'));
    for(const selector of [white,'[data-piece="'+key+'"] > path','[data-eye="'+side+'"] [data-opening-edge]']){
      const path=pair.querySelector(selector).getAttribute('d');
      expect(card.querySelector(selector).getAttribute('d')).toBe(path);
      expect(sources.eyes).toContain(path);
    }
    const shine='[data-eye-shine="'+side+'"] > g';
    const position=pair.querySelector(shine).getAttribute('transform');
    expect(card.querySelector(shine).getAttribute('transform')).toBe(position);
    expect(sources.eyes).toContain(position);
  }
});

it('v15 上睫毛 12、10 分别默认高 160%、113%，独立手调和自制贴图优先',async()=>{
  mockStudio();
  const {newProject,readProject,placementDefaults}=await load('geometry');
  const {eyePart}=await load('eyes');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const work=newProject(),id='eyes_01',slots=work.edits[id];
  const read=(key:string,project=work)=>eyePart(catalog,id,project.edits[id],key,project).edit;
  for(const key of ['left-upper','right-upper']){
    for(const [source,height] of [['eyes_upper12',160],['eyes_upper10',113]] as const){
      slots[key]={source};
      expect(read(key)).toEqual({source,height});
      expect(read(key,{...work,artVersion:14})).toEqual({source});
      expect(slots[key]).toEqual({source});
      slots[key].texture='custom';
      expect(read(key).height).toBeUndefined();
      slots[key]={source,height:100};
      expect(placementDefaults(work,id,key).height).toBe(height);
      expect(read(key,readProject(JSON.parse(JSON.stringify(work)),catalog)).height).toBe(100);
    }
    slots[key]={source:'eyes_upper11'};
    expect(read(key).height).toBeUndefined();
  }
});

it.each([3,4,5,6,7,8,9,10,11,12,13,14,15,16])('五官 v%i 保留各自的位置与比例，新增眼珠和上睫毛可独立换款、保存、重开和导出',async artVersion=>{
  mockStudio();
  const {newProject,readProject}=await load('geometry');
  const {extraEyes,faceShift,faceTransform,facePose,eyePose,isExtraEye}=await load('eyeProfiles');
  const {eyePart,drawEyes,eyePreview}=await load('eyes');
  const {faceCombinations,faceSwatch}=await load('faceCombinations');
  const {createPetScene,drawNose}=await load('petScene');
  const {stickerLayers}=await load('petRuntime');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const work={...newProject(),artVersion},old={...work,artVersion:2};
  const {drawMouth}=createPetScene({project:work,catalog});
  const combo=faceSwatch(work,catalog,faceCombinations[0],drawNose,drawMouth);
  const units=4*159.9/241;
  for(const [part,px] of [['eyes',19],['nose',20],['mouth',10]] as const){
    const templateShift=artVersion===3?-px:part==='nose'?-4:0;
    const lift=artVersion>=10 && part==='nose'?1:0;
    expect(faceShift(work,part)).toBeCloseTo(templateShift/units-lift,6);
    expect(faceShift(old,part)).toBe(0);
    expect(faceTransform(old,part)).toBe('');
    expect(faceTransform({},part)).toBe('');
    const y=5.14+faceShift(work,part);
    const placement=artVersion===3?'translate(0 '+faceShift(work,part)+')':'translate(4.75 '+y+') scale(0.98)';
    const node=combo.querySelector(part==='eyes'?'[id$="studio-eyes"]':'[data-category="'+part+'"]');
    expect(node.getAttribute('transform')).toBe(placement);
    // The editor's parent matrix must use the same mount as the exported SVG.
    const head={translate:vi.fn().mockReturnThis(),scale:vi.fn().mockReturnThis()};
    facePose(head,work,part);
    if(artVersion===3){
      expect(head.translate).toHaveBeenCalledWith(0,faceShift(work,part));
      expect(head.scale).not.toHaveBeenCalled();
    }else{
      expect(head.translate).toHaveBeenCalledWith(4.75,y);
      expect(head.scale).toHaveBeenCalledWith(.98);
    }
  }
  const draw=(project:any)=>drawEyes('eyes_01',catalog,project.edits.eyes_01,null,project.hairColor,{},project);
  expect(draw(old).hasAttribute('transform')).toBe(false);
  expect(draw(work).getAttribute('transform')).toBe(faceTransform(work,'eyes'));
  expect(draw(old).querySelector('[data-eye-size]')).toBeNull();
  for(const side of ['left','right']){
    const socket=combo.querySelector('[data-eye-size="'+side+'"]');
    const pose={translate:vi.fn().mockReturnThis(),scale:vi.fn().mockReturnThis()};
    eyePose(pose,work,side+'-brow');
    expect(pose.scale).not.toHaveBeenCalled();
    eyePose(pose,work,side+'-iris');
    if(artVersion===3){
      expect(socket).toBeNull();
      expect(pose.scale).not.toHaveBeenCalled();
      continue;
    }
    const cx=side==='left'?180:295;
    const transform=socket.getAttribute('transform');
    const [x,y,scale]=transform.match(/-?[\d.]+/g).map(Number);
    expect((x+cx*scale-cx)*.98).toBeCloseTo(artVersion>=5?(side==='left'?1:-1):0,6);
    expect(((y+269*scale)-269)*.98*units).toBeCloseTo(-8,6);
    expect(pose.translate).toHaveBeenCalledWith(x,y);
    expect(scale).toBeCloseTo(.96*.98*(artVersion>=5?1.01:1),6);
    expect(pose.scale).toHaveBeenCalledWith(scale);
    for(const kind of ['white','upper','iris','lower','lid']){
      expect(socket.querySelector('[data-piece="'+side+'-'+kind+'"]')).toBeTruthy();
    }
    expect(socket.querySelector('[data-piece$="-brow"]')).toBeNull();
    expect(socket.parentElement.querySelector('[data-piece$="-brow"]')).toBeTruthy();
    expect(socket.querySelector('[data-eye-shine]')).toBeTruthy();
    const above=draw({...work,edits:{eyes_01:{[side+'-iris']:{shine:'dot',shineOrder:'above'}}}});
    expect(above.querySelector('[data-eye-size="'+side+'"] [data-eye-shine]')).toBeTruthy();
    const thumb=eyePreview(catalog,'eyes_01',side+'-iris',work);
    expect(thumb.querySelector('[data-eye-size]').getAttribute('transform')).toBe(transform);
  }
  const sources=(kind:string)=>extraEyes.filter(({id}:{id:string})=>isExtraEye(id,'left-'+kind));
  expect(sources('upper')).toHaveLength(5);
  expect(sources('iris')).toHaveLength(3);
  expect(sources('brow')).toHaveLength(0);
  expect(isExtraEye('eyes_iris08','left-upper')).toBe(false);
  for(const {id} of extraEyes){
    const kind=isExtraEye(id,'left-upper')?'upper':'iris';
    const thumb=eyePreview(catalog,id,'left-'+kind,work);
    for(const key of ['iris','upper','white'])expect(thumb.querySelector('[data-piece="left-'+key+'"]')).toBeTruthy();
    const slots=work.edits.eyes_01;
    for(const side of ['left','right']){
      const key=side+'-'+kind;
      slots[key]={...slots[key],source:id};
    }
    const parts=['left','right'].map(side=>eyePart(catalog,'eyes_01',slots,side+'-'+kind,work));
    expect(parts[0].shape.path).toContain('C');
    expect(parts[0].shape.bounds[0]+parts[1].shape.bounds[2]).toBeCloseTo(475,4);
    const reloaded=readProject(JSON.parse(JSON.stringify(work)),catalog);
    expect(reloaded.artVersion).toBe(artVersion);
    expect(reloaded.edits).toEqual(work.edits);
    const eye=draw(reloaded);
    expect(eye.querySelector('[data-piece="left-'+kind+'"] > path').getAttribute('d')).toBe(parts[0].shape.path);
    expect(eye.querySelector('[data-opening-edge]').getAttribute('d')).toContain('C');
    expect(eye.querySelectorAll('[data-eye-shine]')).toHaveLength(2);
  }
  const {sources:rendered}=await stickerLayers(work);
  expect(rendered.eyes).toContain(faceTransform(work,'eyes'));
  expect(rendered.brows).toContain(faceTransform(work,'eyes'));
  expect(rendered.eyes.includes('data-eye-size')).toBe(artVersion>=4);
  expect(rendered.brows).not.toContain('data-eye-size');
  for(const kind of ['iris','upper']){
    const {shape}=eyePart(catalog,'eyes_01',work.edits.eyes_01,'left-'+kind,work);
    expect(rendered.eyes).toContain(shape.path);
  }
});
