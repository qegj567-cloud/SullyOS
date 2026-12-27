import {describe,it,expect,vi} from 'vitest';
import {AppID,type APIConfig,type CharacterProfile,type UserProfile} from '../../types';
import {DB} from '../db';
import * as apiClient from '../safeApi';
import {emptyPets,feed,parsePets,togglePet,settle} from './state';
import {selfPetCharacter} from './self';
import {effectivePetApi} from './commentary';
import {writeReturnNote} from './returnNote';
import {parsePack,scanCorpus} from './scanCorpus';
import {corpusFields,cardField,localReaction,recentExperiences,memoryField} from './localReactions';
import {depart,postcardNote} from './raising';
import {LANDMARKS} from './islands';
import {mayObserve,parseObservation,observationDelay} from './observation';
import { withoutPetObservation } from '../activityBackup';
import { exportActivityTextAsset } from '../../test/fixtures/legacyBackupWriter';

vi.mock('./petSubscription',async original=>({...await original<object>(),notifyPetChange:vi.fn()}));

describe('桌宠语料与借眼',()=>{
    it('自己生成整包或改写单项只用当前素材，既不借用角色 API 也不进入任何私聊',async()=>{
        const user={name:'用户本名',avatar:'未公开头像'} as UserProfile;
        const api={baseUrl:'https://fixture.invalid/v1',model:'global',apiKey:'fixture'} as APIConfig;
        const char={...selfPetCharacter(user),dialogueApi:{...api,model:'角色专属'},systemPrompt:'错误角色设定'};
        expect(effectivePetApi({config:{...api,model:'pet'}},[],api,char).model).toBe('pet');
        const pack=Object.fromEntries(Object.keys(corpusFields).map(k=>[k,[memoryField(k)?'想起{名称}。':'嘿！']]));
        const model=vi.spyOn(apiClient,'safeFetchJson').mockResolvedValue({choices:[{message:{content:JSON.stringify(pack)}}]});
        const groups=vi.spyOn(DB,'getGroups');
        const input={char,user,api,presets:[],events:[{kind:'afterTrip' as const,label:'像素萤火湿地',companion:'同伴编号'}],direction:'带点俏皮',
            existing:{pat:['再摸摸。'],hello:['这句是招呼']},signal:new AbortController().signal,onPhase:vi.fn()};
        try{
            expect(await scanCorpus(input)).toEqual(pack);
            expect(await scanCorpus({...input,field:'pat'})).toEqual({pat:['嘿！']});
            expect(groups).not.toHaveBeenCalled();
            expect(model).toHaveBeenCalledTimes(2);
            for(const [,options,,,meta] of model.mock.calls){
                const body=JSON.parse(String(options?.body));
                expect(body.model).toBe('global');
                expect(body.messages).toHaveLength(2);
                expect(body.messages[0].content).toContain('小小分身');
                expect(JSON.stringify(body)).not.toMatch(/用户本名|未公开头像|同伴编号|错误角色设定/);
                expect(meta).not.toHaveProperty('charId');
                expect(meta).not.toHaveProperty('charName');
            }
            const caption=JSON.parse(JSON.parse(String(model.mock.calls[1][1]?.body)).messages[1].content);
            expect(caption).toEqual({所需场景:{pat:'被摸头'},修改意愿:'带点俏皮',原稿:{pat:['再摸摸。']},最近生活:[{kind:'afterTrip',label:'像素萤火湿地'}]});
        }finally{groups.mockRestore();model.mockRestore();}
    });

    it('自己的桌宠带队时能在没有对应联系人的情况下写信、重写，隐去同行角色和用户身份',async()=>{
        const userProfile={name:'用户本名'} as UserProfile;
        const self=selfPetCharacter(userProfile),mate={...self,id:'travel-mate',name:'旅伴真名',systemPrompt:'其他角色设定'};
        const os={characters:[mate],userProfile,apiConfig:{baseUrl:'https://fixture.invalid/v1',model:'test'} as APIConfig,apiPresets:[]};
        const state=emptyPets();
        togglePet(state,self.id,0);togglePet(state,mate.id,0);
        depart(state,self,'travel',0,mate,1,()=>0,true);
        settle(state,state.pets[self.id].outing!.ends);
        const card=state.cards![0];
        expect(card.c).toEqual([self.id,mate.id]);
        await DB.saveAsset('desktop_pet_v1',JSON.stringify(state));
        const model=vi.spyOn(apiClient,'safeFetchJson').mockResolvedValue({choices:[{message:{content:'{"note":"旅途真好。","story":"捡到一枚贝壳。"}'}}]});
        const signal=new AbortController().signal;
        try{
            expect(await writeReturnNote(card,os,signal,'arrival')).toBe('written');
            const saved=parsePets(await DB.getAsset('desktop_pet_v1'));
            expect(saved.cards![0].note).toBe('旅途真好。');
            expect(saved.cards![0].story).toBe('捡到一枚贝壳。');
            delete saved.cards![0].arrival;
            await DB.saveAsset('desktop_pet_v1',JSON.stringify(saved));
            expect(await writeReturnNote(saved.cards![0],os,signal,'note')).toBe('written');
            expect(model).toHaveBeenCalledTimes(2);
            for(const [,options,,,meta] of model.mock.calls){
                expect(String(options?.body)).not.toMatch(/用户本名|旅伴真名|其他角色设定/);
                expect(String(options?.body)).toContain('同行伙伴');
                expect(meta).not.toHaveProperty('charId');
                expect(meta).not.toHaveProperty('charName');
            }
            expect(String(model.mock.calls[1][1]?.body)).toContain('捡到一枚贝壳。');
        }finally{model.mockRestore();}
    });

    it('经过真实私聊组装后，扫描请求保留本人设定和断点内原声，不重复摘录或带入另一位角色',async()=>{
        const char:CharacterProfile={id:'voice-a',name:'林枝',avatar:'',description:'',memories:[],userPersona:{name:'阿夏'},
            systemPrompt:'修琴师，说起音高特别较真，平时话很少。'};
        const msg={charId:char.id,type:'text',role:'assistant'} as const;
        await DB.saveMessage({...msg,content:'断点前的私聊'});
        char.contextUserStartMessageId=await DB.saveMessage({...msg,role:'user',content:'歪了？'});
        await DB.saveMessage({...msg,content:'差半个音。',metadata:{thinkingChain:'不应进入语料任务的思考'}});
        await DB.saveMessage({...msg,charId:'voice-b',content:'另一位角色的私聊'});
        const model=vi.spyOn(apiClient,'safeFetchJson').mockResolvedValue({choices:[{message:{content:'{"pat":["手别抖。"]}'}}]});
        try{
            await scanCorpus({char,user:{name:'夏'} as UserProfile,api:{baseUrl:'https://fixture.invalid/v1',model:'test'} as APIConfig,
                presets:[],existing:{},field:'pat',events:[],direction:'',signal:new AbortController().signal,onPhase:()=>{}});
            expect(model).toHaveBeenCalledOnce();
            const messages=JSON.parse(String(model.mock.calls[0][1]?.body)).messages;
            const prompt=JSON.stringify(messages);
            expect(prompt).toContain(char.systemPrompt);
            expect(prompt).toContain('林枝，如果有一天，你变成了阿夏的桌宠呢？');
            expect(prompt).toContain('只改写这一项，写四句');
            expect(prompt.match(/差半个音。/g)).toHaveLength(1);
            expect(prompt).not.toMatch(/断点前的私聊|另一位角色的私聊|不应进入语料任务的思考/);
            const card={s:0,t:100,v:0,c:[char.id,'voice-b']};
            await DB.saveAsset('desktop_pet_v1',JSON.stringify({...emptyPets(),cards:[card]}));
            model.mockResolvedValueOnce({choices:[{message:{content:'{"note":"这声音你肯定喜欢。","story":"浴牌敲起来像你琴上的泛音。"}'}}]});
            const result=await writeReturnNote(card,{characters:[char],userProfile:{name:'夏'} as UserProfile,
                apiConfig:{baseUrl:'https://fixture.invalid/v1',model:'test'} as APIConfig,apiPresets:[]},new AbortController().signal,'both');
            expect(result).toBe('written');
            const letter=JSON.parse(String(model.mock.calls[1][1]?.body)).messages;
            const context=JSON.stringify(letter);
            expect(context).toContain('小小桌宠林枝');
            expect(context).toContain(char.systemPrompt);
            expect(context.match(/差半个音。/g)).toHaveLength(1);
            expect(context).not.toMatch(/断点前的私聊|另一位角色的私聊|不应进入语料任务的思考/);
        }finally{model.mockRestore();}
    },15000);

    it('本地碎碎念优先用伙伴的台词，有多句时避开上一句',()=>{
        const state=emptyPets(),first=()=>0;
        const previous=localReaction(state,'a','observe',first);
        expect(localReaction(state,'a','observe',first,previous)).not.toBe(previous);
        state.corpora={a:{observe:['在这里。','在那边。']},b:{observe:['只有我。']}};
        expect(localReaction(state,'a','observe',first,'在这里。')).toBe('在那边。');
        expect(localReaction(state,'b','observe',first,'只有我。')).toBe('只有我。');
    });
    it('整包只覆盖日常与回忆，单项仅取目标场景，思考和不完整的回忆不能覆盖原稿',()=>{
        const bank=Object.fromEntries(Object.keys(corpusFields).map(k=>[k,[memoryField(k)?'想念{名称}。':'有你的信。']]));
        expect(Object.keys(bank)).toHaveLength(19);
        const oldField=cardField(LANDMARKS[0].id);
        const legacy=JSON.stringify({...bank,[oldField]:['旧来信']});
        expect(parsePack(legacy)).toEqual(bank);
        expect(()=>parsePack(legacy,oldField)).toThrow('场景');
        expect(parsePack('<think>草稿</think>'+JSON.stringify(bank))).toEqual(bank);
        expect(parsePack(JSON.stringify(bank),'pat')).toEqual({pat:['有你的信。']});
        expect(()=>parsePack('{"hello":["嗨"]}')).toThrow('不完整');
        expect(()=>parsePack('{"afterStudy":["上过课。"]}','afterStudy')).toThrow('不完整');
        expect(()=>parsePack('{"pat":["<think>秘密</think>"]}','pat')).toThrow('不完整');
    });
    it('回忆先代入真实名称再避开上一句，旧包只有一句回忆时可退回自己的闲聊',()=>{
        const s=emptyPets(),first=()=>0;
        togglePet(s,'a');feed(s,'a',0,'阿梨');
        s.corpora={a:{observe:['在等风。'],afterSnack:['留点{名称}。','{名称}，没了？']}};
        const previous=localReaction(s,'a','observe',first);
        expect(previous).toBe('留点草莓大福。');
        expect(localReaction(s,'a','observe',first,previous)).toBe('草莓大福，没了？');
        s.corpora.a.afterSnack.pop();
        expect(localReaction(s,'a','observe',first,previous)).toBe('在等风。');
    });
    it('双人同游能分别回忆，借眼短评不算经历，换语料不覆盖旧信',()=>{
        const s=emptyPets();togglePet(s,'a',0);togglePet(s,'b',0);
        depart(s,{id:'a',name:'梨'},'travel',0,{id:'b',name:'桃'},1,()=>0);
        const outing=s.pets.a.outing!,spot=LANDMARKS[outing.index],field=cardField(spot.id);
        s.corpora={a:{[field]:['今天替你看过海。'],afterTrip:['去过{名称}。']},b:{afterTrip:['还想去{名称}！']}};
        settle(s,outing.ends);
        s.journal.push({...s.journal[0],trigger:'auto',timestamp:outing.ends+1});
        const saved=parsePets(JSON.stringify(s));
        expect(recentExperiences(saved,'a')).toHaveLength(1);
        expect(localReaction(saved,'a','observe',()=>0)).toBe('去过'+spot.name+'。');
        expect(localReaction(saved,'b','observe',()=>0)).toBe('还想去'+spot.name+'！');
        expect(recentExperiences(saved,'c')).toEqual([]);
        expect(postcardNote(saved.cards![0])).toBe('');
        saved.cards![0].note='今天替你看过海。';
        saved.corpora!.a[field]=['下次再来。'];
        expect(postcardNote(saved.cards![0])).toBe('今天替你看过海。');
    });
    it('旧碎碎念不授权，自动受角色、出勤、范围与回避限制，迁移授权失效',()=>{
        const s=emptyPets();s.enabled=true;s.auto=true;togglePet(s,'a');
        expect(mayObserve(s,'a',AppID.Launcher)).toBe(false);
        const scope=parseObservation({mode:'interval',minutes:8,charId:'a',apps:[AppID.Launcher,AppID.Settings,AppID.DesktopPet]})!;
        expect(scope.apps).toEqual([AppID.Launcher]);
        expect(parseObservation({...scope,apps:[]})).toBeUndefined();
        expect(observationDelay(scope)).toBe(480000);
        expect(observationDelay({...scope,mode:'random'},()=>.5)).toBe(720000);
        s.observation=scope;
        expect(mayObserve(s,'a',AppID.Launcher)).toBe(true);
        expect(mayObserve(s,'b',AppID.Launcher)).toBe(false);
        expect(mayObserve(s,'a',AppID.Chat)).toBe(false);
        expect(mayObserve({...s,active:[]},'a',AppID.Launcher)).toBe(false);
        expect(mayObserve({...s,muted:[AppID.Launcher]},'a',AppID.Launcher)).toBe(false);
        const row={id:'desktop_pet_v1',data:JSON.stringify(s)};
        expect(parsePets(exportActivityTextAsset(row)?.data).observation).toBeUndefined();
        expect(parsePets(withoutPetObservation(row).data).observation).toBeUndefined();
        expect(parsePets(row.data).observation).toEqual(scope);
    });
});
