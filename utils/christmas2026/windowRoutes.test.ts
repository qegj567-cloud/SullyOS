import { describe, expect, it, vi } from 'vitest';
import { WindowQueue } from './windowWriter';
import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import {
    available, backToWindow, brief, canLeave, chime, choose, clock, closeNight, destinations, effective, finalize,
    initial, laneOf, propOf, readBook, receive, revoke, saveBook, sceneText, souvenirs,
    type Book, type Ending, type Trip,
} from '../../components/events/christmas/window/trip';
import {
    finish, places, prediction, rewrite, scene,
    type Choice, type Place, type Rewrite, type ShopContext,
} from '../../components/events/christmas/window/stalls';
import { appendReplay, blank, inspect, joinStamp, partnerLead, renderKey } from '../../components/events/christmas/window/ink';
import { readDateBook, newDraft, saveDateBook, type DateBook } from './dateBook';
import { DB, openSpaceDB } from '../db';
import { saveUserSpaces } from '../userSpaces';
import { commitSpaceRows } from '../userSpaceData';
import { exportUserSpaces, importUserSpaces } from '../userSpaceBackup';
import { openBackupZip } from '../backupZipReader';

const endings:Ending[]=['again','minute','tomorrow','exchange'];
const changes:Rewrite[]=['same','early','swap'];
const shopTypes:Place[]=['shop','portrait','cinema','awards','theatre'];
const role:CharacterProfile={id:'test-role',name:'三号店员',memories:[],avatar:'',description:'',systemPrompt:''};
const player:UserProfile={name:'虚构访客',avatar:'',bio:''};
const owner=laneOf(role,player);
const begin=():Trip=>({...initial(owner),opening:'miss',stage:'street'});
const context=(t:Trip,p:Place):ShopContext=>({
    place:p,user:player.name,name:role.name,voice:t.voice,humor:t.humor,
    first:t.visits[0],previous:t.round===2?t.visits.find(v=>v.place===p):undefined,script:sceneText(t,p),
});

// 只用直接赋值跨过由界面控制的拆页、揭晓与读完按钮。实际可选地点、收下物件、重演、回拨和结算都走正式实现。
function enter(t:Trip,p:Place):Trip {
    const selected=choose({...t,stage:'street'},p);
    if(selected.stage!=='door' || selected.place!==p)throw Error('本轮无法进入 '+p);
    return {...selected,stage:'shop'};
}
function firstVisit(t:Trip,p:Place,choice:Choice='play',text=''){
    const inside=enter(t,p);
    const ctx=context(inside,p);
    const s=scene(ctx);
    if([s.lead,s.result,s.scene,s.part1,s.part2,s.part3].some(x=>!x?.trim()))throw Error('现场缺页 '+p);
    const completed=finish(ctx,{text,keep:1,mine:[0,1,0,1]},choice).finished!;
    if(!completed?.visit || !completed.reply || (choice!=='drop' && !completed.interlude))throw Error('初访没有可收下的结果 '+p);
    const out=receive(inside,completed.visit);
    if(out.stage!=='loot' || !canLeave(out))throw Error('无法离店 '+p);
    return out;
}
function revisit(t:Trip,p:Place,how:Rewrite) {
    const inside=enter(t,p);
    const ctx=context(inside,p);
    if(!prediction(ctx))throw Error('没有同伴的反猜');
    const response=rewrite(ctx,{guess:0},how).finished!;
    const out=receive(inside,response.visit);
    if(!response.reply || !out.revisit || out.stage!=='loot')throw Error('重访缺反应 '+p+how);
    return out;
}
function ring(t:Trip):Trip {
    const cafe=backToWindow(t);
    if(cafe.stage!==(t.round===1?'tree':'draw'))throw Error('回店失败');
    const next=chime({...cafe,stage:'turn',offered:true,unwrapped:true});
    if(next.stage!=='return'||clock(next)!=='23:55'||next.round!==t.round+1)throw Error('时间没有回到开窗时刻');
    return next;
}

