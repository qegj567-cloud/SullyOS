import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

class TestDOMPoint {
  x: number; y: number; z: number; w: number;
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  matrixTransform(m: any) {
    return new TestDOMPoint(m.a * this.x + m.c * this.y + m.e, m.b * this.x + m.d * this.y + m.f);
  }
  toJSON() { return { x: this.x, y: this.y, z: this.z, w: this.w }; }
}

class TestDOMMatrix {
  a: number; b: number; c: number; d: number; e: number; f: number;
  constructor(init?: number[]) {
    if (Array.isArray(init)) [this.a, this.b, this.c, this.d, this.e, this.f] = init;
    else { this.a = 1; this.b = 0; this.c = 0; this.d = 1; this.e = 0; this.f = 0; }
  }
  multiply(o: TestDOMMatrix) {
    return new TestDOMMatrix([
      this.a * o.a + this.c * o.b,
      this.b * o.a + this.d * o.b,
      this.a * o.c + this.c * o.d,
      this.b * o.c + this.d * o.d,
      this.a * o.e + this.c * o.f + this.e,
      this.b * o.e + this.d * o.f + this.f,
    ]);
  }
  translate(tx = 0, ty = 0) { return this.multiply(new TestDOMMatrix([1, 0, 0, 1, tx, ty])); }
  scale(sx = 1, sy = sx) { return this.multiply(new TestDOMMatrix([sx, 0, 0, sy, 0, 0])); }
  rotate(deg = 0) {
    const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    return this.multiply(new TestDOMMatrix([c, s, -s, c, 0, 0]));
  }
  inverse() {
    const det = this.a * this.d - this.b * this.c;
    return new TestDOMMatrix([
      this.d / det, -this.b / det, -this.c / det, this.a / det,
      (this.c * this.f - this.d * this.e) / det, (this.b * this.e - this.a * this.f) / det,
    ]);
  }
  transformPoint(p: { x: number; y: number }) { return new TestDOMPoint(p.x, p.y).matrixTransform(this); }
  toString() { return `matrix(${this.a} ${this.b} ${this.c} ${this.d} ${this.e} ${this.f})`; }
  static fromMatrix(m: any) { return new TestDOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]); }
}

class MiniSvgNode {
  tagName: string;
  attrs = new Map<string, string>();
  children: MiniSvgNode[] = [];
  parentNode: MiniSvgNode | null = null;
  dataset: Record<string, string>;
  constructor(tag: string) {
    this.tagName = tag;
    this.dataset = new Proxy({} as Record<string, string>, {
      set: (_, k: string, v: string) => {
        const attr = 'data-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
        this.attrs.set(attr, String(v));
        return true;
      },
      get: (_, k: string) => {
        const attr = 'data-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
        return this.attrs.get(attr) as string;
      },
    });
  }
  get id() { return this.attrs.get('id') || ''; }
  set id(v: string) { this.attrs.set('id', v); }
  setAttribute(k: string, v: string) { this.attrs.set(k, String(v)); }
  getAttribute(k: string) { return this.attrs.has(k) ? this.attrs.get(k)! : null; }
  hasAttribute(k: string) { return this.attrs.has(k); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  prepend(node: MiniSvgNode) {
    node.parentNode = this;
    this.children.unshift(node);
  }
  append(...nodes: any[]) {
    for (const n of nodes) {
      if (!n) continue;
      if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((c: MiniSvgNode) => c !== n);
      n.parentNode = this;
      this.children.push(n);
    }
  }
  querySelector(sel: string) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  querySelectorAll(sel: string): MiniSvgNode[] {
    const out: MiniSvgNode[] = [];
    const matches = (el: MiniSvgNode) => {
      if (sel === '*') return true;
      if (sel.split(',').some(s => /^\[[\w-]+\]$/.test(s) && el.hasAttribute(s.slice(1,-1)))) return true;
      const m = /^\[data-color-region="([^"]+)"\]$/.exec(sel);
      if (m) return el.attrs.get('data-color-region') === m[1];
      return false;
    };
    const walk = (el: MiniSvgNode) => {
      for (const c of el.children) { if (matches(c)) out.push(c); walk(c); }
    };
    walk(this);
    return out;
  }
}

beforeAll(() => {
  (globalThis as any).DOMPoint ??= TestDOMPoint;
  (globalThis as any).DOMMatrix ??= TestDOMMatrix;
  (globalThis as any).document ??= {
    createElementNS: (_ns: string, tag: string) => new MiniSvgNode(tag),
  };
});

const STUDIO_DIR = path.resolve('public/like520/vector-studio');
// The studio runs as unbundled JS. Import the public modules alongside
// their actual catalog files, after the test DOM has been installed.
type StudioFile = 'animalParts' | 'alignment' | 'eyePresets' | 'drawnFinishes' | 'eyes' | 'eyeArt' | 'figure' | 'glassLeg' | 'curves' | 'geometry' | 'personalCloset' | 'trims' | 'trimOperations' | 'wardrobeLooks' | 'petScene' | 'motions/poses';
function loadStudio(file: StudioFile) {
  return import(path.join(STUDIO_DIR, file + '.js').split(path.sep).join('/'));
}
const figureShapes = JSON.parse(readFileSync(path.join(STUDIO_DIR, 'figureShapes.json'), 'utf8'));
const harborSailor = JSON.parse(readFileSync(path.join(STUDIO_DIR, 'harbor-sailor.json'), 'utf8'));
const shapesCatalog = JSON.parse(readFileSync(path.join(STUDIO_DIR, 'shapes.json'), 'utf8'));
const partsManifest = JSON.parse(readFileSync(path.resolve('public/like520/parts/manifest.json'), 'utf8'));

function relativeLuminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const chan = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
}
function contrastRatio(a: string, b: string) {
  const l1 = relativeLuminance(a), l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

it('新建形象默认不加发丝高光，手动启用后重开保留',async()=>{
  const {newStudioProject}=await loadStudio('figure');
  const {readSavedProject}=await loadStudio('geometry');
  const hair=JSON.parse(readFileSync(path.join(STUDIO_DIR,'wardrobeHair.json'),'utf8'));
  const catalog={...shapesCatalog,...Object.fromEntries(Object.keys(hair).map(id=>[id,hair[id].shapes]))};
  for(const body of ['01','02','original']){
    const project=newStudioProject(figureShapes,body);
    expect(project.hairHighlights).toBe(false);
    expect(readSavedProject({...project,hairHighlights:true},catalog).hairHighlights).toBe(true);
  }
});

it.each(['01','02'])('素体 %s 墨夜裤腿覆盖双腿，莓糖袜口贴合小腿并随腿移动',async body=>{
  const {figureParts,figurePath,figurePose}=await loadStudio('figure');
  const {sampleRings}=await loadStudio('curves');
  const parts=figureParts(figureShapes,{body,edits:{},clothes:{bottom:'cloth-296',shoe:'cloth-297',sock:'cloth-281'}});
  const outline=(id:string)=>{
    const part=parts.find((p:any)=>p.id===id);
    const pose=figurePose(part);
    return sampleRings(figurePath(part))[0].map(([x,y]:number[])=>new DOMPoint(x,y).matrixTransform(pose));
  };
  const section=(path:DOMPoint[],y:number)=>{
    const hits:number[]=[];
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i];
      if((a.y>y)!==(b.y>y))hits.push(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y));
    }
    return [Math.min(...hits),Math.max(...hits)];
  };
  for(const [side,key] of [['left','legL'],['right','legR']]){
    const leg=outline(body+':'+key),pant=outline('cloth-296:'+side),shoe=outline('cloth-297:'+side);
    const sock=parts.find((p:any)=>p.id==='cloth-281:'+side);
    expect(sock.sockLeg).toBe(key);
    const top=Math.min(...outline(sock.id).map((p:DOMPoint)=>p.y));
    const bottom=Math.max(...leg.map((p:DOMPoint)=>p.y));
    const cuff=section(outline(sock.id),top+(side==='left'?13:7));
    const calf=section(leg,top+(side==='left'?13:7));
    expect(Math.abs(cuff[0]-calf[0])).toBeLessThan(5);
    expect(Math.abs(cuff[1]-calf[1])).toBeLessThan(5);
    for(let y=body==='01'?318:293;y<bottom-1;y+=1){
      const [l,r]=section(leg,y),[a,b]=section(pant,y),[c,d]=section(shoe,y);
      expect(Math.min(a,c),side+' outer at '+y).toBeLessThanOrEqual(l+.1);
      expect(Math.max(b,d),side+' inner at '+y).toBeGreaterThanOrEqual(r-.1);
    }
  }
});

it.each(['deer','snake'])('特殊身体 %s 在两种素体上保留剪贴分区，隐藏并保留裙裤、鞋袜和玻璃腿',async specialBody=>{
  const {newStudioFigure,switchProjectBody,figureParts,drawFigure,setSkinTone}=await loadStudio('figure');
  const {newProject,readSavedProject}=await loadStudio('geometry');
  const project=newProject();
  const specialColors={deer:{hoof:'#315284',spots:'#e4d6b9'},snake:{belly:'#ffeeaa'}};
  const clothes={bottom:['cloth-282-copy-1','cloth-289','cloth-296','cloth-18'],shoe:'cloth-22',sock:'cloth-19',legwear:'cloth-261'};
  const saved={...project,figure:{...newStudioFigure(figureShapes,'01'),specialBody,specialColors,clothes}};
  for(const body of ['01','02']){
    const switched=switchProjectBody(figureShapes,saved,body);
    const {figure}=readSavedProject(JSON.parse(JSON.stringify(switched)),shapesCatalog);
    expect(figure).toMatchObject({body,specialBody,specialColors,clothes});
    const state=setSkinTone(figureShapes,figure,'#c69268');
    const parts=figureParts(figureShapes,state);
    const skin=drawFigure(figureShapes,state,null,'body',undefined,parts);
    const animal=skin.querySelector('[data-special-body]');
    expect(animal.dataset.specialBody).toBe(specialBody);
    expect(animal.querySelectorAll('[clip-path]')).toHaveLength(specialBody==='deer'?1:2);
    const painted=animal.querySelectorAll('*').map((n:MiniSvgNode)=>n.getAttribute('fill') || n.getAttribute('stop-color'));
    expect(painted).toEqual(expect.arrayContaining(specialBody==='deer'?['#c69268','#315284','#e4d6b9']:['#ffeeaa']));
    const ids=(g:MiniSvgNode)=>g.children.map(n=>n.dataset.figurePart);
    expect(ids(skin)).not.toContain(body+':legL');
    expect(ids(skin)).not.toContain(body+':legR');
    expect(parts.every((p:any)=>!p.slot)).toBe(true);
    expect(ids(drawFigure(figureShapes,state,null,'clothes',undefined,parts))).toEqual([]);
    expect(ids(drawFigure(figureShapes,state,'cloth-18:whole','clothes',undefined,parts,false))).toEqual([]);
    const normal={...state,specialBody:undefined};
    const visible=drawFigure(figureShapes,normal,null,'body');
    expect(visible.querySelector('[data-special-body]')).toBeNull();
    expect(visible.querySelectorAll('[data-glass-leg]')).toHaveLength(2);
    expect(ids(drawFigure(figureShapes,normal,null,'clothes'))).toEqual(expect.arrayContaining(['cloth-22:left','cloth-18:whole','cloth-289:right','cloth-19:left']));
  }
});

