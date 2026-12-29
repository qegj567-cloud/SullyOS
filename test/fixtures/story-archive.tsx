import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import StoryArchivePanel from '../../components/date/story/StoryArchivePanel';
import {StoryTheaterThemeProvider} from '../../components/date/story/StoryTheaterTheme';
import {DB} from '../../utils/db';
import {MemoryNodeDB} from '../../utils/memoryPalace/db';
import {createStoryTheaterDraft} from '../../utils/storyTheater';
import type {CharacterProfile,StoryTheaterEntry} from '../../types';
if(location.port!=='5191')throw Error('请使用独立验收端口 5191');
const original=window.fetch.bind(window);
const requests={extractions:0,embeddings:0};
window.fetch=async(input,init)=>{
 const url=String(input);
 if(!url.includes('/__story_memory_mock'))return original(input,init);
 const body=JSON.parse(String(init?.body));
 let result;
 if(url.endsWith('/embeddings')){
  requests.embeddings++;
  const items=Array.isArray(body.input)?body.input:[body.input];
  result={data:items.map((_,index)=>({index,embedding:[1,0,0,0]}))};
 }else if(url.endsWith('/chat/completions')){
  requests.extractions++;
  const actor=body.messages[0].content.startsWith('你是 阿泽')?'阿泽':'小北';
  const content=actor==='阿泽'&&body.messages.at(-1).content.includes('末班车')?'我在车站借给小雨外套，约好一起走回家。'
   :actor==='小北'&&body.messages.at(-1).content.includes('咖啡馆')?'我还了书，和小雨聊起书里的结尾。':'';
  const memories=content?[{content,room:'living_room',importance:6,tags:['回忆'],mood:'neutral'}]:[];
  result={choices:[{message:{content:JSON.stringify(memories)},finish_reason:'stop'}]};
 }else throw new Error('验收页收到不支持的模拟 API 请求');
 return new Response(JSON.stringify(result),{headers:{'Content-Type':'application/json'}});
};
function App(){
 const [entry,setEntry]=useState<StoryTheaterEntry>(),[report,setReport]=useState('本页使用演示数据，所有请求都在本地模拟。');
 const [characters]=useState(()=>[{id:'qa-story-palace',name:'阿泽',memoryPalaceEnabled:true,memories:[],hideBeforeMessageId:70},{id:'qa-story-neural',name:'小北',memoryPalaceEnabled:false,memories:[]}] as unknown as CharacterProfile[]);
 const config={baseUrl:location.origin+'/__story_memory_mock',apiKey:'demo',model:'demo',dimensions:4};
 useEffect(()=>{void(async()=>{
  const old=(await DB.getStoryTheaters()).find(e=>e.id==='qa-story-memory');
  if(old){setEntry(old);return;}
  for(const c of characters)await DB.saveCharacter(c);
  localStorage.setItem('mp_lastMsgId_qa-story-palace','60');
  const next={...createStoryTheaterDraft(),id:'qa-story-memory',title:'雨夜车站',characterIds:characters.map(c=>c.id),writesToCharacterMemory:false,archives:[{id:'qa-box-one',strategy:'summary' as const,fromMessageId:1,toMessageId:35,messageCount:35,createdAt:1,summary:'小雨和阿泽错过了末班车。雨势太大，他们在车站等了一会儿。阿泽借给小雨外套，两人约定等雨变小后一起走回家。小北没有参加这段经历。'},{id:'qa-box-two',strategy:'summary' as const,fromMessageId:36,toMessageId:70,messageCount:35,createdAt:2,summary:'第二天，小北来归还借走的书。小雨与他在咖啡馆聊起了书里的结尾，阿泽此时并不在场。'}]};
  await DB.saveStoryTheater(next);setEntry(next);
 })();},[]);
 const inspect=async()=>{
  const cast=await Promise.all(characters.map(c=>DB.getCharacter(c.id)));
  const nodes=await MemoryNodeDB.getByCharId(characters[0].id);
  const story=(await DB.getStoryTheaters()).find(e=>e.id==='qa-story-memory');
  setReport(JSON.stringify({mockRequests:requests,chatWatermark:localStorage.getItem('mp_lastMsgId_qa-story-palace'),
   hiddenThrough:cast[0]?.hideBeforeMessageId,palace:nodes.map(n=>({content:n.content,date:new Date(n.createdAt).toLocaleDateString()})),
   neural:cast.map(c=>({name:c?.name,memories:c?.memories})),
   receipts:story?.archives.map(a=>({id:a.id,memories:a.memoryConversions,notes:a.creationNotes}))},null,2));
 };
 const os={theme:{},characters,userProfile:{name:'小雨'},apiConfig:config,memoryPalaceConfig:{lightLLM:config,embedding:config},remoteVectorConfig:{enabled:false},addToast:(s:string)=>setReport(s),registerBackHandler:()=>()=>{}} as any;
 return <OSPreviewProvider value={os}><div className='qa-layout'><div className='qa-phone'>{entry&&<StoryTheaterThemeProvider><StoryArchivePanel entry={entry} userName='小雨' onBack={()=>setReport('返回剧情')} onUpdated={setEntry}/></StoryTheaterThemeProvider>}</div><aside className='qa-report'><h1>剧情档案与角色记忆</h1><p className='my-4'>阿泽亲历第一盒，小北亲历第二盒。角色记忆按手填日期保存，创作纪念按今天保存。同一盒可分别保存，聊天水位应保持 60，隐藏线应保持 70。</p><button className='p-3 bg-white rounded-lg' onClick={()=>void inspect()}>检查写入结果</button><pre className='mt-4 text-xs' role='status'>{report}</pre></aside></div></OSPreviewProvider>;
}
const root=createRoot(document.getElementById('root')!);root.render(<App/>);import.meta.hot?.dispose(()=>{root.unmount();window.fetch=original;});
