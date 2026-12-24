import React,{useMemo,useRef,useState} from 'react';
import {Archive,ArrowClockwise,ArrowLeft,DownloadSimple,SpinnerGap} from '@phosphor-icons/react';
import type {StoryTheaterEntry,StoryTheaterMask} from '../../../types';
import {useOS} from '../../../context/OSContext';
import {resolveStoryTheaterMask} from '../../../utils/storyTheater';
import {convertStoryArchiveToMemory,storyMemoryDate} from '../../../utils/storyTheaterMemoryConversion';
import {storySummaryBoxes} from '../../../utils/storySummaryBoxes';
import {resolveMemoryPalaceLlm} from '../../../utils/memoryPalace/pipeline';
import {shareOrDownloadFile} from '../../../utils/shareExport';
import {StoryAppearanceButton} from './StoryTheaterTheme';
import {buildUnpackStoryArchiveConfirmMessage,getLatestUnpackableStoryArchive,regenerateStoryArchiveSummary,unpackLatestStoryArchive} from '../../../utils/storyTheaterArchive';
import {trackEvent} from '../../../utils/analytics';
import {throwIfAborted} from '../../../utils/abortSignal';
import {DB} from '../../../utils/db';
import {useGeneration} from '../../../hooks/useGeneration';
import GenerationStatus from '../../os/GenerationStatus';
import {useConfirmDialog} from '../../../hooks/useConfirmDialog';

