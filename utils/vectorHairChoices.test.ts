import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import path from 'node:path';

const studio=path.resolve('public/like520/vector-studio');
const load=(module:string)=>import(path.join(studio,module+'.js').split(path.sep).join('/'));
const read=(file:string)=>JSON.parse(readFileSync(path.join(studio,file+'.json'),'utf8'));
const hair=read('wardrobeHair');
const catalog={...read('shapes'),...Object.fromEntries(Object.entries(hair).map(([id,row]:[string,any])=>[id,row.shapes]))};
const styles=Object.keys(catalog).map(id=>({id,categoryKey:id.split('_')[0]}));

describe('造型室的分层发型',()=>{
  it('叠加整款保留原片和已有副本，补上组合中的附加片，旧格式可重开',async()=>{
    const {newProject,readProject}=await load('geometry');
    const {hairPresetChoices,stackHairPreset}=await load('hairPresets');
    const project=newProject();
    project.selected.back2='back2_09';
    project.edits.back2_09={whole:{y:8},'extra-1':{source:'back2_03',shapeKey:'whole',visible:true,x:13}};
    const before=structuredClone(project.selected);
    const choice=hairPresetChoices('back').find((p:any)=>p.name==='侧边丸子');
    const last=stackHairPreset(project,catalog,choice);
    const slots=project.edits.back2_09;
    expect(slots.whole).toEqual({y:8});
    expect(slots['extra-1'].x).toBe(13);
    expect(slots['extra-2']).toMatchObject({source:'back2_06',visible:true});
    expect(slots[last.back2]).toEqual({source:'back2_03',shapeKey:'whole',visible:true});
    expect(project.selected).toMatchObject(before);
    const loaded=readProject(JSON.parse(JSON.stringify(project)),catalog);
    expect(loaded.edits.back2_09).toEqual(slots);
  });

  it('空位先套用底稿，叠加保留空选项、可选片和原来的定位',async()=>{
    const {newProject}=await load('geometry');
    const {hairPresetChoices,stackHairPreset}=await load('hairPresets');
    const project=newProject();
    const choice=hairPresetChoices('back').find((p:any)=>p.name==='齐肩短尾');
    project.selected.back1=null;
    project.selected.tuft='tuft_01';
    stackHairPreset(project,catalog,{...choice,parts:{...choice.parts,tuft:null}});
    expect(project.selected.back1).toBe('back1_cap1');
    expect(project.edits.back1_cap1.whole).toMatchObject({height:103,y:2,width:101});
    expect(project.selected.tuft).toBe('tuft_01');
    const id=project.selected.fronthair;
    const item=Object.keys(catalog).find(k=>k.startsWith('fronthair_') && catalog[k].some((s:any)=>s.optional)) || id;
    const visible=catalog[item].filter((s:any)=>!s.optional).map((s:any)=>s.key);
    stackHairPreset(project,catalog,{parts:{fronthair:item}});
    expect(Object.values(project.edits[id]).map((s:any)=>s.shapeKey)).toEqual(visible);
  });
  it('眼睛透过头发默认开启，关闭后随作品保存，切换素体不重置',async()=>{
    const {newProject,readProject}=await load('geometry');
    const {switchProjectBody}=await load('figure');
    const figures=read('figureShapes');
    let project=newProject();
    expect(project.eyesOverHair).toBe(true);
    delete project.eyesOverHair;
    expect(readProject(project,catalog).eyesOverHair).toBe(true);
    expect(readProject({...project,eyesOverHair:'false'},catalog).eyesOverHair).toBe(true);
    project.eyesOverHair=false;
    for(const body of ['01','02','original']){
      const next=switchProjectBody(figures,project,body);
      project=readProject(JSON.parse(JSON.stringify(next)),catalog);
      expect(project.eyesOverHair).toBe(false);
    }
  });

  it('旧作品可原样读取，新头顶、耳朵与独立呆毛随素体和作品保留',async()=>{
    const {newProject,readProject}=await load('geometry');
    const {switchProjectBody}=await load('figure');
    const old=newProject();
    delete old.selected.tuft;
    expect(readProject(old,catalog).selected).toEqual(old.selected);
    const project={...old,figure:{...old.figure,body:'01',ears:'wing'},
      selected:{...old.selected,back1:'back1_cap5',back2:'back2_crop',tuft:'tuft_06'},
      edits:{tuft_06:{whole:{x:8,angle:25}}}};
    const next=switchProjectBody(read('figureShapes'),project,'02');
    const restored=readProject(JSON.parse(JSON.stringify(next)),catalog);
    expect(restored.figure).toMatchObject({body:'02',ears:'wing'});
    expect(restored.selected).toEqual(project.selected);
    expect(restored.edits.tuft_06).toEqual(project.edits.tuft_06);
    for(const id of ['back1_cap5','back2_crop','tuft_06'])expect(read('pieces/'+id)).toEqual(hair[id]);
  });

  it('低垂发尾随主色略微提亮，扎发和手动分色保留原色',async()=>{
    const {newProject,readProject,hairPieceColor}=await load('geometry');
    const project=newProject();
    project.hairColor='#333333';
    project.selected.back2='back2_ribbon';
    const color=(id:string,key='whole')=>hairPieceColor(project,id,key);
    expect(color('back2_ribbon')).toBe('#333333');
    for(const body of ['01','02']){
      project.figure.body=body;
      for(const id of ['back2_ribbon','back2_wave','back2_crop','back2_01','back2_04','back2_012','back2_013']){
        expect(color(id)).toBe('#434343');
      }
      for(const id of ['back1_cap1','earhair_01','back2_05','back2_07','back2_011','back2_retouch6','tuft_01']){
        expect(color(id)).toBe('#333333');
      }
    }
    project.edits.back2_ribbon={whole:{color:'#abcdef'},'extra-1':{source:'back2_05',shapeKey:'left'}};
    expect(color('back2_ribbon','extra-1')).toBe('#333333');
    expect(color('back2_ribbon')).toBe('#434343');
    project.hairPieceColors=true;
    expect(color('back2_ribbon')).toBe('#abcdef');
    const restored=readProject(JSON.parse(JSON.stringify(project)),catalog);
    expect(hairPieceColor(restored,'back2_ribbon','whole')).toBe('#abcdef');
    expect(restored.hairColor).toBe('#333333');
    project.hairPieceColors=false;
    project.hairColor='#ffffff';
    expect(color('back2_ribbon')).toBe('#ffffff');
  });

  it('新增刘海和耳发都能单独试戴、重开和微调，头皮独立于选款',async()=>{
    const {newProject,readProject,labels}=await load('geometry');
    const {sampleRings}=await load('curves');
    const fresh=newProject();
    fresh.figure.body='01';
    fresh.hairBase=false;
    for(const [category,start,end] of [['fronthair',8,18],['earhair',6,18]] as const){
      for(let i=start;i<=end;i++){
        const id=category+'_'+String(i).padStart(2,'0');
        const shapes=read('pieces/'+id).shapes;
        expect(shapes).toEqual(catalog[id]);
        expect(new Set(shapes.map((s:any)=>s.key)).size).toBe(shapes.length);
        fresh.selected[category]=id;
        fresh.edits[id]={};
        for(const {key,path,bounds} of shapes){
          expect(labels[key]).toBeTruthy();
          const rings=sampleRings(path);
          expect(rings.length).toBeGreaterThan(0);
          expect(rings.flat(2).every(Number.isFinite)).toBe(true);
          expect(bounds[2]).toBeGreaterThan(bounds[0]);
          expect(bounds[3]).toBeGreaterThan(bounds[1]);
          fresh.edits[id][key]={y:3};
        }
        const reopened=readProject(JSON.parse(JSON.stringify(fresh)),catalog);
        expect(reopened.selected[category]).toBe(id);
        expect(reopened.hairBase).toBe(false);
        expect(reopened.edits[id]).toEqual(fresh.edits[id]);
      }
    }
  });

  it('新版头顶、发尾和单侧小辫保留旧发片键，旧版另取原轮廓并保留微调',async()=>{
    const {previousParts}=await load('previousParts');
    const {newProject,readSavedProject,readProject}=await load('geometry');
    const ids=['back1_cap1','back2_02','back2_03','back2_012','back2_013','back2_retouch4','earhair_13'];
    const current=Object.fromEntries(ids.map(id=>[id,catalog[id]]));
    const previous=previousParts({catalog:current,figures:{clothes:[]}}).catalog;
    expect(Object.keys(previous)).toEqual(ids);
    const saved=newProject();
    saved.figure.body='01';
    saved.version=18;
    Object.assign(saved.selected,{back1:'back1_cap1',back2:'back2_03',earhair:'earhair_13'});
    for(const id of ids){
      const keys=id==='earhair_13'?['right','braid-mark','braid-band']:['whole'];
      for(const parts of [previous,current])expect(parts[id].map((s:any)=>s.key)).toEqual(keys);
      keys.forEach((key,i)=>expect(current[id][i].path,id+' '+key).not.toEqual(previous[id][i].path));
      saved.edits[id]=Object.fromEntries(keys.map(key=>[key,{y:2,width:103}]));
    }
    expect(previous.back1_cap1[0].bounds).toEqual([81.5907,47.5354,393.3293,325.3046]);
    const old=readSavedProject(saved,{...catalog,...previous});
    const draft=readProject(JSON.parse(JSON.stringify(old)),catalog);
    expect(old.version).toBe(18);
    expect(draft.version).toBe(newProject().version);
    for(const result of [old,draft]){
      expect(result.selected).toEqual(saved.selected);
      expect(result.edits).toEqual(saved.edits);
    }
  });

  it('飘带长发以头部中线为轴收至 98%，旧作品保留原轮廓',async()=>{
    const {previousParts}=await load('previousParts');
    const previous=previousParts({catalog,figures:{clothes:[]}}).catalog.back2_ribbon[0];
    const current=catalog.back2_ribbon[0];
    expect(previous.hairTone).toBeUndefined();
    expect(current.hairTone.path).toBeTruthy();
    const narrow=(x:number)=>238+(x-238)*.98;
    expect(current.bounds[0]).toBeCloseTo(narrow(previous.bounds[0]),5);
    expect(current.bounds[2]).toBeCloseTo(narrow(previous.bounds[2]),5);
    expect(current.bounds[1]).toBe(previous.bounds[1]);
    expect(current.bounds[3]).toBe(previous.bounds[3]);
    expect(current.path).toBe(previous.path.replace(/-?[\d.]+(?=,)/g,(v:string)=>String(+narrow(+v).toFixed(5))));
  });

  it('整套随机只搭配同类完整发型，局部随机只换选中的部位',async()=>{
    const {rollHair,tailType,availableHair}=await load('hairChoices');
    const selected={back1:'back1_cap2',back2:'back2_crop',tuft:'tuft_01',fronthair:'fronthair_01',earhair:'earhair_02'};
    const cards=styles.filter(item=>availableHair(item,true,null));
    expect(cards.filter(i=>i.categoryKey==='back1')).toHaveLength(9);
    expect(cards.filter(i=>i.categoryKey==='tuft')).toHaveLength(7);
    // Force the tuft draw to succeed. Crowns with built-in flicks skip it.
    const rollWith=(id:string)=>rollHair(selected,'all','fronthair',
      cards.filter(i=>i.categoryKey!=='back1' || i.id===id),()=>0);
    expect(rollWith('back1_cap1').tuft).toBeTruthy();
    const raised=rollWith('back1_cap8');
    expect(raised).toMatchObject({back1:'back1_cap8',tuft:null});
    expect(rollWith('back1_cap9')).toMatchObject({back1:'back1_cap9',tuft:null});
    expect(rollHair(raised,'part','tuft',cards,()=>0).tuft).toBeTruthy();
    for(const mode of ['short','long','tied','all']){
      for(let n=0;n<50;n++){
        const result=rollHair(selected,mode,'fronthair',cards,()=>n/50);
        expect(Object.keys(result).sort()).toEqual(Object.keys(selected).sort());
        expect(result.back1).toMatch(/^back1_cap/);
        if(mode!=='all')expect(tailType(result.back2)).toBe(mode);
        expect(['back2_012','back2_013','back2_014']).not.toContain(result.back2);
        if(result.back2==='back2_07')expect(result.tuft).toBeNull();
        for(const id of Object.values(result))if(id)expect(catalog[String(id)]).toBeDefined();
      }
    }
    for(const cat of Object.keys(selected)){
      const patch=rollHair(selected,'part',cat,cards,()=>0);
      expect(Object.keys(patch)).toEqual([cat]);
      expect(patch[cat]).not.toBe(selected[cat as keyof typeof selected]);
    }
  });
});

