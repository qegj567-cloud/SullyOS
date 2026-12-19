import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {APIConfig, CharacterProfile, Message, UserProfile} from '../../types';
import {slotFromPreset} from '../apiSlots';
import {DB, openDB} from '../db';
import {lastInnerStateKey} from '../emotionState';
import * as api from '../safeApi';
import {TIME_FRAMING_CONVERSATIONAL} from '../timeFramingNote';
import {comment} from './commentary';

vi.mock('../dailySchedule', () => ({getDailyScheduleForChar: async () => null}));

const user={name:'小夏'} as UserProfile;
const config={model:'dialogue',apiKey:'test',baseUrl:'https://dialogue.invalid/v1'} as APIConfig;
const image='data:image/jpeg;base64,QUJD';
const minute=60_000;
const profile=(id:string)=>({
    id,name:'小桃',systemPrompt:'你是住在旧书店楼上的小桃。',userPersona:{name:'夏夏'},
    scheduleFeatureEnabled:true,emotionConfig:{enabled:true},buffInjection:'还在为纸船的事忐忑',
    refinedMemories:{'2026-01':'一起折过小纸船'},activeMemoryMonths:['2026-01'],
    memories:[{date:'2026-01-02',summary:'那天换了蓝色折纸'},{date:'2026-03-04',summary:'未激活的月份不应出现'}],
    mountedWorldbooks:[
        {id:'all',title:'地点',content:'码头有个风铃',constant:true},
        {id:'pet',title:'相遇',content:'借眼能听到风声',constant:true,scenes:['offline.desktopPet']},
        {id:'private',title:'仅限私聊',content:'只给私聊的秘密',constant:true,scenes:['chat.private']},
    ],
    contextLimit:500,memoryPalaceEnabled:false,memoryPalaceInjection:'失效的旧向量结果',
} as unknown as CharacterProfile);

const endpoint=()=>vi.spyOn(api,'safeFetchJson').mockImplementation(async url=>({
    choices:[{message:{content:String(url).startsWith('https://vision.invalid/')?'纸上有蓝色的船。':'看到那只船了。'}}],
}));
beforeEach(()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('Offline test. No network allowed.');}));
    vi.spyOn(console,'log').mockImplementation(()=>{});
});
afterEach(()=>{
    const fetchCalls=vi.mocked(fetch).mock.calls.length;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    expect(fetchCalls).toBe(0);
});

it('借眼沿用人物、激活记忆、情绪、时区和可见私聊，当前间隔只算到这次观察',async()=>{
    const model=endpoint();
    const char=profile('pet-glance-clock');
    char.customTimezoneEnabled=true;
    char.customTimezone=Intl.DateTimeFormat().resolvedOptions().timeZone==='Asia/Tokyo'?'Pacific/Honolulu':'Asia/Tokyo';
    const now=Date.now();
    const save=(role:Message['role'],content:string,ago:number,metadata?:Message['metadata'])=>
        DB.saveMessage({charId:char.id,role,type:'text',content,timestamp:now-ago*minute,metadata});
    await save('user','断点之前不可读',640);
    char.contextUserStartMessageId=await save('assistant','等风小了再出发。',240);
    await save('user','说好了去码头。',43);
    await save('system','一条后来的系统记录',12);
    await save('user','主动触发占位',3,{proactiveHint:true});
    localStorage.setItem(lastInnerStateKey(char.id),'期待重逢又有点紧张');
    const read=async(automatic:boolean)=>{
        await comment(char,user,config,[],{text:'海边的灯塔'},()=>true,new AbortController().signal,undefined,automatic);
        const call=model.mock.calls.at(-1)!;
        const {messages}=JSON.parse(String(call[1]?.body));
        return messages.map((m:{content:string})=>m.content).join('\n');
    };
    try {
        const auto=await read(true);
        for(const expected of ['旧书店楼上','夏夏','一起折过小纸船','那天换了蓝色折纸','码头有个风铃','借眼能听到风声',
            '还在为纸船的事忐忑','期待重逢又有点紧张','等风小了再出发','说好了去码头','### 当前时间','夏夏那边现在是',
            '已经过去 43 分钟','用户没有主动叫你','非用户发言','海边的灯塔'])expect(auto).toContain(expected);
        expect(auto).not.toContain(TIME_FRAMING_CONVERSATIONAL);
        expect(auto).not.toMatch(/断点之前不可读|未激活的月份不应出现|失效的旧向量结果|只给私聊的秘密|距离上一条消息/);
        expect(auto.indexOf('说好了去码头')).toBeLessThan(auto.indexOf('此刻发生的事 · 借桌宠看一眼'));
        expect(auto.match(/说好了去码头/g)).toHaveLength(1);
        char.timeAwarenessEnabled=false;
        char.emotionConfig!.enabled=false;
        char.activeMemoryMonths=[];
        const manual=await read(false);
        expect(manual).toContain('用户请你看一眼当前页');
        expect(manual).toContain('一起折过小纸船');
        expect(manual).not.toMatch(/当前时间 \(Now\)|那边现在是|已经过去|过去了多久|距离上一条消息|还在为纸船的事忐忑|期待重逢又有点紧张|那天换了蓝色折纸/);
        expect(model).toHaveBeenCalledTimes(2);
    } finally {
        localStorage.removeItem(lastInnerStateKey(char.id));
    }
});

