// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {DB} from '../db';
import {petEvent} from './actions';
import {androidCare,applyCare,runAndroidCare} from './androidCare';
import {courses,halfway,jobs,pack} from './raising';
import {emptyPets,PET_STATE_KEY,parsePets,setPetReleased,settle,snacks,togglePet} from './state';

vi.mock('./actions',()=>({petEvent:vi.fn()}));

const char={id:'private-id',name:'私人伙伴'};
const command=(kind:string,index=0,price=0)=>({kind,index,price,expiresAt:Number.MAX_SAFE_INTEGER});
const initial=()=>{
    const s=emptyPets();
    togglePet(s,char.id);
    togglePet(s,'private-mate');
    s.enabled=true;
    return s;
};
const stored=async()=>parsePets(await DB.getAsset(PET_STATE_KEY));

beforeEach(()=>{vi.mocked(petEvent).mockClear();});
afterEach(()=>{vi.restoreAllMocks();});

it('原生菜单与存档共用恢复时刻，外出暂停，满值或收回不再投影',()=>{
    const s=initial(),p=s.pets[char.id],step=600_000;
    const now=vi.spyOn(Date,'now').mockReturnValue(p.tick+step/2);
    expect(androidCare(s,char.id)).toMatchObject({energy:90,energyNextAt:p.tick+step,energyIntervalMs:step});
    applyCare(s,char,command('work'));
    const due=p.outing!.ends+step/2;
    expect(androidCare(s,char.id)).toMatchObject({energy:85,energyNextAt:due});
    now.mockReturnValue(due);
    settle(s);
    expect(androidCare(s,char.id)).toMatchObject({energy:86,energyNextAt:due+step});
    setPetReleased(s,char.id,false);
    expect(androidCare(s,char.id)).not.toHaveProperty('energyNextAt');
    setPetReleased(s,char.id,true);
    p.energy=99;
    applyCare(s,char,command('feed',7));
    expect(androidCare(s,char.id)?.energy).toBe(100);
    expect(androidCare(s,char.id)).not.toHaveProperty('energyNextAt');
});

it('桌面菜单只取三条状态数值、内置称号和新卡标志，不带卡片正文或自定义名称',()=>{
    const s=initial(),p=s.pets[char.id];
    p.title='私人称号';
    s.cards=[{c:[char.id],read:false,note:'手记原文'}] as unknown as typeof s.cards;
    const menu=androidCare(s,char.id);
    expect(menu).toMatchObject({mood:p.mood,satiety:p.satiety,energy:p.energy,title:'初来乍到',fresh:true});
    expect(JSON.stringify(menu)).not.toMatch(/private-id|私人称号|手记原文/);
    p.xp=[3,0,0];
    p.title='点心学徒';
    s.cards![0].read=true;
    expect(androidCare(s,char.id)).toMatchObject({title:p.title,fresh:false});
});

it('从桌面沿用当前行囊独自旅行，回程写一张卡，重复结算不再次收费或发起写信',async()=>{
    const s=initial();
    s.gear=[5];
    pack(s,char.id,{food:1,gear:5,charm:'east'});
    const price=snacks[1].cost+2;
    expect(androidCare(s,char.id)).toMatchObject({price,voyage:false});
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify(s));
    const away=await runAndroidCare(char,command('travel',0,price),()=>true);
    expect(away).toMatchObject({voyage:true,studying:false,coins:s.coins-price,energy:85});
    const departing=await stored();
    const out=departing.pets[char.id].outing!;
    expect(out).toMatchObject({kind:'travel',ends:away?.ends});
    expect(out.mate).toBeUndefined();
    expect(out.writeNote).toBeUndefined();
    expect(departing.pets['private-mate'].outing).toBeUndefined();
    vi.spyOn(Date,'now').mockReturnValue(out.ends);
    for(let i=0;i<2;i++){
        const back=await runAndroidCare(char,command('settle'),()=>true);
        expect(back).toMatchObject({voyage:false,ends:0,task:'',coins:s.coins-price,energy:85});
    }
    const returned=await stored();
    expect(returned.cards).toHaveLength(1);
    expect(returned.cards![0]).toMatchObject({c:[char.id],arrival:true});
    expect(returned.cards![0].pendingNote).toBeUndefined();
    expect(vi.mocked(petEvent).mock.calls).toEqual([['旅行']]);
});

it('桌面投喂写入本机手记，菜单只投影数值、时间和内置标签',async()=>{
    const s=initial(),snack=snacks[0];
    s.corpora={[char.id]:{hello:['私人语料']}};
    s.pets[char.id].title='私人头衔';
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify(s));
    const view=await runAndroidCare(char,command('feed',0,snack.cost),()=>true);
    const saved=await stored();
    expect(saved.coins).toBe(s.coins-snack.cost);
    expect(saved.pets[char.id].satiety).toBe(s.pets[char.id].satiety+snack.food);
    expect(saved.journal[0]).toMatchObject({trigger:'snack',lines:[{charId:char.id,charName:char.name}]});
    expect(view).toMatchObject({coins:saved.coins,health:expect.stringContaining('饱腹 '+saved.pets[char.id].satiety)});
    expect(view?.food).toHaveLength(snacks.length);
    expect(JSON.stringify(view)).not.toMatch(/private|私人|journal|corpora|charId|charName/);
    expect(vi.mocked(petEvent).mock.calls).toEqual([['投喂']]);
});