describe('前后发搭配',()=>{
  const front=['fronthair','earhair'],back=['back1','back2','tuft'];
  const figures=read('figureShapes');

  it('整套拆成独立的前后组选款，各列表去重，全部来自可用的 01 / 02 分片',async()=>{
    const {hairPresets,hairPresetParts,hairPresetChoices}=await load('hairPresets');
    const {tailType,availableHair}=await load('hairChoices');
    const names=new Set(),fronts=new Set(),backs=new Set(),used=new Set<string>(),lengths=new Set();
    expect(hairPresets).toHaveLength(37);
    for(const preset of hairPresets){
      const {name,fronthair,earhair,back1,back2,tuft}=preset;
      const a=hairPresetParts(preset,'front'),b=hairPresetParts(preset,'back');
      expect(a).toEqual({fronthair,earhair});
      expect(b).toEqual({back1,back2,tuft});
      expect(hairPresetParts(preset,'all')).toEqual({...a,...b});
      names.add(name.trim());fronts.add(JSON.stringify([fronthair,earhair]));backs.add(JSON.stringify([back1,back2,tuft]));
      expect(fronthair).toMatch(/^fronthair_/);
      expect(back1).toMatch(/^back1_cap/);
      if(back2)lengths.add(tailType(back2));
      for(const key of [...front,...back]){
        const id=preset[key];
        if(id===null)continue;
        expect(id.startsWith(key+'_')).toBe(true);
        expect(availableHair({categoryKey:key,id},true,null)).toBe(true);
        used.add(id);
      }
    }
    expect(hairPresets.find((p:any)=>p.name==='飘带长发')).toMatchObject({
      fronthair:'fronthair_14',earhair:'earhair_09',back1:'back1_cap1',back2:'back2_ribbon',tuft:'tuft_07',
    });
    expect(names.has('')).toBe(false);
    expect(names.size).toBe(37);
    expect(fronts.size).toBe(36);
    expect(backs.size).toBe(37);
    for(const [scope,count] of [['all',37],['front',36],['back',37]] as const){
      const choices=hairPresetChoices(scope);
      expect(choices).toHaveLength(count);
      expect(new Set(choices.map(({parts}:any)=>JSON.stringify(parts))).size).toBe(count);
    }
    expect(hairPresetParts(hairPresets[6],'front')).toEqual(hairPresetParts(hairPresets[30],'front'));
    expect(lengths).toEqual(new Set(['short','long','tied']));
    for(const id of ['back2_retouch4','back2_wave','fronthair_centerpart2','fronthair_14','fronthair_15','fronthair_17'])expect(used.has(id)).toBe(true);
    expect(tailType('back2_wave')).toBe('long');
    for(const id of used){
      const piece=read('pieces/'+id);
      expect(piece.shapes || piece).toEqual(catalog[id]);
    }
  });

  it('逐风刺发仅三片，前发底片最深、头顶居中、额发最浅，发顶不超出组合卡',async()=>{
    const {hairPresets}=await load('hairPresets');
    const {hairFill}=await load('geometry');
    const {hairCardBox}=await load('hairPresetCard');
    expect(hairPresets.find((p:any)=>p.name==='逐风刺发')).toMatchObject({
      fronthair:'fronthair_18',earhair:null,back1:'back1_cap9',back2:null,tuft:null,
    });
    const [under,fringe]=catalog.fronthair_18,[cap]=catalog.back1_cap9;
    expect([...catalog.fronthair_18,...catalog.back1_cap9]).toHaveLength(3);
    const layers=(dye:string)=>[under,cap,fringe].map(part=>hairFill(null,'',part,dye,'flat'));
    expect(layers('#aaaaaa')).toEqual(['#a0a0a0','#a5a5a5','#aaaaaa']);
    expect(layers('#ffffff')).toEqual(['#f0f0f0','#f7f7f7','#ffffff']);
    const {frostHairColor}=await load('mobileWorkbench');
    expect(frostHairColor).toEqual(['霜白','#f5f6fa']);
    expect(layers(frostHairColor[1])).toEqual(['#e6e7eb','#eeeff3','#f5f6fa']);
    const top=cap.bounds[1]*(.982-12*241/159.9/215)+3.97+261*12*241/159.9/215;
    const [,y,,height]=hairCardBox(329,top).split(' ').map(Number);
    expect(y).toBeLessThan(top);
    expect(y+height).toBeGreaterThan(329);
  });

  it.each(['01','02'])('素体 %s 整套试戴后仍用普通选款保存，重开可独立换前后发',async body=>{
    const {hairPresets,hairPresetParts,hairPresetEdits,hairPresetChoices,applyHairPreset,wearingHairPreset}=await load('hairPresets');
    const {newStudioProject}=await load('figure');
    const {readProject,readSavedProject}=await load('geometry');
    const originals=structuredClone(hairPresets);
    const choices=hairPresetChoices('all');
    for(const [i,preset] of hairPresets.entries()){
      const project=newStudioProject(figures,body);
      const {name,...parts}=preset;
      const expected={...project.selected,...parts};
      applyHairPreset(project,choices[i],()=>{});
      const restored=readSavedProject(JSON.parse(JSON.stringify(readProject(project,catalog))),catalog);
      expect(restored.selected,name).toEqual(expected);
      expect(restored.figure.body).toBe(body);
      expect(wearingHairPreset(restored,choices[i],()=>false),name).toBe(true);
      const edits=hairPresetEdits(preset);
      expect(restored.edits).toMatchObject(edits);
      const next=hairPresets[(i+1)%hairPresets.length];
      applyHairPreset(restored,{parts:hairPresetParts(next,'front'),edits:hairPresetEdits(next,'front')},()=>{});
      expect(restored.selected).toEqual({...expected,fronthair:next.fronthair,earhair:next.earhair});
      expect(restored.edits).toMatchObject(edits);
      expect(project.selected).toEqual(expected);
    }
    expect(hairPresets).toEqual(originals);
  });

  it('圆顶和发尾按搭配微调，选回同一组可补回缺失的调整，切换不影响自定义配色',async()=>{
    const {hairPresetChoices,applyHairPreset,wearingHairPreset}=await load('hairPresets');
    const {newStudioProject}=await load('figure');
    const choices=hairPresetChoices('back'),cut=choices[6];
    const project=newStudioProject(figures,'01');
    const front=project.selected.fronthair;
    Object.assign(project.selected,cut.parts);
    project.edits.back1_cap1={whole:{color:'#814e58'}};
    expect(wearingHairPreset(project,cut,()=>false)).toBe(false);
    applyHairPreset(project,cut,()=>{});
    expect(project.edits.back1_cap1.whole).toEqual({color:'#814e58',height:103,width:101,y:2});
    expect(project.edits.back2_09.whole).toEqual({width:96});
    expect(wearingHairPreset(project,cut,()=>false)).toBe(true);
    expect(wearingHairPreset(project,cut,(key:string)=>key==='back1')).toBe(false);
    applyHairPreset(project,choices[18],()=>{});
    expect(project.edits.back1_cap1).toEqual({whole:{color:'#814e58'}});
    expect(project.edits.back2_09).toBeUndefined();
    expect(project.selected.fronthair).toBe(front);
  });

  it('单换部件后再选组合，共用圆顶不会沿用齐肩短尾的默认微调',async()=>{
    const {hairPresetChoices,applyHairPreset}=await load('hairPresets');
    const {newStudioProject}=await load('figure');
    const choices=hairPresetChoices('all');
    for(const single of [{back2:'back2_03'},{back1:'back1_cap4'}]){
      const project=newStudioProject(figures,'01');
      applyHairPreset(project,choices[6],()=>{});
      Object.assign(project.selected,single);
      applyHairPreset(project,choices[18],()=>{});
      expect(project.edits.back1_cap1).toBeUndefined();
      expect(project.edits.back2_06).toEqual(choices[18].edits.back2_06);
    }
  });

  it.each([19,25])('第 %i 套后发叠加碎短尾，重复套用保留既有发片和微调',async number=>{
    const {hairPresetChoices,applyHairPreset,wearingHairPreset}=await load('hairPresets');
    const {newStudioProject}=await load('figure');
    const choices=hairPresetChoices('all'),choice=choices[number-1],id=choice.parts.back2;
    const project=newStudioProject(figures,'02');
    const own={source:'back2_02',shapeKey:'whole',x:5};
    project.edits[id]={'extra-1':{...own}};
    applyHairPreset(project,choice,()=>{});
    expect(project.edits[id]).toEqual({'extra-1':own,'extra-2':{source:'back2_03',shapeKey:'whole',visible:true}});
    expect(wearingHairPreset(project,choice,()=>false)).toBe(true);
    project.edits[id]['extra-2'].x=11;
    applyHairPreset(project,choices[0],()=>{});
    applyHairPreset(project,choice,()=>{});
    expect(Object.keys(project.edits[id])).toEqual(['extra-1','extra-2']);
    expect(project.edits[id]['extra-2'].x).toBe(11);
    expect(choice.edits[id]['extra-1'].x).toBeUndefined();
  });

  it.each(['front','back','all'])('%s 只取下指定部位的自制图，保留图库、另一半发型和身体草稿',async scope=>{
    const {hairPresets,hairPresetParts,applyHairParts}=await load('hairPresets');
    const {newStudioProject}=await load('figure');
    const {readSavedProject}=await load('geometry');
    const keys=scope==='front'?front:scope==='back'?back:[...front,...back];
    // A deliberately bare style must clear an old tuft and side locks, including their uploads.
    const preset={...hairPresets[8],earhair:null,back2:null,tuft:null};
    const raw=newStudioProject(figures,'02');
    Object.assign(raw.selected,{back2:'back2_retouch4',tuft:'tuft_05'});
    raw.bodySlots={original:newStudioProject(figures,'original')};
    raw.edits={tuft_05:{whole:{x:8,angle:12}}};
    raw.hairColor='#814e58';
    raw.artwork=Object.fromEntries([...front,...back,'hairshine','eyes'].map(key=>[key,{selected:0,items:[{
      name:key,png:'data:image/png;base64,AA==',bounds:[0,0,24,24],mount:[1,0,0,1,4,6],
    }]}]));
    const project=readSavedProject(raw,catalog),before=structuredClone(project);
    const removed:string[]=[];
    applyHairParts(project.selected,hairPresetParts(preset,scope),(key:string)=>{
      removed.push(key);
      project.artwork[key].selected=null;
    });
    expect(removed.sort()).toEqual([...keys].sort());
    const restored=readSavedProject(JSON.parse(JSON.stringify(project)),catalog);
    for(const key of keys){
      before.selected[key]=preset[key];
      before.artwork[key].selected=null;
    }
    expect(restored).toEqual(before);
  });
});