it.each(['01','02'])('特殊身体在素体 %s 上仅试穿上半身，单件、套装和贴身连体衣都遵守同一规则',async body=>{
  const {newStudioFigure,figureParts,exportGarmentStyle}=await loadStudio('figure');
  const {wearGarments,garmentSnapshot}=await loadStudio('personalCloset');
  const clothes={bottom:'cloth-18',shoe:'cloth-22',sock:'cloth-19',legwear:'cloth-261'};
  const edits={'cloth-18:whole':{color:'#cc8199'},'cloth-19:left':{y:3}};
  const trims=[{id:'trim-1',kind:'mini-bow',host:'cloth-18:whole',points:[[220,280],[245,280]]}];
  const state={...newStudioFigure(figureShapes,body),specialBody:'deer',clothes,edits,trims};
  for(const [slot,id] of Object.entries(clothes)){
    expect(()=>wearGarments(state,{clothes:{[slot]:id},edits:{},trims:[]},'item')).toThrow('普通双腿');
  }
  const look={clothes:{bottom:'cloth-23',coat:'cloth-185',collar:'cloth-26',sock:'cloth-19',shoe:'cloth-190'},
    edits:{'cloth-19:left':{y:7},'cloth-185:whole':{color:'#243863'}},trims:[]};
  const {figure,id}=wearGarments(state,look,'outfit');
  expect(id).toBe('cloth-185');
  expect(figure).toMatchObject({clothes:{...clothes,coat:id,collar:'cloth-26'},edits,trims});
  const visible=figureParts(figureShapes,figure).filter((p:any)=>p.slot).map((p:any)=>p.id);
  expect(visible.sort()).toEqual(['cloth-185:sleeveL','cloth-185:sleeveR','cloth-185:whole','cloth-26:whole']);
  const style=exportGarmentStyle(figureShapes,figure,'coat',id,garmentSnapshot(figure,{coat:id}));
  expect(style.catalogItem.parts.map((p:any)=>p.key)).toEqual(['whole','sleeveL','sleeveR']);
  expect(figureParts(figureShapes,{...figure,specialBody:undefined}).map((p:any)=>p.id))
    .toEqual(expect.arrayContaining(['cloth-185:pantL','cloth-185:pantR','trim-1:whole','cloth-18:whole']));
});

it('特殊身体只从已登记的造型和配色恢复，不影响旧素体',async()=>{
  const {readFigure}=await loadStudio('figure');
  expect(readFigure({body:'01'}).specialBody).toBeUndefined();
  expect(readFigure({body:'original',specialBody:'deer'}).specialBody).toBeUndefined();
  const rejected=readFigure({body:'02',specialBody:['snake'],specialColors:{snake:{belly:'not-a-color',invalid:'#123456'}}});
  expect(rejected.specialBody).toBeUndefined();
  expect(rejected.specialColors).toBeUndefined();
});

it.each(['01','02'])('素体 %s 新版眉眼整体上移两格，旧版、鼻子和嘴巴保持原位',async body=>{
  const {headPose}=await loadStudio('figure');
  const state={body,edits:{}};
  const head=headPose(figureShapes,state);
  const eye=head.translate(238,201).scale(.933,.93).translate(-238,-201);
  expect(headPose(figureShapes,state,'eyes')).toEqual(head.translate(238,199).scale(.933,.93).translate(-238,-201));
  expect(headPose({...figureShapes,previousFace:true},state,'eyes')).toEqual(eye);
  expect(headPose({...figureShapes,legacyLook:true},state,'eyes')).toEqual(head);
  expect(headPose(figureShapes,state,'mouth')).toEqual(head.translate(238,257).scale(.933,.98).translate(-238,-257));
  expect(headPose(figureShapes,state,'nose')).toEqual(head.translate(238,257-241/159.9-1).scale(.933,.98).translate(-238,-257));
});

it.each(['01','02'])('素体 %s 发片按新版画稿对位，保留旧作品和自绘图层的坐标',async body=>{
  const {headPose}=await loadStudio('figure');
  const state={body,edits:{}};
  const head=headPose(figureShapes,state);
  for(const [cat,w,h,dx,dy] of [
    ['fronthair',.913,.94,20.9,19.24],['earhair',.8178,.869,43.4,41.59],
    ['back1',.982,.982,4.29,3.97],['back2',.982,.982,4.29,3.97],['tuft',1,1,0,0],
  ] as const){
    const before=head.translate(dx,dy).scale(w,h);
    const after=headPose(figureShapes,state,cat);
    expect([after.a,after.b,after.c,after.e]).toEqual([before.a,before.b,before.c,before.e]);
    if(cat==='back1'){
      const dropAt=(y:number)=>(after.d-before.d)*y+after.f-before.f;
      expect(dropAt(46)).toBeCloseTo(12,6);
      expect(dropAt(261)).toBeCloseTo(0,6);
    }else{
      expect(after.d).toBe(before.d);
      expect(after.f-before.f).toBeCloseTo(cat==='back2' || cat==='tuft'?12:0,6);
    }
    const original=cat==='earhair'?head.translate(238,0).scale(.94,1).translate(-238,0):head;
    expect(headPose({...figureShapes,previousHair:true},state,cat)).toEqual(original);
    expect(headPose(figureShapes,state,cat,true)).toEqual(original);
  }
});

function bottomAt(ring:number[][],x:number){
  let bottom=-Infinity;
  for(let i=1;i<ring.length;i++){
    const [a,b]=ring[i-1],[c,d]=ring[i];
    if((a<=x)!==(c<=x))bottom=Math.max(bottom,b+(d-b)*(x-a)/(c-a));
  }
  return bottom;
}

it.each(['01','02'])('素体 %s 的内置头顶发片下缘藏在下巴后面',async body=>{
  const {headPose,figurePath}=await loadStudio('figure');
  const {sampleRings}=await loadStudio('curves');
  const hair=JSON.parse(readFileSync(path.join(STUDIO_DIR,'wardrobeHair.json'),'utf8'));
  const pose=headPose(figureShapes,{body,edits:{}},'back1');
  const head=figureShapes.bodies[body].find((p:any)=>p.key==='head');
  const jaw=sampleRings(figurePath(head))[0];
  for(const id of Object.keys(hair).filter(id=>id.startsWith('back1_cap'))){
    const cap=sampleRings(hair[id].shapes[0].path)[0].map(([x,y]:number[])=>[pose.a*x+pose.e,pose.d*y+pose.f]);
    for(let x=183;x<=283;x+=5)expect(bottomAt(cap,x),id).toBeLessThan(bottomAt(jaw,x));
  }
});

it('十六款上睫毛左右对称，睁眼时瞳孔正上方的开口等高，回勾内侧保留眼白',async()=>{
  const {eyePart,updateEyeOpening,scleraPath}=await loadStudio('eyes');
  const {sampleRings}=await loadStudio('curves');
  const sources=Object.keys(shapesCatalog).filter(id=>id.startsWith('eyes_') && shapesCatalog[id].some((p:any)=>p.key==='left-upper'));
  expect(sources).toHaveLength(16);
  for(const source of sources){
    for(const side of ['left','right']){
      const left=side==='left',x=left?180:295;
      const edits={[side+'-upper']:{source}};
      const part=(kind:string)=>eyePart(shapesCatalog,'eyes_01',edits,side+'-'+kind);
      const upper=part('upper'),edge=new MiniSvgNode('path');
      updateEyeOpening({querySelectorAll:()=>[edge],querySelector:()=>null},upper);
      const clip=edge.getAttribute('d')!;
      if(source==='eyes_04'){expect(clip).toBe('');continue;}
      if(source==='eyes_08' || source==='eyes_11')expect(clip.match(/M/g)?.length,source+side).toBeGreaterThan(1);
      const ring=sampleRings(upper.shape.path)[0];
      expect(bottomAt(ring,x)).toBeCloseTo(261,1);
      const white=scleraPath(part('iris'),upper);
      const xs=sampleRings(white)[0].map(([x]:number[])=>x);
      if(source==='eyes_01' || source==='eyes_10')expect(left?Math.min(...xs):475-Math.max(...xs)).toBeLessThan(136);
    }
  }
});

it('眼白与眼皮复用睫毛采样，改色不重算，微调和左右换款与重新采样一致',async()=>{
  const {eyePart,scleraPath}=await loadStudio('eyes');
  const curves=await loadStudio('curves');
  const catalog={eyes_01:structuredClone(shapesCatalog.eyes_01),eyes_11:structuredClone(shapesCatalog.eyes_11)};
  const upper={source:'eyes_11',color:'#402622',curve:0,x:0,y:0,angle:0,height:100,flipX:false};
  const iris={x:0,curve:0};
  const draw=(source:typeof catalog,side='left')=>{
    const edits={[side+'-upper']:upper,[side+'-iris']:iris};
    const part=(kind:string)=>eyePart(source,'eyes_01',edits,side+'-'+kind);
    const white=scleraPath(part('iris'),part('upper'));
    const {path,bounds}=part('lid').shape;
    return {white,path,bounds};
  };
  const sample=vi.spyOn(curves,'sampleRings');
  try{
    const first=draw(catalog);
    // One sample each for the pupil, lash and fitted crease.
    expect(sample).toHaveBeenCalledTimes(3);
    sample.mockClear();
    upper.color='#567890';
    expect(draw(catalog)).toEqual(first);
    expect(sample).not.toHaveBeenCalled();
    upper.x=4;
    const moved=draw(catalog);
    expect(moved).not.toEqual(first);
    expect(sample).toHaveBeenCalledTimes(1);
    expect(moved).toEqual(draw(structuredClone(catalog)));
    for(const patch of [{y:-3},{height:112},{angle:12},{curve:35},{flipX:true},{source:'eyes_01'}]){
      Object.assign(upper,patch);
      for(const side of ['left','right'])expect(draw(catalog,side)).toEqual(draw(structuredClone(catalog),side));
    }
    for(const patch of [{x:8},{curve:-20}]){
      Object.assign(iris,patch);
      expect(draw(catalog)).toEqual(draw(structuredClone(catalog)));
    }
  }finally{sample.mockRestore();}
});

it('眼皮沿睫毛移动，默认随素体头部肤色加深',async()=>{
  const {eyePart,eyelidColor}=await loadStudio('eyes');
  const {newProject}=await loadStudio('geometry');
  const project=newProject();
  const color=()=>eyelidColor(project,shapesCatalog,figureShapes);
  for(const body of ['01','02']){
    project.figure={body,edits:{}};
    expect(color()).toBe('#d1beb4');
    project.figure.edits[body+':head']={color:'#cc9877'};
    expect(color()).toBe('#a77d62');
  }
  for(let i=1;i<=7;i++){
    const lid=(y:number)=>eyePart(shapesCatalog,'eyes_01',{
      'left-upper':{source:'eyes_11',y},'left-lid':{source:'eyes_0'+i},
    },'left-lid').shape;
    expect(lid(8).bounds[1]-lid(0).bounds[1]).toBeCloseTo(8);
    expect(lid(0).path).not.toMatch(/NaN|Infinity/);
  }
});

it('眼皮主线中点一致，07 连续成弧，04 保留第二条线',async()=>{
  const {eyePart}=await loadStudio('eyes');
  const {rings,split}=await loadStudio('curves');
  for(const side of ['left','right']){
    for(const upper of ['eyes_01','eyes_08','eyes_11']){
      let anchor:number[]|undefined;
      for(let i=1;i<=7;i++){
        const key=side+'-lid';
        const edits={[side+'-upper']:{source:upper,angle:15},[key]:{source:'eyes_0'+i}};
        const paths=rings(eyePart(shapesCatalog,'eyes_01',edits,key).shape.path);
        expect(paths).toHaveLength(i===4?2:1);
        const [a,b]=paths[0].map((span:number[][])=>split(span,.5)[0][3]);
        const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
        anchor ??= mid;
        expect(mid[0]).toBeCloseTo(anchor[0],2);
        expect(mid[1]).toBeCloseTo(anchor[1],2);
      }
    }
  }
});