export default function StoryArchivePanel({entry,masks,onBack,onUpdated}:{entry:StoryTheaterEntry;masks:StoryTheaterMask[];onBack:()=>void;onUpdated:(entry:StoryTheaterEntry)=>void}){
 const {characters,userProfile,apiConfig,memoryPalaceConfig,remoteVectorConfig,addToast}=useOS();
 const {requestConfirm,confirmDialog}=useConfirmDialog({portal:true});
 const actors=characters.filter(char=>entry.characterIds.includes(char.id));
 const [charId,setCharId]=useState(actors[0]?.id??'');
 const [selected,setSelected]=useState<string[]>([]),[dates,setDates]=useState<Record<string,string>>({});
 const [unpacking,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState('');
 const [regeneratingId,setRegeneratingId]=useState<string|null>(null);
 const [lastAction,setLastAction]=useState<{regenerate?:string}|null>(null);
 const [completedNote,setCompletedNote]=useState('');
 const generation=useGeneration(`story-archive:${entry.id}`,{onSettled:()=>{
  // 发起它的可能是离开前的那份页面；多个事件盒停在中途时，已完成的也要显示出来
  void DB.getStoryTheaters().then(rows=>{const latest=rows.find(row=>row.id===entry.id);if(latest)onUpdated(latest);})
   .catch(error=>console.warn('[StoryTheater] 事件盒刷新失败',error));
 }});
 const [unpackingId,setUnpackingId]=useState<string|null>(null);
 const running=useRef(false);
 const busy=unpacking||generation.running;
 const boxes=useMemo(()=>storySummaryBoxes(entry.archives),[entry.archives]);
 const latestUnpackable=useMemo(()=>getLatestUnpackableStoryArchive(entry),[entry]);
 const char=actors.find(c=>c.id===charId);
 const available=boxes.filter(box=>!box.memoryConversions?.[charId]);
 const chosen=boxes.filter(box=>selected.includes(box.id)&&!box.memoryConversions?.[charId]);
 const dateValid=(date?:string)=>{try{storyMemoryDate(date??'');return true;}catch{return false;}};
 const toggle=(id:string)=>setSelected(current=>current.includes(id)?current.filter(x=>x!==id):[...current,id]);
 const unpack=async(id:string)=>{
  if(running.current||generation.running)return;
  const target=boxes.find(b=>b.id===id);
  if(!target)return;
  const batch=entry.archives.find(archive=>archive.id===target.batchId);
  if(!batch)return;
  const boxNumber=boxes.indexOf(target)+1;
  const ok=await requestConfirm({
   title:target.reviewItemId?'拆开这一批事件盒？':`拆开事件盒 ${boxNumber}？`,
   message:buildUnpackStoryArchiveConfirmMessage(entry,batch,actors),
   confirmText:'拆开还原',
   variant:'warning',
  });
  if(!ok||running.current)return;
  running.current=true;setBusy(true);setUnpackingId(id);setError('');setStatus('正在拆开事件盒并还原正文…');
  try{
   const result=await unpackLatestStoryArchive(entry.id,target.batchId);
   onUpdated(result.entry);
   setSelected(current=>current.filter(x=>!boxes.some(box=>box.id===x&&box.batchId===target.batchId)));
   setStatus(`${target.reviewItemId?'这一批事件盒':`事件盒 ${boxNumber}`}已拆开，${result.restoredCount} 层原文已恢复为普通正文。`);
   trackEvent('拆开剧情事件盒',{入口:'事件盒页',结果:'成功'});
   addToast('事件盒已拆开，原文已恢复为普通楼层','success');
  }catch(e:any){
   trackEvent('拆开剧情事件盒',{入口:'事件盒页',结果:'失败'});
   setError(e?.message||'拆开事件盒失败，原数据已保留');
   setStatus('');
  }finally{running.current=false;setBusy(false);setUnpackingId(null);}
 };
 const regenerate=async(id:string,confirmed=false)=>{
  if(busy)return;
  const target=boxes.find(b=>b.id===id);
  if(target?.summary?.trim()&&!confirmed){
   const ok=await requestConfirm({
    title:`重新总结事件盒 ${boxes.indexOf(target)+1}？`,
    message:'将从该事件盒的原文重新提炼摘要，成功后会替换当前摘要并消耗一次 API 调用（失败时保留原内容）。',
    confirmText:'重新总结',
    variant:'warning',
   });
   if(!ok)return;
  }
  setRegeneratingId(id);setLastAction({regenerate:id});setError('');setStatus('');setCompletedNote('');
  const updated=await generation.run('正在从该事件盒的原文重新总结',gen=>regenerateStoryArchiveSummary(entry.id,id,apiConfig,gen.signal));
  setRegeneratingId(null);
  if(!updated)return;
  onUpdated(updated);setStatus('事件盒已重新总结，续写将使用新摘要。');addToast('事件盒已重新总结','success');
 };
 const convert=async()=>{
  if(busy||!char||!chosen.length)return;
  if(chosen.some(box=>!dateValid(dates[box.id]))){setError('请为每个选中的事件盒填写记忆日期');return;}
  setLastAction({});setError('');setStatus('');setCompletedNote('');
  let completed=0;
  const done=await generation.run('正在转化为角色记忆',async gen=>{
   const llm=resolveMemoryPalaceLlm(memoryPalaceConfig?.lightLLM,apiConfig);
   const identity=resolveStoryTheaterMask(entry.mask,userProfile,characters,masks);
   for(const box of chosen){
    throwIfAborted(gen.signal);
    const result=await convertStoryArchiveToMemory({entryId:entry.id,archiveId:box.id,charId:char.id,date:dates[box.id],userName:userProfile.name||'用户',identityName:identity.name,llm,embedding:memoryPalaceConfig.embedding,remote:remoteVectorConfig,signal:gen.signal,onProgress:text=>gen.progress(`${completed+1}/${chosen.length} · ${text}`)});
    onUpdated(result.entry);completed++;
    setSelected(current=>current.filter(id=>id!==box.id));
   }
   return true;
  });
  if(!done){if(completed)setCompletedNote(`已完成 ${completed} 个，未完成的仍保留选中。`);return;}
  setStatus(`已完成 ${completed} 个事件盒；可以在${char.memoryPalaceEnabled?'记忆宫殿和神经链接':'神经链接'}查看。`);
  addToast('所选事件盒已转化为角色记忆','success');
 };
 const exportSelected=async()=>{
  const rows=boxes.filter(b=>selected.includes(b.id));if(!rows.length)return;
  try{
   const content=[`剧情事件盒 · ${entry.title}`,...rows.map(box=>`\n===== 事件盒 ${boxes.indexOf(box)+1} · ${box.messageCount} 条原文 =====\n${box.summary}`)].join('\n');
   await shareOrDownloadFile({content,fileName:`${entry.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,80)||'剧情'}-事件盒.txt`,mimeType:'text/plain;charset=utf-8',shareTitle:'剧情事件盒'});
  }catch(e:any){setError(e?.message||'导出失败，请重试');}
 };
 return <div className='h-full w-full flex flex-col bg-stone-100 text-slate-800'>
  <header className='sully-side-bleed story-safe-header shrink-0 border-b border-slate-200'><div className='h-16 px-4 flex items-center gap-3'>
   <button disabled={unpacking} onClick={onBack} aria-label='返回剧情' className='w-9 h-9 grid place-items-center disabled:opacity-30'><ArrowLeft size={20}/></button>
   <div className='min-w-0 flex-1'><div className='text-[11px] tracking-[.2em] text-violet-500'>剧情事件盒</div><h1 className='font-semibold truncate'>{entry.title}</h1></div><StoryAppearanceButton/>
  </div></header>
  <main className='story-page-scroll flex-1 overflow-y-auto px-5 py-6'><div className='max-w-2xl mx-auto space-y-5'>
   <section className='pb-5 border-b border-slate-200'><Archive size={30} className='text-violet-500'/><h2 className='mt-3 font-semibold'>查看事件盒，转为角色记忆</h2>
    <p className='mt-2 text-xs leading-6 text-slate-500'>这些摘要用于本剧情的续写。总结有误时，可用主 API 从该盒原文重新总结；如需回退并重新推进最近一段，可将最新的事件盒拆开，还原为普通正文。也可勾选导出，或转为角色记忆。</p>
   </section>
   {!boxes.length?<p className='text-sm leading-7 text-slate-500'>该剧情暂无事件盒摘要。虚构剧场选择「事件盒」归档后，达到设置的归档条数才会生成；独立向量记忆请从剧情的向量入口查看。已有原文可在剧情页展开或导出。</p>:<>
    <label className='block text-xs font-semibold'>接收记忆的角色<select aria-label='接收记忆的角色' disabled={busy} value={charId} onChange={e=>{setCharId(e.target.value);setSelected([]);setError('');setStatus('');}} className='mt-2 w-full p-3 rounded-xl bg-white border border-slate-200'>{actors.map(actor=><option key={actor.id} value={actor.id}>{actor.name}</option>)}</select></label>
    <p className='text-xs leading-6 text-slate-500'>{char?.memoryPalaceEnabled?'已开启记忆宫殿：自动提炼整理后写入记忆宫殿，同时关联到神经链接。':'未开启记忆宫殿：自动提炼整理后写入神经链接记忆。'}记忆会保留「剧情经历」的说明。请填写该记忆归属的日期；跨多日的事件盒暂统一归入所填日期。</p>
    <p className='text-xs leading-5 text-slate-500'>转化不会改变剧情模式、原文时间或聊天的记忆整理进度。每个事件盒对同一角色只转化一次；之前转化的记忆不会随删除剧情一起删除。</p>
    <div className='flex items-center justify-between gap-2'><span className='text-xs text-slate-500'>共 {boxes.length} 个 · 选中 {selected.length} 个</span><button disabled={busy} onClick={()=>setSelected(selected.length?[]:boxes.map(b=>b.id))} className='text-xs text-violet-700 py-2.5 -my-2.5 disabled:opacity-30'>{selected.length?'取消全选':'全选'}</button><button disabled={busy||!available.length} onClick={()=>setSelected(available.map(b=>b.id))} className='text-xs text-violet-700 py-2.5 -my-2.5 disabled:opacity-30'>选择未转化</button></div>
    <div className='divide-y divide-slate-200'>{boxes.map((box,index)=>{
     const receipt=box.memoryConversions?.[charId],checked=selected.includes(box.id);
     const isLastSummary=index===boxes.length-1;
     const canUnpack=isLastSummary&&latestUnpackable?.archive.id===box.batchId;
     const blockedByVector=isLastSummary&&!canUnpack&&entry.archives[entry.archives.length-1]?.strategy==='vector';
     return <section key={box.id} className='py-4 space-y-3'>
      <label className='flex gap-3 items-start cursor-pointer'><input type='checkbox' aria-label={`选择事件盒 ${index+1}`} checked={checked} disabled={busy} onChange={()=>toggle(box.id)} className='mt-1 accent-violet-600'/><span><strong className='text-sm'>事件盒 {index+1}</strong><span className='block mt-1 text-[11px] text-slate-500'>{box.messageCount} 条原文{receipt?` · 已转化给 ${char?.name} · ${receipt.date} · ${receipt.memoryIds.length} 条记忆${receipt.skipped?`，去重跳过 ${receipt.skipped} 条`:''}`:''}</span></span></label>
      <details className='ml-6'><summary className='cursor-pointer text-xs text-violet-700 py-2'>查看摘要</summary><p className='whitespace-pre-wrap text-sm leading-7'>{box.summary||'暂无摘要，可从原文重新总结。'}</p></details>
      <div className='ml-6'>
       <div className='flex flex-wrap items-center gap-2'>
        {!box.reviewItemId && <button disabled={busy} onClick={()=>void regenerate(box.id)} aria-label={`重新总结事件盒 ${index+1}`} className='min-h-[44px] px-3 rounded-xl border border-violet-200 text-violet-700 inline-flex items-center gap-2 text-xs disabled:opacity-30'>{regeneratingId===box.id?<SpinnerGap size={15} className='animate-spin'/>:<ArrowClockwise size={15}/>} {regeneratingId===box.id?'正在重新总结…':'重新总结'}</button>}
        {canUnpack&&<button disabled={busy} onClick={()=>void unpack(box.id)} aria-label={box.reviewItemId?'拆开本批事件盒':`拆开事件盒 ${index+1}`} className='min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-slate-700 inline-flex items-center gap-2 text-xs disabled:opacity-30'>{unpackingId===box.id?<SpinnerGap size={15} className='animate-spin'/>:<Archive size={15}/>} {unpackingId===box.id?'正在拆开…':box.reviewItemId?'拆开本批事件盒':'拆开事件盒'}</button>}
       </div>
       {canUnpack&&box.reviewItemId&&<p className='mt-2 text-xs leading-5 text-slate-500'>同时确认的事件盒分别导出或转化，拆开时一起恢复原文。</p>}
       {blockedByVector&&<p className='mt-2 text-xs leading-5 text-slate-500'>其后还有一批独立向量归档，拆开会导致时间线出现空缺，当前无法拆开。</p>}
       {!!Object.keys(box.memoryConversions||{}).length&&<p className='mt-2 text-xs leading-5 text-slate-500'>仅更新本剧情的摘要；已转为角色记忆的内容需到神经链接或记忆宫殿单独修改。</p>}
      </div>
      {checked&&!receipt&&<label className='block ml-6 text-xs text-slate-600'>记忆日期<input type='date' aria-label={`事件盒 ${index+1} 记忆日期`} required disabled={busy} value={dates[box.id]??''} onChange={e=>setDates(current=>({...current,[box.id]:e.target.value}))} className='block mt-2 p-3 max-w-full rounded-xl border border-slate-200 bg-white'/></label>}
     </section>;
    })}</div>
   </>}
   <GenerationStatus generation={generation} text={{lead:completedNote||undefined}}
    onRetry={lastAction?()=>void(lastAction.regenerate?regenerate(lastAction.regenerate,true):convert()):undefined}/>
   {error&&<p role='alert' className='text-xs leading-6 text-rose-700'>{error}</p>}
   {status&&<p role='status' className='flex gap-2 text-xs leading-6 text-violet-700'>{busy&&<SpinnerGap size={16} className='shrink-0 animate-spin mt-1'/>}{status}</p>}
  </div></main>
  {!!boxes.length&&<footer className='sully-side-bleed shrink-0 px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] border-t border-slate-200 flex gap-3'>
   <button disabled={busy||!selected.length} onClick={()=>void exportSelected()} className='min-h-[44px] px-4 rounded-xl border border-slate-300 flex items-center gap-2 text-xs disabled:opacity-30'><DownloadSimple size={17}/>导出选中</button>
   <button disabled={busy||!char||!chosen.length||chosen.some(box=>!dateValid(dates[box.id]))} onClick={()=>void convert()} className='min-h-[44px] flex-1 px-4 rounded-xl bg-violet-700 text-white text-xs font-semibold disabled:opacity-30'>{unpacking?'正在拆开…':`一键转为记忆${chosen.length?`（${chosen.length} 个）`:''}`}</button>
  </footer>}
  {confirmDialog}
 </div>;
}