describe('第六分钟 · 层层展开全部合法路线',()=>{
    it('5 条单站、20 条有序双站，逐家重访及其三种结果，加逛或早回咖啡馆，四种片尾均能收好',()=>{
        expect(places.slice().sort()).toEqual(shopTypes.slice().sort());
        expect(Object.keys(destinations).sort()).toEqual([...endings].sort());
        const singles:Place[][]=shopTypes.map(p=>[p]);
        const doubles:Place[][]=shopTypes.flatMap(a=>shopTypes.filter(b=>b!==a).map(b=>[a,b]));
        const revisitCases=new Set<string>(),routes=new Set<string>(),finishes=new Set<string>();
        const byEnding={again:0,minute:0,tomorrow:0,exchange:0};
        let earlyReturn=0,extraStop=0;
        for(const stops of [...singles,...doubles]){
            const receipts=stops.reduce((t,p)=>firstVisit(t,p),begin());
            expect(receipts.visits.map(v=>v.place)).toEqual(stops);
            const again=ring(receipts);
            expect(available(again)).toEqual(stops);
            expect(canLeave(again)).toBe(false);
            for(const p of stops)for(const how of changes){
                const code=stops.join('/')+'→'+p+'/'+how;
                const changed=revisit(again,p,how);
                const original=receipts.visits.find(v=>v.place===p)!;
                const chosen=changed.revisit!;
                expect(chosen.lead).toBe(original.lead);
                expect(chosen.rewrite).toBe(how);
                if(how==='same'){
                    expect(chosen.result).toBe(original.result);
                    expect(chosen.prop).toBe(original.prop);
                }else{
                    expect(chosen.event).not.toBe(original.event);
                    expect(chosen.result).not.toBe(original.result);
                    expect(chosen.prop).not.toBe(original.prop);
                }
                expect(effective(changed).find(v=>v.place===p)).toEqual(chosen);
                expect(brief(changed,owner).visited.find(v=>v.place===p)?.event).toBe(chosen.event);
                expect(changed.visits).toEqual(receipts.visits);
                const extra=shopTypes.filter(store=>!stops.includes(store));
                expect(available(changed).slice().sort()).toEqual([...extra].sort());
                revisitCases.add(code);
                for(const store of [undefined,...extra]){
                    const last=store?firstVisit(changed,store):changed;
                    const path=code+'+'+(store??'cafe');
                    if(store){
                        if(available(last).length || last.extra?.place!==store)throw Error(path);
                        extraStop++;
                    }else earlyReturn++;
                    const third=ring(last);
                    if(available(third).length || chime({...third,stage:'turn'}).round!==3)throw Error(path);
                    const kept=brief(third,owner).visited.map(v=>v.place);
                    if(kept.join('/')!==[...stops,...(store?[store]:[])].join('/'))throw Error('未到访的地点进入剧情 '+path);
                    routes.add(path);
                    const zero:Trip={...third,stage:'zero',windowState:'empty',together:'pass'};
                    for(const end of endings){
                        const picked=closeNight(zero,end);
                        if(picked.stage!==(end==='exchange'?'exchange':'call') || picked.ending!==end)throw Error(path+end);
                        if(closeNight(picked,'again')!==picked)throw Error('尾声被重复提交 '+path);
                        const done=finalize({...picked,stage:'album'},'none');
                        if(done.stage!=='done'||done.line!=='' || done.attempted.length || done.online
                            || clock(done)!==(end==='minute'?'00:01':'00:00'))throw Error('离线尾声未成立 '+path+end);
                        byEnding[end]++;
                        finishes.add(path+':'+end);
                    }
                }
            }
        }
        const actual={singles:singles.length,doubles:doubles.length,revisits:revisitCases.size,earlyReturn,extraStop,
            routes:routes.size,byEnding,finishes:finishes.size};
        console.info('[第六分钟] 地点、重访、加站和结尾覆盖',JSON.stringify(actual));
        expect(actual).toEqual({singles:5,doubles:20,revisits:135,earlyReturn:135,extraStop:420,routes:555,
            byEnding:{again:555,minute:555,tomorrow:555,exchange:555},finishes:2220});
    });
    it('重复领物、同站再进、提前回店、跳轮及非法尾声都不推进',()=>{
        const origin=begin();
        expect(backToWindow(origin)).toBe(origin);
        expect(chime(origin)).toBe(origin);
        expect(closeNight(origin,'minute')).toBe(origin);
        const one=firstVisit(origin,'shop');
        const street:Trip={...one,stage:'street'};
        expect(choose(street,'shop')).toBe(street);
        expect(receive(one,one.visits[0])).toBe(one);
        const other=enter(one,'awards');
        expect(receive(other,one.visits[0])).toBe(other);
        const waiting:Trip={...ring(one),stage:'street'};
        expect(backToWindow(waiting)).toBe(waiting);
        expect(choose(waiting,'theatre')).toBe(waiting);
        const zero:Trip={...waiting,round:3,stage:'zero'};
        expect(closeNight(zero,'toString' as Ending)).toBe(zero);
    });
});