it('规整十字的竖线超过横线两倍，方圆微调后仍保持长轴',async()=>{
  const {shineSymbol}=await loadStudio('eyeArt');
  const {sampleRings}=await loadStudio('curves');
  for(const curve of [0,-60,60]){
    const ring=sampleRings(shineSymbol('cross',curve).getAttribute('d'))[0];
    const span=(i:number)=>{
      const values=ring.map((p:number[])=>p[i]);
      return Math.max(...values)-Math.min(...values);
    };
    expect(span(1)).toBeGreaterThan(span(0)*2);
    if(!curve)expect(span(0)).toBe(2);
  }
});

it('眼白只依据当前眼珠与睫毛生成，单眼的缩放、移动和换款各自生效',async()=>{
  const {scleraPath,eyePart}=await loadStudio('eyes');
  const {newProject,readProject}=await loadStudio('geometry');
  const project=newProject();
  project.edits.eyes_01={
    'left-upper':{source:'eyes_11'}, 'right-upper':{source:'eyes_10'},
    'left-iris':{source:'eyes_08'}, 'right-iris':{source:'eyes_09'},
  };
  const edits=readProject(JSON.parse(JSON.stringify(project)),shapesCatalog).edits.eyes_01;
  const part=(key:string)=>eyePart(shapesCatalog,'eyes_01',edits,key);
  const white=(side:string)=>scleraPath(part(side+'-iris'),part(side+'-upper'),part(side+'-white').edit);
  const left=white('left'),right=white('right');
  expect(edits).toEqual(project.edits.eyes_01);
  for(const edit of [{x:-4},{height:120},{curve:40},{source:'eyes_09'}]){
    edits['left-iris']={source:'eyes_08',...edit};
    expect(white('left')).not.toEqual(left);
    expect(white('left')).not.toMatch(/NaN|Infinity/);
    expect(white('right')).toEqual(right);
  }
  for(const id of ['eyes_08','eyes_09','eyes_10','eyes_11']){
    expect(JSON.parse(readFileSync(path.join(STUDIO_DIR,'pieces',id+'.json'),'utf8'))).toEqual(shapesCatalog[id]);
    for(const shape of shapesCatalog[id])expect(shape.path).toMatch(/^M.*[CQ].*Z$/);
  }
});

it('追加的眼部款式有独立的左右分片，预设覆盖每一款，旧编号不变',async()=>{
  const {extraEyeParts,eyePresets,presetParts}=await loadStudio('eyePresets');
  const {readProject,newProject}=await loadStudio('geometry');
  const used=new Set(eyePresets.slice(24).flatMap((preset:any)=>Object.values(presetParts(preset,'left')).map((e:any)=>e.source)));
  for(const [kind,parts] of Object.entries<Record<string,string>>(extraEyeParts)){
    for(const [number,source] of Object.entries(parts)){
      const shapes=shapesCatalog[source];
      expect(shapes.map((p:any)=>p.key)).toEqual(['left-'+kind,'right-'+kind]);
      expect(shapesCatalog['eyes_'+number.padStart(2,'0')]?.some((p:any)=>p.key==='left-'+kind)).toBeFalsy();
      expect(used.has(source)).toBe(true);
      expect(JSON.parse(readFileSync(path.join(STUDIO_DIR,'pieces',source+'.json'),'utf8'))).toEqual(shapes);
      const raw=newProject();
      raw.selected.eyes=source;
      expect(()=>readProject(raw,shapesCatalog)).toThrow('完整的眼睛');
    }
  }
});

it('每款眼珠换款时中心不变，整眼预设沿用现有的可编辑存档结构',async()=>{
  const {eyePart}=await loadStudio('eyes');
  const {newProject,readProject}=await loadStudio('geometry');
  const {eyePresets,presetParts}=await loadStudio('eyePresets');
  expect(eyePresets).toHaveLength(42);
  for(const side of ['left','right']){
    for(const source of Object.keys(shapesCatalog).filter(k=>k.startsWith('eyes_'))){
      const key=side+'-iris';
      if(!shapesCatalog[source].some((s:{key:string})=>s.key===key))continue;
      const {shape:{bounds:[l,t,r,b]}}=eyePart(shapesCatalog,'eyes_01',{[key]:{source}},key);
      expect((l+r)/2).toBeCloseTo(side==='left'?180:295);
      expect((t+b)/2).toBeCloseTo(275);
    }
    for(const preset of eyePresets){
      const project=newProject(),lid=side+'-lid';
      const parts=presetParts(preset,side,{[lid]:{color:'#bb6644'}});
      expect(parts[lid].color).toBe('#bb6644');
      expect(parts[side+'-iris']).not.toHaveProperty('color');
      expect(parts[side+'-brow']).toBeUndefined();
      project.edits.eyes_01=parts;
      expect(readProject(JSON.parse(JSON.stringify(project)),shapesCatalog).edits.eyes_01).toEqual(parts);
    }
  }
});

it('整眼和整合预设保留两侧的独立瞳色、高光色和睫毛跟色，存档重开后也一致',async()=>{
  const {eyePresets,facePresets,presetParts}=await loadStudio('eyePresets');
  const {newProject,readProject}=await loadStudio('geometry');
  const project=newProject();
  const colors={
    'left-iris':{color:'#51708b',shineColor:'#fff9dd'},'right-iris':{color:'#6a4336',shineColor:'#aaccee'},
    'left-upper':{followHair:true},'right-white':{color:'#fefcff'},
  };
  const edits=project.edits.eyes_01=structuredClone(colors);
  for(const preset of [...eyePresets,...facePresets]){
    for(const side of ['left','right'])Object.assign(edits,presetParts(preset,side,edits));
    expect(edits).toMatchObject(colors);
  }
  expect(readProject(JSON.parse(JSON.stringify(project)),shapesCatalog).edits.eyes_01).toMatchObject(colors);
});

it('整合预设引用唯一的整眼搭配，保留双眼位置、眉色和可编辑的鼻嘴',async()=>{
  const {eyePresets,facePresets,presetParts}=await loadStudio('eyePresets');
  const {newProject,readProject}=await loadStudio('geometry');
  const eyes=new Set(eyePresets.map(([name]:[string])=>name));
  expect(eyes.size).toBe(eyePresets.length);
  expect(facePresets).toHaveLength(12);
  expect(new Set(facePresets.map(({name}:{name:string})=>name)).size).toBe(facePresets.length);
  for(const preset of facePresets){
    expect(eyes.has(preset.eye)).toBe(true);
    const project=newProject();
    const edits=project.edits.eyes_01={left:{y:-6},right:{y:5},'left-brow':{color:'#7d5341'}};
    for(const side of ['left','right']){
      const parts=presetParts(preset,side,edits);
      expect(parts[side+'-brow'].source).toBe(preset.brow);
      Object.assign(edits,parts);
    }
    project.nose.style=preset.nose;
    project.mouthStyle=preset.mouth;
    const restored=readProject(JSON.parse(JSON.stringify(project)),shapesCatalog);
    expect(restored.edits.eyes_01).toMatchObject({left:{y:-6},right:{y:5},'left-brow':{color:'#7d5341'}});
    expect(restored.edits.eyes_01).toEqual(edits);
    expect(restored.mouthStyle).toBe(preset.mouth);
    expect(restored.nose.style).toBe(preset.nose);
  }
});

it('月牙和碎星用完整圆形贴着睫毛，移动睫毛时保留手调高低',async()=>{
  const {drawEyeShine,eyePart}=await loadStudio('eyes');
  for(const side of ['left','right']){
    for(const shine of ['03','06','dot']){
      const anchor=(y:number,shineY=0)=>{
        const edits={
          [side+'-upper']:{source:'eyes_08',y},
          [side+'-iris']:{source:'eyes_09',height:125,shine,shineY},
        };
        const part=(kind:string)=>eyePart(shapesCatalog,'eyes_01',edits,side+'-'+kind);
        const g=drawEyeShine(part('iris'),side,part('upper')).children[0];
        if(shine!=='dot'){
          const disk=g.children[0].getAttribute('d').split('Z')[0];
          expect(disk.match(/A/g)).toHaveLength(2);
        }
        return Number(g.getAttribute('transform').match(/^translate\(\S+ ([^)]+)\)/)[1]);
      };
      const base=anchor(0);
      expect(anchor(5)-base).toBeCloseTo(shine==='dot'?0:4);
      expect(anchor(5,7)-anchor(5)).toBeCloseTo(7);
    }
  }
});

it('内置眼珠的每个接点都沿同一条切线平滑过渡',async()=>{
  const {rings}=await loadStudio('curves');
  for(const [id,parts] of Object.entries(shapesCatalog) as [string,{key:string,path:string}[]][]){
    if(!id.startsWith('eyes_'))continue;
    for(const part of parts.filter(p=>p.key.endsWith('-iris'))){
      const [segments]=rings(part.path);
      for(let i=0;i<segments.length;i++){
        const [,,a,p]=segments[i],b=segments[(i+1)%segments.length][1];
        const ux=p[0]-a[0],uy=p[1]-a[1],vx=b[0]-p[0],vy=b[1]-p[1];
        expect((ux*vx+uy*vy)/(Math.hypot(ux,uy)*Math.hypot(vx,vy)),id+part.key).toBeCloseTo(1,6);
      }
    }
  }
});

it('内置高光镜像内收，并在基准位置上保留同向和内收偏移',async()=>{
  const {eyeShine}=await loadStudio('eyeArt');
  const {eyeLights}=await loadStudio('drawnFinishes');
  const {shineNames}=await loadStudio('geometry');
  for(const shine of Object.keys({...eyeLights,...shineNames}))for(const side of ['left','right']){
    const shape={bounds:[0,0,50,60]};
    const offset=(edit:object)=>eyeShine({shape,edit:{shine,...edit}},side,'').children[0].getAttribute('transform');
    expect(offset({})).toContain(side==='left'?'translate(31 30)':'translate(19 30)');
    expect(offset({shineIn:2,shineX:1})).toContain(side==='left'?'translate(34 30)':'translate(18 30)');
  }
});

it('桌宠拖动时复用自己的汗滴和动感线，切换动作后不会误用其他道具', async () => {
  const {poses} = await loadStudio('motions/poses');
  const lift = poses.find((p: {id: string}) => p.id === 'lift');
  const first = lift.at(0), next = lift.at(.35);
  const actor = {lm:{crown:[130,20]}};
  const [marks] = first.props(actor);
  const [drop] = first.faceProps(actor);
  expect(marks.getAttribute('opacity')).toBe('0');
  actor.lm.crown = [150,40];
  expect(next.props(actor,null,marks)[0]).toBe(marks);
  expect(next.faceProps(actor,null,drop)[0]).toBe(drop);
  expect(marks.getAttribute('opacity')).toBe('0.6');
  expect(drop.getAttribute('transform')).toBe('translate(242 110)');
  expect(next.props(actor,null,drop)[0].hasAttribute('data-lift-lines')).toBe(true);
  expect(next.faceProps(actor)[0] === drop).toBe(false);
});

