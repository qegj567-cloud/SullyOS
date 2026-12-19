import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
const loadSource = (file: string) => import(resolve(file).replaceAll('\\', '/'));
type EyeInk = {source: string; left: [number,number,number,number,string]; right: [number,number,number,number,string]};
type MouthInk = {source: string; paths: [string, string][]};

describe('Desktop pet vector assets', () => {
  it.each([1,2,7,19,25,36])('桌宠按需加载第 %i 套发型和叠加发片，保留造型室的微调',async number=>{
    const {newProject, readSavedProject} = await loadSource('public/like520/vector-studio/geometry.js');
    const {hairPresetChoices, applyHairPreset} = await loadSource('public/like520/vector-studio/hairPresets.js');
    const choice = hairPresetChoices('all')[number-1];
    const project = newProject();
    project.figure.body = '01';
    applyHairPreset(project,choice,()=>{});
    const saved = JSON.parse(JSON.stringify(project));
    const {catalog} = await petAssets(saved);
    if(number===19 || number===25)expect(catalog.back2_03).toBeDefined();
    const restored = readSavedProject(saved,catalog);
    expect(restored.selected).toMatchObject(choice.parts);
    expect(restored.edits).toMatchObject(choice.edits);
  });

  it.each(['cloth-121','cloth-266','cloth-267'])('桌宠按需恢复新旧兔耳及副本 %s', async id => {
    const {figures} = await petAssets({figure:{clothes:{headwear:id+'-copy-1'}}});
    expect(figures.clothes).toMatchObject([{id,slot:'headwear',parts:[{key:'left'},{key:'right'}]}]);
  });

  it('旧桌宠按需加载时略过已撤下的发片、制服及其副本，保留其余图层',async()=>{
    const {newProject,readSavedProject}=await loadSource('public/like520/vector-studio/geometry.js');
    const work=newProject();
    Object.assign(work.selected,{fronthair:'fronthair_18',back1:'back1_cap9',back2:'back2_03'});
    work.edits={
      back2_03:{whole:{x:17},'extra-1':{source:'back1_cap9',shapeKey:'whole'}},
      earhair_01:{left:{source:'fronthair_18',shapeKey:'center'}},
    };
    work.figure={
      body:'01',
      clothes:{coat:['cloth-299','cloth-291'],bottom:'cloth-296-copy-1',sleeve:'cloth-298',shoe:'cloth-297',sock:'cloth-281'},
      edits:{'cloth-296-copy-1:left':{x:6},'cloth-281:left':{x:5},'trim-1:whole':{x:11}},
      trims:[{id:'trim-1',kind:'button',host:'cloth-299:whole',points:[[42,99]]}],
      combinations:[{source:'set-night',members:['cloth-299','cloth-298']}],
    };
    const {catalog,figures}=await petAssets(work);
    expect(figures.clothes.map((g:any)=>g.id)).toEqual(['cloth-291','cloth-281']);
    const restored=readSavedProject(work,catalog,false);
    expect(restored.selected).toEqual({...work.selected,fronthair:null,back1:null});
    expect(restored.edits.back2_03).toEqual({whole:{x:17}});
    expect(restored.edits.earhair_01.left).toEqual({visible:false});
    expect(restored.figure).toMatchObject({clothes:{coat:'cloth-291',sock:'cloth-281'},trims:[],combinations:[]});
    expect(restored.figure.edits).toEqual({'cloth-281:left':{x:5}});
    expect(readSavedProject(restored,catalog,false)).toEqual(restored);
    expect(work.selected.fronthair).toBe('fronthair_18');
    work.selected.fronthair='fronthair_invalid';
    expect(()=>readSavedProject(work,catalog,false)).toThrow(/部件不存在/);
  });

  it('桌宠按需恢复鹿耳、狼耳、狐狸耳和两条分色尾巴的副本',async()=>{
    const clothes={headwear:['cloth-270','cloth-271','cloth-272-copy-2'],back:['cloth-273-copy-1','cloth-274']};
    const {figures}=await petAssets({figure:{clothes}});
    expect(figures.clothes.map((g:any)=>g.id)).toEqual(['cloth-270','cloth-271','cloth-272','cloth-273','cloth-274']);
    for(const item of figures.clothes){
      for(const part of item.parts){
        expect(part.curveEdges).toHaveLength(part.rings[0].length);
        expect(part.regions.every((r:any)=>r.curveD.includes('C') && !r.raised)).toBe(true);
      }
    }
  });

  it('按需恢复角、羊耳和鱼尾副本，保持轮廓和剪贴分色可编辑', async()=>{
    const heads=[300,301,302,303,304,305,306].map(n=>'cloth-'+n);
    const clothes={headwear:heads.map(id=>id+'-copy-1'),back:'cloth-307-copy-2'};
    const {figures}=await petAssets({figure:{clothes}});
    expect(figures.clothes.map((item:any)=>item.id)).toEqual([...heads,'cloth-307']);
    for(const item of figures.clothes){
      for(const part of item.parts){
        expect(part.rings[0].length).toBeLessThanOrEqual(14);
        expect(part.curveEdges).toHaveLength(part.rings[0].length);
        if(item.slot==='headwear')expect(part.regions.every((r:any)=>r.curveD && !r.raised)).toBe(true);
      }
    }
    const [horn]=figures.clothes;
    expect(horn.parts[0].rings).toHaveLength(2);
  });

  it('loads the eye template even for a look with both eyes removed', async () => {
    const {newProject} = await loadSource('public/like520/vector-studio/geometry.js');
    const project = newProject();
    project.selected.eyes = null;
    expect((await restorePet(project)).selected.eyes).toBeNull();
  });

  it('can render another preset’s iris shine without switching eyes', async () => {
    const {newProject} = await loadSource('public/like520/vector-studio/geometry.js');
    const {eyeShine} = await loadSource('public/like520/vector-studio/eyeArt.js');
    for (const shine of ['01','02','03','05','06']) {
      const project = newProject();
      project.edits.eyes_01 = {'left-iris': {shine}};
      const {catalog} = await petAssets(project);
      vi.stubGlobal('document', {createElementNS: () => ({setAttribute() {}, append() {}})});
      try {
        const shape=catalog.eyes_01.find((p:{key:string})=>p.key==='left-iris');
        expect(eyeShine({shape,edit:{shine}}, 'left', '')).toBeDefined();
      } finally {
        vi.unstubAllGlobals();
      }
    }
  });

  it('restores nested and cyclic references between previously edited hair styles', async () => {
    const {newProject} = await loadSource('public/like520/vector-studio/geometry.js');
    const project = newProject();
    project.selected.fronthair = 'fronthair_03';
    const extra = (source: string) => ({'extra-1': {source, shapeKey: 'left'}});
    project.edits = {fronthair_03: extra('fronthair_01'), fronthair_01: extra('fronthair_02'), fronthair_02: extra('fronthair_01')};
    const restored = await restorePet(project);
    expect(restored.edits.fronthair_03).toEqual(project.edits.fronthair_03);
    expect(restored.edits.fronthair_01).toEqual(project.edits.fronthair_01);
  });

  it.each(['fronthair_centerpart2','fronthair_03','fronthair_04'])('restores editable locks and preserves root shading after dyeing %s', async id => {
    const {newProject, readProject, hairShape, hairFill, labels} = await loadSource('public/like520/vector-studio/geometry.js');
    const project = newProject();
    project.selected.fronthair = id;
    project.edits[id] = {'root-center':{x:2,y:-3,visible:false}};
    if(id==='fronthair_centerpart2')Object.assign(project.edits[id],{
      'wisp-left': {x: -4, pairedWith: 'wisp-right'}, 'wisp-right': {x: 4, pairedWith: 'wisp-left'},
    });
    const {catalog} = await petAssets(project);
    const restored = readProject(JSON.parse(JSON.stringify(project)), catalog, false);
    expect(restored.edits[id]).toEqual(project.edits[id]);
    for (const shape of catalog[id]) expect(labels[shape.key]).toBeTruthy();
    const fill = (key: string, color: string) =>
      hairFill(null, '', hairShape(catalog, id, restored.edits[id], key), color, 'flat');
    expect(fill('root-center', '#bababa')).toBe('#888888');
    if(id==='fronthair_centerpart2'){
      expect(fill('crown', '#bababa')).toBe('#bababa');
      expect(fill('root-left', '#804020')).toBe('#5e2f17');
    }else{
      const keys=catalog[id].filter((p:{optional?:boolean})=>!p.optional).map((p:{key:string})=>p.key);
      expect(keys.indexOf('root-center')).toBeGreaterThan(keys.indexOf('center'));
      expect(fill('center','#bababa')).toBe('#bababa');
    }
  });

  it('round-trips hair light overrides including zero without changing old works', async () => {
    const {newProject, hairLightPaint} = await loadSource('public/like520/vector-studio/geometry.js');
    const original = newProject();
    const old = await restorePet(original);
    expect(old.hairShineOpacity).toBeUndefined();
    expect(old.hairShineColor).toBeUndefined();
    expect(hairLightPaint(old, '#000000')).toEqual({fill: '#474747', opacity: 1});
    expect(hairLightPaint(old)).toEqual({fill: '#ffffff', opacity: 0.28});
    for (const opacity of [0, 42, 100]) {
      const restored = await restorePet({...original, hairShineColor:'#B9A7ED', hairShineOpacity:opacity});
      expect(hairLightPaint(restored, '#000000')).toEqual({fill:'#b9a7ed', opacity:opacity/100});
    }
    const invalid = await restorePet({...original, hairShineColor:'url(#unsafe)', hairShineOpacity:'50'});
    expect(invalid.hairShineColor).toBeUndefined();
    expect(invalid.hairShineOpacity).toBeUndefined();
  });

  it('keeps the lazy files and cache revision in sync with the studio catalogs', async () => {
    const {vectorParts}: {vectorParts: () => Map<string,string>} = await loadSource('scripts/vector-parts.mjs');
    const parts=vectorParts();
    expect(readdirSync(resolve('public/like520/vector-studio/pieces')).sort()).toEqual([...parts.keys()].sort());
    for (const [file, expected] of parts) {
      const bytes = readFileSync(resolve('public/like520/vector-studio/pieces', file), 'utf8').replace(/\r\n/g, '\n');
      expect(bytes, 'Run node scripts/vector-parts.mjs to update ' + file).toBe(expected);
    }
  });

  it('takes each motion contour directly from its named sticker layer', async () => {
    const {stickerEyes, stickerMouths}: {stickerEyes: Record<string,EyeInk>; stickerMouths: Record<string,MouthInk>} = await loadSource('public/like520/vector-studio/stickerInk.js');
    const art = readFileSync('utils/desktopPet/handDrawn.svg', 'utf8');
    const verify = (id: string, d: string) => {
      const group = art.split('id="part-' + id + '"')[1]?.split('</g>')[0];
      for (const segment of d.split('M').slice(1)) expect(group, id).toContain('M' + segment);
    };
    for (const ink of Object.values(stickerEyes)) {
      verify(ink.source, String(ink.left[4]));
      verify(ink.source, String(ink.right[4]));
    }
    for (const ink of Object.values(stickerMouths)) {
      for (const [, d] of ink.paths) verify(ink.source, d);
    }
  });
});

async function petAssets(project: unknown) {
  const {loadPetAssets} = await loadSource('public/like520/vector-studio/vectorAssets.js');
  vi.stubGlobal('fetch', async (url: URL) => {
    const file = url.pathname.split('/').pop()!;
    return new Response(readFileSync(resolve('public/like520/vector-studio/pieces', file), 'utf8'));
  });
  try {
    return await loadPetAssets(project);
  } finally {
    vi.unstubAllGlobals();
  }
}

async function restorePet(project: unknown) {
  const {readProject} = await loadSource('public/like520/vector-studio/geometry.js');
  const {catalog} = await petAssets(project);
  return readProject(project, catalog, false);
}
