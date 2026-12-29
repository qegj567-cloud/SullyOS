import {describe,it,expect,vi} from 'vitest';
import {primaryPet,entryFor,personalEntry,replacePetSlot,emptyPets,togglePet,settle,parsePets} from './state';
import {cardKey,dismissArrival,availableRegions,buyGear,pack,chooseIncident,depart,halfway,skills,titles,cardLimit} from './raising';
import {petEvent} from './actions';
import {trackEvent} from '../analytics';
import {LANDMARKS} from './islands';
vi.mock('../analytics',()=>({trackEvent:vi.fn()}));
const a={id:'a',name:'阿梨'},b={id:'b',name:'小和'};
function initial(){const s=emptyPets();togglePet(s,'a',0);togglePet(s,'b',0);return s;}
describe('本地群岛养成',()=>{
 it('首次三人取中位，指定的主宠跟随角色，休息或换位后自动回落',()=>{
    const s=initial();togglePet(s,'c');
    expect(primaryPet(s.active)).toBe('b');
    s.primaryId='c';
    const copy=parsePets(JSON.stringify(s));
    expect(primaryPet(copy.active,copy.primaryId)).toBe('c');
    replacePetSlot(copy,2,'d');
    expect(primaryPet(copy.active,copy.primaryId)).toBe('b');
    copy.primaryId='b';togglePet(copy,'b');
    expect(primaryPet(copy.active,copy.primaryId)).toBe('a');
    expect(primaryPet([],copy.primaryId)).toBeUndefined();
 });
 it('同游归来两人都能看见，单人不能删除共同记录',()=>{
    const s=initial();
    depart(s,a,'travel',0,b,10);
    settle(s,2000000);
    const [receipt]=s.journal;
    expect(['a','b','c'].map(id=>entryFor(receipt,id))).toEqual([true,true,false]);
    expect(personalEntry(receipt,'a')).toBe(false);
    expect(personalEntry(receipt,'b')).toBe(false);
 });
 it('离线同游仅有一份归来提示，关掉不等于读信，旧信不补弹',()=>{
    const s=initial();
    s.cards=[{s:0,c:['a'],t:5,v:0}];
    depart(s,a,'travel',0,b,10);
    const resumed=parsePets(JSON.stringify(s));
    settle(resumed,2000000);
    settle(resumed,2000001);
    expect(resumed.cards!.map(c=>!!c.arrival)).toEqual([false,true]);
    const letter=resumed.cards![1];
    expect(letter.c).toEqual(['a','b']);
    dismissArrival(resumed,cardKey(letter));
    expect(letter.read).toBeUndefined();
    const again=parsePets(JSON.stringify(resumed));
    settle(again,3000000);
    expect(again.cards).toHaveLength(2);
    expect(again.cards!.some(c=>c.arrival)).toBe(false);
 });
 it('旧明信片的地址不变，新增站点可抽取、结伴寄回和读档',()=>{
    const original=['localhost_onsen','async_station','cliff_404','binary_maple','cache_bookshop','gc_teahouse','cdn_torii','sleep_aurora','git_bridge','utf8_alley','idb_oasis','ping_tower'];
    expect(LANDMARKS.slice(0,12).map(spot=>spot.id)).toEqual(original);
    expect(new Set(LANDMARKS.map(spot=>spot.id)).size).toBe(34);
    const weights=LANDMARKS.map(spot=>spot.region==='east'?2:1);
    const total=weights.reduce((a,b)=>a+b,0);
    let previous=0;
    LANDMARKS.forEach((_,i)=>{
        const s=initial();
        s.pets.a.xp=[3,3,3];
        s.pets.a.visited=original.map((_,j)=>j);
        const roll=(previous+weights[i]/2)/total;
        previous+=weights[i];
        depart(s,a,'travel',0,b,1,()=>roll);
        const loaded=parsePets(JSON.stringify(s));
        expect(loaded.pets.a.outing?.index).toBe(i);
        settle(loaded,loaded.pets.a.outing!.ends);
        const restored=parsePets(JSON.stringify(loaded));
        expect(restored.cards?.[0]).toMatchObject({s:i,c:['a','b']});
        expect(titles(restored.pets.a)).toContain('群岛邮差');
    });
 });
 it('领队的便当和相机决定特印概率，出发后改包或读档不重抽',()=>{
    for(const [food,gear,threshold] of [[7,undefined,.2],[1,undefined,.45],[3,undefined,.45],[5,undefined,.45],[7,1,.8],[3,1,.8]] as const){
      for(const roll of [threshold-.001,threshold]){
        const s=initial();
        s.coins=40;buyGear(s,1);
        pack(s,'b',{food:7,gear:1});
        pack(s,'a',{food,gear});
        depart(s,a,'travel',0,b,1,()=>roll);
        pack(s,'a',{food:7});
        const resumed=parsePets(JSON.stringify(s));
        settle(resumed,resumed.pets.a.outing!.ends);
        expect(resumed.gear).toEqual([1]);
        expect(resumed.cards).toHaveLength(1);
        expect(resumed.cards![0]).toMatchObject({c:['a','b'],v:roll<threshold?1:0});
      }
    }
 });
 it('三位出勤时只派指定的那位，携带野餐布也不会自动结伴，读档后仍独行',()=>{
    const s=initial();togglePet(s,'c',0);buyGear(s,5);pack(s,'c',{food:7,gear:5});
    const rest=JSON.stringify([s.pets.a,s.pets.b]);
    depart(s,{id:'c',name:'小葵'},'travel',0,undefined,1,()=>.1);
    expect(JSON.stringify([s.pets.a,s.pets.b])).toBe(rest);
    const saved=parsePets(JSON.stringify(s));
    expect(saved.active).toEqual(['a','b','c']);
    expect(saved.pets.c.outing?.mate).toBeUndefined();
    settle(saved,saved.pets.c.outing!.ends);
    expect(saved.cards?.[0].c).toEqual(['c']);
 });
 it('同游只带点名的那位，第三人留守，休息和忙碌时不能被代派',()=>{
    const s=initial();togglePet(s,'c',0);const c={id:'c',name:'小葵'};
    depart(s,b,'travel',0,c,1,()=>.1);
    expect(s.pets.a.outing).toBeUndefined();
    expect(s.pets.c.outing?.lead).toBe('b');
    expect(()=>depart(s,a,'travel',0,c)).toThrow('忙');
    settle(s,s.pets.b.outing!.ends);
    expect(s.cards?.[0].c).toEqual(['b','c']);
    togglePet(s,'c',s.cards![0].t);
    expect(()=>depart(s,c,'travel')).toThrow('出勤');
 });
 it('主动选择野餐布邀伴时可邀空闲出勤伙伴，旅伴忙碌时独行',()=>{
    for(const busy of [true,false]){
        const s=initial();
        buyGear(s,5);pack(s,'a',{food:7,gear:5});
        if(busy)depart(s,b,'study',0,undefined,0);
        depart(s,a,'travel',0,'picnic',1,()=>.7);
        settle(s,s.pets.a.outing!.ends);
        expect(s.cards?.[0].c).toEqual(busy?['a']:['a','b']);
    }
 });
 it('旧版差事结算、旧档无新增字段时默认初阶',()=>{const s=initial();s.pets.a.task={kind:'work',name:a.name,ends:900000};const copy=parsePets(JSON.stringify(s));expect(skills(copy.pets.a)).toEqual([1,1,1]);settle(copy,900000);expect(copy.coins).toBe(48);});
 it('进修解锁岗位，超时一次结算，插曲过半才可选',()=>{const s=initial();expect(()=>depart(s,a,'work',3)).toThrow();
    depart(s,a,'study',0,undefined,1);settle(s,600001);expect(titles(s.pets.a)).toContain('点心学徒');
    depart(s,a,'work',3,undefined,700000,()=>.15);const o=s.pets.a.outing!;
    expect(()=>chooseIncident(s.pets.a,0,o.start)).toThrow();chooseIncident(s.pets.a,1,halfway(o));expect(()=>chooseIncident(s.pets.a,0,halfway(o))).toThrow();
    settle(s,o.ends);const saved=JSON.stringify(s);settle(s,o.ends);expect(JSON.stringify(s)).toBe(saved);expect(s.journal.at(-1)?.lines[0].text).toContain('装进纸袋');});
 it('道具只扣一次、远途门槛、双人同程冻结配方和并发收信',()=>{const s=initial();buyGear(s,2);buyGear(s,2);expect(s.coins).toBe(12);pack(s,'a',{food:7,gear:2,charm:'north'});expect(availableRegions(s.pets.a)).toContain('north');
    depart(s,a,'travel',0,b,0,()=>.95);expect(s.coins).toBe(10);expect(()=>depart(s,b,'study')).toThrow();
    const end=s.pets.a.outing!.ends;const copy=parsePets(JSON.stringify(s));settle(copy,end);settle(copy,end);
    expect(copy.cards).toHaveLength(1);expect(copy.cards![0].c).toEqual(['a','b']);expect(copy.pets.b.outing).toBeUndefined();expect(copy.pets.a.visited).toEqual(copy.pets.b.visited);expect(JSON.stringify(copy.cards![0]).length).toBeLessThan(120);});
 it('相册满额和余额不足原子拒绝，已占的最后一格不可再预订',()=>{const s=initial();s.cards=Array.from({length:cardLimit-1},(_,t)=>({s:1,c:['a'],v:0,t}));depart(s,a,'travel');expect(()=>depart(s,b,'travel')).toThrow('相册已满');expect(s.pets.b.outing).toBeUndefined();
    const t=initial();t.coins=0;pack(t,'a',{food:5});expect(()=>depart(t,a,'travel')).toThrow('不够');expect(t.cards).toBeUndefined();});
 it('统计只接受固定活动名称',()=>{vi.mocked(trackEvent).mockClear();for(const act of ['进修','旅行','抉择','收明信片','导出明信片'] as const)petEvent(act);petEvent('某个角色或地标' as never);expect(trackEvent).toHaveBeenCalledTimes(5);});
 it.each([[20,0,13,'摸鱼'],[75,0,18,'顺利'],[95,.95,25,'大成功']] as const)('三围 %i 与抽签 %f 结出对应工钱', (stat,roll,pay,label)=>{
    const s=initial();Object.assign(s.pets.a,{mood:stat,satiety:stat,energy:stat});
    depart(s,a,'work',0,undefined,1,()=>roll);settle(s,s.pets.a.outing!.ends);
    expect(s.coins).toBe(30+pay);expect(s.journal.at(-1)?.lines[0].text).toContain(label);
 });
});
