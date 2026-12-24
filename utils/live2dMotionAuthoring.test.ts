import { afterEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig } from '../types';
import { generateLive2DMotion, Live2DMotionClarification, type AuthoringParameter } from './live2dMotionAuthoring';
import { compactPreviousAction, compileMotionPlan } from './live2dMotionPlan';
import { createAuthoredMotionRuntime } from './live2dAuthoredMotionRuntime';
import { safeFetchJson } from './safeApi';
import authoringGuide from '../skills/live2d-motion-authoring/SKILL.md?raw';

vi.mock('./safeApi', async original => ({
  ...await original<typeof import('./safeApi')>(), safeFetchJson: vi.fn(),
}));
const api = {baseUrl:'https://main.test/v1',apiKey:'main',model:'main-model'} as APIConfig;
const character = {id:'char-secret',name:'name-secret'};
const head = {id:'ParamAngleY',min:-20,defaultValue:4,max:10,physicsInput:true,physicsOutput:false};
const left = {id:'ParamEyeLOpen',min:0,defaultValue:1,max:1,automatic:['EyeBlink']};
const options = {request:'轻轻点一下头',apiConfig:api,character,parameters:[head,left]};
const map = new Map([head,left].map(p => [p.id,p]));
const plan = {name:'点头',duration:2,loop:false,tracks:[{id:head.id,keys:[[0,0],[.2,.5],[.45,-.5],[.55,-.5],[1,0]]}]};
const send = (content:unknown, finish_reason='stop') => ({choices:[{finish_reason,message:{content:typeof content === 'string' ? content : JSON.stringify(content)}}]});
const fetchMock = vi.mocked(safeFetchJson);
const payload = (i=0) => JSON.parse(String(fetchMock.mock.calls[i][1].body));
const input = (i=0) => JSON.parse(payload(i).messages.at(-1).content);
afterEach(() => vi.resetAllMocks());