describe('造型室全局 Roll',()=>{
  const figures=read('figureShapes');
  it.each(['original','01','02'])('在 %s 按区域 Roll 只修改目标搭配，能独立保存还原',async body=>{
    const {rollLook}=await load('lookChoices');
    const {newProject,readProject}=await load('geometry');
    const project=newProject();
    project.figure.body=body;
    project.selected.back1=body==='original'?'back1_01':'back1_cap1';
    project.hiddenFeatures={mouth:true};
    project.edits.eyes_01={'left-iris':{color:'#112233'}};
    const before=structuredClone(project);
    // Unrelated shelves are deliberately unavailable.
    const hair=rollLook(project,null,styles,()=>.4,'hair');
    expect(hair.hairColor).not.toBe(before.hairColor);
    expect(hair.selected.fronthair).not.toBe(before.selected.fronthair);
    expect(hair.selected.eyes).toBe(before.selected.eyes);
    expect(hair).toEqual({...before,selected:hair.selected,hairColor:hair.hairColor});
    const clothes=rollLook(project,figures,null,()=>.4,'clothes');
    expect(clothes.figure.body).toBe(body);
    expect(clothes.figure.clothes.coat).toBeTruthy();
    expect(clothes).toEqual({...before,figure:clothes.figure});
    const face=rollLook(project,null,null,()=>.4,'face');
    expect(face.edits.eyes_01['left-iris'].color).not.toBe('#112233');
    expect(face).toEqual({...before,edits:face.edits});
    for(const next of [hair,clothes,face]){
      const restored=readProject(JSON.parse(JSON.stringify(next)),catalog);
      expect(restored.selected).toEqual(next.selected);
      expect(restored.figure.clothes).toEqual(next.figure.clothes);
      expect(restored.edits.eyes_01).toEqual(next.edits.eyes_01);
    }
    expect(project).toEqual(before);
  });
  it.each(['original','01','02'])('为 %s 素体搭配发型、五官和衣服，保存后仍能还原',async body=>{
    const {rollLook}=await load('lookChoices');
    const {availableHair}=await load('hairChoices');
    const {newProject,readProject}=await load('geometry');
    const {outfitFitsBody}=await load('figure');
    const project=newProject();
    project.figure.body=body;
    project.selected.back1=body==='original'?'back1_01':'back1_cap1';
    const shelf=styles.filter(item=>availableHair(item,body!=='original',project.selected.back1));
    for(const n of [0,.4,.8,.999]){
      const next=rollLook(project,figures,shelf,()=>n);
      expect(next.selected.back1).not.toBe(project.selected.back1);
      expect(next.selected.back1).toMatch(body==='original'?/^back1_0[1-4]$/:/^back1_cap/);
      if(body==='original')expect(next.selected.tuft).toBeNull();
      expect(next.selected.fronthair).not.toBe(project.selected.fronthair);
      expect(next.selected.back2).toBeTruthy();
      expect(next.hairColor).not.toBe(project.hairColor);
      expect(next.mouthStyle).not.toBe(project.mouthStyle);
      const eyes=next.edits[next.selected.eyes];
      expect(eyes['left-iris'].color).toMatch(/^#[0-9a-f]{6}$/);
      for(const kind of ['brow','upper','lower','white','iris','lid']){
        const part=eyes['left-'+kind];
        expect(eyes['right-'+kind]).toEqual(part);
        expect(catalog[part.source].some((p:any)=>p.key==='left-'+kind)).toBe(true);
      }
      expect(next.figure.body).toBe(body);
      expect(next.figure.clothes.coat).toBeTruthy();
      expect(outfitFitsBody(figures,next.figure.clothes,body,next.figure)).toBe(true);
      const restored=readProject(JSON.parse(JSON.stringify(next)),catalog);
      expect(restored.selected).toEqual(next.selected);
      expect(restored.edits[next.selected.eyes]).toEqual(eyes);
      expect(restored.figure.clothes).toEqual(next.figure.clothes);
      expect(restored.mouthStyle).toBe(next.mouthStyle);
    }
  });

  it('不修改原作品和其他素体草稿，保留隐藏项、自制素材及身体微调',async()=>{
    const {rollLook}=await load('lookChoices');
    const {newProject}=await load('geometry');
    const project=newProject();
    project.figure={...project.figure,body:'02',ears:'wing',edits:{'02:head':{color:'#eeccbb',x:4}}};
    project.bodySlots={original:newProject()};
    project.artwork={fronthair:{selected:0,items:[{name:'自制刘海'}]}};
    project.hiddenFeatures={eyes:true,mouth:true};
    project.edits.eyes_01={'left-iris':{color:'#112233'},left:{x:8}};
    const before=structuredClone(project);
    const next=rollLook(project,figures,styles,()=>.3);
    expect(project).toEqual(before);
    expect(next).toMatchObject({
      figure:before.figure,bodySlots:before.bodySlots,artwork:before.artwork,
      hiddenFeatures:before.hiddenFeatures,mouthStyle:before.mouthStyle,edits:before.edits,
      selected:{skin:before.selected.skin},nose:before.nose,
    });
    expect(next.edits.eyes_01['left-brow'].source).toBeTruthy();
    const hidden=rollLook({...project,hideFace:true},figures,styles,()=>.6);
    expect(hidden.edits).toEqual(project.edits);
    expect(hidden.mouthStyle).toBe(project.mouthStyle);
    const legacy=rollLook({...project,figure:null,hiddenFeatures:{brows:true}},figures,styles,()=>0);
    expect(legacy.figure.body).toBe('original');
    expect(legacy.edits.eyes_01['left-brow']).toBeUndefined();
    expect(legacy.edits.eyes_01['left-iris'].source).toBeTruthy();
  });
});