it('画布按屏幕像素过滤触屏抖动，正常拖动跟手，鼠标可小幅调整', async () => {
  const { dragPoint } = await loadStudio('alignment');
  const drag = { clientStart: [100, 150], moved: false };
  const move = (dx: number, dy: number, pointerType = 'touch') =>
    dragPoint(drag, { clientX: 100 + dx, clientY: 150 + dy, pointerType });
  expect(move(2, 2)).toBeNull();
  expect(drag.moved).toBe(false);
  expect(move(4, 0)).toMatchObject({ x: 104, y: 150 });
  expect(drag.moved).toBe(true);
  expect(move(2, 0)).toMatchObject({ x: 102, y: 150 });
  drag.moved = false;
  expect(move(1, 0, 'mouse')).toMatchObject({ x: 101, y: 150 });
  expect(dragPoint(drag, { clientX: 101, clientY: 150, pointerType: 'mouse' }, true)).toBeNull();
});

describe('造型室发片渐变', () => {
  it('逐风刺发在统一染色时三片都随发梢或发顶一起提亮', async () => {
    const {hairFill} = await loadStudio('geometry');
    const hair = JSON.parse(readFileSync(path.join(STUDIO_DIR, 'wardrobeHair.json'), 'utf8'));
    const [under, fringe] = hair.fronthair_18.shapes, [cap] = hair.back1_cap9.shapes;
    for (const dye of ['#ffffff', '#f5f6fa', '#523c3c']) {
      for (const mode of ['darkTop', 'lightTop']) {
        const layers = [under, cap, fringe].map(shape => {
          const parent = new MiniSvgNode('svg');
          hairFill(parent, 'hair', shape, dye, mode);
          return parent.children[0].children.map(stop => stop.getAttribute('stop-color')!);
        });
        expect(layers[2].at(-1)).toBe(dye);
        for (let i = 0; i < 5; i++) {
          for (const start of [1, 3, 5]) {
            const values = layers.map(stops => parseInt(stops[i].slice(start, start + 2), 16));
            expect(values[0]).toBeLessThanOrEqual(values[1]);
            expect(values[1]).toBeLessThanOrEqual(values[2]);
            expect(values[2] - values[0]).toBeLessThanOrEqual(16);
          }
        }
      }
    }
  });

  it('按中分2灰模从每片自己的发梢向上淡出，白发不变灰，调整轮廓后仍跟随发片', async () => {
    const {newProject, hairShape, defaultGradientStrength} = await loadStudio('geometry');
    const {createPetScene} = await loadStudio('petScene');
    const project = newProject();
    const id = 'fronthair_centerpart2';
    const catalog = {[id]: JSON.parse(readFileSync(path.join(STUDIO_DIR, 'wardrobeHair.json'), 'utf8'))[id].shapes};
    project.selected.fronthair = id;
    project.hairColor = '#bababa';
    const {drawHair} = createPetScene({project, catalog});
    const stops = (key: string, edits = {}) => {
      const shape = hairShape(catalog, id, edits, key);
      const node: MiniSvgNode = drawHair('fronthair', id, key, shape);
      const gradient = node.children.find(child => child.tagName === 'linearGradient')!;
      expect(gradient.id).toBe('hair-fill-fronthair-' + key);
      const [,top,,bottom] = shape.visualBounds || shape.bounds;
      expect([Number(gradient.getAttribute('y1')),Number(gradient.getAttribute('y2'))]).toEqual([bottom,top]);
      return gradient.children.map(child => child.getAttribute('stop-color'));
    };
    expect(defaultGradientStrength).toBe(75);
    expect(project.hairGradient).toBe('darkTop');
    for (const {key} of catalog[id]) {
      const colors = stops(key);
      if (key.startsWith('root-')) expect(colors.at(-1)).toBe('#888888');
      else expect(colors).toEqual(['#d5d5d5','#cbcbcb','#c2c2c2','#bdbdbd','#bababa']);
    }
    project.hairColor = '#ffffff';
    expect(stops('center')).toEqual(Array(5).fill('#ffffff'));
    project.hairColor = '#ceb8f0';
    const copy = {source: id,shapeKey:'left',contour:[[0,-20],[0,0],[0,0],[0,37]]};
    expect(stops('extra-1',{'extra-1':copy})).toEqual(['#e1d4f6','#dac9f4','#d4c1f2','#d0bbf1','#ceb8f0']);
    project.hairGradientStrength = 25;
    expect(stops('left')).toEqual(['#d4c1f2','#d2bef1','#d0bbf1','#cfb9f0','#ceb8f0']);
    project.hairGradientStrength = 100;
    expect(stops('left')[0]).toBe('#e7ddf8');
    project.edits[id] = {center:{gradientStrength:50}};
    expect(stops('center')[0]).toBe('#dbcaf4');
    expect(stops('center').at(-1)).toBe('#ceb8f0');
  });

  it('齐刘海仅中片降低默认渐变，手调分片和全局强度都能覆盖默认值',async()=>{
    const {newProject,hairShape}=await loadStudio('geometry');
    const {createPetScene}=await loadStudio('petScene');
    const project=newProject(),id='fronthair_02';
    project.selected.fronthair=id;
    project.hairColor='#bababa';
    const {drawHair}=createPetScene({project,catalog:shapesCatalog});
    const tip=(key:string)=>{
      const shape=hairShape(shapesCatalog,id,project.edits[id] || {},key);
      const layer:MiniSvgNode=drawHair('fronthair',id,key,shape);
      return layer.children.find(n=>n.tagName==='linearGradient')!.children[0].getAttribute('stop-color');
    };
    expect(['left','center','right'].map(tip)).toEqual(['#d5d5d5','#c9c9c9','#d5d5d5']);
    project.hairGradientStrength=25;
    expect(tip('center')).toBe(tip('left'));
    project.edits[id]={center:{gradientStrength:50}};
    expect(tip('center')).toBe('#cccccc');
  });

  it('左右和中发窝始终比同色刘海深，复制、缩略图与反向满强度渐变遵循同一规则', async () => {
    const {hairShape, hairFill, baseColor} = await loadStudio('geometry');
    const custom = JSON.parse(readFileSync(path.join(STUDIO_DIR, 'wardrobeHair.json'), 'utf8'));
    const catalog = {...shapesCatalog, fronthair_centerpart2: custom.fronthair_centerpart2.shapes};
    const rootColors = (shape: any, dye: string, mode: string, strength = 100) => {
      const parent = new MiniSvgNode('svg');
      const fill = hairFill(parent, 'test', shape, dye, mode, {gradientStrength:strength});
      return parent.children.length ? parent.children[0].children.map(stop => stop.getAttribute('stop-color')!) : [fill];
    };
    for (const id of Object.keys(catalog).filter(key => key.startsWith('fronthair_'))) {
      const roots = catalog[id].filter((s: {key:string}) => s.key.startsWith('root-'));
      expect(roots.length).toBeGreaterThan(0);
      for (const root of roots) {
        const style = hairShape(catalog, id, {}, root.key);
        for (const mode of ['flat', 'lightTop', 'darkTop']) {
          for (const dye of ['#160d21', '#af6175', '#ffffff']) {
            const stops = rootColors(style, dye, mode);
            expect(stops.every((tone:string) => relativeLuminance(tone) < relativeLuminance(dye))).toBe(true);
          }
          const preview = rootColors(root, 'var(--hair-preview)', mode);
          expect(preview.every((tone:string) => tone.startsWith('color-mix(in srgb, var(--hair-preview), black '))).toBe(true);
        }
        const copied = hairShape(catalog, id, {'extra-1': {source:id, shapeKey:root.key}}, 'extra-1');
        expect(rootColors(copied, '#bababa', 'darkTop', 0)).toEqual(['#888888']);
        expect(rootColors(root, baseColor(root), 'flat')).toEqual(rootColors(root, baseColor(catalog[id][0]), 'flat'));
      }
    }
  });

  it.each(['01','02'])('%s 的长后发保留浅色底，发梢跟随 75% 默认强度和已保存的覆盖值', async body => {
    const {newProject, readProject, hairShape} = await loadStudio('geometry');
    const {createPetScene} = await loadStudio('petScene');
    const hair = JSON.parse(readFileSync(path.join(STUDIO_DIR, 'wardrobeHair.json'), 'utf8'));
    const catalog = {...shapesCatalog, ...Object.fromEntries(Object.entries(hair).map(([id,row]:[string,any]) => [id,row.shapes]))};
    const project = newProject();
    project.figure.body = body;
    project.hairColor = '#333333';
    const stops = (saved: any, key: string) => {
      const id = saved.selected.back2;
      const {drawHair} = createPetScene({project:saved, catalog});
      const node: MiniSvgNode = drawHair('back2', id, key, hairShape(catalog, id, saved.edits[id] || {}, key));
      return node.children[0].children.map(stop => stop.getAttribute('stop-color'));
    };
    for (const id of ['back2_04', 'back2_08', 'back2_ribbon', 'back2_wave', 'back2_retouch2', 'back2_retouch3', 'back2_retouch4']) {
      project.selected.back2 = id;
      for (const {key} of catalog[id]) expect(stops(project,key)).toEqual(['#8c8c8c','#707070','#5a5a5a','#4b4b4b','#434343']);
    }
    expect(stops({...project,version:18},'whole')).toEqual(['#656565','#585858','#4e4e4e','#474747','#434343']);
    project.hairGradientStrength = 25;
    const restored = readProject(JSON.parse(JSON.stringify(project)), catalog);
    expect(stops(restored,'whole')[0]).toBe('#5b5b5b');
    expect(restored.hairColor).toBe('#333333');
  });

  it('保留旧作品、单片覆盖和自制纹路或高光的原有底色', async () => {
    const {newProject,readProject,hairShape} = await loadStudio('geometry');
    const {createPetScene} = await loadStudio('petScene');
    const input = newProject(), id = input.selected.fronthair;
    delete input.hairGradient;
    expect(readProject(input, shapesCatalog).hairGradient).toBe('darkTop');
    input.hairGradient = 'flat';
    input.hairGradientStrength = 150;
    input.hairColor = '#ffffff';
    input.edits[id] = {left:{gradient:'lightTop'},right:{gradient:'darkTop',gradientStrength:-1}};
    const project = readProject(JSON.parse(JSON.stringify(input)),shapesCatalog);
    expect(project.hairGradientStrength).toBe(100);
    expect(project.edits[id].right.gradientStrength).toBe(0);
    const {drawHair} = createPetScene({project,catalog:shapesCatalog});
    const render = (key: string): MiniSvgNode => drawHair('fronthair',id,key,hairShape(shapesCatalog,id,project.edits[id],key));
    expect(render('center').children[0].getAttribute('fill')).toBe('#ffffff');
    expect(render('right').children[0].getAttribute('fill')).toBe('#ffffff');
    const reverse = render('left').children[0];
    expect(Number(reverse.getAttribute('y1'))).toBeLessThan(Number(reverse.getAttribute('y2')));
    for (const field of ['texture','highlight']) {
      project.edits[id].right = {gradient:'darkTop',[field]:'data:image/png;base64,AA=='};
      expect(render('right').children[0].children.map(stop=>stop.getAttribute('stop-color'))).toEqual(['#ebebeb','#ffffff','#ffffff']);
    }
  });
});

