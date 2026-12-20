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

it('眨眼复用本地轮廓，隐藏时不缓存零尺寸，编辑眼型后重新测量', async()=>{
  const {closeStickerEye,setEyeClosed}=await load('eyes');
  const eye=document.createElementNS('http://www.w3.org/2000/svg','g');
  eye.dataset.eye='left';
  eye.innerHTML='<g data-piece="left-white"><path d="M0 0h20v10Z"/></g>';
  const path=eye.querySelector('path')!;
  const measure=vi.fn().mockReturnValueOnce({width:0,height:0}).mockReturnValue({x:0,y:0,width:20,height:10});
  Object.assign(path,{getBBox:measure});
  closeStickerEye(eye,'happy');
  expect(eye.querySelector('[data-wear-crease]')).toBeNull();
  closeStickerEye(eye,'happy');
  expect(eye.querySelector('[data-wear-crease]')).toBeTruthy();
  setEyeClosed(eye,false);
  path.parentElement!.setAttribute('transform','translate(5 6)');
  closeStickerEye(eye,'soft');
  expect(eye.querySelector('[data-wear-crease]')?.getAttribute('transform')).toContain('translate(5 6)');
  expect(measure).toHaveBeenCalledTimes(2);
  setEyeClosed(eye,false);
  path.setAttribute('d','M0 0h30v10Z');
  closeStickerEye(eye,'happy');
  expect(measure).toHaveBeenCalledTimes(3);
});

function mockStudio() {
  vi.stubGlobal('DOMMatrix', Matrix);
  vi.stubGlobal('DOMPoint', Point);
  vi.stubGlobal('fetch', async (url: URL | string) => {
    const path = new URL(url).pathname;
    const data = readFileSync(resolve(studio, 'pieces', path.split('/').pop()!), 'utf8');
    return {ok:true, json:async () => JSON.parse(data)};
  });
}

