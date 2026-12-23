import {afterEach,expect,it,vi} from 'vitest';
import type {APIConfig} from '../../types';
import {nightRequest,type WriterInput} from './fifthWriter';
import {letterTask,scheduleFor} from './fifthScript';

afterEach(()=>vi.unstubAllGlobals());
it.each([
    [undefined, undefined, 16384],
    [32768, undefined, 32768],
    [8000, 24000, 24000],
    [32768, 4096, 4096],
] as const)('新旧票回信使用有效输出额度，全局 %s、角色 %s',async(global,own,expected)=>{
    const sent:number[]=[];
    vi.stubGlobal('fetch',async(_:string,init:RequestInit)=>{
        sent.push(JSON.parse(String(init.body)).max_tokens);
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
        await nightRequest(input,schedule.letter,letterTask,'写信',new AbortController().signal,schedule);
        await nightRequest(input,schedule.window,'烟花','祝福',new AbortController().signal,schedule);
    }
    expect(sent).toEqual([expected,2400,expected,2400]);
});
