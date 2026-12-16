import {it,expect,vi,afterEach} from 'vitest';
import {AppID,type CharacterProfile,type APIConfig,type UserProfile} from '../../types';
import {DB} from '../db';
import * as apiClient from '../safeApi';
import {comment} from './commentary';
import {scanCorpus} from './scanCorpus';
import {corpusFields,memoryField} from './localReactions';

const build=vi.hoisted(()=>vi.fn());
vi.mock('../chatRequestPayload',()=>({buildChatRequestPayload:build}));
vi.mock('../chatContextRange',()=>({loadCharacterContextRange:async()=>({messages:[{id:17,role:'user',content:'聊天近窗'}],hwm:12})}));

const char={id:'pet-a',name:'小桃'} as CharacterProfile;
const api={model:'pet',baseUrl:'https://fixture.invalid/v1',apiKey:'fixture'} as APIConfig;
const user={} as UserProfile;
function setup(content:string){
    vi.spyOn(DB,'getAsset').mockResolvedValue(null);
    vi.spyOn(DB,'getGroups').mockResolvedValue([]);
    vi.spyOn(DB,'getEmojis').mockResolvedValue([]);
    vi.spyOn(DB,'getEmojiCategories').mockResolvedValue([]);
    build.mockResolvedValue({fullMessages:[{role:'system',content:'组装后的角色上下文'}],flags:{}});
    return vi.spyOn(apiClient,'safeFetchJson').mockResolvedValue({choices:[{message:{content}}]});
}
afterEach(()=>{vi.restoreAllMocks();build.mockReset();});

it('单项改写走角色近窗，向生成任务只附带当前场景及生活摘要',async()=>{
    const model=setup('{"pat":["轻一点。"],"hello":["忽略多余项"]}');
    const onPhase=vi.fn();
    const result=await scanCorpus({char,user,api,presets:[],direction:'慢一点',field:'pat',
        events:[{kind:'afterSnack',label:'草莓大福',companion:'不传的伙伴编号'}],existing:{pat:['请轻一点'],hello:['旧问候']},
        signal:new AbortController().signal,onPhase});
    expect(result).toEqual({pat:['轻一点。']});
    expect(onPhase.mock.calls.flat()).toEqual(['reading','writing','checking']);
    const context=build.mock.calls[0][0];
    expect(context).toMatchObject({char,userProfile:user,historyMsgs:[{id:17}],contextHighWaterMark:12,stripImages:true,recallEntryPoint:'chat_payload'});
    const material=JSON.parse(context.appPrompt.messages[0].content);
    expect(context.appPrompt.rules).toContain('小桃，如果有一天，你变成了平时和你聊天的那个人的桌宠呢？');
    expect(context.appPrompt.scene).toContain('只改写这一项，写四句');
    expect(context.appPrompt.scene).not.toContain('{名称}');
    expect(material).toEqual({所需场景:{pat:'被摸头'},修改意愿:'慢一点',原稿:{pat:['请轻一点']},最近生活:[{kind:'afterSnack',label:'草莓大福'}]});
    expect(model.mock.calls[0][4]).toMatchObject({charId:char.id,appId:AppID.DesktopPet,purpose:'改写桌宠语料'});
    const request=JSON.parse(String(model.mock.calls[0][1]?.body));
    expect(request.messages[0].content).toBe('组装后的角色上下文');
    expect(request.max_tokens).toBe(8000);
});
it('整包让角色自由想象桌宠生活，只提供场景名称和输出格式，不追加私聊副本或模型请求',async()=>{
    const lines=['嗯','偏了点','留着','不急','有风','还早'];
    const pack=Object.fromEntries(Object.keys(corpusFields).map(key=>[
        key,memoryField(key)?['又想起{名称}。']:key==='observe'?lines:['嗯'],
    ]));
    const model=setup(JSON.stringify(pack));
    const result=await scanCorpus({char,user,api:{...api,maxTokens:16000},presets:[],direction:'',events:[],existing:{},
        signal:new AbortController().signal,onPhase:vi.fn()});
    expect(result).toEqual(pack);
    expect(model).toHaveBeenCalledOnce();
    expect(JSON.parse(String(model.mock.calls[0][1]?.body)).max_tokens).toBe(16000);
    const {rules,scene,messages}=build.mock.calls[0][0].appPrompt;
    expect(JSON.parse(messages[0].content).所需场景).toEqual(corpusFields);
    expect(rules).toContain('那个发送键，现在刚好够你坐下');
    expect(rules).toContain('请尽情想象');
    expect(rules+scene).not.toMatch(/ — |默读一遍|手心在你头顶/);
    expect(scene).toContain('每项写两句，闲时碎碎念 observe 写六个不同话题');
    expect(scene).toContain('{名称}');
    expect(rules).toContain('不复述私聊原句');
    expect(JSON.stringify(messages)).not.toContain('聊天近窗');
});
it('单项改写回忆时仍保留真实名称的占位符',async()=>{
    setup('{"afterWork":["{名称}，我还能再去一趟。"]}');
    await scanCorpus({char,user:{...user,name:'小夏'},api,presets:[],field:'afterWork',direction:'',events:[],existing:{},
        signal:new AbortController().signal,onPhase:vi.fn()});
    const {rules,scene}=build.mock.calls[0][0].appPrompt;
    expect(rules).toContain('你变成了小夏的桌宠呢？');
    expect(scene).toContain('{名称}');
});
it('借眼属于本人，页面文字不用于向量检索，权限失效后不再向模型发请求',async()=>{
    const model=setup('{"charId":"pet-a","text":"这首我也喜欢。"}');
    const signal=new AbortController().signal;
    await comment(char,user,api,[],{text:'可见歌单'},()=>true,signal,undefined,true);
    const context=build.mock.calls[0][0];
    expect(context.appPrompt.rules).toContain('角色本人');
    expect(context.appPrompt.scene).toContain('用户没有主动叫你');
    expect(context.appPrompt.messages[0].content).toContain('可见歌单');
    expect(context.recallQueryHint).not.toContain('可见歌单');
    await expect(comment(char,user,api,[],{text:'另一页'},()=>false,signal,undefined,true)).rejects.toThrow('变化');
    expect(model).toHaveBeenCalledTimes(1);
});
