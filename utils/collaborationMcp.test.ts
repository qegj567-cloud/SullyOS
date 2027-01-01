import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import * as mcp from './mcpClient';
import * as api from './safeApi';
import {runCollaborationTurn,summarizeCollaborationForMemory} from '../features/collaboration/engine';
import {buildMcpOpenAITools} from './mcpToolBridge';
import {isOutputLimitError} from './outputLimit';
import {readFailureAdvice} from './requestFailure';
import {describeGenerationError} from './generationRuns';

const profile={baseUrl:'https://model.example/v1',apiKey:'model-key',model:'test',temperature:.5,stream:true};
const messages=[{id:'u',sessionId:'s',role:'user' as const,content:'查看仓库里的 README',createdAt:1}];
const server=(id:string,charIds?:string[]):mcp.McpServerConfig=>({id,name:id,url:'https://tools.example/'+id,enabled:true,charIds,token:'tool-secret',updatedAt:1,tools:[{name:'read.file',description:'读取文件',inputSchema:{type:'object',properties:{path:{type:'string'}},required:['path']}}]});
const answer=(content:string)=>({choices:[{message:{role:'assistant',content}}]});
const native=(name:string,args='{"path":"README.md"}')=>({choices:[{message:{content:'我看看仓库。',tool_calls:[{id:'',type:'function',function:{name,arguments:args}}]}}]});
let request:ReturnType<typeof vi.spyOn>,tool:ReturnType<typeof vi.spyOn>;
beforeEach(()=>{localStorage.removeItem('aetheros.mcp.servers');mcp.setMcpUseNativeTools(true);mcp.saveMcpServers([server('github',['char-a'])]);request=vi.spyOn(api,'safeFetchJson');tool=vi.spyOn(mcp,'callMcpTool').mockResolvedValue({success:true,data:{text:'README 内容来自工具'}});});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
const turn=(extra={})=>runCollaborationTurn({profile,contextSnapshot:'当前协同任务',messages,characterId:'char-a',userName:'用户',...extra});
const body=(index:number)=>JSON.parse(request.mock.calls[index][1].body);
const name=()=>buildMcpOpenAITools('char-a').tools[0].function.name;

