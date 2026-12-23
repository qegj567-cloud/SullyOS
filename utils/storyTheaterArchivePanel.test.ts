// @vitest-environment jsdom
import React,{act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {StoryTheaterEntry} from '../types';
import StoryArchivePanel from '../components/date/story/StoryArchivePanel';
import {convertStoryArchiveToMemory} from './storyTheaterMemoryConversion';
import {shareOrDownloadFile} from './shareExport';
import {regenerateStoryArchiveSummary,unpackLatestStoryArchive} from './storyTheaterArchive';
import {trackEvent} from './analytics';
import {dismissGeneration} from './generationRuns';
vi.mock('@phosphor-icons/react',()=>({Archive:()=>null,ArrowClockwise:()=>null,ArrowLeft:()=>null,DownloadSimple:()=>null,SpinnerGap:()=>null,X:()=>null}));
vi.mock('../context/OSContext',()=>({useOS:()=>({characters:[{id:'a',name:'阿泽',memoryPalaceEnabled:true},{id:'b',name:'小北',memoryPalaceEnabled:false}],userProfile:{name:'用户'},apiConfig:{baseUrl:'mock',model:'test'},memoryPalaceConfig:{lightLLM:{baseUrl:'mock',model:'test'},embedding:{}},addToast:vi.fn()})}));
vi.mock('../components/date/story/StoryTheaterTheme',()=>({StoryAppearanceButton:()=>null}));
vi.mock('./storyTheaterMemoryConversion',async original=>({...await original<any>(),convertStoryArchiveToMemory:vi.fn()}));
vi.mock('./shareExport',()=>({shareOrDownloadFile:vi.fn().mockResolvedValue('downloaded')}));
vi.mock('./analytics',()=>({trackEvent:vi.fn()}));
vi.mock('./storyTheaterArchive',async original=>({...await original<any>(),regenerateStoryArchiveSummary:vi.fn(),unpackLatestStoryArchive:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let root:ReturnType<typeof createRoot>,host:HTMLDivElement,entry:StoryTheaterEntry;
beforeEach(()=>{
 vi.clearAllMocks();dismissGeneration('story-archive:story');entry={id:'story',title:'车站',characterIds:['a','b'],mask:{type:'user'},archives:[{id:'one',strategy:'summary',summary:'雨夜等待的完整摘要。',fromMessageId:1,toMessageId:5,messageCount:5,createdAt:1},{id:'two',strategy:'summary',summary:'第二幕一起回家。',fromMessageId:6,toMessageId:9,messageCount:4,createdAt:2}]} as StoryTheaterEntry;
 host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);
});
afterEach(()=>{act(()=>root.unmount());host.remove();});
const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes(text))!;
const confirmButton=(text:string)=>Array.from(document.body.querySelectorAll('[role="dialog"] button')).find(b=>b.textContent?.trim()===text) as HTMLButtonElement;
const fill=(label:string,value:string)=>act(()=>{const input=host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));});
function mount(){function App(){const [value,setValue]=useState(entry);return React.createElement(StoryArchivePanel,{entry:value,masks:[],onUpdated:setValue,onBack:()=>{}});}act(()=>root.render(React.createElement(App)));}
it('校对拆成的事件独立勾选与导出；共用原文按批拆开',async()=>{
 entry.archives[1].reviewItems=[{id:'dream',storyDate:'梦中',content:'幻境见花。'},{id:'waking',storyDate:'次日',content:'破晓赴约。'}];
 mount();
 expect(host.querySelectorAll('input[type=checkbox]')).toHaveLength(3);
 act(()=>host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 3"]')!.click());
 await act(async()=>button('导出选中').click());
 const content=vi.mocked(shareOrDownloadFile).mock.calls[0][0].content;
 expect(content).toContain('【次日】破晓赴约。');
 expect(content).not.toContain('幻境见花。');
 expect(host.querySelectorAll('[aria-label="拆开本批事件盒"]')).toHaveLength(1);
 expect(host.querySelector('[aria-label="重新总结事件盒 3"]')).toBeNull();
});
it('requires selecting a box and supplying a date before conversion; exports only checked summaries',async()=>{
 mount();expect(button('一键转为记忆').disabled).toBe(true);expect(host.textContent).toContain('雨夜等待的完整摘要');
 act(()=>host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 1"]')!.click());
 expect(button('一键转为记忆').disabled).toBe(true);expect(convertStoryArchiveToMemory).not.toHaveBeenCalled();
 await act(async()=>button('导出选中').click());
 expect(vi.mocked(shareOrDownloadFile).mock.calls[0][0].content).toContain('雨夜等待');expect(vi.mocked(shareOrDownloadFile).mock.calls[0][0].content).not.toContain('第二幕');
 fill('事件盒 1 记忆日期','2026-09-01');expect(button('一键转为记忆').disabled).toBe(false);
});
it('retains failed selections and completed receipts so retry does not re-convert completed boxes',async()=>{
 vi.mocked(convertStoryArchiveToMemory).mockImplementation(async options=>{
  if(options.archiveId==='two')throw new Error('模型暂时不可用');
  const receipt={date:options.date,convertedAt:4,destination:'palace' as const,memoryIds:['n1'],skipped:0};
  return {entry:{...entry,archives:entry.archives.map(b=>b.id==='one'?{...b,memoryConversions:{a:receipt}}:b)},receipt,alreadyConverted:false};
 });
 mount();act(()=>button('全选').click());fill('事件盒 1 记忆日期','2026-09-01');fill('事件盒 2 记忆日期','2026-09-02');
 await act(async()=>button('一键转为记忆').click());
 expect(host.textContent).toContain('已转化给 阿泽');expect(host.querySelector('[role="alert"]')!.textContent).toContain('已完成 1 个');
 expect(host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 1"]')!.checked).toBe(false);expect(host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 2"]')!.checked).toBe(true);
 await act(async()=>button('一键转为记忆').click());expect(vi.mocked(convertStoryArchiveToMemory).mock.calls.map(([o])=>o.archiveId)).toEqual(['one','two','two']);
});
it('regenerates one box without selection or a memory date, disables actions while pending, and renders the saved summary',async()=>{
 let release!:(value:StoryTheaterEntry)=>void;
 vi.mocked(regenerateStoryArchiveSummary).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
 mount();const regenerateButton=host.querySelector<HTMLButtonElement>('[aria-label="重新总结事件盒 1"]')!;
 await act(async()=>regenerateButton.click());
 expect(regenerateStoryArchiveSummary).not.toHaveBeenCalled();
 await act(async()=>confirmButton('重新总结').click());
 expect(regenerateStoryArchiveSummary).toHaveBeenCalledWith('story','one',expect.objectContaining({model:'test'}),expect.any(AbortSignal));
 expect(regenerateButton.disabled).toBe(true);expect(button('导出选中').disabled).toBe(true);expect(host.querySelector<HTMLButtonElement>('[aria-label="返回剧情"]')!.disabled).toBe(false);
 expect(convertStoryArchiveToMemory).not.toHaveBeenCalled();
 await act(async()=>release({...entry,archives:entry.archives.map(b=>b.id==='one'?{...b,summary:'已重新整理的剧情正文'}:b)}));
 expect(host.textContent).toContain('已重新整理的剧情正文');expect(host.textContent).toContain('第二幕一起回家');expect(regenerateButton.disabled).toBe(false);
});
it('retains summary after a failed regeneration, and exposes empty boxes for recovery',async()=>{
 entry.archives[1].summary='';vi.mocked(regenerateStoryArchiveSummary).mockRejectedValueOnce(new Error('模型未返回事件盒正文'));
 mount();expect(host.querySelector('[aria-label="重新总结事件盒 2"]')).not.toBeNull();
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="重新总结事件盒 1"]')!.click());
 await act(async()=>confirmButton('重新总结').click());
 expect(host.querySelector('[role="alert"]')!.textContent).toContain('未返回事件盒正文');expect(host.textContent).toContain('雨夜等待的完整摘要');
 expect(host.querySelector<HTMLButtonElement>('[aria-label="重新总结事件盒 1"]')!.disabled).toBe(false);
});
it('exposes unpack only on the latest summary box, respects confirmation cancel, and tracks only confirmed unpacks',async()=>{
 entry.archives[1]={...entry.archives[1],memoryConversions:{a:{date:'2026-09-02',convertedAt:5,destination:'palace',memoryIds:['m1'],skipped:0}}};
 vi.mocked(unpackLatestStoryArchive).mockResolvedValueOnce({
  entry:{...entry,archives:[entry.archives[0]]},
  removedArchive:entry.archives[1],
  restoredCount:4,
 });
 mount();
 expect(host.querySelector('[aria-label="拆开事件盒 1"]')).toBeNull();
 const unpackBtn=host.querySelector<HTMLButtonElement>('[aria-label="拆开事件盒 2"]')!;
 expect(unpackBtn).not.toBeNull();

 await act(async()=>unpackBtn.click());
 expect(document.body.textContent).toContain('阿泽');
 await act(async()=>confirmButton('取消').click());
 expect(unpackLatestStoryArchive).not.toHaveBeenCalled();
 expect(trackEvent).not.toHaveBeenCalled();

 await act(async()=>unpackBtn.click());
 await act(async()=>confirmButton('拆开还原').click());
 expect(unpackLatestStoryArchive).toHaveBeenCalledWith('story','two');
 expect(trackEvent).toHaveBeenCalledWith('拆开剧情事件盒',{入口:'事件盒页',结果:'成功'});
 expect(host.querySelector('[aria-label="拆开事件盒 2"]')).toBeNull();
 expect(host.querySelector('[aria-label="拆开事件盒 1"]')).not.toBeNull();
});
it('hides unpack and explains why when a vector archive batch follows the last summary box',()=>{
 entry.archives.push({id:'vec',strategy:'vector',fromMessageId:10,toMessageId:14,messageCount:5,createdAt:3});
 mount();
 expect(host.querySelector('[aria-label="拆开事件盒 2"]')).toBeNull();
 expect(host.textContent).toContain('其后还有一批独立向量归档');
});
it('停止转化：当前这盒不再写入，已完成的保留，不再发起下一盒',async()=>{
 let started=0;
 vi.mocked(convertStoryArchiveToMemory).mockImplementation(async options=>{
  if(++started===2)return new Promise(()=>{});
  const receipt={date:options.date,convertedAt:4,destination:'palace' as const,memoryIds:['n1'],skipped:0};
  return {entry:{...entry,archives:entry.archives.map(b=>b.id==='one'?{...b,memoryConversions:{a:receipt}}:b)},receipt,alreadyConverted:false};
 });
 mount();act(()=>button('全选').click());fill('事件盒 1 记忆日期','2026-09-01');fill('事件盒 2 记忆日期','2026-09-02');
 await act(async()=>button('一键转为记忆').click());
 const now=vi.spyOn(Date,'now').mockReturnValue(Date.now()+1000);
 await act(async()=>button('停止').click());
 now.mockRestore();
 expect(vi.mocked(convertStoryArchiveToMemory).mock.calls[1][0].signal!.aborted).toBe(true);
 expect(started).toBe(2);
 expect(host.querySelector('[role="alert"]')).toBeNull();
 expect(host.textContent).toContain('已转化给 阿泽');
 expect(host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 2"]')!.checked).toBe(true);
});