it('分享图片接续上次角色回复。未启用独立识图时对话直传，启用时只识别当次图片',async()=>{
    const char=profile('pet-glance-photo');
    const preset={id:'role',name:'私聊',config:{...config,model:'role',baseUrl:'https://role.invalid/v1',apiKey:'role-test'}};
    char.dialogueApi=slotFromPreset({...preset,config:{...config,model:'previous'}});
    const model=endpoint();
    await DB.saveMessage({charId:char.id,role:'user',type:'image',content:'data:image/jpeg;base64,T0xE',timestamp:Date.now()-91*minute,
        metadata:{visionDescription:'旧图曾经识别出的蓝色折纸'}});
    await DB.saveMessage({charId:char.id,role:'assistant',type:'text',content:'明天再折一只吧。',timestamp:Date.now()-32*minute});
    const photo={text:'本次只分享这一张图片。',image,screenshot:true,photo:true};
    const visionApi={...config,model:'vision',enabled:false,baseUrl:'https://vision.invalid/v1'};
    await comment(char,user,{...config,visionApi},[preset],photo,()=>true,new AbortController().signal);
    expect(model).toHaveBeenCalledOnce();
    const direct=String(model.mock.calls[0][1]?.body);
    expect(direct).toContain('已经过去 32 分钟');
    expect(direct).toContain('明天再折一只吧');
    expect(direct).toContain('主动选择了一张图片');
    expect(direct).toContain(image);
    expect(direct).not.toContain('base64,T0xE');
    expect(direct).not.toContain('旧图曾经识别出的蓝色折纸');
    const split={...config,visionApi:{...visionApi,enabled:true}};
    await comment(char,user,split,[preset],{...photo,photo:false},()=>true,new AbortController().signal);
    expect(model).toHaveBeenCalledTimes(3);
    expect(model.mock.calls.map(call=>call[0])).toEqual(['https://role.invalid/v1/chat/completions',
        'https://vision.invalid/v1/chat/completions','https://role.invalid/v1/chat/completions']);
    for(const index of [0,2]){
        const request=model.mock.calls[index][1]!;
        expect(request.headers).toMatchObject({Authorization:'Bearer role-test'});
        expect(JSON.parse(String(request.body)).model).toBe('role');
    }
    for(const call of model.mock.calls)expect(call.slice(2,4)).toEqual([0,60_000]);
    expect(String(model.mock.calls[1][1]?.body)).toContain(image);
    expect(String(model.mock.calls[1][1]?.body)).not.toContain('明天再折一只吧');
    const described=String(model.mock.calls[2][1]?.body);
    expect(described).toContain('主动分享了一张手机截图');
    expect(described).toContain('纸上有蓝色的船');
    expect(described).toContain('旧图曾经识别出的蓝色折纸');
    expect(described).not.toContain('base64,');
    expect(described).toContain('已经过去 32 分钟');
    expect(await DB.getRecentMessagesByCharId(char.id,10,true)).toHaveLength(2);
});