it('executes real mapped tools, returns linked results, and only exposes the final reply',async()=>{
 mcp.saveMcpServers([server('github',['char-a']),server('private',['char-b']),{...server('off'),enabled:false}]);
 const delta=vi.fn(),status=vi.fn(),abort=new AbortController();request.mockResolvedValueOnce(native(name())).mockResolvedValueOnce(answer('读到了 README。'));
 const reply=await turn({onDelta:delta,onStatus:status,thinkingEnabled:true,signal:abort.signal});
 expect(reply.content).toBe('读到了 README。');expect(body(0).tools).toHaveLength(1);expect(body(0).thinking).toBeUndefined();expect(JSON.stringify(body(0))).not.toContain('tool-secret');
 expect(tool).toHaveBeenCalledWith(expect.objectContaining({id:'github'}),'read.file',{path:'README.md'},abort.signal);
 const history=body(1).messages,result=history.find((m:any)=>m.role==='tool');expect(result.name).toBe(name());expect(result.tool_call_id).toBeTruthy();expect(result.content).toContain('README 内容来自工具');
 expect(delta.mock.calls).toEqual([['读到了 README。']]);expect(request.mock.calls[0][5]).toBeUndefined();expect(status).toHaveBeenCalledWith(expect.stringContaining('github'));
});
it('sends the configured reasoning effort alongside tools only when the model takes both',async()=>{
 for(const [model,reasoningEffort,sent] of [['gemini-3.8-flash','low','low'],['deepseek-chat','low',undefined],['gpt-5.6-sol','high',undefined],['gpt-5.6-sol','min','none']] as const){
  request.mockClear();request.mockResolvedValueOnce(native(name())).mockResolvedValueOnce(answer('读完了。'));
  await turn({profile:{...profile,model,reasoningEffort}});
  for(const index of [0,1]){expect(body(index).tools).toHaveLength(1);expect(body(index).reasoning_effort).toBe(sent);}
 }
});
it('never sends the local inline_thinking field back to the API',async()=>{
 const first:any=native(name());first.choices[0].message.inline_thinking='先查资料';
 request.mockResolvedValueOnce(first).mockResolvedValueOnce(answer('读完了。'));
 await turn();expect(JSON.stringify(body(1))).not.toMatch(/inline_thinking|先查资料/);
});
it('supports text compatibility mode without probing native tools first',async()=>{
 mcp.setMcpUseNativeTools(false);request.mockResolvedValueOnce(answer(`${name()}({"path":"README.md"})`)).mockResolvedValueOnce(answer('读取成功。'));
 await turn();expect(body(0).tools).toBeUndefined();expect(JSON.stringify(body(0))).toContain('MCP 兼容模式');expect(tool).toHaveBeenCalledOnce();expect(JSON.stringify(body(1))).toContain('README 内容来自工具');
});
it('falls back once when the API rejects tools',async()=>{
 request.mockRejectedValueOnce(new Error('HTTP 400 unsupported tools')).mockResolvedValueOnce(answer(`${name()}({"path":"README.md"})`)).mockResolvedValueOnce(answer('已读到内容。'));
 await turn();expect(body(0).tools).toHaveLength(1);expect(body(1).tools).toBeUndefined();expect(tool).toHaveBeenCalledOnce();
});
it('never executes invalid arguments or an unknown tool',async()=>{
 request.mockResolvedValueOnce(native(name(),'{broken')).mockResolvedValueOnce(native('not_enabled')).mockResolvedValueOnce(answer('无法读取。'));
 await turn();expect(tool).not.toHaveBeenCalled();expect(JSON.stringify(body(1))).toContain('有效的 JSON');expect(JSON.stringify(body(2))).toContain('未知或未授权');
});
it('reports tool failure back to the model instead of claiming success',async()=>{
 tool.mockResolvedValueOnce({success:false,error:'服务器拒绝访问'});request.mockResolvedValueOnce(native(name())).mockResolvedValueOnce(answer('服务器拒绝访问。'));
 expect((await turn()).content).toBe('服务器拒绝访问。');expect(JSON.stringify(body(1))).toContain('失败：服务器拒绝访问');
});
it('stops immediately after cancellation during a tool call with no follow-up model request',async()=>{
 const abort=new AbortController();request.mockResolvedValueOnce(native(name()));tool.mockImplementationOnce(async()=>{abort.abort(new DOMException('stop','AbortError'));return {success:true,data:'late'};});
 await expect(turn({signal:abort.signal})).rejects.toMatchObject({name:'AbortError'});expect(request).toHaveBeenCalledOnce();
});
it('does not reexecute identical requests in stalled rounds',async()=>{
 request.mockResolvedValueOnce(native(name())).mockResolvedValueOnce(native(name())).mockResolvedValueOnce(native(name())).mockResolvedValueOnce(answer('已根据第一次返回完成。'));
 await turn();expect(tool).toHaveBeenCalledOnce();expect(request).toHaveBeenCalledTimes(4);expect(body(3).tools).toBeUndefined();
});
it('preserves ordinary streaming and thinking when no tools are available for the character',async()=>{
 request.mockResolvedValueOnce(answer('正常回复'));const delta=vi.fn();await turn({characterId:'char-b',thinkingEnabled:true,onDelta:delta});
 expect(body(0).tools).toBeUndefined();expect(body(0).thinking).toBeTruthy();expect(request.mock.calls[0][5]).toBeTruthy();expect(tool).not.toHaveBeenCalled();
});
it('caps progressing calls and refuses to deliver another call as a completed answer',async()=>{
 let index=0;request.mockImplementation(async()=>native(name(),JSON.stringify({path:`file-${index++}`})));
 await expect(turn()).rejects.toThrow('工具调用已达到');expect(tool).toHaveBeenCalledTimes(12);expect(request).toHaveBeenCalledTimes(13);
});
it('配了推理强度时按那一档发，不再发固定的三件套；没配、或带着 MCP 工具时照旧',async()=>{
 const claude={...profile,model:'claude-sonnet-4-6'},high={...claude,reasoningEffort:'high'};
 const three={thinking:{type:'enabled',budget_tokens:4000},reasoning_effort:'medium',extra_body:{thinking:{type:'enabled',budget_tokens:4000}}};
 request.mockResolvedValue(answer('好。'));
 await turn({profile:high,thinkingEnabled:true});expect(body(0)).not.toHaveProperty('reasoning_effort');
 mcp.saveMcpServers([]);
 await turn({profile:claude,thinkingEnabled:true});expect(body(1)).toMatchObject({model:'claude-sonnet-4-6-thinking',...three});
 await turn({profile:high,thinkingEnabled:true});expect(body(2)).toMatchObject({model:'claude-sonnet-4-6-thinking',reasoning_effort:'high'});
 for(const key of ['thinking','extra_body','temperature'])expect(body(2)).not.toHaveProperty(key);
 await turn({profile:high});expect(body(3)).toMatchObject({model:'claude-sonnet-4-6',reasoning_effort:'high'});
 await turn({profile:claude});expect(Object.keys(body(4))).toEqual(['model','messages','temperature','stream']);
});
it('does not execute tool-like private reasoning',async()=>{
 request.mockResolvedValueOnce({choices:[{message:{content:'这个任务不需要查工具。',reasoning_content:`${name()}({"path":"README.md"})`}}]});
 await turn();expect(tool).not.toHaveBeenCalled();
});
it('runs the real SSE parser and MCP handshake/call transport end to end',async()=>{
 request.mockRestore();tool.mockRestore();mcp.saveMcpServers([server('transport',['char-a'])]);
 const rpc:string[]=[],models:any[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:any,init:any)=>{
  const payload=JSON.parse(init.body);
  if(String(url).includes('tools.example')){
   rpc.push(payload.method);
   if(payload.method==='notifications/initialized')return new Response(null,{status:202});
   expect(init.signal).toBeTruthy();
   const result=payload.method==='initialize'?{protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'mock',version:'1'}}:{content:[{type:'text',text:'transport-readme-proof'}]};
   return new Response(JSON.stringify({jsonrpc:'2.0',id:payload.id,result}),{headers:{'Content-Type':'application/json','Mcp-Session-Id':'collab-test-session'}});
  }
  models.push(payload);
  if(models.length===1){
   const chunks=[{choices:[{delta:{tool_calls:[{index:0,id:'sse-call',type:'function',function:{name:name(),arguments:'{"path":'}}]}}]},{choices:[{delta:{tool_calls:[{index:0,function:{arguments:'"README.md"}'}}]},finish_reason:'tool_calls'}]}];
   return new Response(chunks.map(c=>'data: '+JSON.stringify(c)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  }
  expect(payload.messages.find((m:any)=>m.role==='tool').content).toContain('transport-readme-proof');
  return new Response(JSON.stringify(answer('真实工具返回已收到。')),{headers:{'Content-Type':'application/json'}});
 }));
 expect((await turn({signal:new AbortController().signal})).content).toBe('真实工具返回已收到。');
 expect(rpc).toEqual(['initialize','notifications/initialized','tools/call']);expect(models).toHaveLength(2);
});

