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
const original=window.fetch.bind(window);let requests=0;
window.fetch=async(input,init)=>{
 const url=String(input);
 if(!url.includes('/__story_memory_mock'))return original(input,init);
 requests++;
 if(!url.endsWith('/embeddings'))throw new Error('创作纪念不应调用对话模型');
 const items=JSON.parse(String(init?.body)).input;
 const result={data:(Array.isArray(items)?items:[items]).map((_,index)=>({index,embedding:[1,0,0,0]}))};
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
 const inspect=async()=>{const c=await DB.getCharacter(characters[0].id),nodes=await MemoryNodeDB.getByCharId(characters[0].id);setReport(JSON.stringify({mockRequests:requests,chatWatermark:localStorage.getItem('mp_lastMsgId_qa-story-palace'),hiddenThrough:c?.hideBeforeMessageId,palace:nodes.map(n=>({content:n.content,date:new Date(n.createdAt).toLocaleDateString()})),neural:c?.memories,receipts:(await DB.getStoryTheaters()).find(e=>e.id==='qa-story-memory')?.archives.map(a=>a.memoryConversions)},null,2));};
 const os={theme:{},characters,userProfile:{name:'小雨'},apiConfig:config,memoryPalaceConfig:{lightLLM:config,embedding:config},remoteVectorConfig:{enabled:false},addToast:(s:string)=>setReport(s),registerBackHandler:()=>()=>{}} as any;
 return <OSPreviewProvider value={os}><div className='qa-layout'><div className='qa-phone'>{entry&&<StoryTheaterThemeProvider><StoryArchivePanel entry={entry} userName='小雨' onBack={()=>setReport('返回剧情')} onUpdated={setEntry}/></StoryTheaterThemeProvider>}</div><aside className='qa-report'><h1>剧情档案与创作纪念</h1><p className='my-4'>保存后检查创作纪念的来源和日期。日期应为实际保存当天，聊天水位应保持 60，隐藏线应保持 70。</p><button className='p-3 bg-white rounded-lg' onClick={()=>void inspect()}>检查写入结果</button><pre className='mt-4 text-xs' role='status'>{report}</pre></aside></div></OSPreviewProvider>;
}
const root=createRoot(document.getElementById('root')!);root.render(<App/>);import.meta.hot?.dispose(()=>{root.unmount();window.fetch=original;});