describe('一句话编排 Live2D 动作', () => {
  it('使用副 API、实际角色本地记账，按非对称默认值换算并独立计算 Cubism 计数', async () => {
    fetchMock.mockResolvedValue(send({...plan,tracks:[...plan.tracks,{id:left.id,keys:[[0,0],[.3,-1],[1,0]]}]}));
    const extra = { physicsOutput:true, id:'ParamHairAngleY',name:'hair-secret',min:-1,max:1,defaultValue:0 };
    const duplicate = { id:'ParamArbitrary',name:'手部',min:-1,max:1,defaultValue:0 };
    const parameters = [...options.parameters,extra,duplicate,{...duplicate,physicsOutput:true},
      {...left,id:'Param41',name:'123'}, {...left,id:'Param42',defaultValue:NaN}, {...left,id:'Param43',name:'URL fixture'}, {...left,id:'Part4',name:'ArtMesh100'}];
    const action = await generateLive2DMotion({...options,parameters,apiConfig:{...api,emotionApi:{baseUrl:'https://aux.test/v1',apiKey:'aux',model:'aux-model'}}});
    expect(action.motion.Curves[0]).toEqual({Target:'Parameter',Id:head.id,Segments:[0,4,0,.4,7,0,.9,-8,0,1.1,-8,0,2,4]});
    expect(action.motion.Curves[1].Segments).toEqual([0,1,0,.6,0,0,2,1]);
    expect(action.motion.Meta).toMatchObject({Duration:2,Fps:30,CurveCount:2,TotalPointCount:8,TotalSegmentCount:6,UserDataCount:0,TotalUserDataSize:0});
    const [url,,retries,timeout,meta] = fetchMock.mock.calls[0];
    expect(url).toBe('https://aux.test/v1/chat/completions');
    expect(payload().model).toBe('aux-model');
    expect(retries).toBe(0); expect(timeout).toBe(60_000);
    expect(meta).toMatchObject({appId:'call',charId:character.id,charName:character.name,purpose:'制作 Live2D 动作'});
    expect(input().parameters).toContainEqual(head);
    for (const secret of [...Object.values(character),'hair-secret','ParamHairAngleY','ParamArbitrary','Param41','Param42','Part4']) {
      expect(JSON.stringify(payload().messages)).not.toContain(secret);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('反解成品为上一版，修订还原时间和单侧幅度，旧动作保持原值', async () => {
    const previous = compileMotionPlan(plan,map);
    const snapshot = JSON.stringify(previous);
    fetchMock.mockResolvedValue(send({...plan,name:'慢慢点头',duration:3.2}));
    const result = await generateLive2DMotion({...options,request:'只放慢一点',previous});
    expect(input().previous).toEqual(plan);
    expect(input().parameters.map((p:AuthoringParameter) => p.id)).toContain(head.id);
    expect(result.motion.Curves[0].Segments.at(-2)).toBe(3.2);
    expect(JSON.stringify(previous)).toBe(snapshot);
    expect(fetchMock.mock.calls[0][0]).toBe('https://main.test/v1/chat/completions');
    expect(() => compactPreviousAction(previous,new Map())).toThrow('不匹配');
  });
  it('复杂动作直接复用随包手册的相关配方与组合技巧，后续连续修订只带最近可播版本', async () => {
    const line = (name:string) => authoringGuide.split(/\r?\n/).find(row => row.startsWith('| ' + name + ' ·'))!;
    fetchMock.mockResolvedValueOnce(send(plan)).mockResolvedValueOnce(send({...plan,name:'变慢的点头',duration:3})).mockResolvedValueOnce(send({...plan,name:'再轻一点',duration:3}));
    const first = await generateLive2DMotion({...options,request:'先惊讶，再疑惑地歪头，最后点头'});
    const guide = payload().messages[0].content as string;
    for (const recipe of ['点头','惊讶','疑惑','歪头']) expect(guide).toContain(line(recipe));
    expect(guide).toContain('在约 0.45 秒让一眉落回');
    expect(guide).not.toContain(line('生气'));
    expect(guide).not.toContain('文件夹');
    expect(guide.length).toBeLessThan(3500);
    const second = await generateLive2DMotion({...options,request:'放慢一点',previous:first});
    await generateLive2DMotion({...options,request:'再轻一点',previous:second});
    expect(input(2).previous).toMatchObject({name:'变慢的点头',duration:3});
    expect(payload(2).messages).toHaveLength(2);
  });
  it.each([
    ['时间倒序',[[0,0],[.5,.5],[.4,-.4],[1,0]]],
    ['越界幅度',[[0,0],[.5,-1.1],[1,0]]],
    ['数值类型错误',[[0,0],[.5,'1'],[1,0]]],
    ['缺少终点',[[0,0],[.5,.2]]],
    ['停在非默认值',[[0,0],[1,.4]]],
    ['全程恒定',[[0,0],[.5,0],[1,0]]],
    ['无可辨变化',[[0,0],[.5,1e-20],[1,0]]],
  ])('拒绝%s', (_label, keys) => {
    expect(() => compileMotionPlan({...plan,tracks:[{id:head.id,keys}]},map)).toThrow();
  });
  it('排除伪造、重复、零行程方向与值/速度不连续的循环，接受平稳接缝', () => {
    const one = (id:string, keys:number[][], loop=false) => compileMotionPlan({...plan,loop,tracks:[{id,keys}]},map);
    expect(() => one('ParamAngleYX',plan.tracks[0].keys)).toThrow('参数');
    expect(() => one(left.id,[[0,0],[.3,.2],[1,0]])).toThrow('行程');
    expect(() => compileMotionPlan({...plan,tracks:[...plan.tracks,...plan.tracks]},map)).toThrow('多条');
    expect(() => one(head.id,[[0,0],[.2,.4],[1,-.1]],true)).toThrow('循环');
    expect(() => one(head.id,[[0,0],[.5,.4],[1,0]],true)).toThrow('循环');
    const keys = [[0,0],[.1,0],[.5,-.25],[.9,0],[1,0]];
    expect(one(head.id,keys,true).motion.Meta).toMatchObject({Loop:true,FadeInTime:0,FadeOutTime:0});
  });
  it('完整回复校验失败自动修一次，同一用途保留原始意图，修订失败仍保留上一版', async () => {
    const previous = compileMotionPlan(plan,map);
    const snapshot = JSON.stringify(previous);
    fetchMock.mockResolvedValueOnce(send({...plan,tracks:[{id:'invented',keys:[]}]})).mockResolvedValueOnce(send(plan));
    await expect(generateLive2DMotion({...options,previous})).resolves.toEqual(previous);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(input(1).repair.reason).toContain('参数');
    expect(input(1).repair.candidate).toEqual({name:'点头',duration:2,loop:false,tracks:[{id:null,keys:[]}]});
    expect(input(1).previous).toEqual(plan);
    expect(fetchMock.mock.calls[0][4]).toEqual(fetchMock.mock.calls[1][4]);
    fetchMock.mockClear();
    fetchMock.mockResolvedValue(send('这是一段不合法的 JSON'));
    await expect(generateLive2DMotion({...options,previous})).rejects.toThrow('动作方案格式有误');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // 模型要能看出上一轮错在格式，而不是动作内容不够
    expect(input(1).repair.reason).toContain('JSON');
    expect(JSON.stringify(previous)).toBe(snapshot);
  });
  it('正常追问保留原始意图，用户只用回答左右，不自动发起修复', async () => {
    const question = '你希望角色朝哪一侧看？';
    fetchMock.mockResolvedValueOnce(send({question})).mockResolvedValueOnce(send(plan));
    await expect(generateLive2DMotion(options)).rejects.toBeInstanceOf(Live2DMotionClarification);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await generateLive2DMotion({...options,clarification:{request:options.request,question},request:'左边'});
    expect(input(1)).toMatchObject({request:'左边',clarification:{request:options.request,question}});
    expect(input(1)).not.toHaveProperty('repair');
  });
  it('没有可用证据时本地说明；网络、截断及中止不消耗第二次请求', async () => {
    const data = [{...head,id:'Param1'},{...head,id:'Param10'}];
    await expect(generateLive2DMotion({...options,parameters:data})).rejects.toBeInstanceOf(Live2DMotionClarification);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(send({question:'确认方向？'}));
    await expect(generateLive2DMotion({...options,parameters:data,request:'Param10 增大时是抬手，Param1 不清楚'})).rejects.toBeInstanceOf(Live2DMotionClarification);
    expect(input().parameters.map((p:AuthoringParameter) => p.id)).toEqual(['Param10']);
    fetchMock.mockClear();
    fetchMock.mockRejectedValueOnce(new Error('网络断开'));
    await expect(generateLive2DMotion(options)).rejects.toThrow('网络断开');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(send('{"name":','length'));
    await expect(generateLive2DMotion(options)).rejects.toThrow('完整');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const ac = new AbortController();
    fetchMock.mockClear();
    fetchMock.mockImplementationOnce(async (_url, init) => { expect(init.signal).toBe(ac.signal); ac.abort(); return send('broken'); });
    await expect(generateLive2DMotion({...options,signal:ac.signal})).rejects.toMatchObject({name:'AbortError'});
    await expect(generateLive2DMotion({...options,signal:ac.signal})).rejects.toMatchObject({name:'AbortError'});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('大模型优先保留旧轨、用户点名的远端自定义参数和相关标准通道', async () => {
    const previous = compileMotionPlan(plan,map);
    const extras = Array.from({length:1000},(_,i) => ({...head,id:'CustomOrnament'+i,name:'挂饰'+i}));
    const tail = {...head,id:'Param12345',name:'尾灯亮度控制'};
    fetchMock.mockResolvedValue(send(plan));
    await generateLive2DMotion({...options,request:'把尾灯和点头错开',previous,parameters:[...extras,tail,head]});
    const rows = input().parameters as AuthoringParameter[];
    expect(input().catalog).toEqual({eligible:1002,sent:rows.length});
    expect(rows.length).toBeLessThanOrEqual(160);
    expect(rows.some(row => row.id === head.id)).toBe(true);
    expect(rows.some(row => row.id === tail.id)).toBe(true);
    expect(JSON.stringify(rows).length).toBeLessThanOrEqual(22_001);
  });
  it('没有显示名时保留标准笑眼和呼吸参数，生成结果能直接进入引擎动作注册接口', async () => {
    const smile = {...left,id:'ParamEyeLSmile',defaultValue:0,automatic:[]};
    const breath = {...smile,id:'ParamBreath'};
    const extra = Array.from({length:240}, (_,i) => ({...smile,id:'ParamEyeLOpenLayer'+i}));
    const keys = [[0,0],[.1,0],[.5,.25],[.9,0],[1,0]];
    fetchMock.mockResolvedValue(send({name:'笑眼呼吸',duration:4,loop:true,tracks:[{id:smile.id,keys},{id:breath.id,keys}]}));
    const {name,motion} = await generateLive2DMotion({...options,request:'笑眼搭配呼吸循环',parameters:[...extra,smile,breath]});
    expect(motion.Meta).toMatchObject({CurveCount:2,TotalSegmentCount:8,TotalPointCount:10});
    const createMotion = vi.fn((_bytes:ArrayBuffer,_group:string,_definition:{File:string}) => ({release:vi.fn()}));
    const runtime = createAuthoredMotionRuntime({motionManager:{
      definitions:{}, motionGroups:{}, state:{isActive:() => false}, stopAllMotions:vi.fn(), createMotion,
    }});
    expect(runtime.locate({id:'breathing',name,kind:'motion',source:'custom',file:'',tags:[],permission:'manual',authoredMotion:motion})?.index).toBe(0);
    expect(JSON.parse(new TextDecoder().decode(createMotion.mock.calls[0][0]))).toEqual(motion);
    runtime.dispose();
  });
});
