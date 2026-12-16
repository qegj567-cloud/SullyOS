import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe, expect, it, vi} from 'vitest';

const dir = resolve('public/like520/vector-studio');
const load = (name:string) => import(resolve(dir, name + '.js').replaceAll('\\','/'));
const read = (name:string) => JSON.parse(readFileSync(resolve(dir, name + '.json'), 'utf8'));

async function catalogFixture() {
  const library = await load('hairSections');
  const {sullyHair} = await load('sullyParts');
  const catalog = {...read('shapes'), ...sullyHair};
  for (const [id,entry] of Object.entries<{shapes:unknown[]}>(read('wardrobeHair'))) catalog[id]=entry.shapes;
  const items=Object.keys(catalog).map(id=>({id,categoryKey:id.split('_')[0],name:id}));
  library.appendCrownParts(catalog);
  const {loadHair1216}=await load('studioHair1216');
  await loadHair1216(catalog,items);
  const styles = (section:string) => library.hairShelfStyles(section,items,catalog);
  const choose = (state:any,section:string,id?:string) => {
    const card=id?styles(section).find((s:{id:string})=>s.id===id):null;
    if(id)expect(card).toBeDefined();
    return library.wearSection(state,catalog,section,card);
  };
  return {library,catalog,styles,choose};
}