describe('Chibi Vector Studio: expanded wardrobe, accessories, trims & controls', () => {
  it('exposes the revised wardrobe and keeps its structural anchors editable', async () => {
    const { readFigure, figureParts, figurePath, figureEdgePath, figurePoints, figureBends, changeFigure, removeFigureNodes } =
      await loadStudio('figure');

    expect(Object.keys(figureShapes.slots)).toEqual([
      'headwear', 'face', 'collar', 'bow', 'sleeve', 'coat', 'bottom', 'sock', 'shoe', 'bag', 'back',
    ]);
    expect(figureShapes.clothes.length).toBe(232);
    expect(figureShapes.clothes.some((c: any) => c.id === 'cloth-32')).toBe(true);
    expect(figureShapes.clothes.some((c: any) => c.id === 'cloth-121')).toBe(false);
    expect(figureShapes.retiredClothes.some((c: any) => c.id === 'cloth-121')).toBe(true);
    // Dynamic legwear and built-in garments share the same saved item IDs.
    const { legwearItems } = await loadStudio('glassLeg');
    const ids = [...figureShapes.clothes, ...figureShapes.retiredClothes, ...legwearItems].map(c => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(figureShapes.clothes.some((c: any) => c.id === 'cloth-65')).toBe(false);
    expect(figureShapes.retiredClothes.some((c: any) => c.id === 'cloth-65')).toBe(true);

    for (const slot of Object.keys(figureShapes.slots)) {
      const items = figureShapes.clothes.filter((c: any) => c.slot === slot);
      expect(items.length, `slot ${slot} should have rich choices`).toBeGreaterThanOrEqual(4);
    }

    for (const c of figureShapes.clothes) {
      const n = c.parts[0].rings[0].length;
      expect(n, `${c.id} ${c.name} structural node count`).toBeGreaterThanOrEqual(4);
      expect(n, `${c.id} ${c.name} structural node count`).toBeLessThanOrEqual(14);

      const s: any = { body: c.bodyFamily==='original'?'original':'01', symmetry: true, clothes: { [c.slot]: c.id }, edits: {} };
      const p0 = figureParts(figureShapes, s).find((p: any) => p.id === `${c.id}:${c.parts[0].key}`);
      expect(p0).toBeTruthy();

      const edgePaths: string[] = [];
      const before = figurePath(p0, {}, edgePaths);
      expect(before).toBe(figurePath(p0, {}));
      expect(edgePaths).toEqual(figurePoints(p0, {}).map((_: unknown, i: number) => figureEdgePath(p0, {}, i)));
      const curved = changeFigure(figureShapes, s, p0.id, {
        bends: [36, ...figureBends(p0, {}).slice(1)],
        edge: 0,
      });
      expect(figurePath(p0, curved.edits[p0.id])).not.toBe(before);

      const waved = changeFigure(figureShapes, s, p0.id, { wave: 4, edge: 0 });
      const paired = figureParts(figureShapes, waved).filter((p: any) => p.id.startsWith(c.id + ':'));
      if (paired.length === 2 && paired[0].key === 'left' && paired[1].key === 'right') {
        const [a, b] = paired;
        const ap = figurePoints(a, waved.edits[a.id]);
        const bp = figurePoints(b, waved.edits[b.id]).slice().reverse();
        expect(ap.every((p: number[], i: number) => Math.abs(p[0] + bp[i][0] - 466.95) < 0.001 && Math.abs(p[1] - bp[i][1]) < 0.001)).toBe(true);
        const ab = figureBends(a, waved.edits[a.id]);
        const bb = figureBends(b, waved.edits[b.id]);
        expect(ab.every((v: any, i: number) => v === bb[(ab.length - 2 - i + ab.length) % ab.length])).toBe(true);
      }

      if (n >= 5) {
        const removed = removeFigureNodes(p0, {}, new Set([0]));
        expect(removed!.points.length).toBe(n - 1);
      }

      const reloaded = readFigure(waved);
      expect(figurePath(p0, reloaded.edits[p0.id])).toBe(figurePath(p0, waved.edits[p0.id]));
    }
  });

  it.each(['01','02'])('素体 %s 的三款腮红贴在眼下，随头部微调，旧造型与鼻梁红晕维持原位',async body=>{
    const {figureParts,figurePose,readFigure}=await loadStudio('figure');
    for(const id of ['cloth-133','cloth-134','cloth-135','cloth-135-copy-1','cloth-136']){
      const state=readFigure({body,clothes:{face:id}});
      const find=(data:any)=>figureParts(data,state).find((p:any)=>p.garment===id);
      const original=find({...figureShapes,previousHair:true});
      const current=find(figureShapes);
      expect(original.fit).toBeUndefined();
      if(id==='cloth-136'){expect(current.fit).toBeUndefined();continue;}
      const base=figurePose(current);
      const triangle=id.startsWith('cloth-135');
      if(triangle){
        const left=base.transformPoint({x:163.75,y:177.25}),right=base.transformPoint({x:303.25,y:177});
        expect(left.x).toBeCloseTo(176.12,2);
        expect(left.y).toBeCloseTo(172.11,2);
        expect(right.x).toBeCloseTo(290.34,2);
        expect(right.y).toBeCloseTo(171.95,2);
      }
      for(const ring of current.rings){
        for(const [x,y] of ring){
          const point=base.transformPoint({x,y});
          expect(Math.abs(point.x-233.475)).toBeLessThan(triangle?58:46);
          expect(point.y).toBeGreaterThan(164);
          expect(point.y).toBeLessThan(180);
        }
      }
      const headEdit=state.edits[body+':head']={x:7,y:-4,angle:12,width:110};
      const head=figureShapes.bodies[body].find((p:any)=>p.key==='head');
      const edit={x:2,angle:3};
      const expected=figurePose(head,headEdit).multiply(figurePose(current,edit));
      const moved=figurePose(find(figureShapes),edit);
      for(const key of ['a','b','c','d','e','f'])expect(moved[key]).toBeCloseTo(expected[key]);
    }
  });

  it.each(['01','02'])('素体 %s 的兽耳和副本下移 12 像素，保留用户微调与其他头饰位置',async body=>{
    const {animalItems}=await loadStudio('animalParts');
    const {figureParts,figurePose,readFigure}=await loadStudio('figure');
    const data={...figureShapes,clothes:[...figureShapes.clothes,...animalItems]};
    const ears=['cloth-32','cloth-33','cloth-119','cloth-120','cloth-188','cloth-266','cloth-267','cloth-266-copy-1',
      'cloth-270','cloth-271','cloth-272','cloth-272-copy-1'];
    for(const id of [...ears,'cloth-29','cloth-84','cloth-122']){
      const state=readFigure({body,clothes:{headwear:id}});
      const find=(src:any)=>figureParts(src,state).filter((p:any)=>p.garment===id);
      const original=find({...data,previousHair:true});
      const current=find(data);
      expect(current.length,id).toBeGreaterThan(0);
      current.forEach((part:any,i:number)=>{
        const edit={y:-3,angle:7};
        const old=figurePose(original[i],edit);
        const dy=ears.includes(id)?12:0;
        const actual=figurePose(part,edit),expected=new DOMMatrix().translate(0,dy).multiply(old);
          // Composing the local rotation before or after the drop rounds off the last bit.
          for(const axis of ['a','b','c','d','e','f'] as const)expect(actual[axis],id).toBeCloseTo(expected[axis],10);
      });
    }
  });

  it.each([
    ['01','cloth-101',-0.275004,21.915347,90],['02','cloth-101',-0.274995,17.532250,90],
    ['01','cloth-38',3.944758,15.340731,92],['02','cloth-38',-0.275015,10.519374,93],
  ] as const)('素体 %s 的 %s 和副本按定位稿贴耳，旧作品与旧衣柜仍按原坐标',async (body,id,x,y,width)=>{
    const {newStudioFigure,figureParts,figurePose}=await loadStudio('figure');
    const {readSavedProject,newProject,readProject}=await loadStudio('geometry');
    const {validateClosetRecord,garmentSnapshot,wearClosetRecord}=await loadStudio('personalCloset');
    const raw=figureShapes.clothes.find((g:any)=>g.id===id).parts[0];
    const state=newStudioFigure(figureShapes,body);
    const copy=id+'-copy-2',key=copy+':whole';
    state.clothes.headwear=[id,copy];
    state.edits[key]={x:6,angle:-5};
    const base=figurePose(raw,{x,y,width});
    const pose=(state:any,garment:string)=>{
      const part=figureParts(figureShapes,state).find((p:any)=>p.garment===garment);
      return figurePose(part,state.edits[part.id]);
    };
    const check=(m:any,expected:any)=>{
      for(const k of ['a','b','c','d','e','f'])expect(m[k]).toBeCloseTo(expected[k],5);
    };
    check(pose(state,id),base);
    const user=figurePose(raw,state.edits[key]);
    check(pose(state,copy),base.multiply(user));
    const saved={...newProject(),figure:state};
    check(pose(readSavedProject(saved,shapesCatalog).figure,copy),base.multiply(user));
    const old=structuredClone(saved);
    delete old.figure.headwearVersion;
    const reopened=readProject(old,shapesCatalog);
    check(pose(reopened.figure,id),new DOMMatrix());
    check(pose(readSavedProject(reopened,shapesCatalog).figure,copy),user);
    const snapshot=garmentSnapshot(state,state.clothes);
    const fromCloset=(figure:any)=>{
      const record=validateClosetRecord({version:1,name:'耳机',kind:'outfit',figure},figureShapes);
      return wearClosetRecord(figureShapes,newStudioFigure(figureShapes,body),record).figure;
    };
    check(pose(fromCloset(snapshot),copy),base.multiply(user));
    delete snapshot.headwearVersion;
    check(pose(fromCloset(snapshot),copy),user);
    const head=figureShapes.bodies[body].find((p:any)=>p.key==='head');
    const move=state.edits[body+':head']={x:12,y:-5,angle:8,width:110};
    check(pose(state,copy),figurePose(head,move).multiply(base).multiply(user));
  });

  it.each(['01','02'])('素体 %s 垂兔耳默认在背饰和后发之后，短立兔耳仍在前景',async body=>{
    const {animalItems}=await loadStudio('animalParts');
    const {figureParts,figurePlane,figureLayer,readFigure}=await loadStudio('figure');
    const data={...figureShapes,clothes:[...figureShapes.clothes,...animalItems]};
    const state=readFigure({body,clothes:{headwear:['cloth-267','cloth-266'],back:'cloth-189'}});
    const parts=figureParts(data,state);
    const back=parts.filter((p:any)=>p.slot && figurePlane(p,state)==='back')
      .sort((a:any,b:any)=>figureLayer(a,state,parts)-figureLayer(b,state,parts));
    expect(back.map((p:any)=>p.garment)).toEqual(['cloth-266','cloth-266','cloth-189']);
    const upright=parts.filter((p:any)=>p.garment==='cloth-267');
    expect(upright.map((p:any)=>figurePlane(p,state))).toEqual(['front','front']);
  });

  it.each(['cloth-266', 'cloth-267'])('两款兔耳跟随主发色，单件分享后保留独立染色和微调 %s', async id => {
    const {animalItems} = await loadStudio('animalParts');
    const {figureParts, figurePath, readFigure, changeFigure, exportGarmentStyle} = await loadStudio('figure');
    const {garmentSnapshot, validateClosetRecord, wearGarments} = await loadStudio('personalCloset');
    const data = {...figureShapes, clothes: [...figureShapes.clothes, ...animalItems], mainHairColor: () => '#755164'};
    const base = readFigure({body:'01', clothes:{headwear:id}});
    const ears = (state:any) => figureParts(data,state).filter((p:any) => p.garment === id);
    const [left,right] = ears(base);
    expect([left.color,right.color]).toEqual(['#755164','#755164']);
    expect(figurePath(left)).toContain('C');
    const edited = changeFigure(data,base,left.id,{x:5,angle:-8});
    expect(edited.edits[right.id]).toMatchObject({x:-5,angle:8});
    const tinted = changeFigure(data,{...edited,symmetry:false},left.id,{color:'#ddaabb'});
    const item = exportGarmentStyle(data,tinted,'headwear',id,garmentSnapshot(tinted,tinted.clothes));
    const record = validateClosetRecord(JSON.parse(JSON.stringify(item)),data);
    const restored = wearGarments(readFigure({body:'02'}),record.figure,'item').figure;
    expect(restored.edits[left.id]).toMatchObject({x:5,angle:-8,color:'#ddaabb'});
    expect(restored.edits[right.id].color).toBeUndefined();
    expect(ears(restored).map((p:any)=>figurePath(p))).toEqual([figurePath(left),figurePath(right)]);
  });

  it.each(['01','02'])('素体 %s 的缎带发箍保留 14 个调节点，单件分享保留全部分区子路径',async body=>{
    const {figureParts,figurePath,readFigure,exportGarmentStyle}=await loadStudio('figure');
    const {garmentSnapshot,validateClosetRecord}=await loadStudio('personalCloset');
    const id='cloth-114',key=id+':whole',color='#a580c4';
    const state=readFigure({body,clothes:{headwear:id},edits:{[key]:{flipX:true,regionColors:{'tone-1':color}}}});
    const part=figureParts(figureShapes,state).find((p:any)=>p.garment===id);
    expect(part.rings[0]).toHaveLength(14);
    expect(figurePath(part)).toContain('C');
    const saved=exportGarmentStyle(figureShapes,state,'headwear',id,garmentSnapshot(state,state.clothes));
    const [folds]=saved.catalogItem.parts[0].regions;
    expect(folds.defaultColor).toBe(color);
    expect(folds.rings).toHaveLength(6);
    expect(folds.rings.flat(2).every(Number.isFinite)).toBe(true);
    expect(validateClosetRecord(JSON.parse(JSON.stringify(saved)),figureShapes).figure.edits[key]).toEqual(state.edits[key]);
  });

  it.each(['01','02'])('素体 %s 鹿角独立成对微调，兽耳和尾巴保留遮罩色，尾根固定',async body=>{
    const {animalItems}=await loadStudio('animalParts');
    const {figureParts,figurePath,readFigure,changeFigure}=await loadStudio('figure');
    const data={...figureShapes,clothes:[...figureShapes.clothes,...animalItems]};
    const state=readFigure({body,clothes:{headwear:['cloth-270','cloth-271','cloth-272'],back:['cloth-273','cloth-274']}});
    const next=changeFigure(data,state,'cloth-270:antlerL',{x:6,color:'#593821'});
    expect(next.edits['cloth-270:antlerR']).toMatchObject({x:-6,color:'#593821'});
    expect(next.edits['cloth-270:left']).toBeUndefined();
    const parts=figureParts(data,state);
    expect(parts.find((p:any)=>p.id==='cloth-272:left').regions.map((r:any)=>r.defaultColor)).toEqual(['#744b37','#ffbb9a','#ffeadf']);
    for(const part of parts.filter((p:any)=>p.tailShape)){
      const edited=changeFigure(data,state,part.id,{tailBend:65});
      const bent=figureParts(data,readFigure(JSON.parse(JSON.stringify(edited)))).find((p:any)=>p.id===part.id);
      expect(bent.rings[0][0]).toEqual(part.rings[0][0]);
      expect(bent.regions[0].curveD).not.toEqual(part.regions[0].curveD);
      expect(figurePath(bent)).toContain('C');
    }
  });

  it('cuts white basewear on the live 01/02 surfaces and preserves it in the closet', async () => {
    const {figureParts, figurePose, figurePath, readFigure, exportGarmentStyle} = await loadStudio('figure');
    const {garmentSnapshot, wearGarments} = await loadStudio('personalCloset');
    const {sampleRings} = await loadStudio('curves');
    const parts = (state: any) => figureParts(figureShapes, state);
    const get = (state: any, key: string) => parts(state).find((p: any) => p.id === key);
    const fabric = 'data:image/png;base64,eA==';
    for (const body of ['01', '02']) {
      const clothes = {coat:'cloth-185'};
      const state = readFigure({body, clothes, edits:{
        [body+':armL']:{width:130, height:83, angle:12, x:-3},
        'cloth-185:fabric':{texture:fabric},
      }});
      const base = parts(state).filter((p: any) => p.cut);
      expect(base).toHaveLength(5);
      for (const p of base) {
        const target = get(state, body+':'+p.skinPart);
        expect(figurePose(p)).toEqual(figurePose(target, state.edits[target.id]));
        expect(p.color).toBe('#ffffff');
        expect(p.fabric).toBe(fabric);
      }
      expect(figurePath(get(state,'cloth-185:whole'))).toBe(figurePath(get(state,body+':torso')));
      const lengths = (key: string) => [0, 35, 70, 100].map(n => {
        const adjusted = readFigure({...state,edits:{'cloth-185:whole':{sleeveLength:n,legLength:n}}});
        const path = figurePath(get(adjusted,'cloth-185:'+key));
        return path ? Math.max(...sampleRings(path)[0].map((p: number[]) => p[1])) : 0;
      });
      for (const key of ['sleeveL','sleeveR','pantL','pantR']) {
        const ys = lengths(key);
        expect(ys.every((v,i) => !i || v > ys[i-1])).toBe(true);
      }
      state.edits['cloth-185:whole'] = {sleeveLength:-5,legLength:103};
      const cleaned = readFigure(state);
      expect(cleaned.edits['cloth-185:whole']).toMatchObject({sleeveLength:0,legLength:100});
      const snap = garmentSnapshot(cleaned,clothes);
      const style = exportGarmentStyle(figureShapes,cleaned,'coat','cloth-185',snap);
      expect(style.catalogItem.parts.map((p: any) => p.key)).toEqual(['whole','pantL','pantR']);
      const copy = wearGarments(cleaned,JSON.parse(JSON.stringify(style.figure)),'item');
      expect(figurePath(get(copy.figure,copy.id+':sleeveL'))).toBe('');
      expect(get(copy.figure,copy.id+':pantR').fabric).toBe(fabric);
    }
    expect(parts({body:'original',clothes:{coat:'cloth-185'},edits:{}})).toHaveLength(0);
  });

  it('fits the revised shoes to both sets of feet and keeps the jacket lining and headphones in their artist-specified planes', async () => {
    const { drawFigure, figureParts, figurePose } = await loadStudio('figure');
    for (const body of ['01', '02']) {
      const figure = { body, clothes: { shoe: 'cloth-69', coat: 'cloth-97', headwear: 'cloth-38' }, edits: {} };
      const parts = figureParts(figureShapes, figure);
      const shoe = parts.find((p: any) => p.id === 'cloth-69:left');
      const leg = parts.find((p: any) => p.id === body + ':legL');
      const sole = new DOMPoint(shoe.bounds[0], shoe.bounds[3]).matrixTransform(figurePose(shoe));
      expect(Math.abs(sole.y - leg.bounds[3])).toBeLessThan(6);
      const back = drawFigure(figureShapes, figure, null, 'clothes', 'back');
      expect(Array.from(back.children, (n: Element) => n.getAttribute('data-figure-part'))).toEqual(['cloth-97:lining']);
      const clothes = drawFigure(figureShapes, figure, null, 'clothes', 'clothes');
      expect(Array.from(clothes.children, (n: Element) => n.getAttribute('data-figure-part'))).toContain('cloth-38:whole');
      const thumbnail = drawFigure(figureShapes, figure, null, 'clothes');
      expect(thumbnail.children[0].getAttribute('data-figure-part')).toBe('cloth-97:lining');
    }
  });

  it('uses the wardrobe palette on both legs and keeps explicit edits above the defaults', async () => {
    const {figureParts, regionColor} = await loadStudio('figure');
    const {trimCatalog, trimColor, trimInk} = await loadStudio('trims');
    for (const garment of figureShapes.clothes) {
      for (const part of garment.parts) {
        expect(part.color, garment.name).not.toMatch(/^#(?:c6c6c6|b8bec6)$/i);
      }
    }
    for (const {kind} of trimCatalog) {
      const ink = trimInk({trim:{kind}});
      expect(ink.stroke || ink.fill).toBe(trimColor(kind));
    }
    for (const body of ['01','02']) {
      const state = {body, edits:{}, clothes:{sock:['cloth-19','cloth-20','cloth-68']}};
      const socks = figureParts(figureShapes,state).filter((p:any) => p.slot==='sock');
      const cream = figureShapes.clothes.find((g:any) => g.id==='cloth-20').parts[0].color;
      const ink = figureShapes.clothes.find((g:any) => g.id==='cloth-160').parts[0].color;
      expect(socks.map((p:any) => p.color)).toEqual(['#fffaf1','#fffaf1',cream,cream,cream,cream]);
      for (const sock of socks.filter((p:any) => p.garment==='cloth-68')) {
        for (const region of sock.regions) {
          expect(regionColor(sock,region)).toBe(ink);
          expect(regionColor(sock,region,{regionColors:{[region.key]:'#abcdef'}})).toBe('#abcdef');
          expect(regionColor(sock,region,{unifiedRegions:true})).toBeNull();
        }
      }
    }
  });

  it('fits the low half-shoe across the folded sock hem on each body', async () => {
    const {figureParts,figurePath,figurePose} = await loadStudio('figure');
    const {sampleRings} = await loadStudio('curves');
    for (const body of ['original','01','02']) {
      const parts=figureParts(figureShapes,{body,clothes:{sock:'cloth-20',shoe:'cloth-190'},edits:{}});
      const range=(id:string)=>{
        const part=parts.find((p:any)=>p.id===id);
        const matrix=figurePose(part);
        const ys=sampleRings(figurePath(part))[0].map(([x,y]:number[])=>new DOMPoint(x,y).matrixTransform(matrix).y);
        return [Math.min(...ys),Math.max(...ys)];
      };
      for(const side of ['left','right']){
        const [,hem]=range('cloth-20:'+side);
        const [opening,sole]=range('cloth-190:'+side);
        expect(hem-opening).toBeGreaterThan(2);
        expect(hem-opening).toBeLessThan(7);
        expect(sole-hem).toBeGreaterThan(5);
        expect(sole-opening).toBeLessThan(15);
      }
    }
  });

  it('pairs new looks without overriding hand placement or stacking', async () => {
    const {fitSeparate,expandLook,inspiredLook}=await loadStudio('wardrobeLooks');
    const manual={body:'01',clothes:{shoe:'cloth-22'},edits:{'cloth-22:left':{color:'#765245'}}};
    const pair=(shoe:any)=>fitSeparate(figureShapes,manual,{sock:'cloth-20',shoe},'sock');
    expect(pair('cloth-22').clothes.shoe).toBe('cloth-190');
    expect(pair('cloth-22').edits['cloth-190:left'].color).toBe('#765245');
    expect(pair(['cloth-22','cloth-69']).clothes.shoe).toEqual(['cloth-22','cloth-69']);
    expect(manual.clothes.shoe).toBe('cloth-22');
    const sailor={collar:'cloth-26',bow:'cloth-12'};
    const fitted=fitSeparate(figureShapes,manual,sailor,'bow');
    expect(fitted.edits['cloth-12:whole'].y).toBe(21);
    const placed={...manual,edits:{'cloth-12:whole':{y:8}}};
    expect(fitSeparate(figureShapes,placed,sailor,'collar').edits['cloth-12:whole'].y).toBe(8);

    const looks=JSON.parse(readFileSync(path.join(STUDIO_DIR,'wardrobeLooks.json'),'utf8'));
    const atelier=looks.filter((look:any)=>look.collection==='atelier');
    expect(new Set(atelier.map((look:any)=>look.name)).size).toBe(16);
    const catalog=new Set(figureShapes.clothes.map((piece:any)=>piece.id));
    for(const look of atelier){
      const expanded=expandLook(figureShapes,look);
      expect(expanded.collection).toBe('atelier');
      for(const id of Object.values(expanded.figure.clothes).flat())expect(catalog.has(id),look.name+' '+id).toBe(true);
    }
    const check=(look:any)=>{
      const {clothes,edits}=look.figure;
      if(clothes.sock==='cloth-20')expect(clothes.shoe,look.name).toBe('cloth-190');
      if(clothes.collar==='cloth-26' && clothes.bow){
        if(clothes.bow==='cloth-191')return;
        const dy=edits[clothes.bow+':whole'].y;
        const centre=clothes.bow==='cloth-13'?209.4:204.7;
        expect(centre+dy,look.name).toBeGreaterThan(224.2);
        expect(centre+dy,look.name).toBeLessThan(229);
      }
    };
    check(harborSailor);
    looks.forEach((look:any)=>check(expandLook(figureShapes,look)));
    let seed=735;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    for(const body of ['01','02','original']){
      for(let i=0;i<100;i++)check(inspiredLook(figureShapes,body,random));
    }
  });

  it('wraps sock bands around both calves and keeps the original slouch folds', async () => {
    const {figureParts,figurePath,figurePose} = await loadStudio('figure');
    const {sampleRings} = await loadStudio('curves');
    for (const body of ['01','02']) {
      const leg = figureShapes.bodies[body].find((p: any) => p.key==='legL');
      const points = leg.rings[0].map(([x,y]:number[]) => [x+(y>310 && y<371 ? -3 : 0),y]);
      const state = {body, edits:{[body+':legL']:{points}}, clothes:{sock:['cloth-19','cloth-20','cloth-66','cloth-67','cloth-68']}};
      const parts = figureParts(figureShapes,state);
      for (const sock of parts.filter((p:any) => p.slot==='sock')) {
        const skin = parts.find((p:any) => p.id===body+':'+sock.sockLeg);
        const path = figurePath(sock);
        if (sock.garment==='cloth-20') {
          if (body==='01') expect(sampleRings(path)).toEqual(sampleRings(figurePath(sock.legacy)));
          continue;
        }
        const matrix = figurePose(sock);
        const toWorld = ([x,y]:number[]) => new DOMPoint(x,y).matrixTransform(matrix);
        const surface = sampleRings(figurePath(skin,state.edits[skin.id]))[0];
        const cloth = sampleRings(path)[0].map(toWorld);
        const cuff = Math.min(...cloth.map((p:any)=>p.y));
        // The fitted silhouette must still pass through edited calf landmarks.
        for (const [x,y] of surface) if (y>cuff+4) {
          // The two curves are sampled independently, so test the distance
          // to each segment, including points between its endpoints.
          const distance = cloth.slice(1).map((p:DOMPoint,i:number) => {
            const a=cloth[i],dx=p.x-a.x,dy=p.y-a.y;
            const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy || 1)));
            return Math.hypot(x-a.x-dx*t,y-a.y-dy*t);
          });
          expect(Math.min(...distance),body+' '+sock.id).toBeLessThan(.25);
        }
        if (sock.garment==='cloth-68') {
          const bands = sock.regions.find((r:any)=>r.key==='accent1').rings;
          expect(bands).toHaveLength(3);
          for (const band of bands) {
            const arc = band.slice(0,band.length/2).map(toWorld);
            expect(arc[Math.floor(arc.length/2)].y).toBeGreaterThan(arc[0].y+1);
            const xs = surface.filter((p:number[])=>Math.abs(p[1]-arc[0].y)<4).map((p:number[])=>p[0]);
            expect(arc[0].x).toBeLessThan(Math.min(...xs));
            expect(arc.at(-1).x).toBeGreaterThan(Math.max(...xs));
          }
        }
      }
    }
  });

  it('transfers seam clearance and binds worn garments to live torso and limb proportions', async () => {
    const {figureParts,figurePath,figurePose,changeFigure,readFigure,figurePoints} = await loadStudio('figure');
    const {sampleRings} = await loadStudio('curves');
    const garment = (s: any,id: string) => figureParts(figureShapes,s).find((p: any) => p.id === id);
    const world = (p: any,point: number[]) => {
      const [x,y]=p.registration?.forward(point) || point;
      return new DOMPoint(x,y).matrixTransform(figurePose(p,{}));
    };
    const leftEdge = (body: string,y: number) => {
      const leg=figureShapes.bodies[body].find((p: any)=>p.key==='legL');
      const ring=sampleRings(figurePath(leg,{}))[0],hits=[];
      for(let i=1;i<ring.length;i++){
        const [x1,y1]=ring[i-1],[x2,y2]=ring[i];
        if((y1<=y && y2>y)||(y2<=y && y1>y))hits.push(x1+(x2-x1)*(y-y1)/(y2-y1));
      }
      return Math.min(...hits);
    };
    const clothes={coat:'cloth-99',bottom:'cloth-96',sock:'cloth-67',shoe:'cloth-92'};
    for(const body of ['01','02']){
      const base={body,symmetry:false,clothes,edits:{}};
      const sock=garment(base,'cloth-67:left');
      // Decorations such as the ribbon may still extend outside the fitted knit.
      for(const y of [342,365,375]){
        const mapped=world(sock,[leftEdge('01',y)-3,y]);
        expect(leftEdge(body,mapped.y)-mapped.x).toBeCloseTo(3,1);
      }
      const long=changeFigure(figureShapes,base,body+':legL',{height:145});
      const point=(s: any,id: string,xy: number[])=>world(garment(s,id),xy);
      expect(point(long,'cloth-92:left',[211,438]).y-point(base,'cloth-92:left',[211,438]).y).toBeGreaterThan(45);
      expect(point(long,'cloth-92:right',[253,438]).y).toBeCloseTo(point(base,'cloth-92:right',[253,438]).y);
      expect(point(long,'cloth-96:whole',[194,415]).y-point(base,'cloth-96:whole',[194,415]).y).toBeGreaterThan(38);
      expect(point(long,'cloth-96:whole',[218,263]).y).toBeCloseTo(point(base,'cloth-96:whole',[218,263]).y);
      const short=changeFigure(figureShapes,base,body+':armL',{height:65});
      expect(point(short,'cloth-99:whole',[160,285]).y).toBeLessThan(point(base,'cloth-99:whole',[160,285]).y-17);
      const wide=changeFigure(figureShapes,long,body+':torso',{width:135});
      expect(point(wide,'cloth-96:whole',[201,267]).x).toBeLessThan(point(long,'cloth-96:whole',[201,267]).x-6);
      const skirt=garment(wide,'cloth-96:whole'),points=figurePoints(skirt,{}).map((p: number[])=>[...p]);points[0][0]-=2;
      const restored=readFigure(changeFigure(figureShapes,wide,skirt.id,{points}));
      const local=figurePoints(garment(restored,skirt.id),restored.edits[skirt.id])[0];
      expect(local[0]).toBeCloseTo(points[0][0],3);expect(local[1]).toBeCloseTo(points[0][1],3);
    }
  });

  it('places headwear/face in front plane, back items in back plane, and preserves symmetry on original & tilted heads', async () => {
    const { figureParts, figurePlane, figurePose, figurePoints, figureLayout, changeFigure, drawFigure } =
      await loadStudio('figure');

    const withOriginalHead = {
      ...figureShapes,
      originalHeadFit: () => {
        const toOriginalHead = new TestDOMMatrix().translate(76, 88).scale(324 / 209.95, 241 / 159.9).translate(-128.5, -29.95);
        const m = figureLayout({ body: 'original' }).inverse().multiply(toOriginalHead);
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      },
    };

    const state: any = {
      body: '01',
      symmetry: true,
      clothes: { headwear: 'cloth-31', face: 'cloth-39', coat: 'cloth-57', back: 'cloth-76' },
      edits: {},
    };
    const parts = figureParts(figureShapes, state);
    const catEar = parts.find((p: any) => p.id === 'cloth-31:left');
    const glasses = parts.find((p: any) => p.id === 'cloth-39:whole');
    const blouse = parts.find((p: any) => p.id === 'cloth-57:whole');
    const wing = parts.find((p: any) => p.id === 'cloth-76:left');

    expect(figurePlane(catEar, state)).toBe('front');
    expect(figurePlane(glasses, state)).toBe('front');
    expect(figurePlane(blouse, state)).toBe('clothes');
    expect(figurePlane(wing, state)).toBe('back');

    expect(catEar.fit).toBeUndefined();
    const movedHeadState = { ...state, edits: { '01:head': { x: 18, y: -8, angle: 12, width: 115 } } };
    const movedEar = figureParts(figureShapes, movedHeadState).find((p: any) => p.id === 'cloth-31:left');
    expect(movedEar.fit).toBeDefined();
    expect(figurePose(movedEar, {}).e).not.toBe(0);

    // Editing a paired head accessory on original body or tilted 01 head must stay symmetric in head-local coordinates
    for (const baseState of [
      { body: 'original', symmetry: true, clothes: { headwear: 'cloth-31' }, edits: {} },
      movedHeadState,
    ]) {
      const edited = changeFigure(withOriginalHead, baseState, 'cloth-31:left', {
        bends: [28, null, null],
        wave: 3,
        edge: 0,
      });
      const [leftP, rightP] = figureParts(withOriginalHead, edited).filter((p: any) => p.id.startsWith('cloth-31:'));
      const lp = figurePoints(leftP, edited.edits['cloth-31:left']);
      const rp = figurePoints(rightP, edited.edits['cloth-31:right']).slice().reverse();
      expect(lp.every((pt: number[], i: number) => Math.abs(pt[0] + rp[i][0] - 466.95) < 0.001 && Math.abs(pt[1] - rp[i][1]) < 0.001)).toBe(true);
    }

    const backG = drawFigure(figureShapes, state, null, 'clothes', 'back');
    const midG = drawFigure(figureShapes, state, null, 'clothes', 'clothes');
    const frontG = drawFigure(figureShapes, state, null, 'clothes', 'front');
    expect(backG.querySelectorAll('[data-figure-part]').length).toBe(2);
    expect(midG.querySelectorAll('[data-figure-part]').length).toBe(1);
    expect(frontG.querySelectorAll('[data-figure-part]').length).toBe(3);
  });

  it('supports default region colors, curved region bends, custom overrides, and 1-step unify to main color', async () => {
    const { figureParts, changeFigure, regionColor, readFigure, drawFigure } =
      await loadStudio('figure');

    let state: any = { body: '01', symmetry: true, clothes: { headwear: 'cloth-31', face: 'cloth-40' }, edits: {} };
    const leftEar = () => figureParts(figureShapes, state).find((p: any) => p.id === 'cloth-31:left');
    const innerRegion = leftEar().regions.find((r: any) => r.key === 'inner');

    expect(regionColor(leftEar(), innerRegion, state.edits['cloth-31:left'])).toMatch(/^#[\da-f]{6}$/i);
    const initialDom = drawFigure(figureShapes, state, null, 'clothes', 'front');
    expect(initialDom.querySelectorAll('[data-color-region="inner"]').length).toBe(2);
    const lensNodes = initialDom.querySelectorAll('[data-color-region="lens"]');
    expect(lensNodes.length).toBe(1);
    expect(lensNodes[0].getAttribute('d')).toContain('Q');

    state = changeFigure(figureShapes, state, 'cloth-31:left', { regionColors: {}, unifiedRegions: true });
    state = readFigure(state);
    expect(regionColor(leftEar(), innerRegion, state.edits['cloth-31:left'])).toBeNull();
    expect(regionColor(leftEar(), innerRegion, state.edits['cloth-31:right'])).toBeNull();
    expect(drawFigure(figureShapes, state, null, 'clothes', 'front').querySelectorAll('[data-color-region="inner"]').length).toBe(0);

    state = changeFigure(figureShapes, state, 'cloth-31:left', { regionColors: { inner: '#88ccee' } });
    expect(regionColor(leftEar(), innerRegion, state.edits['cloth-31:left'])).toBe('#88ccee');
    expect(regionColor(leftEar(), innerRegion, state.edits['cloth-31:right'])).toBe('#88ccee');
  });

  it('keeps flower colours, positions and sizes in the closet and excludes petals from the garment outline', async () => {
    const { readFigure, drawFigure, changeFigure } = await loadStudio('figure');
    const { excludeFromOutline } = await loadStudio('petScene');
    const { addTrim } = await loadStudio('trimOperations');
    const { garmentSnapshot, wearGarments } = await loadStudio('personalCloset');
    const empty = { body: '01', symmetry: false, clothes: {}, edits: {}, trims: [] };
    const styles = ['flower-daisy', 'flower-plum', 'flower-hydrangea'];
    const colours = ['#c1a1a4', '#8b0e49', '#95cdec'];
    let figure: any = { ...empty, clothes: { coat: 'cloth-57' } };
    for (const [index, style] of styles.entries()) {
      const { state, id } = addTrim(figureShapes, figure, style, 'cloth-57:whole');
      figure = changeFigure(figureShapes, state, id, {
        x: index * 10, y: 2, color: colours[index], trimDepth: 6 + index, trimCount: index + 1, trimBend: 25,
      });
    }
    const item = JSON.parse(JSON.stringify(garmentSnapshot(figure, figure.clothes)));
    const worn = readFigure(wearGarments(empty, item, 'item').figure);
    expect(worn.trims.map((t: any) => t.kind)).toEqual(styles);
    const layer = drawFigure(figureShapes, worn, null, 'clothes');
    layer.setAttribute('filter', 'url(#coat)');
    excludeFromOutline(layer);
    expect(layer.hasAttribute('filter')).toBe(false);
    const ink = layer.querySelector('[data-partial-outline]');
    expect(ink.getAttribute('filter')).toBe('url(#coat)');
    expect(ink.children.map((n: any) => n.getAttribute('href'))).toEqual(['#studio-ink-part-cloth-57-whole']);
    for (const [i, trim] of worn.trims.entries()) {
      const edit = worn.edits[trim.id + ':whole'];
      expect(edit).toMatchObject({ x: i * 10, y: 2, color: colours[i], trimDepth: 6 + i, trimCount: i + 1, trimBend: 25 });
      const petals = layer.querySelectorAll('[data-flower]').find((n: any) => n.dataset.flower === trim.kind);
      const center = petals.parentNode.children[1];
      expect(petals.getAttribute('fill')).toBe(colours[i]);
      expect(center.getAttribute('fill')).not.toBe(colours[i]);
      expect(center.getAttribute('d').match(/M/g)).toHaveLength(i + 1);
      for (const path of [petals, center]) {
        expect(path.hasAttribute('stroke')).toBe(false);
        expect(path.getAttribute('d')).not.toMatch(/NaN|Infinity/);
      }
    }
  });

  it('restores full outfits, original layered sets, trims, style exports and closet snapshots', async () => {
    const { readFigure, drawFigure, figureParts, changeFigure, exportGarmentStyle } = await loadStudio('figure');
    const { garmentSnapshot, wearGarments, withWornClothes } = await loadStudio('personalCloset');
    const { trimCatalog, trimPath } = await loadStudio('trims');
    const { addTrim, splitTrim, copyTrim } = await loadStudio('trimOperations');
    const { newProject, readProject } = await loadStudio('geometry');

    expect(trimCatalog.length).toBe(15);
    const outfits = [...figureShapes.outfits, harborSailor];
    expect(outfits.filter(o=>'source' in o)).toHaveLength(10);
    expect(outfits.filter(o=>!('source' in o))).toHaveLength(7);
    expect(outfits.map(o=>o.name)).not.toContain('原稿水手服');
    for (const id of ['cloth-25','cloth-26','cloth-27','cloth-28']) {
      expect(figureShapes.clothes.some((item: any) => item.id === id)).toBe(true);
    }

    for (const outfit of outfits) {
      let fig: any = { body: '01', symmetry: true, clothes: {}, edits: {}, trims: [] };
      if (outfit.figure) fig = wearGarments(fig, outfit.figure, 'outfit').figure;
      else fig = { ...fig, clothes: { ...outfit.clothes } };

      const project = newProject();
      project.figure = fig;
      const restored = readProject(JSON.parse(JSON.stringify(project)), shapesCatalog);
      expect(restored.figure.clothes).toEqual(readFigure(fig).clothes);

      const ids: string[] = [];
      for (const plane of ['back', 'clothes', 'front']) {
        const g = drawFigure(figureShapes, restored.figure, null, 'clothes', plane);
        g.querySelectorAll('[id]').forEach((n: any) => ids.push(n.id));
      }
      expect(new Set(ids).size).toBe(ids.length);
    }

    let trimState: any = { body: '01', symmetry: true, clothes: { coat: 'cloth-57', headwear: 'cloth-29', back: 'cloth-76' }, edits: {} };
    for (const preset of trimCatalog) {
      const host = preset.kind === 'star-trim' ? 'cloth-29:whole' : 'cloth-57:whole';
      const added = addTrim(figureShapes, trimState, preset.kind, host);
      expect(added).toBeTruthy();
      trimState = added.state;
      const part = figureParts(figureShapes, trimState).find((p: any) => p.id === added.id);
      const d = trimPath(part, {});
      expect(d.startsWith('M')).toBe(true);
      if (preset.kind !== 'button') {
        const split = splitTrim(trimState, part);
        expect(split).toBeTruthy();
      }
      const copied = copyTrim(trimState, part);
      expect(copied).toBeTruthy();
    }
    expect(readFigure(trimState).trims.length).toBe(trimCatalog.length);

    // Personal closet single-item stacking & full-outfit restore across new slots
    const snapItem = garmentSnapshot(trimState, { headwear: 'cloth-29' });
    const stacked = wearGarments(trimState, snapItem, 'item');
    expect(stacked.id).toBe('cloth-29-copy-2');
    expect(stacked.figure.clothes.headwear).toEqual(['cloth-29', 'cloth-29-copy-2']);
    const snapOutfit = garmentSnapshot(stacked.figure, stacked.figure.clothes);
    const wornOnBody02 = wearGarments({ body: '02', symmetry: true, clothes: {}, edits: {}, trims: [] }, snapOutfit, 'outfit');
    expect(wornOnBody02.figure.body).toBe('02');
    expect(readFigure(wornOnBody02.figure).clothes.back).toBe('cloth-76');

    // Remove All (全部取下) clears all slots while keeping catalog edits undoable/restorable
    const cleared = withWornClothes(wornOnBody02.figure, {});
    expect(Object.keys(cleared.clothes)).toEqual([]);

    // Export Style (导出款式) bakes pose, contour edits & colors into catalogItem while staying closet-compatible
    let editedHat: any = { body: '01', symmetry: true, clothes: { headwear: 'cloth-31' }, edits: {} };
    editedHat = changeFigure(figureShapes, editedHat, 'cloth-31:left', {
      color: '#ff99bb',
      width: 120,
      y: -6,
      regionColors: { inner: '#fff0f5' },
    });
    const hatSnap = garmentSnapshot(editedHat, { headwear: 'cloth-31' });
    const exported = exportGarmentStyle(figureShapes, editedHat, 'headwear', 'cloth-31', hatSnap);
    expect(exported.version).toBe(1);
    expect(exported.kind).toBe('item');
    expect(exported.sourceId).toBe('cloth-31');
    expect(exported.catalogItem.parts.length).toBe(2);
    expect(exported.catalogItem.parts[0].color).toBe('#ff99bb');
    expect(exported.catalogItem.parts[0].regions.find((r: any) => r.key === 'inner').defaultColor).toBe('#fff0f5');
    expect(exported.catalogItem.parts[0].rings[0]).not.toEqual(
      figureShapes.retiredClothes.find((c: any) => c.id === 'cloth-31').parts[0].rings[0],
    );
  });

  it('preserves geometry manifest contracts, CSS brace balance, and WCAG AA contrast tokens', async () => {
    const { categories } = await loadStudio('geometry');
    const comparisons = Object.entries(categories)
      .filter(([k]) => k !== 'clothes')
      .flatMap(([cat]) => partsManifest.filter((m: any) => m.categoryKey === cat));
    expect(comparisons.length).toBe(41);

    for (const cssFile of ['studio.css', 'studio-layout.css']) {
      const css = readFileSync(path.join(STUDIO_DIR, cssFile), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      let depth = 0;
      for (const ch of css) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        expect(depth, `${cssFile} should never have negative brace depth`).toBeGreaterThanOrEqual(0);
      }
      expect(depth, `${cssFile} should have balanced braces`).toBe(0);
    }

    // Core text & interactive contrast checks against white / soft-pink surfaces
    expect(contrastRatio('#46323d', '#ffffff')).toBeGreaterThanOrEqual(10);
    expect(contrastRatio('#46323d', '#fff9fb')).toBeGreaterThanOrEqual(9.5);
    expect(contrastRatio('#846878', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#b83265', '#ffe6f0')).toBeGreaterThanOrEqual(4.8);
    expect(contrastRatio('#7d5626', '#fff8eb')).toBeGreaterThanOrEqual(5.5);

    const feedbackJs = readFileSync(path.join(STUDIO_DIR, 'wearFeedback.js'), 'utf8');
    for (const slot of ['headwear', 'face', 'bag', 'back']) {
      expect(feedbackJs).toContain(slot);
    }
    const mobileJs = readFileSync(path.join(STUDIO_DIR, 'mobileWorkbench.js'), 'utf8');
    for (const candy of ['樱粉', '奶黄', '薄荷', '香芋', '晴空', '奶霜']) {
      expect(mobileJs).toContain(candy);
    }

    const { helpDeskCatalog, buildHelpDeskKnowledge } = await import('./sullyHelpDesk');
    const studioChapter = helpDeskCatalog.find(p => p.title === '造型室');
    expect(studioChapter?.areas.map(a => a.label)).toContain('保存造型和导出透明 PNG');
    const lookup = buildHelpDeskKnowledge([], []);
    expect(lookup([{role:'user',content:'造型室怎么导出透明 PNG？'}])).toContain('尚未保存的试穿效果');
    const outfitAnswer = lookup([{ role: 'user', content: '分片造型室怎么一键试穿草莓茶会洛丽塔或随机灵感搭配' }]);
    expect(outfitAnswer).toContain('草莓茶会洛丽塔');
    expect(outfitAnswer).toContain('灵感搭配');
    const trimAnswer = lookup([{ role: 'user', content: '造型室怎么给头饰追加甜心花边或珍珠串饰辅料' }]);
    expect(trimAnswer).toContain('甜心花边');
    expect(trimAnswer).toContain('珍珠串饰');
    const basewearAnswer = lookup([{role:'user',content:'造型室的贴身连体衣怎么调袖长和裤长'}]);
    expect(basewearAnswer).toContain('加载整件贴图');
    expect(basewearAnswer).toContain('无袖');
  });
});
