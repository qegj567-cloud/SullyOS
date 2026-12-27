import {describe,it,expect,vi} from 'vitest';
import {AppID,type CharacterProfile,type APIConfig,type CharacterGroup} from '../../types';
import {
    emptyPets,feed,pat,petImage,record,replacePetSlot,resolvePetScalePx,resolvePetTheme,stagePet,setStillPet,
    resolveRoamMode,setPetScalePx,setPetSizePreset,settle,startTask,togglePet,touchRecentPet,parsePets,
} from './state';
import {filterPetRoster,sliceVirtualRoster} from './rosterFilter';
import {localReaction,cleanCorpus,recentExperiences} from './localReactions';
import {blocked,cleanSummary,effectivePetApi,parseLines} from './commentary';
import { isActivityTextAsset } from '../activityBackup';
import { exportActivityTextAsset } from '../../test/fixtures/legacyBackupWriter';

const char:CharacterProfile={id:'a',name:'阿梨',avatar:'',description:'',systemPrompt:'',memories:[]};

describe('随行桌宠',()=>{
    it('只切换目标伙伴的舞台形象，保留编辑和导出用的动态造型，重开后可切回',()=>{
        const state=emptyPets();
        const vectorPet={project:{figure:{body:'01'}},img:'动态缩略图',updatedAt:2};
        const c={...char,sprites:{chibi:'手办'},avatar:'头像',chibiStudio:{vectorPet}};
        const other={...c,id:'b'};
        expect(stagePet(c,state)).toBe(c);
        setStillPet(state,c.id,true);
        const restored=parsePets(JSON.stringify(state));
        expect(stagePet(c,restored).chibiStudio?.vectorPet).toBeUndefined();
        expect(petImage(stagePet(c,restored))).toBe('手办');
        expect(petImage(stagePet({...c,sprites:{}},restored))).toBe('头像');
        expect(stagePet(other,restored)).toBe(other);
        expect(c.chibiStudio.vectorPet).toBe(vectorPet);
        setStillPet(restored,c.id,false);
        expect(stagePet(c,restored).chibiStudio?.vectorPet).toBe(vectorPet);
        expect(restored.stillIds).toBeUndefined();
    });

    it('星汐配色独立于悬浮配色，拒绝从存档读取任意资源键',()=>{
        const s={...emptyPets(),theme:'mint',tide:'night',glints:false,backdropId:'desktop_pet_bg_ce124b8b-ab8c-44f5-a570-ef5f258f8a76'};
        expect(parsePets(JSON.stringify(s))).toEqual(s);
        for(const backdropId of ['desktop_pet_api','desktop_pet_bg_../other','desktop_pet_bg_',12]){
            expect(parsePets(JSON.stringify({...s,tide:'mint',glints:'yes',backdropId}))).toEqual({...emptyPets(),theme:'mint'});
        }
    });

    it('替换背景与状态同时提交，旧媒体补图不会切到旧图',async()=>{
        const {DB}=await import('../db');
        const {readPets,savePetBackdrop}=await import('./store');
        const {saveUserSpaces}=await import('../userSpaces');
        const {exportUserSpaces,importUserSpaces}=await import('../userSpaceBackup');
        const {default:JSZip}=await import('jszip');
        saveUserSpaces([{id:'default',name:'甲'}]);
        const zip=async(mode:'text_only'|'media_only'|'full')=>JSZip.loadAsync(await (await exportUserSpaces(mode,'current')).arrayBuffer());
        const first='data:image/webp;base64,UklGRg==', second='data:image/jpeg;base64,/9j/2Q==';
        await DB.saveAsset('desktop_pet_v1',JSON.stringify({...emptyPets(),tide:'night',glints:false,backdropId:'desktop_pet_api'}));
        await DB.saveAsset('desktop_pet_api','null');
        vi.stubGlobal('Image',class {
            src='';naturalWidth=1;naturalHeight=1;
            async decode(){if(this.src!==first && this.src!==second)throw Error('bad image');}
        });
        vi.stubGlobal('window',new EventTarget());
        try{
            await savePetBackdrop(first);
            expect(await DB.getAsset('desktop_pet_api')).toBe('null');
            const previous=(await readPets()).backdropId!;
            expect(await DB.getAsset(previous)).toBe(first);
            for(const value of ['https://example.invalid','data:image/svg+xml;base64,AAAA','data:image/webp;base64,AAAA']){
                await expect(savePetBackdrop(value)).rejects.toThrow('背景图片无法读取');
            }
            expect((await readPets()).backdropId).toBe(previous);
            const text=await zip('text_only'), media=await zip('media_only'), full=await zip('full');
            await savePetBackdrop(second);
            const current=(await readPets()).backdropId!;
            expect(current).not.toBe(previous);
            expect(await DB.getAsset(previous)).toBeNull();
            await importUserSpaces(media);
            expect((await readPets()).backdropId).toBe(current);
            expect(await DB.getAsset(current)).toBe(second);
            await importUserSpaces(text);
            expect(await readPets()).toMatchObject({tide:'night',glints:false,backdropId:previous});
            // 前面的媒体备份已补回这张背景，文字备份不动它
            expect(await DB.getAsset(previous)).toBe(first);
            await importUserSpaces(media);
            expect(await DB.getAsset(previous)).toBe(first);
            await savePetBackdrop(null);
            expect((await readPets()).backdropId).toBeUndefined();
            expect(await DB.getAsset(previous)).toBeNull();
            await importUserSpaces(full);
            expect((await readPets()).backdropId).toBe(previous);
            expect(await DB.getAsset(previous)).toBe(first);
        }finally{vi.unstubAllGlobals();}
    });

    it('最多三位出勤，轮休仍保留落点与照顾记录，支持按槽位直接替换',()=>{
        const s=emptyPets();for(const c of ['a','b','c'])togglePet(s,c,0);
        expect(()=>togglePet(s,'d')).toThrow();s.pets.a.y=.33;togglePet(s,'a');togglePet(s,'a');
        expect(parsePets(JSON.stringify(s)).pets.a.y).toBe(.33);
        replacePetSlot(s,1,'d',10);
        expect(s.active).toEqual(['b','d','a']);
        expect(s.recentIds?.[0]).toBe('d');
    });

    it('无级大小、三档移动模式与房间配色向后兼容且自动夹紧边界',()=>{
        const legacy=parsePets(JSON.stringify(emptyPets()));
        expect(resolvePetScalePx(legacy)).toBe(82);
        expect(resolveRoamMode(legacy)).toBe('stroll');
        expect(resolvePetTheme(legacy)).toBe('sakura');

        setPetScalePx(legacy,180);
        expect(legacy.scalePx).toBe(140);
        expect(legacy.size).toBe('lg');
        setPetScalePx(legacy,40);
        expect(legacy.scalePx).toBe(52);
        expect(legacy.size).toBe('sm');
        setPetSizePreset(legacy,'md');
        expect(resolvePetScalePx(legacy)).toBe(82);

        const dirty=parsePets(JSON.stringify({...legacy,scalePx:999,roamMode:'flying',theme:'neon'}));
        expect(dirty.scalePx).toBe(140);
        expect(resolveRoamMode(dirty)).toBe('stroll');
        expect(resolvePetTheme(dirty)).toBe('sakura');
    });

    it('500 位角色名册支持搜索、角色分组、动态造型筛选与固定行高虚拟窗口切片',()=>{
        const groups:CharacterGroup[]=[
            {id:'g-band',name:'轻音部',createdAt:1},
            {id:'g-cafe',name:'甜品屋',createdAt:2},
        ];
        const many:CharacterProfile[]=Array.from({length:500},(_,i)=>({
            id:`c-${i}`,
            name:i===388?'星野Ａｌｉｃｅ':`伙伴${i}`,
            avatar:'',systemPrompt:'',memories:[],
            description:i===388?'小爱丽丝':i===7?'点击编辑设定…':'',
            groupId:i%3===0?'g-band':i%5===0?'g-cafe':undefined,
            chibiStudio:i%50===0?{vectorPet:{project:{figure:{body:'01'}},updatedAt:1}}:undefined,
        }));

        const s=emptyPets();
        togglePet(s,'c-120',1);
        touchRecentPet(s,'c-388');
        touchRecentPet(s,'c-120');

        // Fullwidth/case-insensitive search across 500 characters
        const searched=filterPetRoster(many,groups,s,{query:'alice'});
        expect(searched.map(c=>c.id)).toEqual(['c-388']);
        expect(filterPetRoster(many,groups,s,{query:'小爱丽丝'}).map(c=>c.id)).toEqual(['c-388']);
        expect(filterPetRoster(many,groups,s,{query:'星野  小爱'}).map(c=>c.id)).toEqual(['c-388']);
        expect(filterPetRoster(many,groups,s,{query:'点击编辑设定'})).toEqual([]);

        // Group filter + vector costume tab
        const bandVectors=filterPetRoster(many,groups,s,{groupId:'g-band',tab:'vector'});
        expect(bandVectors.every(c=>c.groupId==='g-band' && Boolean(c.chibiStudio?.vectorPet))).toBe(true);
        expect(bandVectors.length).toBeGreaterThan(0);

        // Active float to top on default view
        const allView=filterPetRoster(many,groups,s,{tab:'all'});
        expect(allView[0].id).toBe('c-120');

        // Virtual window mounts only visible slice + overscan (~16 items out of 500)
        const win=sliceVirtualRoster(500,72*200,360,72,5);
        expect(win.totalHeight).toBe(500*72);
        expect(win.start).toBe(195);
        expect(win.end-win.start).toBeLessThanOrEqual(16);
        expect(win.offsetY).toBe(195*72);
    });

    it('零食扣币和任务只结算一次，三围有保底，投喂触发吃东西动作',()=>{
        const s=emptyPets();togglePet(s,'a',0);feed(s,'a',0,'阿梨');expect(s.coins).toBe(26);
        expect(s.journal.at(-1)?.lines[0].motion).toBe('eat');
        startTask(s,char,'work',0);expect(()=>startTask(s,char,'work',1)).toThrow();
        settle(s,360000000);settle(s,360000000);
        expect(s.coins).toBe(44);expect(s.journal).toHaveLength(2);expect(s.pets.a.satiety).toBe(20);
        pat(s.pets.a,360000001);pat(s.pets.a,360000002);expect(s.pets.a.mood).toBe(22);
        s.coins=0;expect(()=>feed(s,'a',0)).toThrow();feed(s,'a',7);expect(s.coins).toBe(0);
    });

    it('手记与独立 API 属于文字备份，手记封顶两百条',()=>{
        const s=emptyPets();for(let i=0;i<205;i++)record(s,{id:String(i),appId:AppID.Bank,appLabel:'存钱罐',timestamp:i,trigger:'manual',lines:[]});
        expect(s.journal[0].id).toBe('5');expect(isActivityTextAsset('desktop_pet_api')).toBe(true);
        expect(JSON.parse(exportActivityTextAsset({id:'desktop_pet_v1',data:JSON.stringify(s)})!.data)).toEqual(s);
    });

    it('私密页、口令、锁屏、后台和回避 App 均停止',()=>{
        const doc=(match='',hidden=false)=>({hidden,querySelector:(s:string)=>match.length>0&&s.includes(match)?{}:null}) as Document;
        for(const marker of ['dialog[open]','input[type=password]:focus','[data-app-lock-screen]','[data-pet-private]'])expect(blocked(AppID.Chat,{muted:[]},false,doc(marker))).toBe(true);
        expect(blocked(AppID.Settings,{muted:[AppID.Settings]},false,doc())).toBe(true);
        expect(blocked(AppID.Chat,{muted:[]},true,doc())).toBe(true);
        expect(blocked(AppID.Chat,{muted:[]},false,doc('',true))).toBe(true);
        expect(blocked(AppID.Chat,{muted:[]},false,doc())).toBe(false);
        expect(cleanSummary('hello https://private.test a@example.com sk-private AIzaSECRET eyJSECRET ghp_token 123456789012345678901')).toBe('hello … … … … … … …');
    });

    it('掉格式仅保留正文，支持扩展可爱动作，未知发言人不能借名发言',()=>{
        const chars=[char,{id:'b',name:'小和'}];
        expect(parseLines('<think>想法</think>回家吧',chars)[0].text).toBe('回家吧');
        expect(parseLines('<thinking>没有正文',chars)).toEqual([]);
        expect(parseLines(JSON.stringify([{charId:'b',text:'跳舞啦',motion:'dance'},{charId:'x',text:'未知'}]),chars)).toEqual([{charId:'b',charName:'小和',text:'跳舞啦',motion:'dance'}]);
        expect(parseLines('[{"text":',chars)).toEqual([]);
    });

    it('按角色读取语料，回忆只来自自己的真实经历',()=>{
        const s=emptyPets();togglePet(s,'a');togglePet(s,'b');
        s.corpora={a:cleanCorpus({pat:['轻轻的。'],observe:['咦。'],afterSnack:['还想吃{名称}。'],afterTrip:['没有占位符'],unknown:['不存']}),b:{pat:['碰到天线了！']}};
        expect(Object.keys(s.corpora.a)).toEqual(['pat','observe','afterSnack']);
        expect(localReaction(s,'a','pat')).toBe('轻轻的。');
        expect(localReaction(s,'b','pat')).toBe('碰到天线了！');
        expect(localReaction(s,'a','observe',()=>0)).toBe('咦。');
        feed(s,'a',0,'阿梨');
        expect(localReaction(parsePets(JSON.stringify(s)),'a','observe',()=>0)).toBe('还想吃草莓大福。');
        expect(recentExperiences(s,'b')).toEqual([]);
        expect(localReaction(s,'b','dizzy')).toBeTruthy();
    });

    it('同一版造型补回媒体，换装后保留新造型',async()=>{
        const {restorePetMedia}=await import('./media');
        const slot={updatedAt:4,img:'',project:{parts:[{png:'',tint:'pink'}]}};
        const media={updatedAt:4,img:'data:image/png;base64,img',project:{parts:[{png:'data:image/png;base64,part',tint:'blue'}]}};
        expect(restorePetMedia(slot,media)?.project).toEqual({parts:[{png:'data:image/png;base64,part',tint:'pink'}]});
        expect(restorePetMedia(slot,{...media,updatedAt:5})).toBe(slot);
        expect(restorePetMedia(undefined,media)).toBeUndefined();
    });

    it('手办柜依序回退、槽位按整套凭据覆盖、当前预设优先',()=>{
        const global={baseUrl:'https://global.test',model:'global',apiKey:'global'} as APIConfig;
        const preset={...global,model:'preset'},c={...char,avatar:'avatar',dialogueApi:{...global,model:'char'},chibiStudio:{like520:{img:'520'}}};
        expect(petImage(c)).toBe('520');expect(petImage({...c,sprites:{chibi:'room'}})).toBe('room');
        expect(effectivePetApi(null,[],global,c).model).toBe('char');
        const slot={presetId:'p',config:{...global,model:'saved'}};
        expect(effectivePetApi(slot,[],global,c).model).toBe('saved');
        expect(effectivePetApi(slot,[{id:'p',name:'预设',config:preset}],global,c).model).toBe('preset');
    });
});
