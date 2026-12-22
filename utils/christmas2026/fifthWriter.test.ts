import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import type {APIConfig,CharacterProfile} from '../../types';
import {setApiRequestCaptureArmed} from '../apiCallLog';
import {makeWindowCard,tryParseChristmasEventChatCard} from '../christmasChatCard';
import {NightWriter} from './fifthWriter';
import {makeNight,type Night} from './fifthBook';
import {allocate,readMidnight,readLetter} from './fifthScript';
import {places} from '../../components/events/christmas/fifth/catalog';
import {sampleShop} from '../../components/events/christmas/fifth/fifthSamples.testdata';

const memories=['册封电饭锅','拍照时忍笑','雨伞的方向','铅笔和奖杯','演最后一句','倒车请注意'];
const actor:CharacterProfile={
    id:'test-fifth',name:'虚构角色甲',avatar:'',description:'性格具体',systemPrompt:'只说短句，偶尔冷幽默。',
    memories:[{id:'disabled',date:'2026-02-02',summary:'小眼睛关闭的日记'}],
    refinedMemories:Object.fromEntries(memories.map((s,i)=>['2026-0'+(i+1),'两个人一起提过'+s+'。'])),
    memoryPalaceInjection:'别的场景注入的旧回忆',
    mountedWorldbooks:[{id:'enabled',title:'说话风格',content:'一律自称本喵',constant:true},
        {id:'other',title:'私聊',content:'私聊专属其他场景',constant:true,scenes:['chat']}],
};
const globalApi={apiKey:'test-credential',baseUrl:'https://example.invalid/v1',model:'fake-api'} as APIConfig;
const request=vi.fn<typeof fetch>();
const payload=(n:number)=>JSON.parse(String(request.mock.calls[n][1]?.body));
const planned={shop:['m1'],portrait:['m2'],cinema:['m3'],awards:['m4'],theatre:['m5'],letter:['m6']};
const results={
    ...Object.fromEntries(places.map(k=>[k,sampleShop(k,true)])),
    opening:'这张票折坏了。',greeting:'闻到栗子的香味了吗？',giftReply:'这可怎么办，我有点舍不得拆了。',banter:['雾又来了。'],
    shop:{...sampleShop('shop',true),whisper:'谁在笑？',tease:'是你。',comeback:'好吧。',side:'是他。',playAlong:'逮到了。',outside:'我听见了。'},
    present:'小窗',reaction:'收下',letter:'七月那场雨。',narration:['只有你们知道的梗。','先别说。'],sketches:['鲸鱼','纸船','不支持的图'],question:'这时候你想说什么？',choices:['很高兴','不知道','不说了'],wake:'看那边！',wish:'圣诞快乐！'
};
const response=(r:unknown)=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(r)}}]}),
    {headers:{'content-type':'application/json'}});
