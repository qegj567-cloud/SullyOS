import { beforeEach, describe, expect, it, vi } from 'vitest';
import { endingKeys, extraCard, finishDate, isBalanced, statsFor, timeAt, unlocksPlan, type DateEnding, type DateTurn, type Side } from './dateGame';
import { newDraft, readDateBook, saveDateBook, type DateBook, type DateMemory, type Draft } from './dateBook';
import { DateDirector, giftStep, localExchange, type DateSnapshot } from './dateDirector';
import { localCard } from './dateScript';
import { localFinal } from './dateEndings';
import { openSpaceDB, DB } from '../db';
import { commitSpaceRows } from '../userSpaceData';
import { saveUserSpaces } from '../userSpaces';
import { exportUserSpaces, importUserSpaces } from '../userSpaceBackup';
import { openBackupZip } from '../backupZipReader';

const pathOf = (mask: number): Side[] => Array.from({ length: 12 }, (_, i) => (mask >> i & 1) as Side);
const turns = (path: Side[]): DateTurn[] => path.map((pick, i) => ({
    pick, card: i === 12 ? extraCard('小许') : localCard(i, path.slice(0, i), '小许'),
}));
const exchange = {present:'一只铃铛',words:['等会儿再响一次。','这回先听你的。']};
const glassReply = {motif:'垂耳兔',caption:'借你耳朵',words:['我也来画一只。']};
const props = {gift:'手织的红围巾',ornament:'纸星星',exchange,glassReply,giftSource:'online' as const};