describe('第六分钟 · 当前有效版本与撤回',()=>{
    it('店铺实际写入的称呼仅供回看，发包替换双方名字，不改作用域、原物件或原台词',async()=>{
        const t=firstVisit(begin(),'theatre');
        const data=brief({...t,stage:'tree',place:undefined},owner);
        data.facts.push(player.name+'暂时收好了纸偶');
        expect(data.visited[0].event).toContain(role.name);
        const backup=JSON.stringify(data);
        const intercept=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({
            choices:[{message:{content:'{"tree":"树梢亮了一下。"}'}}],
        })));
        let resolve!:(state:string)=>void;
        const done=new Promise<string>(r=>{resolve=r;});
        const q=new WindowQueue({char:role,user:player,globalApi:{model:'demo',apiKey:'fake',baseUrl:'https://window.invalid'} as APIConfig,
            attempted:[],reserve:async()=>true,isCurrent:x=>x.scope===owner&&x.runId===t.id,
            onStatus:(_,s)=>{if(!['queued','running'].includes(s))resolve(s);},onResult:()=>{}});
        try{
            q.enqueue(3,data);
            expect(await done).toBe('done');
            const body=String(intercept.mock.calls[0][1]?.body);
            expect(body).toContain('你扮作同伴');
            expect(body).toContain('你暂时收好了纸偶');
            expect(body).not.toContain(role.name);
            expect(body).not.toContain(player.name);
            expect(body).not.toContain(owner);
            expect(JSON.stringify(data)).toBe(backup);
        }finally{q.dispose();intercept.mockRestore();}
    });
    it.each(shopTypes)('%s 接受更正，收起时连未展示的入口和重访台词一起弃用',p=>{
        const forbidden='未获许可的旧称呼';
        const t:Trip={...begin(),memory:true,plan:{wish:forbidden},slip:forbidden,
            scripts:{2:{[p+'.title']:forbidden,[p+'.drop']:forbidden},4:{guess:forbidden,[p+'.early']:forbidden}},
            shopScript:{title:forbidden},response:forbidden};
        const corrected=revoke(firstVisit(t,p,'correct','刚出炉的小饼干'));
        expect(corrected.revision).toBe(t.revision+1);
        expect(brief(corrected,owner)).toMatchObject({memory:false,visited:[{place:p,correction:'刚出炉的小饼干'}]});
        expect(JSON.stringify(brief(corrected,owner))).not.toContain(forbidden);
        expect(propOf(corrected)).toContain('刚出炉的小饼干');
        const dropped=revoke(firstVisit(t,p,'drop',forbidden),p);
        expect(dropped.blocked).toContain(p);
        expect(dropped.scripts).toEqual({});
        expect(sceneText(dropped,p)).toEqual({});
        expect(souvenirs(dropped)).toEqual([]);
        expect(JSON.stringify(dropped)).not.toContain(forbidden);
        for(const mode of changes) {
            const later=revisit(ring(dropped),p,mode);
            expect(souvenirs(later)).toEqual([]);
            expect(brief(later,owner).visited).toEqual([]);
            expect(JSON.stringify(later.revisit)).not.toContain(forbidden);
            expect(propOf(later)).toBe('咖啡馆的纸杯垫');
        }
    });
    it('选中第二站沿用简版物件，只有本次完整场景字段覆盖短场景，未读分支不进入已发生事件',()=>{
        const active:Trip={...firstVisit(begin(),'shop'),scripts:{2:{'cinema.title':'纸做的火车','cinema.scene':'预告','theatre.title':'候选不可见'},
            3:{'cinema.scene':'电影正式开场'}}};
        expect(sceneText(active,'cinema')).toEqual({title:'纸做的火车',scene:'电影正式开场'});
        expect(JSON.stringify(brief(active,owner))).not.toContain('候选不可见');
        const second=firstVisit(active,'cinema');
        expect(second.visits[1].prop).toContain('纸做的火车');
        expect(second.visits[1].frame).toBe(1);
    });
});