function game(memory=true,confirm=async(_id:string,_slot:number)=>true,char=actor){
    let t:Night={...makeNight('test-identity',true,memory),stage:'street'};
    const update=(patch:Partial<Night>)=>{t={...t,...patch};};
    const report=vi.fn(),failed=vi.fn();
    const writer=new NightWriter({char,user:{name:'虚构用户乙',bio:'私密身份补充',avatar:''},globalApi,confirm},
        {current:()=>t,update,report,failed});
    return {writer,update,get:()=>t,report,failed};
}
beforeEach(()=>{
    vi.stubGlobal('fetch',request);
    request.mockReset().mockImplementation(async()=>response(results));
});
afterEach(()=>{vi.unstubAllGlobals();setApiRequestCaptureArmed(false);});
const idle=async(g:ReturnType<typeof game>)=>vi.waitFor(()=>expect(g.report).toHaveBeenLastCalledWith(''));
describe('第五分钟 · 全街分配与请求边界',()=>{
    it('带回的路线能列出五家店，保留旧约会的三项上限',()=>{
        const route=(title:string)=>tryParseChristmasEventChatCard(makeWindowCard('one','甲','乙',places,['看烟花',title]));
        expect(route('第五分钟')?.dateChoices).toEqual(places);
        expect(route('旧版')?.dateChoices).toEqual(places.slice(0,3));
    });
    it('开场与百货优先，后四店分两批，与信件并行，每份只拿自己的记忆，私信与窗边各自隔离',async()=>{
        request.mockImplementationOnce(async()=>response(planned));
        const g=game();
        g.writer.enter();g.writer.enter();
        await idle(g);
        expect(g.get().attempted).toEqual([1,2,3,5,4]);
        expect(g.get().failed).toEqual([]);
        expect(Object.keys(g.get().shops)).toEqual(places);
        expect(g.get().opening).toBe(results.opening);
        expect(g.get().greeting).toBe(results.greeting);
        expect(g.get().chats?.shop?.comeback).toBe(results.shop.comeback);
        expect(g.get().parcel?.letter).toBe(results.letter);
        const sent=(n:number)=>JSON.stringify(payload(n).messages);
        for(const m of memories)expect(sent(0)).toContain(m);
        expect(sent(1)).toContain('一律自称本喵');
        expect(sent(1)).toContain('冷幽默');
        for(let i=1;i<=4;i++){
            memories.forEach((s,j)=>expect(sent(i).includes(s)).toBe(i===[1,2,2,4,4,3][j]));
        }
        g.report.mockClear();
        g.update({stage:'unwrap',visited:['shop'],items:{shop:'电饭锅小票'},gift:'礼物专用关键词'});
        g.writer.enter();await idle(g);
        expect(request).toHaveBeenCalledTimes(6);
        expect(sent(3)).toContain('倒车请注意');
        expect(sent(3)).not.toContain('礼物专用关键词');
        expect(sent(3)).not.toContain('册封电饭锅');
        expect(sent(5)).toContain('电饭锅小票');
        expect(sent(5)).toContain('礼物专用关键词');
        expect(g.get().giftReply).toBe(results.giftReply);
        expect(g.get().banter).toEqual(results.banter);
        expect(sent(5)).not.toContain(results.letter);
        expect(sent(5)).not.toContain(sampleShop('cinema',true).title);
        expect(g.get().midnight?.wish).toBe(results.wish);
        expect(g.get().midnight?.sketches).toEqual(['鲸鱼','纸船']);
        for(let i=0;i<6;i++){
            expect(sent(i)).not.toMatch(/小眼睛关闭的日记|别的场景注入的旧回忆|私聊专属其他场景|私密身份补充|test-identity/);
            expect((request.mock.calls[i]?.[1] as any).__sullyMeta).toMatchObject({appId:'special-moments',charId:'test-fifth'});
        }
        g.writer.enter();await Promise.resolve();
        expect(request).toHaveBeenCalledTimes(6);
    });
    it('书信先留素材，跨店去重，实际发送和恢复进度都遵守角色选定的顺序',async()=>{
        const plan={...planned,letter:['m6','m1'],shop:['m1','m4','m3'],cinema:[],awards:[]};
        request.mockImplementationOnce(async()=>response(plan));
        const g=game();
        g.writer.enter();await idle(g);
        const material=(n:number)=>JSON.parse(payload(n).messages.at(-1).content).material;
        expect(material(1).shop.map((v:{month:string})=>v.month)).toEqual(['2026-04','2026-03']);
        expect(material(3).map((v:{month:string})=>v.month)).toEqual(['2026-06','2026-01']);
        expect(JSON.stringify(g.get().plan)).not.toContain(memories[5]);
        const resumed=game();
        resumed.update({...g.get(),stage:'unwrap',attempted:[1,2,3,4,6],parcel:undefined});
        resumed.writer.enter();await idle(resumed);
        expect(request).toHaveBeenCalledTimes(6);
        expect(material(5)).toEqual(material(3));
    });
    it('店铺可原创且书信独立写作，不将商店栏目或预设的结局带入信里',async()=>{
        const g=game(false);
        g.writer.enter();await idle(g);
        const sent=(n:number)=>JSON.stringify(payload(n).messages);
        for(const n of [0,1,3]){
            expect(sent(n)).toContain('发明新梗');
            expect(sent(n)).not.toContain('这封信是你自己想写的');
        }
        expect(sent(2)).toContain('这封信是你自己想写的');
        expect(sent(2)).not.toContain('发明新梗');
    });
    it('见面套装只发送情绪名，合并并发返回的台词表情，过滤空句后序号仍然对齐',async()=>{
        const char={...actor,sprites:{normal:'base-sprite-url',angry:'base-angry'},activeSkinSetId:'coat',
            dateSkinSets:[{id:'coat',name:'大衣',sprites:{normal:'blobref:test-face1',窃笑:'blobref:test-face2',chibi:'blobref:test-face3'}}]};
        const g=game(false,async()=>true,char);
        request.mockImplementation(async()=>response({...results,
            shop:{...results.shop,comeback:'[窃笑]好吧。'},opening:'[normal]约你。',reaction:'[窃笑]我挑的。',greeting:'[窃笑]来啦！',
            giftReply:'[normal]给我的？',wake:'[normal]快看！',banter:['[normal]','[窃笑]起雾啦！'],wish:'[窃笑]圣诞快乐！'}));
        g.writer.enter();await idle(g);
        g.report.mockClear();g.update({stage:'unwrap'});g.writer.enter();await idle(g);
        expect(g.get().faces).toMatchObject({opening:'normal',greeting:'窃笑','shop.comeback':'窃笑',reaction:'窃笑',
            giftReply:'normal',wake:'normal',wish:'窃笑',banter0:'窃笑'});
        expect(g.get().chats?.shop?.comeback).toBe('好吧。');
        expect(g.get().banter).toEqual(['起雾啦！']);
        expect(g.get().midnight?.wake).toBe('快看！');
        for(let i=0;i<5;i++){
            const prompt=JSON.stringify(payload(i).messages);
            expect(prompt).toContain('窃笑');
            expect(prompt).not.toMatch(/blobref:|base-sprite-url|base-angry/);
        }
    });
    it('未勾选不调选材，直接回咖啡馆跳过所有店',async()=>{
        const g=game(false);g.update({stage:'unwrap'});g.writer.enter();await idle(g);
        expect(g.get().attempted).toEqual([6,5]);
        expect(JSON.stringify(request.mock.calls)).not.toContain('倒车请注意');
    });
    it('确认写库失败或调试捕获开启时不请求，停止后迟到的确认也不能发起请求',async()=>{
        const stopped=game(false,async()=>false);
        stopped.writer.enter();await idle(stopped);
        expect(stopped.get().stopped).toBe(true);
        setApiRequestCaptureArmed(true);
        const blocked=game(false);
        blocked.writer.enter();await idle(blocked);
        setApiRequestCaptureArmed(false);
        const g=game(false);
        g.writer.enter();g.writer.stop();
        await Promise.resolve();
        expect(request).not.toHaveBeenCalled();
    });
    it('整批断线或单店损坏不填本地稿，不重试扣费；继续时跳过已尝试的批次',async()=>{
        request.mockRejectedValueOnce(Error('offline')).mockImplementationOnce(async()=>response({...results,cinema:{}}));
        const g=game(false);g.writer.enter();await idle(g);
        expect(g.get().failed).toEqual([2,3]);
        expect(request).toHaveBeenCalledTimes(4);
        expect(g.get().shops.shop).toBeUndefined();
        expect(g.get().shops.cinema).toBeUndefined();
        expect(g.get().shops.awards).toEqual(sampleShop('awards',true));
        const resumed=game(false);
        resumed.update(g.get());resumed.writer.enter();await idle(resumed);
        expect(request).toHaveBeenCalledTimes(4);
    });
    it('第二家被输出上限截断时保留第一家，遇到被拦截输出则丢弃整批',async()=>{
        const stage=(finish_reason:string,content:string)=>new Response(JSON.stringify({choices:[{message:{content},finish_reason}]}),{headers:{'content-type':'application/json'}});
        request.mockImplementationOnce(async()=>response(results))
            .mockImplementationOnce(async()=>stage('length','{"portrait":'+JSON.stringify(sampleShop('portrait',true))+',"cinema":{"title":"半截'))
            .mockImplementationOnce(async()=>response(results))
            .mockImplementationOnce(async()=>stage('content_filter',JSON.stringify(results)));
        const g=game(false);g.writer.enter();await idle(g);
        expect(g.get().shops.portrait).toEqual(sampleShop('portrait',true));
        for(const p of ['cinema','awards','theatre'] as const)expect(g.get().shops[p]).toBeUndefined();
        expect(g.get().failed).toEqual([3,4]);
    });
    it.each([
        ['{"letter":"写到这里，还是想说。","present":"半截',true],
        ['{"letter":"还没说完',false],
    ] as const)('输出到上限时，只保留完整的信件正文 %s',async(content,complete)=>{
        request.mockImplementationOnce(async()=>new Response(JSON.stringify({choices:[
            {finish_reason:'length',message:{content}},
        ]}),{headers:{'content-type':'application/json'}}));
        const g=game(false);
        g.update({stage:'unwrap',attempted:[6]});
        g.writer.enter();await idle(g);
        expect(g.get().parcel?.letter).toBe(complete?'写到这里，还是想说。':undefined);
        expect(g.get().failed).toEqual(complete?[]:[5]);
        expect(request).toHaveBeenCalledTimes(1);
    });
    it('研究所还没写好时信可以先到，选店与进出咖啡馆不会重发或覆盖已有店',async()=>{
        let unblock!:(res:Response)=>void;
        const stalled=new Promise<Response>(r=>{unblock=r});
        request.mockImplementationOnce(async()=>response(results)).mockImplementationOnce(()=>stalled);
        const g=game(false);
        g.writer.enter();
        await vi.waitFor(()=>expect(g.get().parcel?.letter).toBe(results.letter));
        expect(g.get().attempted).toEqual([2,3,5]);
        expect(g.get().shops.portrait).toBeUndefined();
        const local={...sampleShop('portrait',true),title:'已经读过的标题'};
        g.update({shops:{...g.get().shops,portrait:local},stage:'cafe'});
        g.writer.enter();g.update({stage:'street'});g.writer.enter();
        expect(g.get().attempted).toEqual([2,3,5]);
        unblock(response(results));
        await idle(g);
        expect(g.get().attempted).toEqual([2,3,5,4]);
        expect(g.get().shops.portrait).toEqual(local);
        expect(g.get().shops.cinema).toEqual(sampleShop('cinema',true));
    });
    it('停止时两条后台请求一起终止，晚回来的正文不能写入',async()=>{
        const wait=new Promise<Response>(()=>{});
        request.mockImplementationOnce(async()=>response(results)).mockImplementation(()=>wait);
        const g=game(false);g.writer.enter();
        await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(3));
        g.writer.stop();
        expect(request.mock.calls.slice(1).every(([,o])=>o?.signal?.aborted)).toBe(true);
        expect(g.get().parcel).toBeUndefined();
        expect(Object.keys(g.get().shops)).toEqual(['shop']);
    });
    it('跳过明确弃用的素材，忽略伪造编号，跨店与信不重复',()=>{
        const candidates=memories.map((text,i)=>({id:'m'+(i+1),month:'2026-0'+(i+1),rank:1,text}));
        const picks=allocate(candidates,{...planned,skip:['m1'],portrait:['m1','m2'],theatre:['m3','m9','m5']});
        const used=Object.values(picks!).flat();
        expect(used).not.toContain('m1');expect(used).not.toContain('m9');
        expect(used.length).toBe(new Set(used).size);
        expect(picks?.letter).toEqual(['m6']);
        expect(allocate(candidates,undefined)).toBeUndefined();
        expect(allocate(candidates,{...planned,shop:['m30']})).toBeUndefined();
    });
    it('重复的事件只保留第一次入选的，不把没选过的记忆补进去',()=>{
        const pool=memories.map((text,i)=>({id:'m'+(i+1),month:'2026-0'+(i+1),rank:1,text}));
        expect(allocate(pool,{...planned,portrait:['m1'],cinema:[]})).toEqual({...planned,portrait:[],cinema:[]});
    });
    it('回信有正文就保留，黑幕只有旧记录允许缺题，旁白不能变年度报表',()=>{
        expect(readLetter({letter:results.letter})).toEqual({letter:results.letter,reaction:'',present:''});
        expect(readLetter({...results,letter:'  '})).toBeUndefined();
        expect(readMidnight({...results,narration:['今年你们聊过300天。','你好']})).toBeUndefined();
        expect(readMidnight({...results,question:undefined,choices:undefined,sketches:undefined})).toBeDefined();
        expect(readMidnight({...results,question:undefined,choices:undefined},true)).toBeUndefined();
        expect(readMidnight({...results,choices:['a','a','b']},true)).toBeUndefined();
    });
    it('选材失败暂停后续。刷新不重扣，确认重试后再开街',async()=>{
        request.mockImplementationOnce(async()=>response({})).mockImplementationOnce(async()=>response(planned));
        const g=game();
        g.writer.enter();await idle(g);
        expect(g.get().attempted).toEqual([1]);
        expect(g.get().plan).toBeUndefined();
        const h=game();h.update(g.get());h.writer.enter();await idle(h);
        expect(request).toHaveBeenCalledTimes(1);
        h.report.mockClear();expect(h.writer.retry(1)).toBe(true);
        expect(h.writer.retry(1)).toBe(false);
        await idle(h);
        expect(h.get().attempted).toEqual([1,2,3,5,4]);
        expect(h.get().failed).toEqual([]);
        expect(h.get().retryCount).toBe(1);
        expect(request).toHaveBeenCalledTimes(6);
    });
    it('重试只发缺失的店，不改变相邻店或已读台词',async()=>{
        request.mockImplementationOnce(async()=>response(results)).mockImplementationOnce(async()=>response({...results,cinema:null}));
        const g=game(false);g.writer.enter();await idle(g);
        const first=g.get().shops.portrait;
        expect(g.writer.missing(3)).toBe(true);
        expect(g.writer.retry(2)).toBe(false);
        g.report.mockClear();expect(g.writer.retry(3)).toBe(true);
        expect(g.writer.retry(3)).toBe(false);
        await idle(g);
        expect(g.get().shops.portrait).toBe(first);
        expect(g.get().shops.cinema).toEqual(sampleShop('cinema',true));
        expect(g.get().failed).toEqual([]);
        expect(request).toHaveBeenCalledTimes(5);
        expect(JSON.parse(payload(4).messages.at(-1).content).material).toEqual({cinema:[]});
    });
    it('信和窗边失败后没有任何替身，重试只生成选中的部分，重试确认未落库不发请求',async()=>{
        const confirm=vi.fn(async(_id:string,_slot:number)=>true);
        request.mockRejectedValueOnce(Error('断线')).mockImplementationOnce(async()=>response({present:'无信'}));
        const g=game(false,confirm);g.update({stage:'unwrap'});g.writer.enter();await idle(g);
        expect(g.get().parcel).toBeUndefined();expect(g.get().midnight).toBeUndefined();
        expect(g.writer.missing(5)).toBe(true);expect(g.writer.missing(6)).toBe(true);
        g.report.mockClear();g.writer.retry(5);await idle(g);
        expect(g.get().parcel?.letter).toBe(results.letter);
        expect(g.get().midnight).toBeUndefined();
        expect(confirm).toHaveBeenLastCalledWith(g.get().id,5,1);
        confirm.mockResolvedValueOnce(false);g.report.mockClear();g.writer.retry(6);await idle(g);
        expect(confirm).toHaveBeenLastCalledWith(g.get().id,6,2);
        expect(g.get().stopped).toBe(true);
        expect(request).toHaveBeenCalledTimes(3);
    });
});