describe('循环雪夜的所有选择', () => {
    it('广播回拨两次，均衡包含最低 40 且最大差值 20 的边界',()=>{
        expect([0,3,6,12].map(timeAt)).toEqual(['23:55','23:55','23:55','23:59:59']);
        expect(isBalanced([40,60,50])).toBe(true);
        expect(isBalanced([39,55,50])).toBe(false);
        expect(isBalanced([40,61,50])).toBe(false);
    });

    it('完整枚举 4096 种路线和第十三张两侧，旧收集不影响解锁，十二种结局均可达',()=>{
        const paths=new Map<DateEnding,Side[]>();
        for(let mask=0;mask<4096;mask++) {
            const path=pathOf(mask);
            const stats=statsFor(path);
            const [heart,clarity,energy]=stats;
            const balanced=Math.min(...stats)>=40 && Math.max(...stats)-Math.min(...stats)<=20;
            if(unlocksPlan(path)!==balanced || unlocksPlan(path,['gift00','food00'])!==balanced) throw Error('解锁错误 '+mask);
            const expected=balanced?'stay':heart>=85?'broke':Math.min(clarity,energy)<18?'sleep':(path[6]?'food':'gift')+path[9]+path[11];
            const ordinary:Side[]=balanced?[...path,0]:path;
            const id=finishDate(ordinary);
            if (!id || id!==expected) throw Error('结局错误 '+mask);
            paths.set(id,ordinary);
            if(balanced) {
                if(finishDate(path)!==undefined || finishDate([...path,1])!=='secret') throw Error('隐藏选项错误 '+mask);
                paths.set('secret',[...path,1]);
            }
        }
        expect([...paths.keys()].sort()).toEqual([...endingKeys].sort());
        const stories=new Set<string>();
        for(const [id,path] of paths) {
            for(const {card} of turns(path)){
                expect(card.scene.trim()).toBeTruthy();
                expect(JSON.stringify(card)).not.toMatch(/\$\{|\bundefined\b/);
                expect(card.lines.length).toBeGreaterThanOrEqual(2);
                expect(card.choices).toHaveLength(2);
                expect(card.choices[0].reaction).not.toEqual(card.choices[1].reaction);
                expect(card.choices.every(c=>c.label && c.reaction.length>0)).toBe(true);
            }
            const result=localFinal(id,path,'小许',false,false,exchange,props.gift);
            expect(result.lines.length).toBeGreaterThanOrEqual(8);
            expect(result.lines.join('').length).toBeGreaterThan(240);
            expect(result.lines.every(s=>!!s.trim() && !s.includes('undefined'))).toBe(true);
            expect(result.message.trim()).toBeTruthy();
            stories.add(result.lines.join(''));
        }
        expect(stories.size).toBe(12);
    });
});

describe('萨利试玩的分支回扣',()=>{
    it('只有反夸过、又拍下合照才有第六个像素，选择录音改成呼噜声',()=>{
        const seventh=(praise:Side,photo:Side)=>localCard(6,[0,0,praise,0,0,photo],'萨利',true).lines.join('');
        expect(seventh(1,0)).toContain('第六个像素');
        expect(seventh(0,0)).not.toContain('第六个像素');
        expect(seventh(1,1)).not.toContain('第六个像素');
        expect(seventh(1,1)).toContain('呼噜');
    });
    it('试玩亲自接回开场的等等，普通角色不会继承小满的虚构经历',()=>{
        expect(localCard(0,[],'萨利',true).lines.join('')).toContain('02:43');
        expect(localCard(11,pathOf(0),'萨利',true).lines.join('')).toContain('昨晚两点四十三');
        const generic=turns(pathOf(0)).map(t=>t.card);
        expect(JSON.stringify(generic)).not.toMatch(/小满|萨利|02:43|昨晚两点四十三|第六个像素/);
    });
    it('特殊礼物按当前输入接梗，普通角色不代入试玩回忆',()=>{
        for (const [present,word] of [['电饭煲','木工'],['D 盘','第二份'],['等等','枕头'],['十一号','他自己']]){
            expect(localExchange(present,[],'金色星星',true).words.join('')).toContain(word);
            expect(localExchange(present,[],'金色星星',false).words.join('')).not.toContain(word);
        }
    });
});

function fixture(){
    const path:Side[]=[...pathOf(83),1];
    const history=turns(path);
    const memory:DateMemory={
        id:'this-run',ending:'secret',history,completedAt:6789,...props,
        finale:localFinal('secret',path,'小许',false,false,exchange,props.gift),
        sources:['online','local','online','local','online','online'],
    };
    const draft:Draft={...newDraft(true,'next'),...props,history:history.slice(0,9),
        attempted:[0,1,2,3,4],episodes:[0,3,6,9].map(i=>({source:'online',cards:history.slice(i,i+3).map(t=>t.card)}))};
    const glass={reply:glassReply,userPrayerText:'明天见',userStrokes:[[{x:0,y:.3},{x:1,y:.8}]]};
    const book:DateBook={draft,glass,routes:{secret:memory}};
    const prior:DateMemory={
        id:'legacy',ending:'food00',history:history.slice(0,12),completedAt:123,
        finale:{title:'两个人的号码牌',lines:['错过叫号了。'],message:'再去一趟。'},
        sources:['online','local','online','local','online'],
    };
    const old={content:'旧守夜',timestamp:1,customData:{
        replaySnapshot:{version:1,runId:'old-vigil'},journey:{found:['lights']},dateBook:{routes:{food00:prior}},
    }};
    return {old,book,memory,draft,glass,prior};
}

describe('雪夜影片收藏和备份',()=>{
    it('新档存到 snowFilm，旧约会只在旧版入口回看，守夜和邮戳保留',()=>{
        const {book,old,prior}=fixture();
        const saved=saveDateBook(old,book);
        expect(saved).toMatchObject(old);
        expect(saved.customData?.snowFilm).toEqual(book);
        expect(readDateBook(old)).toEqual({routes:{}});
        expect(readDateBook(JSON.parse(JSON.stringify(saved)))).toEqual(book);
        expect(readDateBook(saved,true).routes).toEqual({food00:prior});
    });
    it('隔离非法选择、重复请求、损坏礼物、画笔坐标及旧版无效断点',()=>{
        const {book,old,memory,draft,glass}=fixture();
        const read=(snowFilm:unknown)=>readDateBook({...old,customData:{snowFilm}});
        for(const broken of [{attempted:[0,0]},{history:[{pick:7}]},{episodes:[]},{gift:undefined},{version:2}]) {
            expect(read({...book,draft:{...draft,...broken}})).toEqual({routes:book.routes,glass});
        }
        for(const broken of [{exchange:{present:'随便',words:[{}]}},{history:[]},{sources:['bogus']},{completedAt:NaN}]) {
            expect(read({...book,routes:{secret:{...memory,...broken}}})).toEqual({draft,glass,routes:{}});
        }
        expect(read({...book,glass:{...glass,userStrokes:[[{x:1.2,y:.3}]]}}).glass).toBeUndefined();
        expect(read({...book,glass:{...glass,reply:{}}}).glass).toEqual({userPrayerText:glass.userPrayerText,userStrokes:glass.userStrokes});
    });
    it('真实文字备份恢复已选剧情、礼物、笔迹、未完成进度和往期回放',async()=>{
        saveUserSpaces([{id:'default',name:'测试用户'}]);
        const db=await openSpaceDB('default');
        const {book,old,prior}=fixture();
        const id='xmas-'+crypto.randomUUID();
        const role={id,name:'小许',avatar:'',systemPrompt:'',description:'',memories:[],
            specialMomentRecords:{christmas_2026:saveDateBook(old,book),valentine_2026:{content:'二月',timestamp:1}}};
        await commitSpaceRows(db,{characters:[role]},true);
        const archive=await openBackupZip(await exportUserSpaces('text_only','current'));
        try {
            await commitSpaceRows(db,{characters:[]},true);
            expect(await DB.getCharacter(id)).toBeUndefined();
            await importUserSpaces(archive);
        } finally { await archive.close(); }
        const restored=(await DB.getCharacter(id))?.specialMomentRecords;
        expect(restored?.valentine_2026.content).toBe('二月');
        expect(restored?.christmas_2026).toMatchObject(old);
        expect(readDateBook(restored?.christmas_2026)).toEqual(book);
        expect(readDateBook(restored?.christmas_2026,true).routes.food00).toEqual(prior);
    },20000);
});

const {chapter,gift,final}=vi.hoisted(()=>({chapter:vi.fn(),gift:vi.fn(),final:vi.fn()}));
vi.mock('./dateWriter',()=>({writeDateChapter:chapter,writeGiftReply:gift,writeDateFinal:final}));

function director(draft=newDraft(true,'run'),confirmAttempt?:(id:string,slot:number)=>Promise<boolean>){
    let state:DateSnapshot={run:draft};
    const people={char:{id:'actor',name:'小许'},user:{name:'阿兔'},globalApi:{}} as ConstructorParameters<typeof DateDirector>[1];
    const actor=new DateDirector(draft,{...people,confirmAttempt},s=>{state=s;});
    return {actor,read:()=>state};
}
const episode=(i:number)=>({plan:'一直带着两张车票',cards:turns(pathOf(83)).slice(i*3,i*3+3).map(t=>t.card),...(i===2?{glassReply}:{})});
const flush=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();};
function deferred<T>() {
    let finish!:(value:T)=>void;
    const promise=new Promise<T>(resolve=>{finish=resolve;});
    return {promise,finish};
}
async function playUntilTree(path=pathOf(83)){
    const session=director();
    const {actor}=session;
    actor.start();actor.start();await flush();
    for(const side of path.slice(0,7)){actor.pick(side);await flush();}
    return session;
}
async function twoPending(){
    const scene=deferred<ReturnType<typeof episode>>();
    const present=deferred<typeof exchange>();
    chapter.mockImplementation(({chapter:i})=>i===3?scene.promise:Promise.resolve(episode(i)));
    gift.mockReturnValue(present.promise);
    const session=await playUntilTree();
    const {actor,read}=session;
    expect(giftStep(read().run)).toBe('wrap');
    actor.pick(0);actor.give('  ',props.ornament);
    expect(gift).not.toHaveBeenCalled();
    actor.give(props.gift,props.ornament);
    actor.give('不能重复提交',props.ornament);
    expect(read().run).toMatchObject({giftPending:true,pending:3,attempted:[0,1,2,3,4]});
    expect(chapter.mock.calls.map(([x])=>[x.chapter,x.history.length])).toEqual([[0,0],[1,1],[2,4],[3,7]]);
    expect(gift).toHaveBeenCalledTimes(1);
    expect(gift.mock.calls[0][0].history).toHaveLength(7);
    expect(gift.mock.calls[0][0].signal).not.toBe(chapter.mock.calls[3][0].signal);
    return {...session,scene,present};
}