describe('造型室 · 后发分区',()=>{
  it('v13 小弯钩和短翘的根部接入圆弧，不移动呆毛锚点或修改旧款',async()=>{
    const {catalog}=await catalogFixture();
    const {applyHair1216}=await load('studioHair1216');
    const {hairShape,hairGroup}=await load('geometry');
    const {sampleRings}=await load('curves');
    const old={...catalog},next={...catalog};
    applyHair1216(old,12);
    applyHair1216(next,13);
    // Test the overlap against the actual crown curve, not its enclosing box.
    const crown=sampleRings(next.back1_01[0].path)[0] as number[][];
    for(const id of ['back1_02','back1_03']){
      const tuft=(source:typeof catalog)=>source[id].find((s:{key:string})=>s.key==='tuft');
      const before=tuft(old),after=tuft(next);
      expect(before).toEqual(tuft(catalog));
      expect(after.path.startsWith(before.path.slice(0,before.path.lastIndexOf('Q')))).toBe(true);
      expect(after.bounds).toEqual(before.bounds);
      expect(hairShape(next,id,{},hairGroup)).toEqual(hairShape(old,id,{},hairGroup));
      expect(next[id].filter((s:{key:string})=>s.key!=='tuft')).toEqual(old[id].filter((s:{key:string})=>s.key!=='tuft'));
      const [x,y]=sampleRings(after.path).flat().reduce((low:number[],p:number[])=>p[1]>low[1]?p:low);
      const crossings=crown.slice(1).flatMap(([u,v],i)=>{
        const [l,t]=crown[i];
        return (l>x)===(u>x)?[]:[t+(x-l)*(v-t)/(u-l)];
      }).sort((a,b)=>a-b);
      expect(y).toBeGreaterThan(crossings[0]+1);
      expect(y).toBeLessThan(crossings[1]);
      expect(y).toBeLessThanOrEqual(after.visualBounds[3]);
    }
  });

  it('发尾保留高马尾和齐切中发，碎发不再提供两鬓，旧轮廓和组合缩放锚点不变',async()=>{
    const {library,catalog,styles}=await catalogFixture();
    const {sampleRings}=await load('curves');
    const {hairShape,hairGroup}=await load('geometry');
    const base=read('shapes');
    const cards=Object.keys(library.rearSections).flatMap(styles);
    expect(new Set(cards.map(c=>c.id))).toEqual(new Set(Object.keys(catalog).filter(id=>/^back[12]_/.test(id))));
    const all=new Set<string>();
    for(const card of cards){
      for(const shape of card.shapes){
        const tag=card.id+':'+shape.key;
        expect(all.has(tag),tag).toBe(false);
        all.add(tag);
        if(shape.sectionOnly){
          const points=sampleRings(shape.path).flat();
          expect(points.length).toBeGreaterThan(10);
          expect(points.flat().every(Number.isFinite)).toBe(true);
        }
      }
    }
    library.appendCrownParts(catalog);
    expect(all.has('back2_retouch2:right')).toBe(false);
    expect(all.has('back2_retouch2:whole')).toBe(true);
    expect(all.has('back2_07:whole')).toBe(true);
    for(const id of ['back1_02','back1_03','back1_04']){
      expect(catalog[id]).toHaveLength(3);
      expect(catalog[id][0]).toEqual(base[id][0]);
      expect(hairShape(catalog,id,{},hairGroup)).toEqual(hairShape(base,id,{},hairGroup));
      for(const key of ['crown','tuft'])expect(all.has(id+':'+key)).toBe(true);
    }
  });

  it('任意搭配与换款后能从桌宠按需读取的部件还原，不串色，不重复添加',async()=>{
    const {library,catalog,choose}=await catalogFixture();
    const {newProject,readProject}=await load('geometry');
    const {loadPetAssets}=await load('vectorAssets');
    const state=newProject();
    const crown=choose(state,'crown','back1_03');
    state.edits[state.selected.back1][crown].color='#efe1db';
    const tuft=choose(state,'tuft','back1_04');
    state.edits[state.selected.back1][tuft].x=12;
    choose(state,'tails','back2_retouch6');
    // Simulate an old project with the retired side lock borrowed into a tail.
    state.edits.back2_retouch6['extra-1']={source:'back2_retouch2',shapeKey:'right',visible:true,x:3};
    for(let i=0;i<4;i++){
      choose(state,'crown','back1_01');
      choose(state,'crown','back1_03');
    }
    expect(Object.keys(state.edits[state.selected.back1])).toHaveLength(3);
    vi.stubGlobal('fetch',async (url:URL)=>new Response(readFileSync(resolve(dir,'pieces',url.pathname.split('/').pop()!),'utf8')));
    try{
      const lazy=(await loadPetAssets(state)).catalog;
      const restored=readProject(JSON.parse(JSON.stringify(state)),lazy);
      expect(restored.edits).toEqual(state.edits);
      for(const section of Object.keys(library.rearSections)){
        expect(library.wornInSection(restored,lazy,section)).toEqual(library.wornInSection(state,catalog,section));
      }
      choose(state,'wisps');
      expect(library.wornInSection(state,catalog,'tails')).toHaveLength(2);
      choose(state,'tuft');
      expect(library.wornInSection(state,catalog,'crown')).toHaveLength(1);
      expect(state.edits[state.selected.back1][crown].color).toBe('#efe1db');
      choose(state,'tuft','back1_04');
      expect(state.edits[state.selected.back1][tuft].x).toBe(12);
    }finally{vi.unstubAllGlobals()}
  });

  it('七款后发只在发尾选款，旧稿里同时戴着的发尾不因切换碎发而消失',async()=>{
    const {library,catalog,styles,choose}=await catalogFixture();
    const {newProject,readProject}=await load('geometry');
    const names=['双丸子','侧丸子','双侧翘','侧翘','短发束','小发髻','三角耳'];
    const labels=(section:string)=>styles(section).map((c:{name:string})=>c.name);
    expect(labels('tails')).toEqual(expect.arrayContaining(names));
    expect(labels('wisps')).toHaveLength(6);
    expect(labels('wisps')).not.toContain('两鬓');
    const old=newProject();
    old.selected.back2='back2_01';
    old.edits.back2_01={whole:{x:9},'extra-1':{source:'back2_011',shapeKey:'left',color:'#794235',visible:true},
      'extra-2':{source:'back2_011',shapeKey:'right',x:-4,visible:true}};
    const state=readProject(JSON.parse(JSON.stringify(old)),catalog);
    const worn=(tab:string)=>library.wornInSection(state,catalog,tab).map((r:{source:string})=>r.source);
    expect(worn('tails')).toEqual(['back2_01','back2_011','back2_011']);
    expect(worn('wisps')).toEqual([]);
    expect(state).toEqual(old);
    choose(state,'wisps','back2_wisp29');
    expect(state.edits.back2_01).toMatchObject(old.edits.back2_01);
    choose(state,'tails','back2_05');
    expect(worn('tails')).toEqual(['back2_05','back2_05']);
    expect(worn('wisps')).toEqual(['back2_wisp29']);
    choose(state,'tails');
    expect(worn('tails')).toEqual([]);
    expect(worn('wisps')).toEqual(['back2_wisp29']);
  });

  it('旧款只在主动换装时拆分，保留另一半和用户图、跨层片',async()=>{
    const {library,catalog,choose}=await catalogFixture();
    const {newProject}=await load('geometry');
    const state=newProject();
    delete state.artVersion;
    state.selected.back1='back1_02';
    state.edits.back1_02={whole:{x:8},'extra-1':{source:'back2_03',shapeKey:'whole',texture:'user-owned',visible:true}};
    state.artwork={back2:{selected:0,items:[{name:'自制',png:'user-art'}]}};
    const before=structuredClone(state);
    expect(library.wornInSection(state,catalog,'tuft')[0].joined).toBe(true);
    expect(state).toEqual(before);
    choose(state,'tuft','back1_04');
    expect(state.edits.back1_02.whole).toMatchObject({shapeKey:'crown',x:8});
    expect(state.edits.back1_02['extra-1']).toEqual(before.edits.back1_02['extra-1']);
    expect(state.artwork).toEqual(before.artwork);
    expect(library.wornInSection(state,catalog,'tuft')).toHaveLength(1);
    choose(before,'crown','back1_03');
    const curl=library.wornInSection(before,catalog,'tuft');
    expect(curl).toHaveLength(1);
    expect(curl[0].source).toBe('back1_02');
    expect(before.edits.back1_02[curl[0].key].x).toBe(8);
  });
});