it('损坏旧档中的私人文字和不存在的行囊、岗位不会传给悬浮窗',()=>{
    const s=initial(),pet=s.pets[char.id];
    const mood=pet.mood;
    pet.mood='私人内容' as unknown as number;
    expect(androidCare(s,char.id)).toBeUndefined();
    pet.mood=mood;
    pet.energyClock={nextAt:'私人内容' as unknown as number};
    expect(androidCare(s,char.id)?.energyNextAt).toBe(pet.tick+600_000);
    pet.bag={food:99};
    expect(androidCare(s,char.id)).toBeUndefined();
    delete pet.bag;
    applyCare(s,char,command('work'));
    pet.outing!.index=jobs.length;
    expect(androidCare(s,char.id)).toBeUndefined();
});

it('完成课程后解锁工作，插曲只在半程可选一次，工资只结算一次',()=>{
    const s=initial(),p=s.pets[char.id],job=jobs[3];
    const now=vi.spyOn(Date,'now').mockReturnValue(p.tick);
    expect(()=>applyCare(s,char,command('work',3))).toThrow('课程');
    expect(applyCare(s,char,command('study',job.skill))).toBe('进修');
    expect(androidCare(s,char.id)?.studying).toBe(true);
    expect(androidCare(s,char.id)?.task).toBe(courses[job.skill]);
    now.mockReturnValue(p.outing!.ends);
    settle(s);
    expect(p.xp?.[job.skill]).toBe(3);
    expect(applyCare(s,char,command('work',3))).toBe('出发');
    const out=p.outing!;
    out.event=true;
    const view=androidCare(s,char.id);
    expect(view).toMatchObject({task:job.name,choiceAt:halfway(out),choices:job.options,voyage:false,studying:true});
    expect(JSON.stringify(view)).not.toMatch(/private|私人/);
    expect(()=>applyCare(s,char,command('choice',1))).toThrow('插曲');
    now.mockReturnValue(halfway(out));
    expect(applyCare(s,char,command('choice',1))).toBe('抉择');
    expect(androidCare(s,char.id)).toMatchObject({choices:[],choiceAt:0});
    expect(()=>applyCare(s,char,command('choice',0))).toThrow('插曲');
    const before=s.coins;
    settle(s,out.ends);
    const paid=s.coins;
    expect(paid).toBeGreaterThan(before);
    settle(s,out.ends);
    expect(s.coins).toBe(paid);
    expect(s.journal.at(-1)?.lines[0].text).toContain(job.options[1]);
});

it.each(['work','study','stroll'] as const)('旧任务 %s 只在打工、学习期间播放敲电脑',kind=>{
    const s=initial();
    s.pets[char.id].task={kind,name:char.name,ends:Date.now()+300_000};
    expect(androidCare(s,char.id)?.studying).toBe(kind!=='stroll');
    settle(s,s.pets[char.id].task!.ends);
    expect(androidCare(s,char.id)?.studying).toBe(false);
});

it.each(['旧任务','学习','旅行'])('%s期间不重复出门或扣费',kind=>{
    const s=initial();
    if(kind==='旧任务')s.pets[char.id].task={kind:'stroll',name:char.name,ends:Date.now()+300_000};
    else applyCare(s,char,command(kind==='学习'?'study':'travel'));
    const before=JSON.stringify(s);
    for(const next of ['travel','study','work'])expect(()=>applyCare(s,char,command(next))).toThrow('正在忙');
    expect(JSON.stringify(s)).toBe(before);
});

it('菜单打开后行囊价格或余额改变时，重新读档并拒绝过期扣款',async()=>{
    const s=initial();
    const quote=androidCare(s,char.id)!;
    pack(s,char.id,{food:1});
    s.coins=0;
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify(s));
    const submit=(kind:string,price:number)=>runAndroidCare(char,command(kind,1,price),()=>true);
    await expect(submit('travel',quote.price)).rejects.toThrow('行囊已变');
    await expect(submit('feed',0)).rejects.toThrow('点心已变');
    await expect(submit('travel',snacks[1].cost)).rejects.toThrow('团子币');
    await expect(submit('feed',snacks[1].cost)).rejects.toThrow('团子币');
    expect((await stored()).coins).toBe(0);
    expect((await stored()).journal).toEqual([]);
    expect(petEvent).not.toHaveBeenCalled();
});

it('已收回、换会话或无效命令不写入也不报成功',async()=>{
    const s=initial();
    for(const bad of [command('feed',.5),command('study',-1),command('work',jobs.length),command('other')]){
        expect(()=>applyCare(s,char,bad)).toThrow('失效');
    }
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify(s));
    await expect(runAndroidCare(char,command('feed',7),()=>false)).rejects.toThrow('失效');
    setPetReleased(s,char.id,false);
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify(s));
    await expect(runAndroidCare(char,command('feed',7),()=>true)).rejects.toThrow('休息');
    expect((await stored()).journal).toEqual([]);
    expect(petEvent).not.toHaveBeenCalled();
});