it('开启独立识图后缺少配置或识图失败，绝不把原图改投对话端。纯文字仍能走全局对话',async()=>{
    const char=profile('pet-glance-no-fallback');
    const model=endpoint();
    const signal=new AbortController().signal;
    const photo={text:'本次只分享这一张图片。',image,screenshot:true,photo:true};
    const visionApi={enabled:true,model:'vision',apiKey:'test',baseUrl:'https://vision.invalid/v1'};
    const incomplete={...config,visionApi:{...visionApi,model:''}};
    await expect(comment(char,user,incomplete,[],photo,()=>true,signal)).rejects.toThrow('识图 API');
    expect(model).not.toHaveBeenCalled();
    model.mockRejectedValueOnce(Error('识图服务未响应'));
    await expect(comment(char,user,{...config,visionApi},[],photo,()=>true,signal)).rejects.toThrow('识图服务未响应');
    expect(model).toHaveBeenCalledOnce();
    expect(model.mock.calls[0][0]).toBe('https://vision.invalid/v1/chat/completions');
    await comment(char,user,incomplete,[],{text:'阅读书单'},()=>true,signal);
    expect(model).toHaveBeenCalledTimes(2);
    expect(model.mock.calls[1][0]).toBe('https://dialogue.invalid/v1/chat/completions');
    expect(String(model.mock.calls[1][1]?.body)).not.toMatch(/base64,|已经过去|刚刚还在联系/);
});

// Optional local timing includes fake-indexeddb, the real range/history/context pipeline,
// image attachment and JSON serialization. No camera work, vision round trip or remote recall.
it.each([50,500])('离线借眼从 %i 条聊天记录组装一份请求，不向旧图发起识图',async size=>{
    const char=profile('pet-glance-size-'+size);
    const now=Date.now();
    const db=await openDB();
    await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('messages','readwrite');
        const store=tx.objectStore('messages');
        tx.oncomplete=()=>resolve();
        tx.onabort=()=>reject(tx.error);
        for(let i=0;i<size;i++){
            const oldPhoto=i%10===5;
            store.add({charId:char.id,type:oldPhoto?'image':'text',role:i%2?'assistant':'user',
                content:oldPhoto?'data:image/jpeg;base64,T0xE':'今天去旧书店买了一些蓝色的手工纸，一起折一只小船吧。消息编号'+i,
                timestamp:now-(size-i+34)*minute});
        }
    });
    const timings:number[]=[];
    const historyTimes:number[]=[];
    const history=DB.getRecentMessagesByCharId;
    vi.spyOn(DB,'getRecentMessagesByCharId').mockImplementation(async(...args)=>{
        const t=performance.now();
        const result=await history(...args);
        historyTimes.push(performance.now()-t);
        return result;
    });
    const sample={text:'本次只分享这一张图片。',screenshot:true,image:'data:image/jpeg;base64,'+'QUJD'.repeat(65_536)};
    let start=0;
    const model=vi.spyOn(api,'safeFetchJson').mockImplementation(async()=>{
        timings.push(performance.now()-start);
        return {choices:[{message:{content:'一起去码头吧。'}}]};
    });
    const measure=process.env.SULLY_PET_BENCH==='1';
    const rounds=measure?12:1;
    for(let i=0;i<rounds;i++){
        start=performance.now();
        await comment(char,user,config,[],sample,()=>true,new AbortController().signal);
    }
    expect(model).toHaveBeenCalledTimes(rounds);
    const body=String(model.mock.calls[0][1]?.body);
    expect(body).toContain('消息编号'+(size-1));
    expect(body).toContain('消息编号0');
    expect(body).not.toContain('base64,T0xE');
    expect(body).toContain('已经过去 35 分钟');
    if(measure){
        expect(historyTimes).toHaveLength(rounds);
        const warm=timings.slice(1).sort((a,b)=>a-b);
        const historyMedian=historyTimes.slice(1).sort((a,b)=>a-b)[5];
        const otherMedian=timings.slice(1).map((v,i)=>v-historyTimes[i+1]).sort((a,b)=>a-b)[5];
        console.info('PET_CONTEXT_OFFLINE_MS',JSON.stringify({size,first:timings[0],warmMedian:warm[5],historyMedian,otherMedian,warmMax:warm.at(-1),rounds,chars:body.length}));
    }
},30000);
