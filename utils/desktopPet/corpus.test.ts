import {describe,it,expect,vi} from 'vitest';
import {AppID,type APIConfig,type CharacterProfile,type UserProfile} from '../../types';
import {DB} from '../db';
import * as apiClient from '../safeApi';
import {emptyPets,feed,parsePets,togglePet,settle} from './state';
import {writeReturnNote} from './returnNote';
import {parsePack,scanCorpus} from './scanCorpus';
import {corpusFields,cardField,localReaction,recentExperiences,memoryField} from './localReactions';
import {depart,postcardNote} from './raising';
import {LANDMARKS} from './islands';
import {mayObserve,parseObservation,observationDelay} from './observation';
import {withoutPetObservation,exportActivityTextAsset} from '../activityBackup';

vi.mock('./petSubscription',async original=>({...await original<object>(),notifyPetChange:vi.fn()}));

describe('桌宠语料与借眼',()=>{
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
