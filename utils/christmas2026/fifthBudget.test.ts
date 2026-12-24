import {afterEach,expect,it,vi} from 'vitest';
import type {APIConfig} from '../../types';
import {nightRequest,type WriterInput} from './fifthWriter';
import {batchTask,casting,letterTask,scheduleFor} from './fifthScript';

afterEach(()=>vi.unstubAllGlobals());
it.each([
    [undefined, undefined, undefined],
    [32768, undefined, 32768],
    [8000, 24000, 24000],
    [32768, 4096, 4096],
] as const)('各步请求不再人为设限或强压输出，按用户配置原样发送（全局 %s、角色 %s）',async(global,own,expected)=>{
    const bodies:Array<Record<string,unknown>>=[];
    vi.stubGlobal('fetch',async(_:string,init:RequestInit)=>{
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({choices:[{message:{content:'{"letter":"晚安。"}'}}]}),
            {headers:{'content-type':'application/json'}});
    });
    const api={apiKey:'fake',model:'fake',baseUrl:'https://example.invalid/v1'};
    const input:WriterInput={
        globalApi:{...api,maxTokens:global} as APIConfig,
        char:{id:'a',name:'灯',avatar:'',description:'',systemPrompt:'',memories:[],
            dialogueApi:own?{...api,maxTokens:own}:undefined},
        user:{name:'星',avatar:'',bio:''},confirm:async()=>true,
    };
    for(const schedule of [scheduleFor(),scheduleFor({})]){
        await nightRequest(input,schedule.first,batchTask(['shop'],true,'material'),{},new AbortController().signal,schedule);
        await nightRequest(input,1,casting,{},new AbortController().signal,schedule);
        await nightRequest(input,schedule.letter,letterTask,'写信',new AbortController().signal,schedule);
        await nightRequest(input,schedule.window,'烟花','祝福',new AbortController().signal,schedule);
    }
    expect(bodies).toHaveLength(8);
    for(const body of bodies){
        if(expected===undefined)expect('max_tokens' in body).toBe(false);
        else expect(body.max_tokens).toBe(expected);
        expect(JSON.stringify(body.messages)).not.toContain('本轮输出较短，覆盖以上字数建议');
    }
});