it.each(['01','02'])('表情分片 %s 分别保留多层前发、遮罩与分组描边，引用都在当前图片内', async body => {
  mockStudio();
  const {newProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const project=newProject();
  project.figure.body=body;
  project.figure.clothes={face:'cloth-275',coat:['cloth-276','cloth-279']};
  const png='data:image/png;base64,'+readFileSync('public/room3d/face/highlight-original-02.png','base64');
  const item={name:'发片',bounds:[0,0,80,120],mount:[1,0,0,1,80,80],png,
    setId:'e71d4644-f87f-4729-bef3-a28a673c0605',setName:'组合'};
  project.artwork={fronthair:{items:[item,{...item,mount:[1,0,0,1,90,80]}],selected:1,layered:true}};
  project.hairHighlights=true;
  project.hairShineStyle='custom';
  project.artwork.hairshine={items:[item],selected:0};
  project.hairShineColor='#ffeeaa';
  for(const enabled of [true,false]){
    project.groupOutlines={hair:enabled,skin:enabled,clothes:enabled};
    const {sources}=await stickerLayers(project);
    for(const [key,source] of Object.entries(sources) as [string,string][]){
      const doc=new DOMParser().parseFromString(source,'image/svg+xml');
      expect(doc.querySelector('parsererror')).toBeNull();
      for(const [,id] of source.matchAll(/(?:url\(#|href="#)([\w.:+-]+)/g)){
        expect(doc.getElementById(id),key+'缺少 '+id).toBeTruthy();
      }
      const ink=(group:string)=>doc.querySelectorAll('[filter="url(#studio-outline-'+group+')"]').length;
      if(key==='fronthair'){
        expect(doc.querySelectorAll('[data-artwork=fronthair] > image')).toHaveLength(2);
        expect(ink('hair')).toBe(Number(enabled));
        expect(!!doc.getElementById('studio-ink-visible')).toBe(enabled);
      }
      if(key==='skin')expect(ink('skin')).toBe(Number(enabled));
      if(key==='torso'||key==='faceWear')expect(ink('clothes')).toBe(Number(enabled));
      if(key==='eyes'||key==='brows')expect(source).not.toContain('data:image/');
    }
    expect(Object.keys(sources)).toEqual(expect.arrayContaining(['fronthair','skin','torso','faceWear','eyes','brows']));
  }
});

it.each(['01','02'])('旧素体 %s 只在造型室副本更新，和新版交替导出不串用素材', async body => {
  mockStudio();
  const {readProject,newProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const raw=newProject();
  raw.version=17;
  delete raw.eyesOverHair;
  raw.figure.body=body;
  raw.hairColor='#913d65';
  raw.selected.fronthair=body==='01'?'fronthair_03':'fronthair_04';
  raw.edits.eyes_01={'left-iris':{source:'eyes_02',shine:'ink-heart'},'right-iris':{x:4}};
  const saved=JSON.stringify(raw);
  const before=await stickerLayers(raw);
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const draft=readProject(raw,catalog);
  expect(draft.version).toBe(newProject().version);
  expect(draft.eyesOverHair).toBe(true);
  const modern=await stickerLayers(JSON.parse(JSON.stringify(draft)));
  const after=await stickerLayers(raw);
  expect(before).toEqual(after);
  expect(JSON.stringify(raw)).toBe(saved);
  for(const [look,updated] of [[before,false],[modern,true]] as const){
    expect(look.eyesOverHair).toBe(updated);
    expect(look.sources.torso.includes('data-neck-shadow')).toBe(updated);
    expect(look.sources.skin.includes('data-ears')).toBe(updated);
    expect(look.sources.fronthair.includes('root-center')).toBe(updated);
    const doc=new DOMParser().parseFromString(look.sources.eyes,'image/svg+xml');
    expect(doc.querySelector('[data-piece="left-upper"] > path')?.getAttribute('fill')).toBe(updated?'#492f2b':raw.hairColor);
  }
  expect(modern.sources.eyes).not.toBe(before.sources.eyes);
});

it.each(['01','02'])('素体 %s 在打开造型室之前保持早期 v18 的头型与长层次后发',async body=>{
  mockStudio();
  const {newProject,readSavedProject,readProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const {loadPetAssets}=await load('vectorAssets');
  const raw=newProject();
  raw.version=18;
  raw.figure.body=body;
  raw.selected.back1='back1_cap1';
  raw.selected.back2='back2_retouch4';
  raw.figure.ears='point';
  delete raw.rearHairLight;
  const {catalog}=await loadPetAssets(raw);
  const old=readSavedProject(raw,catalog);
  expect(old.version).toBe(18);
  expect(old).not.toHaveProperty('rearHairLight');
  const before=(await stickerLayers(old)).sources;
  const updated=readProject(raw,catalog);
  expect(updated.selected).toEqual(raw.selected);
  expect(updated.rearHairLight).toBe(true);
  const after=(await stickerLayers(updated)).sources;
  expect(after.back2).toContain('data-hair-tone');
  expect(before.back2).not.toContain('data-hair-tone');
  const path=(source:string,selector:string)=>new DOMParser().parseFromString(source,'image/svg+xml')
    .querySelector(selector)?.getAttribute('d');
  const head='[data-figure-part$=":head"] > path:not([data-hair-base])';
  expect(path(after.skin,head)).not.toEqual(path(before.skin,head));
  expect(after.eyes).toEqual(before.eyes);
  const crown='[data-category="back1"][data-piece="whole"] > path';
  const {previousParts}=await load('previousParts');
  const previous=previousParts({catalog,figures:{clothes:[]}}).catalog;
  expect(path(before.back1,crown)).toBe(previous.back1_cap1[0].path);
  expect(path(after.back1,crown)).toBe(catalog.back1_cap1[0].path);
  expect(path(before.back1,crown)).not.toBe(path(after.back1,crown));
  const saved=readSavedProject(JSON.parse(JSON.stringify({...updated,rearHairLight:false})),catalog);
  const off=(await stickerLayers(saved)).sources;
  expect(off.back2).not.toContain('data-hair-tone');
  expect(off.back2).not.toEqual(before.back2);
  expect(off.skin).toEqual(after.skin);
  expect((await stickerLayers(raw)).sources).toEqual(before);
  for(const ears of ['none','round','point','wing','longWing']){
    const copy=readProject({...updated,figure:{...updated.figure,ears}},catalog);
    const {sources}=await stickerLayers(copy);
    if(ears==='none')expect(sources.skin).not.toContain('data-ears');
    else expect(sources.skin).toContain('data-ears="'+ears+'"');
  }
});

it.each(['01','02'])('素体 %s 头皮与实际脸型共用外弧，编辑轮廓后导出仍一致',async body=>{
  mockStudio();
  const {newProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const {loadPetAssets}=await load('vectorAssets');
  const project=newProject();
  project.figure.body=body;
  const {figures}=await loadPetAssets(project);
  const head=figures.bodies[body].find((part:any)=>part.key==='head');
  const readHead=async()=>{
    const {sources}=await stickerLayers(project);
    const doc=new DOMParser().parseFromString(sources.skin,'image/svg+xml');
    const face=doc.querySelector('[data-figure-part$=":head"] > path')!;
    const cap=doc.querySelector('[data-hair-base] > path')!;
    expect(cap.getAttribute('d')).toBe(face.getAttribute('d'));
    const clip=doc.querySelector('[data-hair-base] clipPath')!;
    expect(cap.getAttribute('clip-path')).toBe('url(#'+clip.id+')');
    return face.getAttribute('d');
  };
  const before=await readHead();
  const points=structuredClone(head.rings[0]);
  points[0][1]-=4;
  project.figure.edits[body+':head']={points};
  expect(await readHead()).not.toBe(before);
});

it('基础头皮在无前发时也可关闭，旧版保存与换装不添加新字段，编辑副本默认打开',async()=>{
  mockStudio();
  const {newProject,readProject,readSavedProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const fresh=newProject();
  fresh.figure.body='01';
  fresh.selected.fronthair=null;
  fresh.hairColor='#4c3f52';
  expect(fresh.hairBase).toBe(true);
  const skin=(await stickerLayers(fresh)).sources.skin;
  const base=new DOMParser().parseFromString(skin,'image/svg+xml').querySelector('[data-figure-part="01:head"] > [data-hair-base]');
  expect(base?.getAttribute('fill')).toBe(fresh.hairColor);
  const off=JSON.parse(JSON.stringify({...fresh,hairBase:false}));
  expect(readSavedProject(off,catalog).hairBase).toBe(false);
  expect(readProject(off,catalog).hairBase).toBe(false);
  expect((await stickerLayers(off)).sources.skin).not.toContain('data-hair-base');
  delete off.hairBase;
  expect(readSavedProject(off,catalog).hairBase).toBe(true);
  for(const version of [17,18]){
    const old={...off,version,bodySlots:{'02':{...off,version}}};
    const kept=readSavedProject(old,catalog);
    for(const copy of [kept,kept.bodySlots['02']]){
      expect(copy.version).toBe(version);
      expect(copy).not.toHaveProperty('hairBase');
    }
    expect((await stickerLayers(old)).sources.skin).not.toContain('data-hair-base');
    const draft=readProject(old,catalog);
    expect((await stickerLayers(draft)).sources.skin).toContain('data-hair-base');
    expect(draft.hairBase).toBe(true);
    expect(draft.bodySlots['02'].hairBase).toBe(true);
    expect(old).not.toHaveProperty('hairBase');
  }
});

it.each(['01','02'])('素体 %s 的 v18 刘海、短碎鬓、引用发片和披肩只在编辑副本升级，交替渲染互不影响',async body=>{
  mockStudio();
  const {newProject,readSavedProject,readProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const {loadPetAssets}=await load('vectorAssets');
  const {previousParts}=await load('previousParts');
  const {figureParts,figurePath}=await load('figure');
  const raw=newProject();
  raw.version=18;
  raw.rearHairLight=body==='01';
  raw.figure.body=body;
  raw.figure.clothes={coat:'cloth-165',collar:['cloth-194-copy-2','cloth-218','cloth-233','cloth-239']};
  raw.selected.fronthair='fronthair_02';
  raw.selected.earhair='earhair_03';
  raw.selected.back2='back2_retouch4';
  raw.edits.fronthair_02={'extra-1':{source:'fronthair_05',shapeKey:'left',x:-3}};
  const saved=JSON.stringify(raw);
  const assets=await loadPetAssets(raw);
  const previous=previousParts(assets);
  expect(previous.figures.previousHair).toBe(true);
  expect(assets.figures.previousHair).toBeUndefined();
  expect(Object.keys(previous.catalog)).toEqual(Object.keys(assets.catalog));
  const old=readSavedProject(raw,assets.catalog);
  expect(old.version).toBe(18);
  expect(old.rearHairLight).toBe(raw.rearHairLight);
  const before=(await stickerLayers(old)).sources;
  const draft=readProject(raw,assets.catalog);
  expect(draft.version).toBe(19);
  expect(draft.edits.fronthair_02).toEqual(raw.edits.fronthair_02);
  const after=(await stickerLayers(JSON.parse(JSON.stringify(draft)))).sources;
  expect(before.skin).not.toContain('data-hair-base');
  expect(after.skin).toContain('data-hair-base');
  expect(before.fronthair).not.toEqual(after.fronthair);
  expect(before.earhair).not.toEqual(after.earhair);
  expect(before.torso).not.toEqual(after.torso);
  for(const [sources,parts] of [[before,previous],[after,assets]]){
    for(const lock of parts.catalog.earhair_03)expect(sources.earhair).toContain(lock.path);
    for(const id of ['fronthair_02','fronthair_05']){
      expect(sources.fronthair).toContain(parts.catalog[id].find((s:any)=>s.key==='left').path);
    }
    const worn=figureParts(parts.figures,old.figure).filter((part:any)=>part.slot);
    expect(worn).toHaveLength(5);
    for(const part of worn)expect(sources.torso).toContain(figurePath(part));
    expect(sources.back2.includes('data-hair-tone')).toBe(raw.rearHairLight);
  }
  expect((await stickerLayers(raw)).sources).toEqual(before);
  expect(JSON.stringify(raw)).toBe(saved);
});

it.each(['back2_ribbon','back2_crop','back2_retouch6'])('%s 的新浅色只在编辑副本出现，切回 v18 不污染共享分片',async id=>{
  mockStudio();
  const {newProject,readProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const {loadPetAssets}=await load('vectorAssets');
  const raw=newProject();
  raw.version=18;
  raw.figure.body='01';
  raw.selected.back2=id;
  const {catalog}=await loadPetAssets(raw);
  const current=readProject(raw,catalog);
  for(const work of [raw,current,raw,current]){
    const {sources}=await stickerLayers(work);
    const tones=new DOMParser().parseFromString(sources.back2,'image/svg+xml').querySelectorAll('[data-hair-tone]');
    expect(tones).toHaveLength(work.version===18?0:id==='back2_retouch6'?2:1);
  }
});

it('每款独立眼珠和上下睫毛的缩略图都使用对应的单眼矢量路径',async()=>{
  mockStudio();
  const {eyeCard}=await load('eyePresets');
  const {eyePart}=await load('eyes');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const styles={upper:['08','09','10','11','12'],iris:['08','09','10'],lower:['02','03','05','07']};
  for(const [kind,numbers] of Object.entries(styles))for(const number of numbers){
    const source='eyes_'+kind+number;
    expect(catalog[source].map((shape:{key:string})=>shape.key).sort()).toEqual(['left-'+kind,'right-'+kind]);
    for(const side of ['left','right']){
      const key=side+'-'+kind;
      const part=eyePart(catalog,'eyes_01',{[key]:{source}},key);
      expect(part.source).toBe(source);
      const card=eyeCard(catalog,side,kind,source);
      expect(card.querySelectorAll('[data-eye]')).toHaveLength(1);
      const path=card.querySelector(`[data-eye="${side}"] [data-piece="${key}"] > path`);
      expect(path?.getAttribute('d')).toBe(part.shape.path);
      expect(card.outerHTML).not.toMatch(/NaN|Infinity|undefined/);
    }
  }
});

it.each([
  ['独立款','eyes_upper12','eyes_upper08','eyes_iris10','eyes_iris08','eyes_lower07','eyes_lower02'],
  ['原款','eyes_11','eyes_08','eyes_09','eyes_08','eyes_07','eyes_02'],
])('%s 左右眼混搭存取后保留各自的轮廓和颜色，透发层与表情一致',async(_,ul,ur,il,ir,ll,lr)=>{
  mockStudio();
  const {newProject,readProject,readSavedProject}=await load('geometry');
  const {loadPetAssets}=await load('vectorAssets');
  const {stickerLayers}=await load('petRuntime');
  const {eyePart}=await load('eyes');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const raw=newProject();
  raw.figure.body='02';
  const edits={
    'left-upper':{source:ul,color:'#37203f'},'right-upper':{source:ur,color:'#56302c'},
    'left-iris':{source:il,color:'#9374a1'},'right-iris':{source:ir,color:'#60957e'},
    'left-lower':{source:ll,color:'#835064'},'right-lower':{source:lr,color:'#75534a'},
  };
  raw.edits.eyes_01=edits;
  const wire=JSON.parse(JSON.stringify(readProject(raw,catalog)));
  const assets=await loadPetAssets(wire);
  const restored=readSavedProject(wire,assets.catalog);
  expect(restored.edits.eyes_01).toEqual(edits);
  const {sources,eyeColors,eyesOverHair}=await stickerLayers(restored);
  expect(eyesOverHair).toBe(true);
  expect(eyeColors).toEqual([edits['left-iris'].color,edits['right-iris'].color]);
  const off=await stickerLayers({...restored,eyesOverHair:false});
  expect(off.sources.throughEyes).toBeUndefined();
  // Enabling the overlay adds an ID to its source group. The ink stays identical.
  for(const xml of [sources.eyes,sources.throughEyes,off.sources.eyes]){
    const doc=new DOMParser().parseFromString(xml,'image/svg+xml');
    for(const [key,{source,color}] of Object.entries(edits)){
      const part=eyePart(catalog,'eyes_01',edits,key);
      expect(part.source).toBe(source);
      const path=doc.querySelector(`[data-eye="${key.split('-')[0]}"] [data-piece="${key}"] > path`);
      expect(path?.getAttribute('d')).toBe(part.shape.path);
      expect(path?.getAttribute('fill')).toBe(color);
    }
  }
});

it('v18 碎齐、齐、斜刘海仅左右发窝下移八格，更早作品保持原位',async()=>{
  const {legacyParts}=await load('legacyParts');
  const {previousParts}=await load('previousParts');
  const current=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const assets=previousParts({catalog:current,figures:{bodies:{},clothes:[]}});
  const {catalog}=assets;
  const old=legacyParts(assets,false).catalog;
  for(const id of Object.keys(catalog).filter(id=>id.startsWith('fronthair_'))){
    for(const piece of catalog[id]){
      const previous=old[id].find((p:any)=>p.key===piece.key);
      if(['fronthair_01','fronthair_02','fronthair_05'].includes(id) && ['root-left','root-right'].includes(piece.key)){
        const [l,t,r,b]=previous.bounds;
        expect(piece.bounds).toEqual([l,t+8,r,b+8]);
        expect(piece.path).toEqual(previous.path.replace(/,([\d.]+)/g,(_:string,y:string)=>','+(Number(y)+8).toFixed(2)));
      }else expect(piece).toEqual(previous);
    }
  }
});

it('同长度发型使用相同的头部取景，头顶、刘海和发尾共用三档',async()=>{
  const {hairCardBox}=await load('hairPresetCard');
  const frames=[329,379,401,474,584,687].map(y=>hairCardBox(y));
  expect(new Set(frames).size).toBe(3);
  for(let i=0;i<frames.length;i+=2){
    expect(frames[i]).toBe(frames[i+1]);
    const [left,top,width,height]=frames[i].split(' ').map(Number);
    expect(left+width/2).toBe(238);
    expect(top).toBeLessThan(19);
    expect(top+height).toBeGreaterThan([379,474,687][i/2]);
  }
});

it('发型搭配卡保留头皮和发片，不画示意五官',async()=>{
  mockStudio();
  const {hairPresetCard}=await load('hairPresetCard');
  const {hairPresets,hairPresetParts}=await load('hairPresets');
  const {newStudioProject}=await load('figure');
  const {loadPetAssets}=await load('vectorAssets');
  const preset=hairPresets.at(-1);
  for(const scope of ['all','front','back']){
    const parts=hairPresetParts(preset,scope);
    const {catalog,figures}=await loadPetAssets({selected:{back1:'back1_cap1',...parts}});
    const head=figures.bodies['01'].find((p:any)=>p.key==='head');
    const card=hairPresetCard(catalog,head,newStudioProject(figures,'01'),parts,0);
    expect(card.querySelector('[data-hair-base]'),preset.name).not.toBeNull();
    expect(card.querySelector('ellipse,circle,path[stroke]')).toBeNull();
    expect(card.querySelector('linearGradient')).not.toBeNull();
  }
});

it.each(['darkTop','lightTop','flat'])('呆毛的渐变与头顶相反，组合卡和保存后的桌宠导出一致 · %s',async mode=>{
  mockStudio();
  const {hairPresetCard}=await load('hairPresetCard');
  const {defaultStudioHair}=await load('hairPresets');
  const {newStudioProject}=await load('figure');
  const {loadPetAssets}=await load('vectorAssets');
  const {stickerLayers}=await load('petRuntime');
  const {catalog,figures}=await loadPetAssets({selected:defaultStudioHair});
  const head=figures.bodies['01'].find((p:any)=>p.key==='head');
  const project=newStudioProject(figures,'01');
  project.hairGradient=mode;
  const card=hairPresetCard(catalog,head,project,defaultStudioHair,0);
  const {sources}=await stickerLayers(JSON.parse(JSON.stringify(project)));
  const back=new DOMParser().parseFromString(sources.back1,'image/svg+xml');
  for(const part of ['tuft','back1']){
    const id=defaultStudioHair[part];
    const lock=back.querySelector('[data-category="'+part+'"][data-piece="whole"]')!;
    expect(lock).not.toBeNull();
    for(const g of [card.querySelector('[id$="-'+id+'-whole"]'),lock.querySelector('linearGradient')]){
      if(mode==='flat'){expect(g).toBeNull();continue;}
      const [,top,,bottom]=catalog[id][0].visualBounds || catalog[id][0].bounds;
      const brightTop=part==='tuft'?mode==='darkTop':mode==='lightTop';
      expect([Number(g.getAttribute('y1')),Number(g.getAttribute('y2'))]).toEqual(brightTop?[top,bottom]:[bottom,top]);
    }
  }
});

it('内嵌呆毛和副本继承朝上的发梢方向，独立呆毛快速调色保持方向',async()=>{
  mockStudio();
  const {drawPiece,hairShape,repaintHairPiece}=await load('geometry');
  const {loadPetAssets}=await load('vectorAssets');
  const {catalog}=await loadPetAssets({selected:{back1:'back1_sully',tuft:'tuft_03'}});
  const slots={'extra-1':{source:'back1_sully',shapeKey:'tuft'}};
  const edit={gradient:'darkTop',color:'#735265'};
  for(const key of ['tuft','extra-1']){
    const shape=hairShape(catalog,'back1_sully',slots,key);
    const node=drawPiece('back1',shape,edit);
    const gradient=node.querySelector('linearGradient');
    expect(Number(gradient.getAttribute('y1'))).toBeLessThan(Number(gradient.getAttribute('y2')));
    // Hand-painted accents use a full redraw when the dye changes.
    expect(repaintHairPiece(node,shape,edit)).toBe(false);
    expect(drawPiece('back1',shape,{...edit,gradientStrength:0}).querySelector('linearGradient')).toBeNull();
  }
  const shape=catalog.tuft_03[0],node=drawPiece('tuft',shape,edit);
  const gradient=node.querySelector('linearGradient');
  expect(repaintHairPiece(node,shape,{...edit,color:'#645443',gradientStrength:50})).toBe(true);
  expect(node.firstElementChild).toBe(gradient);
  expect(Number(gradient.getAttribute('y1'))).toBeLessThan(Number(gradient.getAttribute('y2')));
  expect(gradient.lastElementChild.getAttribute('stop-color')).toBe('#645443');
});

it('齐肩短尾卡按整套或后发配方缩放圆顶和短尾，前发参考圆顶不受影响',async()=>{
  mockStudio();
  const {hairPresetCard}=await load('hairPresetCard');
  const {hairPresets,hairPresetParts,hairPresetEdits}=await load('hairPresets');
  const {newStudioProject}=await load('figure');
  const {loadPetAssets}=await load('vectorAssets');
  const preset=hairPresets[6];
  const {catalog,figures}=await loadPetAssets({selected:hairPresetParts(preset,'all')});
  const head=figures.bodies['01'].find((p:any)=>p.key==='head');
  const project=newStudioProject(figures,'01');
  project.edits=hairPresetEdits(preset);
  const scale=vi.spyOn(Matrix.prototype,'scale');
  for(const scope of ['all','back','front']){
    scale.mockClear();
    hairPresetCard(catalog,head,project,hairPresetParts(preset,scope),6,hairPresetEdits(preset,scope));
    if(scope==='front')expect(scale).not.toHaveBeenCalled();
    else{
      expect(scale).toHaveBeenCalledWith(1.01,1.03);
      expect(scale).toHaveBeenCalledWith(.96,1);
    }
  }
});

it.each([19,25])('第 %i 套后发搭配卡叠加碎短尾，保留来源浅色和高光，同款普通卡不串片',async number=>{
  mockStudio();
  const {hairPresetCard}=await load('hairPresetCard');
  const {hairPresets,hairPresetParts,hairPresetEdits}=await load('hairPresets');
  const {newStudioProject}=await load('figure');
  const {loadPetAssets}=await load('vectorAssets');
  const index=number-1,preset=hairPresets[index],selected=hairPresetParts(preset,'back'),edits=hairPresetEdits(preset,'back');
  const {catalog,figures}=await loadPetAssets({selected,edits});
  const head=figures.bodies['02'].find((p:any)=>p.key==='head');
  const project=newStudioProject(figures,'02');
  project.edits=edits;
  const card=hairPresetCard(catalog,head,project,selected,index,edits);
  const key='look-'+index+'-'+selected.back2+'-extra-1';
  const tail=catalog.back2_03[0];
  expect(card.querySelector('path[fill="url(#'+key+')"]')?.getAttribute('d')).toBe(tail.path);
  expect(card.querySelector('#'+key+' stop:last-child')?.getAttribute('stop-color')).toContain('white 8%');
  expect(card.querySelector('path[clip-path="url(#'+key+'-tone)"]')?.getAttribute('d')).toBe(tail.hairTone.path);
  expect(hairPresetCard(catalog,head,project,selected,index).outerHTML).not.toContain(tail.path);
});

it('搭配卡取景包含叠加的长发，隐藏后恢复短发取景',async()=>{
  mockStudio();
  const {hairPresetCard,hairCardBox}=await load('hairPresetCard');
  const {newStudioProject}=await load('figure');
  const {loadPetAssets}=await load('vectorAssets');
  const selected={back1:'back1_cap1',back2:'back2_06'};
  const extra={source:'back2_wave',shapeKey:'whole',visible:true};
  const edits={back2_06:{'extra-1':extra}};
  const {catalog,figures}=await loadPetAssets({selected,edits});
  const head=figures.bodies['01'].find((p:any)=>p.key==='head');
  const project=newStudioProject(figures,'01');
  const frame=()=>hairPresetCard(catalog,head,project,selected,0,edits).getAttribute('viewBox');
  expect(frame()).toEqual(hairCardBox(catalog.back2_wave[0].bounds[3]));
  extra.visible=false;
  expect(frame()).toEqual(hairCardBox(329));
});

it.each(['01','02'])('素体 %s 的单款前发贴合基础头皮，保留分色和渐变，关闭头皮不加后发',async body=>{
  mockStudio();
  const {frontHairCard,hairPresetCard}=await load('hairPresetCard');
  const {newStudioProject,figurePath}=await load('figure');
  const {loadPetAssets}=await load('vectorAssets');
  const id='fronthair_13',selected={fronthair:id,back1:'back1_cap1'};
  const {catalog,figures}=await loadPetAssets({selected});
  const head=figures.bodies[body].find((p:any)=>p.key==='head');
  const project=newStudioProject(figures,body);
  project.hairPieceColors=true;
  project.edits[id]={left:{color:'#824361',gradient:'flat'}};
  const card=frontHairCard(catalog,head,project,id);
  const base=card.querySelector('[data-hair-base]');
  expect(base.getAttribute('fill')).toBe('var(--hair-preview)');
  expect(base.querySelector(':scope > path').getAttribute('d')).toBe(figurePath(head));
  expect(base.querySelector(':scope > path').getAttribute('clip-path')).toBe('url(#'+base.querySelector('clipPath').id+')');
  const lock=card.querySelector('path[fill="#824361"]');
  expect(base.compareDocumentPosition(lock) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(card.querySelector('linearGradient')).not.toBeNull();
  expect(card.querySelector('ellipse,circle,path[stroke]')).toBeNull();
  expect(card.outerHTML).not.toContain(catalog.back1_cap1[0].path);
  const preset=hairPresetCard(catalog,head,project,selected,0);
  const {stickerLayers}=await load('petRuntime');
  project.selected.fronthair=id;
  project.hairGradient='flat';
  const {sources}=await stickerLayers(project);
  const exported=new DOMParser().parseFromString(sources.fronthair,'image/svg+xml');
  for(const image of [card,preset,exported]){
    for(const shape of catalog[id].filter((s:any)=>/^(fold|root)-/.test(s.key))){
      const path=image.querySelector('path[d="'+shape.path+'"]');
      if(shape.key==='fold-right')expect(path).toBeNull();
      else expect(path.getAttribute('fill-opacity')).toBe(shape.key==='fold-left'?'0.36':null);
    }
  }
  for(const node of card.querySelectorAll('[id]'))expect(preset.querySelector('#'+node.id)).toBeNull();
  const rightTip=(svg:SVGSVGElement)=>svg.querySelector('[id$="fronthair_13-right"]')!.firstElementChild!.getAttribute('stop-color');
  expect(rightTip(card)).toContain('49.4%');
  project.hairGradient='darkTop';
  project.hairGradientStrength=50;
  expect(rightTip(frontHairCard(catalog,head,project,id))).toContain('26%');
  project.hairBase=false;
  project.hairPieceColors=false;
  const bare=frontHairCard(catalog,head,project,id);
  expect(bare.querySelector('[data-hair-base],path[fill="#824361"]')).toBeNull();
  expect(bare.getAttribute('viewBox')).toEqual(card.getAttribute('viewBox'));
});

it.each(['01','02'])('素体 %s 的两款新增刘海和蓬松翘顶按需恢复，叠加、染色与渐变随 SVG 一同导出',async body=>{
  mockStudio();
  const {newProject,readSavedProject}=await load('geometry');
  const {loadPetAssets}=await load('vectorAssets');
  const {stickerLayers}=await load('petRuntime');
  const raw=newProject();
  raw.figure.body=body;
  raw.hairColor='#324456';
  raw.hairPieceColors=true;
  Object.assign(raw.selected,{fronthair:'fronthair_16',back1:'back1_cap8'});
  raw.edits.fronthair_16={'extra-1':{source:'fronthair_17',shapeKey:'center',x:6,color:'#6f2a39'}};
  raw.edits.back1_cap8={whole:{width:102,gradientStrength:50}};
  const {catalog}=await loadPetAssets(raw);
  const saved=readSavedProject(JSON.parse(JSON.stringify(raw)),catalog);
  expect(saved.selected).toEqual(raw.selected);
  expect(saved.edits).toEqual(raw.edits);
  const {sources}=await stickerLayers(saved);
  const read=(slot:string)=>new DOMParser().parseFromString(sources[slot],'image/svg+xml');
  const fringe=read('fronthair'),crown=read('back1');
  for(const image of [fringe,crown])expect(image.querySelector('parsererror,image')).toBeNull();
  expect(fringe.querySelector('[data-piece="extra-1"] > path')?.getAttribute('d'))
    .toBe(catalog.fronthair_17.find((s:any)=>s.key==='center').path);
  for(const [image,key,color] of [[fringe,'center',raw.hairColor],[fringe,'extra-1','#6f2a39'],[crown,'whole',raw.hairColor]] as const){
    const stops=Array.from(image.querySelectorAll('[data-piece="'+key+'"] > linearGradient > stop'));
    expect(stops).toHaveLength(5);
    expect(stops[0].getAttribute('stop-color')).not.toBe(color);
    expect(stops[4].getAttribute('stop-color')).toBe(color);
  }
});

it('偏分长卷的右侧底片在所有前发下面，关头皮保留，单独隐藏后导出也隐藏',async()=>{
  mockStudio();
  const {newProject,readProject}=await load('geometry');
  const {loadPetAssets}=await load('vectorAssets');
  const {stickerLayers}=await load('petRuntime');
  const raw=newProject();
  raw.figure.body='01';
  raw.selected.fronthair='fronthair_15';
  raw.hairBase=false;
  const {catalog}=await loadPetAssets(raw);
  const [base,...locks]=catalog.fronthair_15;
  expect(base.key).toBe('under-right');
  const source=(await stickerLayers(raw)).sources.fronthair;
  expect(source).toContain(base.path);
  for(const lock of locks)expect(source.indexOf(lock.path)).toBeGreaterThan(source.indexOf(base.path));
  raw.edits.fronthair_15={'under-right':{visible:false}};
  const saved=readProject(JSON.parse(JSON.stringify(raw)),catalog);
  const hidden=(await stickerLayers(saved)).sources.fronthair;
  expect(hidden).not.toContain(base.path);
  expect(hidden).toContain(locks[0].path);
});

it('十四款发尾的浅色随轮廓变形，双束左右独立，手绘纹路和高光优先',async()=>{
  mockStudio();
  const {drawHairTone,svg}=await load('geometry');
  const {deformContour}=await load('contour');
  const read=(name:string)=>JSON.parse(readFileSync(resolve(studio,name+'.json'),'utf8'));
  const catalog=read('shapes');
  for(const [id,item] of Object.entries<any>(read('wardrobeHair')))catalog[id]=item.shapes;
  const ids=Object.keys(catalog).filter(k=>k.startsWith('back2_') && catalog[k].some((s:any)=>s.hairTone));
  expect(ids.sort()).toEqual(['01','02','03','04','08','09','crop','retouch1','retouch2','retouch3','retouch4','retouch6','ribbon','wave'].map(s=>'back2_'+s));
  const tones=(id:string)=>catalog[id].filter((s:any)=>s.hairTone);
  expect(tones('back2_retouch6').map((s:any)=>s.key).sort()).toEqual(['left','right']);
  expect(ids.flatMap(tones)).toHaveLength(15);
  expect(tones('fronthair_13').map((s:any)=>s.key)).toEqual(['side-right']);
  for(const shape of tones('fronthair_13')){
    const group=svg('g');
    drawHairTone(group,'front-'+shape.key,shape,{},false);
    expect(group.querySelector('[data-hair-tone]').getAttribute('d')).toBe(shape.hairTone.path);
  }
  for(const id of ids)for(const shape of tones(id)){
    const deformed=deformContour(shape,[[0,4],[0,0],[0,0],[0,0]]);
    expect(deformed.hairTone.path).not.toBe(shape.hairTone.path);
    const group=svg('g');
    for(const edit of [{texture:'art'},{highlight:'art'}])drawHairTone(group,id,deformed,edit,true);
    expect(group.children).toHaveLength(0);
    drawHairTone(group,id,deformed,{},true);
    expect(group.querySelector('clipPath path').getAttribute('d')).toBe(deformed.path);
    expect(group.querySelector('[data-hair-tone]').getAttribute('d')).toBe(deformed.hairTone.path);
  }
});

it.each(['01','02'])('素体 %s 按需载入针织袖、泡泡袖和头饰，保留矢量分色及旧版袖型', async body=>{
  mockStudio();
  const {newProject,readSavedProject}=await load('geometry');
  const {drawFigure,figurePath}=await load('figure');
  const {loadPetAssets}=await load('vectorAssets');
  const {previousParts}=await load('previousParts');
  const {stickerLayers}=await load('petRuntime');
  const sleeves=['cloth-168','cloth-172','cloth-198','cloth-201','cloth-53'];
  const raw=newProject();
  raw.figure.body=body;
  raw.figure.clothes={sleeve:sleeves,headwear:['cloth-268-copy-1','cloth-269']};
  raw.figure.edits={'cloth-268-copy-1:whole':{regionColors:{accent1:'#abe4fa'}}};
  const assets=await loadPetAssets(raw);
  const saved=readSavedProject(JSON.parse(JSON.stringify(raw)),assets.catalog);
  const old=previousParts(assets);
  const layer=drawFigure(assets.figures,saved.figure,null,'clothes');
  for(const id of sleeves){
    const find=(data:any)=>data.figures.clothes.find((c:any)=>c.id===id);
    const current=find(assets),previous=find(old);
    expect(current.parts.map((p:any)=>p.key)).toEqual(['left','right']);
    for(const [index,part] of current.parts.entries()){
      expect(part.looseSleeve).toBe(true);
      expect(figurePath(part)).not.toBe(figurePath(previous.parts[index]));
      const sleeve=layer.querySelector('[data-figure-part="'+id+':'+part.key+'"]');
      expect(sleeve.querySelector(':scope > path').getAttribute('d')).toContain('C');
      const detail=sleeve.querySelector('path[data-color-region]').getAttribute('d');
      expect(detail.match(/M/g)).toHaveLength(['cloth-168','cloth-172'].includes(id)?4:1);
      expect(sleeve.querySelector('image')).toBeNull();
    }
  }
  const {sources}=await stickerLayers(saved);
  const skin=new DOMParser().parseFromString(sources.skin,'image/svg+xml');
  expect(skin.querySelectorAll('[data-figure-part^="cloth-268-copy-1:"]')).toHaveLength(3);
  expect(skin.querySelector('[data-color-region="accent1"]')?.getAttribute('fill')).toBe('#abe4fa');
  expect(skin.querySelector('[data-figure-part="cloth-269:whole"] > path')).toBeTruthy();
  expect(skin.querySelector('image')).toBeNull();
  expect(sources.hat).toBeUndefined();
  expect(sources.hatBack).toBeUndefined();
});

it.each(['01','02'])('素体 %s 的九款手绘袖型可对称微调，分色与旧版轮廓保持独立',async body=>{
  mockStudio();
  const {newProject,readSavedProject}=await load('geometry');
  const {loadPetAssets}=await load('vectorAssets');
  const {previousParts}=await load('previousParts');
  const {drawFigure,figurePath,figureParts}=await load('figure');
  const raw=newProject();
  raw.figure.body=body;
  const sleeves=[195,207,212,222,227,232,238,244,259].map(n=>'cloth-'+n);
  raw.figure.clothes={sleeve:sleeves};
  raw.figure.edits={'cloth-227:left':{flare:15,regionColors:{race:'#37658a'}}};
  const assets=await loadPetAssets(raw);
  const previous=previousParts(assets);
  const project=readSavedProject(JSON.parse(JSON.stringify(raw)),assets.catalog);
  const state=project.figure,layer=drawFigure(assets.figures,state,null,'clothes');
  const parts=figureParts(assets.figures,state).filter((p:any)=>p.slot==='sleeve');
  const before=figureParts(previous.figures,state).filter((p:any)=>p.slot==='sleeve');
  expect(parts).toHaveLength(2*sleeves.length);
  for(const id of sleeves){
    const [left,right]=parts.filter((p:any)=>p.garment===id);
    expect(left.rings[0].map(([x,y]:number[])=>[+(466.95-x).toFixed(4),y]).reverse()).toEqual(right.rings[0]);
    for(const part of [left,right]){
      const old=before.find((p:any)=>p.id===part.id);
      expect(part.rings[0]).toHaveLength(old.rings[0].length);
      expect(part.regions?.map((r:any)=>r.key)).toEqual(old.regions?.map((r:any)=>r.key));
      const path=layer.querySelector('[data-figure-part="'+part.id+'"] > path').getAttribute('d');
      expect(path).toContain('C');
      expect(path).not.toEqual(figurePath(old,state.edits[part.id]));
    }
  }
  const stripe=layer.querySelector('[data-figure-part="cloth-227:left"] [data-color-region="race"]');
  expect(stripe.getAttribute('fill')).toBe('#37658a');
  expect(stripe.getAttribute('d').match(/M/g)).toHaveLength(2);
  expect(stripe.getAttribute('d')).not.toContain('C');
  expect(layer.outerHTML).not.toMatch(/NaN|Infinity|<image/);
});

it.each(['01','02'])('素体 %s 羊耳分居耳发前后，鱼尾保留渐变和腰部锚点',async body=>{
  mockStudio();
  const {newProject}=await load('geometry');
  const {figureParts}=await load('figure');
  const {loadPetAssets}=await load('vectorAssets');
  const {createPetScene}=await load('petScene');
  const project=newProject();
  project.figure.body=body;
  project.figure.clothes={headwear:['cloth-300','cloth-305-copy-1','cloth-306'],back:['cloth-78','cloth-307']};
  const {catalog,figures}=await loadPetAssets(project);
  const render=()=>createPetScene({project,catalog,figureData:figures}).scene();
  const scene=render();
  const before=scene.querySelector('[data-figure-part="cloth-305-copy-1:left"]');
  const after=scene.querySelector('[data-figure-part="cloth-306:left"]');
  const locks=scene.querySelector('#studio-earhair');
  expect(before.compareDocumentPosition(locks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(locks.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const shine=scene.querySelector('[data-figure-part="cloth-300:left"] [data-color-region="sheen"]');
  expect(shine.getAttribute('fill')).toContain('url(#region-light-');
  const tail=()=>figureParts(figures,project.figure).find((part:any)=>part.id==='cloth-307:whole');
  const root=tail().rings[0][0];
  for(const tailBend of [-100,100]){
    project.figure.edits['cloth-307:whole']={color:'#476b89',tailBend};
    expect(tail().rings[0][0]).toEqual(root);
    const node=render().querySelector('[data-figure-part="cloth-307:whole"]');
    expect(node.querySelector('linearGradient')).toBeTruthy();
    expect(node.querySelector('path').getAttribute('fill')).toBe('#476b89');
    expect(node.querySelector('path').getAttribute('d')).toBe(node.lastElementChild.getAttribute('d'));
  }
});

it.each(['01','02'])('素体 %s 的背饰在后发前、身体后，垂兔耳、手选前层和旧版作品各自保留层级',async body=>{
  mockStudio();
  const {newProject}=await load('geometry');
  const {loadPetAssets}=await load('vectorAssets');
  const {createPetScene}=await load('petScene');
  const {stickerLayers}=await load('petRuntime');
  const project=newProject();
  project.figure.body=body;
  project.figure.clothes={headwear:'cloth-266',back:['cloth-78','cloth-189-copy-1']};
  Object.assign(project.selected,{back2:'back2_ribbon',back1:'back1_cap1',tuft:'tuft_07'});
  const {catalog,figures}=await loadPetAssets(project);
  const scene=(previousHair=false)=>createPetScene({project,catalog,figureData:{...figures,previousHair}}).scene();
  const root=scene();
  const wing='[data-figure-part="cloth-78:left"]',tail='[data-figure-part="cloth-189-copy-1:whole"]';
  const ordered=['[data-figure-part="cloth-266:left"]','#studio-back2','#studio-back1','#studio-tuft',wing,tail,'[data-figure="body"]'];
  for(const [i,sel] of ordered.entries()){
    expect(root.querySelectorAll(sel)).toHaveLength(1);
    if(i)expect(root.querySelector(ordered[i-1]).compareDocumentPosition(root.querySelector(sel)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  expect(scene(true).querySelector('[data-figure-plane="clothesBack"] '+wing)).toBeTruthy();
  const {sources}=await stickerLayers(JSON.parse(JSON.stringify(project)));
  expect(sources.hatBack).toContain('cloth-266:left');
  expect(sources.torso).toContain('cloth-78:left');
  expect(sources.torso.indexOf('cloth-78:left')).toBeLessThan(sources.torso.indexOf(body+':torso'));
  project.figure.edits['cloth-189-copy-1:whole']={plane:'front'};
  expect(scene().querySelector('[data-figure-plane="clothesFront"] '+tail)).toBeTruthy();
});

it.each(['01','02'])('素体 %s 的晚安表情仅识别实际戴着的睡帽及其副本',async body=>{
  mockStudio();
  const {newProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const project=newProject();
  project.figure.body=body;
  const id=body==='01'?'cloth-295':'cloth-295-copy-2';
  project.figure.clothes={headwear:['cloth-29',id]};
  const worn=await stickerLayers(JSON.parse(JSON.stringify(project)));
  expect(worn.sources.hat).toContain(id+':whole');
  expect(worn.wearingSleepCap).toBe(true);
  project.figure.edits[id+':whole']={removed:true};
  const removed=await stickerLayers(JSON.parse(JSON.stringify(project)));
  expect(removed.sources.hat).toContain('cloth-29:whole');
  expect(removed.sources.hat).not.toContain(id+':whole');
  expect(removed.wearingSleepCap).toBe(false);
});

it('水滴额链和宽缎发带随手动层级导出，其他发箍仍在刘海前',async()=>{
  mockStudio();
  const {newProject}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const project=newProject();
  project.figure.body='01';
  project.figure.clothes={headwear:['cloth-268','cloth-269','cloth-114']};
  project.figure.edits={'cloth-268:whole':{plane:'front'},'cloth-269:whole':{plane:'back'}};
  const {sources}=await stickerLayers(JSON.parse(JSON.stringify(project)));
  expect(sources.skin).toContain('cloth-268:left');
  expect(sources.skin).toContain('cloth-268:right');
  expect(sources.skin).not.toContain('cloth-268:whole');
  expect(sources.hat).toContain('cloth-268:whole');
  expect(sources.hat).toContain('cloth-114:');
  expect(sources.hatBack).toContain('cloth-269:whole');
});

it.each(['01','02'])('素体 %s 的颈部阴影随肤色变化，沿颈部裁剪并保留到表情导出', async body => {
  mockStudio();
  const {newStudioProject,drawFigure,setSkinTone}=await load('figure');
  const {stickerLayers}=await load('petRuntime');
  const data=JSON.parse(readFileSync(resolve(studio,'figureShapes.json'),'utf8'));
  const project=newStudioProject(data,body);
  for(const [skin,shade] of [['#ffefe5','#ffd3b9'],['#ffe8dc','#ffcdb2'],['#804030','#803927']]){
    project.figure=setSkinTone(data,project.figure,skin);
    const group=drawFigure(data,project.figure,null,'body');
    const neck=group.querySelector('[data-figure-part="'+body+':neck"]')!;
    const shadow=neck.querySelector('[data-neck-shadow]')!;
    const clip=neck.querySelector('clipPath')!;
    expect(shadow.getAttribute('fill')).toBe(shade);
    expect(shadow.parentElement!.getAttribute('clip-path')).toBe('url(#'+clip.id+')');
    expect(clip.firstElementChild!.getAttribute('d')).toBe(neck.querySelector(':scope > path')!.getAttribute('d'));
  }
  const {sources}=await stickerLayers(project);
  const doc=new DOMParser().parseFromString(sources.torso,'image/svg+xml');
  expect(doc.querySelector('[data-neck-shadow]')?.getAttribute('fill')).toBe('#803927');
});

it.each([false, true])('keeps brown irises and embeds both numbered vector highlights in thumbnail and sticker SVGs (dog ears %s)', async ears => {
  mockStudio();
  const {newProject} = await load('geometry');
  const {exportPetThumbnail, stickerLayers} = await load('petRuntime');
  const project = newProject();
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
  for (const xml of [thumbnail, sources.eyes]) {
    const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
    for (const side of ['left', 'right']) {
      const lid=doc.querySelector(`[data-piece="${side}-lid"]`)!;
      const lash=doc.querySelector(`[data-piece="${side}-upper"]`)!;
      expect(lid.compareDocumentPosition(lash) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const paint = doc.querySelector(`[data-piece="${side}-iris"] [data-iris-paint]`)!;
      expect(Array.from(paint.children, p => p.getAttribute('fill'))).toEqual([iris.color, '#38291e', '#cab6a7']);
      const shine = doc.querySelector(`[data-eye-shine="${side}"]`)!;
      expect(shine.querySelector('image')).toBeNull();
      expect(shine.querySelector('path')?.getAttribute('d')).toContain('C');
    }
  }
});

it('睫毛默认深棕，眉毛随主发色加深，透出的眼皮单独压色', async () => {
  mockStudio();
  const {newProject,readProject}=await load('geometry');
  const {drawEyes,paintInheritedEyes}=await load('eyes');
  const {presetParts,eyePresets}=await load('eyePresets');
  const {stickerLayers}=await load('petRuntime');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const project=newProject();
  project.figure.body='01';
  project.hairColor='#735265';
  const edits=project.edits.eyes_01={
    'left-upper':{followHair:true},'right-brow':{color:'#990011'},'right-lid':{color:'#778811'},
  };
  for (const side of ['left','right']) Object.assign(edits,presetParts(eyePresets[0],side,edits));
  const saved=readProject(JSON.parse(JSON.stringify(project)),catalog);
  const eyes=drawEyes('eyes_01',catalog,saved.edits.eyes_01,null,saved.hairColor);
  const fill=(key:string)=>eyes.querySelector('[data-piece="'+key+'"] > path')?.getAttribute('fill');
  expect(fill('left-upper')).toBe('#735265');
  expect(fill('right-upper')).toBe('#492f2b');
  expect(fill('left-brow')).toBe('#5c4251');
  paintInheritedEyes(eyes,'#ffffff');
  expect(fill('left-upper')).toBe('#ffffff');
  expect(fill('right-upper')).toBe('#492f2b');
  expect(fill('left-brow')).toBe('#cccccc');
  expect(fill('right-brow')).toBe('#990011');
  expect(fill('right-lid')).toBe('#778811');
  const {sources}=await stickerLayers(saved);
  expect(sources.eyes).not.toContain('--through-lid:');
  expect(sources.throughEyes).toContain('--through-lid:#402622');
  expect((await stickerLayers({...saved,eyesOverHair:false})).sources.throughEyes).toBeUndefined();
  const locksOnly={...saved,selected:{...saved.selected,fronthair:null}};
  expect((await stickerLayers(locksOnly)).sources.throughEyes).toContain('--through-lid:#402622');
  expect((await stickerLayers({...locksOnly,version:18})).sources.throughEyes).toBeUndefined();
});

it('眉眼在耳发和前发后共透出一次，遮罩跟随追加发片、自绘图和桌宠 ID 隔离', async () => {
  mockStudio();
  const {newProject,readProject}=await load('geometry');
  const {createPetScene}=await load('petScene');
  const {isolatePetIds}=await load('petRuntime');
  const catalog=JSON.parse(readFileSync(resolve(studio,'shapes.json'),'utf8'));
  const project=newProject();
  project.figure=null;
  const render=(patch={},scope='all',figureData={})=>{
    const root=document.createElementNS('http://www.w3.org/2000/svg','svg');
    root.append(createPetScene({project:{...project,...patch},catalog,category:'eyes',figureData}).scene({scope}));
    return root;
  };
  const overlay='[data-eyes-over-hair]';
  const shelf={items:[{bounds:[0,0,16,16],mount:[1,0,0,1,0,0],png:'data:image/png;base64,AA=='}],selected:0};
  const stacked=readProject({...newProject(),edits:{
    earhair_01:{'extra-1':{source:'earhair_02',shapeKey:'left'},'extra-2':{source:'earhair_03',shapeKey:'right'}},
    fronthair_01:{'extra-1':{source:'fronthair_02',shapeKey:'center'}},
  }},catalog);
  for(const patch of [{},{edits:stacked.edits},{groupOutlines:{hair:true}},{artwork:{eyes:shelf,fronthair:shelf,earhair:shelf}}]){
    const root=render(patch);
    isolatePetIds(root);
    const layer=root.querySelector(overlay)!;
    expect(layer.hasAttribute('opacity')).toBe(false);
    expect(layer.getAttribute('pointer-events')).toBe('none');
    expect(root.querySelectorAll(overlay+' > use')).toHaveLength(1);
    expect(layer.querySelectorAll('mask')).toHaveLength(1);
    const mask=layer.querySelector('mask')!;
    expect(mask.getAttribute('style')).toBe('mask-type:alpha');
    expect(mask.hasAttribute('maskUnits')).toBe(false);
    const copy=layer.querySelector(':scope > use')!;
    expect(copy.getAttribute('opacity')).toBe('0.4');
    expect(copy.getAttribute('mask')).toBe('url(#'+mask.id+')');
    const refs=Array.from(mask.querySelectorAll('use'),node=>root.querySelector(node.getAttribute('href')!)!);
    expect(refs).toHaveLength(2);
    const [locks,fringe]=refs;
    expect(fringe.nextElementSibling).toBe(layer);
    expect(fringe.querySelector('[id$="studio-fronthair"],[data-artwork="fronthair"]')).toBeTruthy();
    const eyes=root.querySelector(copy.getAttribute('href')!)!;
    expect(eyes.querySelector('[id$="studio-eyes"],[data-artwork="eyes"]')).toBeTruthy();
    expect(locks.querySelector('[id$="studio-earhair"],[data-artwork="earhair"]')).toBeTruthy();
    if(patch.edits){
      expect(locks.querySelectorAll('[data-piece^="extra-"]')).toHaveLength(2);
      expect(fringe.querySelectorAll('[data-piece^="extra-"]')).toHaveLength(1);
    }
    expect(eyes.compareDocumentPosition(locks)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(locks.compareDocumentPosition(fringe)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(layer.querySelector('[data-piece]')).toBeNull();
  }
  const solid=render({eyesOverHair:false});
  expect(solid.querySelector('#studio-eyes')!.compareDocumentPosition(solid.querySelector('#studio-earhair')!)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  for(const [absent,remaining] of [['earhair','fronthair'],['fronthair','earhair']]){
    const single=render({selected:{...project.selected,[absent]:null}});
    const refs=single.querySelectorAll(overlay+' mask use');
    expect(refs).toHaveLength(1);
    const source=single.querySelector(refs[0].getAttribute('href')!)!;
    expect(source.querySelector('#studio-'+remaining)).toBeTruthy();
    expect(source.nextElementSibling).toBe(single.querySelector(overlay));
  }
  const old=render({},'all',{previousHair:true});
  expect(old.querySelector(overlay+' > use')!.getAttribute('style')).toContain('--through-brow:none');
  expect(old.querySelector('#eye-fringe-mask use')!.getAttribute('mask')).toBe('url(#eye-earhair-clear)');
  expect(old.querySelector('#eye-earhair-clear use')!.getAttribute('href')).toBe('#earhair-source');
  const noFringe={selected:{...project.selected,fronthair:null}};
  expect(render(noFringe,'all',{previousHair:true}).querySelector(overlay)).toBeNull();
  expect(render({},'all',{legacyLook:true}).querySelector(overlay)).toBeNull();
  const brows=render({hiddenFeatures:{eyes:true}});
  expect(brows.querySelector(overlay+' > use')!.getAttribute('style')).not.toContain('--through-brow:none');
  expect(brows.querySelector('[data-piece="left-brow"]')!.getAttribute('style')).not.toContain('--eye-extras');
  expect(brows.querySelector('[data-piece="left-iris"]')).toBeNull();
  for(const patch of [{eyesOverHair:false},{hideFace:true},{hiddenFeatures:{eyes:true,brows:true}},{selected:{...project.selected,fronthair:null,earhair:null}}]){
    expect(render(patch).querySelector(overlay)).toBeNull();
  }
  expect(render({},'part').querySelector(overlay)).toBeNull();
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
  expect((await stickerLayers(project)).browsOverHair).toBe(true);
  expect((await stickerLayers({...project,version:18})).browsOverHair).toBe(false);
  expect((await stickerLayers({...project,eyesOverHair:false})).browsOverHair).toBe(false);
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

it('新增嘴型按选款编号随作品恢复，舌色和白色虎牙分层导出',async()=>{
  mockStudio();
  const {newProject}=await load('geometry');
  const {mouthStyles}=await load('drawnFinishes');
  const {mouthShapes}=await load('mouthShapes');
  const {stickerLayers}=await load('petRuntime');
  expect(Object.keys(mouthShapes)).toEqual(Object.keys(mouthStyles));
  const project=newProject();
  project.figure.body='01';
  for(const id of ['mouth_11','mouth_12','mouth_13','mouth_14','mouth_15']){
    project.mouthStyle=id;
    const {sources}=await stickerLayers(JSON.parse(JSON.stringify(project)));
    const doc=new DOMParser().parseFromString(sources.mouth,'image/svg+xml');
    const mouth=doc.querySelector('[data-mouth-style="'+id+'"]');
    expect(mouth,id).not.toBeNull();
    const paths=Array.from(mouth!.querySelectorAll('path'),p=>p.getAttribute('fill'));
    expect(paths).toEqual(id==='mouth_15'?['#c05b5b','#ffffff']:id==='mouth_14'?['#e8b0b0']:['#37282b']);
  }
});

it('嘴巴微调随作品与素体草稿恢复，覆盖主色时保留舌头、牙齿和其他五官',async()=>{
  mockStudio();
  const {newProject,readSavedProject,mouthColor,defaultMouth}=await load('geometry');
  const {stickerLayers}=await load('petRuntime');
  const {loadPetAssets}=await load('vectorAssets');
  const {createPetScene}=await load('petScene');
  const raw=newProject();
  raw.figure.body='01';
  raw.mouthStyle='mouth_10';
  delete raw.mouth;
  const {catalog}=await loadPetAssets(raw);
  const original=readSavedProject(raw,catalog);
  expect(original.mouth).toEqual(defaultMouth);
  expect(mouthColor(original)).toBe('#504646');
  const invalid=readSavedProject({...raw,mouth:{x:'7',y:Infinity,color:'url(#foreign)'}},catalog);
  expect(invalid.mouth).toEqual(defaultMouth);
  const before=(await stickerLayers(original)).sources;
  const project=readSavedProject(JSON.parse(JSON.stringify({
    ...raw,mouth:{x:-8,y:12,color:'#B93267'},
    bodySlots:{'02':{...raw,mouth:{x:-180,y:54,color:'#118822'}}},
  })),catalog);
  expect(project.mouth).toEqual({x:-8,y:12,color:'#b93267'});
  expect(mouthColor(project)).toBe('#b93267');
  expect(project.bodySlots['02'].mouth).toEqual({x:-48,y:48,color:'#118822'});
  const fills=(node:Element)=>Array.from(node.querySelectorAll('path'),p=>p.getAttribute('fill'));
  for(const [mouthStyle,detail] of [['mouth_10','#b45d5d'],['mouth_15','#ffffff']]){
    const {sources}=await stickerLayers({...project,mouthStyle});
    const doc=new DOMParser().parseFromString(sources.mouth,'image/svg+xml');
    const mouth=doc.querySelector('[data-mouth-style]')!;
    expect(mouth.getAttribute('transform')).toBe('translate(-8 12)');
    expect(fills(mouth)).toEqual(['#b93267',detail]);
    expect(sources.eyes).toEqual(before.eyes);
    expect(sources.skin).toEqual(before.skin);
  }
  const {drawMouth,drawMotionMouth}=createPetScene({project,catalog});
  expect(fills(drawMouth('mouth_10'))).toEqual(['#504646','#b45d5d']);
  expect(fills(drawMotionMouth('mouth_10'))).toEqual(['#bc9494','#ffb1b1','#ffffff','#b93267']);
  expect(fills(drawMotionMouth('mouth_15'))).toEqual(['#b93267','#ffffff']);
  const hidden=await stickerLayers({...project,hiddenFeatures:{mouth:true}});
  expect(hidden.sources).not.toHaveProperty('mouth');
});