const appBlock=(close='\n```')=>`做好了。\n\n\`\`\`sully-artifact\nkind: custom-app\ntitle: 搜索\n---\n{"id":"finder"}\n--- app.js ---\n${name()}({"path":"from-source"})${close}`;
it('作品源码里和工具同名的调用不执行，带着作品的回复照常交付；没收尾的作品块也一样',async()=>{
 mcp.setMcpUseNativeTools(false);
 for(const content of [appBlock(),appBlock('')]){
  request.mockClear();request.mockResolvedValue(answer(content));
  expect((await turn()).content).toBe(content.trim());expect(tool).not.toHaveBeenCalled();expect(request).toHaveBeenCalledOnce();
 }
});
it('兼容模式下作品块之外真正的工具调用仍会执行',async()=>{
 mcp.setMcpUseNativeTools(false);
 request.mockResolvedValueOnce(answer(`${name()}({"path":"README.md"})\n\n${appBlock()}`)).mockResolvedValueOnce(answer('读完了。'));
 await turn();expect(tool).toHaveBeenCalledOnce();expect(tool.mock.calls[0][2]).toEqual({path:'README.md'});
});
it('温度填 0 就发 0；没有这一项时用 0.7',async()=>{
 mcp.saveMcpServers([]);request.mockResolvedValue(answer('好。'));
 await turn({profile:{...profile,temperature:0}});expect(body(0).temperature).toBe(0);
 await turn({profile:{...profile,temperature:undefined}});expect(body(1).temperature).toBe(.7);
});
it('输出上限只认协同自己的「单次最大输出」：不足 8000 按 8000，接口配置里的上限不起作用',async()=>{
 mcp.saveMcpServers([]);request.mockResolvedValue(answer('好。'));
 const native={...profile,baseUrl:'https://api.anthropic.com/v1/messages',model:'claude-sonnet-4-6'};
 const limit=async(api:object,options={})=>{request.mockClear();await turn({profile:api,...options});return body(0).max_tokens;};
 for(const api of [profile,native]){
  expect(await limit(api,{maxOutputTokens:2000})).toBe(8000);expect(await limit(api,{maxOutputTokens:32000})).toBe(32000);
 }
 // 留空：原生接口按型号给，其他接口不带；旧设置里留下的 maxTokens 不再读
 for(const source of ['chat','preset','custom']){
  expect(await limit({...native,maxTokens:2000,source})).toBe(64000);expect(await limit({...profile,maxTokens:2000,source})).toBeUndefined();
 }
 expect(await limit({...native,stream:false})).toBe(16000);expect(await limit({...native,model:'some-relay-model'})).toBe(8000);
});
it('Anthropic 原生接口开思考不给模型名加后缀；思考额度按发出的上限折算，不带上限时照旧',async()=>{
 mcp.saveMcpServers([]);request.mockResolvedValue(answer('好。'));
 const claude={...profile,model:'claude-sonnet-4-6'};
 await turn({profile:{...claude,baseUrl:'https://api.anthropic.com/v1/messages'},thinkingEnabled:true});expect(body(0).model).toBe('claude-sonnet-4-6');
 await turn({profile:claude,thinkingEnabled:true,maxOutputTokens:2000});expect(body(1)).toMatchObject({model:'claude-sonnet-4-6-thinking',max_tokens:8000,thinking:{budget_tokens:4000}});
 await turn({profile:claude,thinkingEnabled:true});expect(body(2)).not.toHaveProperty('max_tokens');expect(body(2).thinking.budget_tokens).toBe(4000);
});
it('归档总结达到上限时说明上限是固定的，不让用户去调对它不起作用的设置',async()=>{
 request.mockRestore();
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:''}}]}),{headers:{'Content-Type':'application/json'}})));
 const error=await summarizeCollaborationForMemory({profile:{...profile,source:'custom'} as any,characterName:'阿澈',userName:'小明',sessionTitle:'任务',messages}).catch((e:unknown)=>e);
 const {action}=describeGenerationError(error)!;
 expect(action).toContain('思考');expect((error as Error).message).toContain('此功能的上限是固定的');
 for(const text of [action,(error as Error).message]){expect(text).not.toContain('最大生成 Token');expect(text).not.toContain('单次最大输出');}
});
it('归档总结不带上限，也不读接口配置里的上限',async()=>{
 request.mockResolvedValue(answer('我们一起做了一份文件。'));
 await summarizeCollaborationForMemory({profile:{...profile,maxTokens:2000,source:'custom'} as any,characterName:'阿澈',userName:'小明',sessionTitle:'任务',messages});
 expect(body(0)).not.toHaveProperty('max_tokens');
});
it('没写完的回复带上标记；一个字都没写出来时，提示指向协同自己的设置',async()=>{
 mcp.saveMcpServers([]);
 request.mockResolvedValueOnce({choices:[{finish_reason:'length',message:{content:'写到一半'}}]});
 expect(await turn()).toMatchObject({content:'写到一半',truncated:true});
 request.mockResolvedValueOnce(answer('写完了'));expect(await turn()).not.toHaveProperty('truncated');
});
it('输出上限的提示按请求上写的归属说去处：没写出正文、服务商嫌太大都指向「单次最大输出」，失败照常留日志',async()=>{
 mcp.saveMcpServers([]);request.mockRestore();
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:''}}]}),{headers:{'Content-Type':'application/json'}})));
 const error:any=await turn({profile:{...profile,stream:false}}).catch((e:unknown)=>e);
 expect(isOutputLimitError(error)).toBe(true);expect(error.limitOwner).toBe('collaboration');
 expect(readFailureAdvice(error)).toBeUndefined(); // 带着它会被当成已经写进日志
 const shown=describeGenerationError(error)!;expect(shown.title).toContain('输出上限（max_tokens）太小');expect(shown.action).toContain('单次最大输出');expect(shown.action).not.toContain('最大生成 Token');
 expect((vi.mocked(fetch).mock.calls[0][1] as any).__sullyMeta).toMatchObject({appId:'collaboration',outputLimitOwner:'collaboration'});
});