describe('连续选择与四章、回礼、结局的独立计费',()=>{
    beforeEach(()=>{
        chapter.mockReset().mockImplementation(async ({chapter:i})=>episode(i));
        gift.mockReset().mockResolvedValue(exchange);
        final.mockReset().mockResolvedValue({title:'明天',lines:['到了。'],message:'明天见。'});
    });

    it('没有读回付费记录时不发送生成请求，继续使用本地卡片',async()=>{
        const ready=deferred<boolean>();
        const check=vi.fn(()=>ready.promise);
        const {actor,read}=director(newDraft(true,'space'),check);
        actor.start();
        expect(check).toHaveBeenCalledWith('space',0);
        expect(chapter).not.toHaveBeenCalled();
        ready.finish(false);await flush();
        expect(read().run).toMatchObject({online:false,attempted:[],failed:0});
        expect(read().run.episodes[0].source).toBe('local');
        expect(chapter).not.toHaveBeenCalled();
    });
    it('等存档时退出，即使随后写入成功也不发请求',async()=>{
        const ready=deferred<boolean>();
        const {actor}=director(newDraft(true,'space'),()=>ready.promise);
        actor.start();actor.dispose();ready.finish(true);await flush();
        expect(chapter).not.toHaveBeenCalled();
    });
    it('第四章和回礼并行，游戏可以玩到拆礼物，额外选择后结局只调用一次',async()=>{
        const {actor,read,scene,present}=await twoPending();
        const path=pathOf(83);
        actor.pick(path[7]);actor.pick(path[8]);actor.unwrap();actor.pick(path[9]);
        expect(read().run.history).toHaveLength(9);
        expect(giftStep(read().run)).toBe('unwrap');
        present.finish(exchange);await flush();
        actor.unwrap();actor.unwrap();
        expect(read().run).toMatchObject({opened:true,pending:3,exchange});
        scene.finish(episode(3));await flush();
        for(const side of path.slice(9))actor.pick(side);
        expect(final).not.toHaveBeenCalled();
        actor.pick(1);actor.start();await flush();actor.start();
        expect(final).toHaveBeenCalledTimes(1);
        expect(final.mock.calls[0][0]).toMatchObject({gift:props.gift,ornament:props.ornament,exchange,ending:'secret'});
        expect(read().result).toMatchObject({...props,ending:'secret',sources:Array(6).fill('online')});
        expect(read().result?.history.map(t=>t.pick)).toEqual([...path,1]);
        expect(read().run.attempted).toEqual([0,1,2,3,4,5]);
    });

    it('停止时同时取消两项，忽略晚到响应，重开中断存档不会补发已经尝试过的请求',async()=>{
        const {actor,read,scene,present}=await twoPending();
        const saved=readDateBook(saveDateBook(undefined,{routes:{},draft:read().run})).draft!;
        actor.stop();
        expect(chapter.mock.calls[3][0].signal.aborted).toBe(true);
        expect(gift.mock.calls[0][0].signal.aborted).toBe(true);
        present.finish(exchange);scene.finish(episode(3));await flush();
        const resumed=director(saved);
        resumed.actor.start();resumed.actor.start();await flush();
        for(const s of [read(),resumed.read()]){
            expect(s.run.giftSource).toBe('local');
            expect(s.run.exchange?.present).not.toBe(exchange.present);
            expect(s.run.episodes[3].source).toBe('local');
        }
        expect(gift).toHaveBeenCalledTimes(1);
        expect(chapter).toHaveBeenCalledTimes(4);
    });

    it('回礼与结局请求失败时保留本地完整内容，不重试，不改变其他四章',async()=>{
        gift.mockRejectedValueOnce(new Error('模拟中断'));
        final.mockRejectedValueOnce(new Error('模拟超时'));
        const {actor,read}=await playUntilTree(pathOf(0));
        actor.give(props.gift,props.ornament);await flush();
        actor.pick(0);actor.pick(0);actor.unwrap();
        actor.pick(0);actor.pick(0);actor.pick(0);await flush();
        expect(read().result?.sources).toEqual(['online','online','online','online','local','local']);
        expect(read().result?.finale.lines.length).toBeGreaterThanOrEqual(8);
        expect(read().run.failed).toBe(5);
        expect(gift).toHaveBeenCalledTimes(1);
        expect(final).toHaveBeenCalledTimes(1);
    });

    it('结局请求尚未完成就离开，从原进度恢复不会再次计费',async()=>{
        const late=deferred<ReturnType<typeof localFinal>>();
        final.mockReturnValueOnce(late.promise);
        const {actor,read}=await playUntilTree(pathOf(0));
        actor.give(props.gift,props.ornament);await flush();
        actor.pick(0);actor.pick(0);actor.unwrap();
        actor.pick(0);actor.pick(0);actor.pick(0);
        const saved=read().run;
        expect(saved.pending).toBe(5);
        actor.dispose();
        expect(final.mock.calls[0][0].signal.aborted).toBe(true);
        const resumed=director(saved);
        resumed.actor.start();resumed.actor.start();
        late.finish(localFinal('sleep',pathOf(0),'小许'));await flush();
        expect(read().result).toBeUndefined();
        expect(resumed.read().result?.sources[5]).toBe('local');
        expect(final).toHaveBeenCalledTimes(1);
    });
});