function archiveFixture(){
    const lane=laneOf(role,player);
    const otherLane=laneOf(role,{...player,name:'另一位访客'});
    const peer=initial(otherLane,'quiet');
    const first=joinStamp(partnerLead(blank()));
    const last=appendReplay([],first,'all',0);
    const previous=firstVisit(begin(),'shop');
    const altered=revisit(ring(previous),'shop','swap');
    const current:Trip={...firstVisit(altered,'portrait'),first,second:appendReplay([],first,'partner',0),
        gift:'一截彩带',decor:[0,3],offered:true,unwrapped:true,returnGift:'一枚指环糖',
        attempted:[1,2,3,4],failed:[2],online:true,stopped:true,scripts:{1:{sample:'试营业'}}};
    const final:Trip={...ring(current),last,windowState:inspect(last,first),stage:'zero',together:'keep'};
    const past=endings.map(ending=>finalize({...closeNight(final,ending),id:'fixture-'+ending,
        stage:'album',final:'雪还在下。',note:'多收好一枚扣子。',line:'一行自填的测试文字'},'both'));
    const book:Book={version:1,past,active:current,humor:'gentle'};
    const previousBook:DateBook={routes:{},draft:newDraft(false,'previous-draft')};
    const old=saveDateBook({timestamp:1,content:'旧守夜留念',customData:{
        completed:true,replaySnapshot:{version:1,runId:'vigil-original'},journey:{found:['lights']},
        dateBook:{routes:{},glass:{userPrayerText:'旧窗画',userStrokes:[[{x:.1,y:.3}]]}},
    }},previousBook);
    const withPeer=saveBook(old,otherLane,{version:1,past:[],active:peer});
    const record=saveBook(withPeer,lane,book);
    return {lane,otherLane,peer,record,old,book,previousBook,first};
}

describe('第六分钟 · 分区、文本备份和异常存档',()=>{
    it('身份切换、回看和单独清空不影响另一身份或前三版存档',()=>{
        const {lane,otherLane,record,old,peer,book,previousBook}=archiveFixture();
        const third=laneOf({...role,id:'a-different-character'},player);
        expect(new Set([lane,otherLane,third]).size).toBe(3);
        expect(readBook(record,lane)).toEqual(book);
        expect(readBook(record,otherLane).active).toEqual(peer);
        expect(readBook(record,third)).toEqual({version:1,past:[]});
        expect(readDateBook(record)).toMatchObject(previousBook);
        expect(readDateBook(record,true).glass?.userPrayerText).toBe('旧窗画');
        const cleared=saveBook(record,lane,{version:1,past:[]});
        expect(readBook(cleared,lane)).toEqual({version:1,past:[]});
        expect(readBook(cleared,otherLane).active).toEqual(peer);
        expect(cleared).toMatchObject(old);
        expect(readBook(record,lane)).toEqual(book);
    });
    it('损坏分区、越界费用、身份错配、异常笔迹和冒充回放的半局不污染正常档案',()=>{
        const {lane,otherLane,old,book}=archiveFixture();
        const malformed=(active:unknown,past:unknown=book.past,version=1)=>readBook({
            ...old,customData:{windowV1:{[lane]:{version,active,past}}},
        },lane);
        for(const broken of [null,{lane:otherLane},{stage:'unknown'},{round:4},{attempted:[0,8]},
            {attempted:[1,2,3,4,5,6,1]},{first:[{id:'bad'}]},{visits:[{place:'fake'}]},{ending:'toString'}]){
            const result=malformed(broken && {...book.active,...broken});
            expect(result.active).toBeUndefined();
            expect(result.past).toEqual(book.past);
        }
        expect(malformed(book.active,book.past,999)).toEqual({version:1,past:[]});
        expect(malformed(book.active,[book.active,...book.past]).past).toEqual(book.past);
    });
    it('走真实文字备份 ZIP 导入导出，恢复两位虚构访客、前代活动、计费进度、双方矢量笔迹与四种片尾',async()=>{
        saveUserSpaces([{id:'default',name:'虚构测试空间'}]);
        const db=await openSpaceDB('default');
        const {lane,otherLane,peer,record,book,first,old,previousBook}=archiveFixture();
        const c={...role,specialMomentRecords:{christmas_2026:record,valentine_2026:{content:'二月原档',timestamp:56}}};
        await commitSpaceRows(db,{characters:[c]},true);
        const archive=await openBackupZip(await exportUserSpaces('text_only','current'));
        try{
            await commitSpaceRows(db,{characters:[]},true);
            expect(await DB.getCharacter(c.id)).toBeUndefined();
            await importUserSpaces(archive);
        }finally{await archive.close();}
        const restored=(await DB.getCharacter(c.id))?.specialMomentRecords;
        expect(restored?.valentine_2026.content).toBe('二月原档');
        const saved=restored?.christmas_2026;
        expect(saved).toMatchObject(old);
        expect(readDateBook(saved)).toMatchObject(previousBook);
        expect(readBook(saved,otherLane).active).toEqual(peer);
        const read=readBook(saved,lane);
        expect(read).toEqual(book);
        expect(read.active).toMatchObject({stopped:true,attempted:[1,2,3,4],failed:[2]});
        expect(read.past.map(m=>m.ending)).toEqual(endings);
        for(const m of read.past){
            expect(m.windowState).toBe('exact');
            expect(renderKey(m.first)).toBe(renderKey(first));
            expect(renderKey(m.last)).toBe(renderKey(first));
        }
    },20000);
});
