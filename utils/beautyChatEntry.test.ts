// @vitest-environment jsdom
import React, {act} from 'react';
import {Simulate} from 'react-dom/test-utils';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import BeautyShareChannel from '../components/appearance/BeautyShareChannel';
import {DecorationTrialContext} from '../components/chat/ChatDecorationTrial';
import {trackEvent} from './analytics';
import {PRESET_THEMES} from '../components/chat/ChatConstants';
import { handleLocalBack } from './localBackHandlers';
import {loadBeautyCatalog} from './beautyCatalogClient';
import {beautyRequest,downloadBeauty} from './beautyShareClient';
import {DB} from './db';
import {readLibraryDecorations} from './decorationLibrary';
import {DECORATION_GUIDE_KEY} from './decorationGuide';
vi.mock('./analytics',async importOriginal=>({...await importOriginal<typeof import('./analytics')>(),trackEvent:vi.fn()}));
vi.mock('./beautyCatalogClient',async importOriginal=>({...await importOriginal<typeof import('./beautyCatalogClient')>(),loadBeautyCatalog:vi.fn()}));
vi.mock('./beautyShareClient',async importOriginal=>({...await importOriginal<typeof import('./beautyShareClient')>(),beautyRequest:vi.fn(),downloadBeauty:vi.fn()}));
const mocks=vi.hoisted(()=>({update:vi.fn(),open:vi.fn(),active:vi.fn(),done:vi.fn(),read:vi.fn<(...args:any[])=>Promise<any>>(async()=>null),share:vi.fn(),wardrobe:vi.fn(),theme:vi.fn()}));
vi.mock('../context/OSContext',()=>({useOS:()=>({characters:[{id:'a',name:'甲'},{id:'b',name:'乙'}],activeCharacterId:'b',theme:{},updateTheme:mocks.theme,updateCharacter:mocks.update,addCustomTheme:vi.fn(),setActiveCharacterId:mocks.active,openApp:mocks.open,closeApp:vi.fn(),applyAppearancePreset:vi.fn()})}));
vi.mock('./db',()=>({DB:{getAsset:mocks.read,getAssetRaw:mocks.read,saveAsset:vi.fn(),saveAssetBatch:vi.fn()}}));
vi.mock('./chatDecoration',async importOriginal=>({...await importOriginal<typeof import('./chatDecoration')>(),validateDecoration:(v:unknown)=>v,decorationPatches:vi.fn(async()=>({character:{thinkingChainStyle:'echo'}}))}));
vi.mock('./beautyUsage',()=>({startBeautyUsage:vi.fn(),decorationSourceKey:async()=>'test',rememberBeautySource:vi.fn()}));
vi.mock('../components/share/BeautyRepoInvitation',()=>({BeautyRepoLibrary:()=>null}));
vi.mock('../components/share/BeautySharePanel',()=>({default:(props:any)=>{mocks.share(props);return null;}}));
vi.mock('../components/appearance/BeautyWardrobe',()=>({default:({onApply,entries,title}:any)=>{
 mocks.wardrobe(entries,title,onApply,React.useContext(DecorationTrialContext));
 return React.createElement('button',{onClick:()=>onApply({kind:'chat-decoration',read:async()=>({name:'测试心象',parts:{psyche:{styleId:'echo'}}})})},'测试应用');
}}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
it('keeps the same catalog search and page through a failed claim and two successful claims',async()=>{
 const entries=Array.from({length:14},(_,i)=>({
  code:'S-'+i.toString(16).toUpperCase().padStart(12,'0'),revision:'a'.repeat(32),sha256:'b'.repeat(64),bytes:100,
  kind:'chat-decoration' as const,categories:['chat','whitebox'],file:'unused.json',cover:'unused.png',
  metadata:{name:'月光 '+i,credit:'作者',platforms:['糯米机美化群'],contact:'',allowRemix:false,allowRedistribute:false,exportVersion:'test',bugFeedback:'welcome' as const,message:'',allowPublicListing:true},
 }));
 vi.mocked(loadBeautyCatalog).mockResolvedValue({version:1,generatedAt:1,entries});
 vi.mocked(beautyRequest).mockImplementation(async path=>entries.find(entry=>path==='/shares/'+entry.code)! as any);
 vi.mocked(downloadBeauty).mockRejectedValueOnce(Error('下载中断')).mockImplementation(async share=>({
  format:'sullyos-chat-decoration',version:1,name:share.metadata.name,parts:{css:'.sully-chat-root{color:navy}'},
 }));
 const assets=new Map<string,string>();
 mocks.read.mockImplementation(async(key:string)=>assets.get(key)??null);
 vi.mocked(DB.saveAssetBatch).mockImplementation(async rows=>{for(const row of rows)assets.set(row.id,row.data);});
 const host=document.createElement('div'),root=createRoot(host);
 document.body.append(host);
 const click=async(el:HTMLElement)=>act(async()=>{el.click();});
 const named=(label:string)=>[...document.querySelectorAll('button')].find(el=>el.textContent===label)!;
 const previousScroll=HTMLElement.prototype.scrollIntoView;
 HTMLElement.prototype.scrollIntoView=vi.fn();
 localStorage.setItem(DECORATION_GUIDE_KEY,'1');
 mocks.update.mockClear();
 try{
  await import('../components/appearance/BeautyCatalog');
  await act(async()=>root.render(React.createElement(BeautyShareChannel,{presets:[],onExport:vi.fn(),onImport:vi.fn(),onBusyChange:vi.fn(),targetCharacterId:'a',initialCategory:'whitebox'})));
  await click(host.querySelector('.wardrobe-catalog-entry')!);
  await click(host.querySelector('[aria-label="搜索装扮库"]')!);
  const search=host.querySelector<HTMLInputElement>('[aria-label="搜索作品或作者"]')!;
  await act(async()=>Simulate.change(search,{target:{value:'月光'}} as any));
  await click(named('下一页'));
  const cards=Array.from(host.querySelectorAll<HTMLButtonElement>('.wardrobe-tile'));
  expect(cards).toHaveLength(2);
  for(const [i,card] of cards.entries()){
   await click(card);
   await click(document.querySelector('.catalog-accept [role=checkbox]')!);
   await click(named('领取装扮'));
   if(i===0){
    expect(document.querySelector('dialog [role=alert]')?.textContent).toBe('下载中断');
    expect(await readLibraryDecorations()).toHaveLength(0);
    await click(named('领取装扮'));
   }
   expect(document.querySelector('dialog, [aria-modal=true]')).toBeNull();
   expect(host.querySelector('.catalog-claim-status')?.textContent).toBe('已收藏「'+card.querySelector('strong')!.textContent+'」');
   expect(host.querySelector('[aria-label="搜索作品或作者"]')).toBe(search);
   expect(search.value).toBe('月光');
   expect(host.querySelector('.wardrobe-pagination')?.textContent).toContain('2 / 2');
  }
  expect((await readLibraryDecorations()).map(p=>p.name).sort()).toEqual(cards.map(card=>card.querySelector('strong')!.textContent).sort());
  expect(mocks.update).not.toHaveBeenCalled();
  expect(loadBeautyCatalog).toHaveBeenCalledTimes(1);
  // 收起搜索就恢复完整列表，不留下看不见的筛选
  await act(async()=>Simulate.change(search,{target:{value:'月光 13'}} as any));
  expect(host.querySelectorAll('.wardrobe-tile')).toHaveLength(1);
  await click(host.querySelector('[aria-label="搜索装扮库"]')!);
  expect(host.querySelectorAll('.wardrobe-tile')).toHaveLength(12);
  await click(host.querySelector('[aria-label="返回聊天装扮"]')!);
  expect(host.querySelector('h2')?.textContent).toBe('聊天装扮');
 }finally{
  await act(async()=>root.unmount());host.remove();
  HTMLElement.prototype.scrollIntoView=previousScroll;
  localStorage.removeItem(DECORATION_GUIDE_KEY);
  mocks.read.mockImplementation(async()=>null);vi.mocked(DB.saveAssetBatch).mockReset();
 }
});
it('returns through application confirmation and import page before leaving decorations', async()=>{
 const host=document.createElement('div'), root=createRoot(host), back=vi.fn();
 try{
  await act(async()=>root.render(React.createElement(BeautyShareChannel,{presets:[],onExport:vi.fn(),onImport:vi.fn(),onBusyChange:vi.fn(),targetCharacterId:'a',onBack:back})));
  await act(async()=>Array.from(host.querySelectorAll('button')).find(button=>button.textContent==='测试应用')!.click());
  expect(host.querySelector('[role=dialog]')).not.toBeNull();
  await act(async()=>{expect(handleLocalBack()).toBe(true);});
  expect(host.querySelector('[role=dialog]')).toBeNull();expect(back).not.toHaveBeenCalled();
  await act(async()=>host.querySelector<HTMLButtonElement>('[data-dress-guide=import]')!.click());
  expect(host.querySelector('h2')?.textContent).toBe('导入装扮');
  await act(async()=>{handleLocalBack();});expect(host.querySelector('h2')?.textContent).toBe('聊天装扮');expect(back).not.toHaveBeenCalled();
  await act(async()=>{handleLocalBack();});expect(back).toHaveBeenCalledOnce();
 }finally{await act(async()=>root.unmount());}
 expect(handleLocalBack()).toBe(false);
});
it('opens the story category as chat decorations without requiring an entry character',async()=>{
 mocks.wardrobe.mockClear();
 const host=document.createElement('div');const root=createRoot(host);
 try{
  await act(async()=>root.render(React.createElement(BeautyShareChannel,{presets:[],onExport:vi.fn(),onImport:vi.fn(),onBusyChange:vi.fn(),initialCategory:'story'})));
  expect(host.querySelector('h2')?.textContent).toBe('聊天装扮');
  const tabs=host.querySelector('.wardrobe-categories')!.textContent!;
  expect(tabs).toMatch(/提示音.*见面界面剧情界面/);
  expect(tabs).not.toContain('桌面主题');
  const entries=mocks.wardrobe.mock.calls.filter(call=>call[1]==='内置剧情美化').at(-1)![0];
  expect(entries.map((entry:any)=>entry.name)).toEqual(['纯小说','旧书纸页','静夜阅读']);
  expect((await entries[0].read()).parts).toEqual({story:{preset:'novel'}});
 }finally{await act(async()=>root.unmount());}
});
it('counts the built-in whitebox once per committed batch or trial and ignores a namesake, cancellation and failure', async()=>{
 mocks.wardrobe.mockClear();
 const host=document.createElement('div'), root=createRoot(host), onTrial=vi.fn();
 const events=()=>vi.mocked(trackEvent).mock.calls.filter(([name])=>name.startsWith('应用内置'));
 const click=async(label:string)=>act(async()=>{Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label)!.click();});
 try{
  await act(async()=>root.render(React.createElement(BeautyShareChannel,{presets:[],onExport:vi.fn(),onImport:vi.fn(),onBusyChange:vi.fn(),targetCharacterId:'a',onTrial})));
  vi.mocked(trackEvent).mockClear();
  const [entries,,apply,trial]=mocks.wardrobe.mock.calls.filter(call=>call[1]==='内置白框').at(-1)!;
  const snow=entries.find((entry:any)=>entry.id==='builtin-snow-knit');
  const preset=await snow.read();
  await act(async()=>apply({kind:'chat-decoration',name:snow.name,id:snow.id,read:async()=>preset}));
  await click('立即应用');
  await act(async()=>apply(snow));
  await click('暂不应用');
  await act(async()=>apply(snow));
  mocks.update.mockRejectedValueOnce(Error('private error'));
  await click('立即应用');
  expect(host.textContent).toContain('private error');
  expect(events()).toEqual([]);
  await act(async()=>host.querySelector<HTMLButtonElement>('[role=dialog] [role=checkbox]')!.click());
  await click('立即应用');
  expect(host.textContent).toContain('已应用到全部 2 个角色');
  await act(async()=>trial.start(preset,{kind:'builtin'},undefined,snow.afterApply));
  expect(events()).toEqual([['应用内置黑猫织雪白框']]);
  await act(async()=>onTrial.mock.calls[0][0].commit());
  expect(events()).toEqual([['应用内置黑猫织雪白框'],['应用内置黑猫织雪白框']]);
 }finally{await act(async()=>root.unmount());}
});
it('defaults to the entry character, supports switching and explicit apply to all without navigating',async()=>{
 mocks.update.mockClear();
 const host=document.createElement('div');const root=createRoot(host);
 try{
  await act(async()=>root.render(React.createElement(BeautyShareChannel,{presets:[{id:'desktop',name:'桌面'} as any],onExport:vi.fn(),onImport:vi.fn(),onBusyChange:vi.fn(),targetCharacterId:'a',onApplied:mocks.done})));
  expect((host.querySelector('[aria-label="当前角色"]') as HTMLSelectElement).value).toBe('a');
  expect(host.textContent).not.toContain('自定义');
  expect(host.querySelector('.wardrobe-categories')?.textContent).not.toContain('桌面主题');
  const builtin=mocks.wardrobe.mock.calls.filter(call=>call[1]==='内置气泡').at(-1)![0];
  expect(builtin.map((entry:any)=>entry.name)).toEqual(Object.values(PRESET_THEMES).map(p=>p.name));
  for(const entry of builtin){expect(await entry.attributionKey()).toBe('');expect((await entry.read()).parts.bubbles).toEqual(PRESET_THEMES[entry.id.replace('builtin-bubble-','')]);}
  const click=async(text:string)=>act(async()=>{Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text)!.click();});
  await click('测试应用');
  expect((host.querySelector('[role=dialog] select') as HTMLSelectElement).value).toBe('a');
  await click('立即应用');
  expect(mocks.update).toHaveBeenCalledWith('a',{thinkingChainStyle:'echo'});
  expect(mocks.active).not.toHaveBeenCalled();
  expect(mocks.open).not.toHaveBeenCalled();
  expect(mocks.done).not.toHaveBeenCalled();
  expect(host.textContent).toContain('已应用给 甲');
  await act(async()=>Simulate.change(host.querySelector('[aria-label="当前角色"]')!,{target:{value:'b'}} as any));
  await click('测试应用');await click('立即应用');
  expect(mocks.update).toHaveBeenLastCalledWith('b',{thinkingChainStyle:'echo'});
  mocks.update.mockClear();await click('测试应用');
  await act(async()=>host.querySelector<HTMLButtonElement>('[role=dialog] [role=checkbox]')!.click());
  await click('立即应用');expect(mocks.update).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain('已应用到全部 2 个角色');
 }finally{await act(async()=>root.unmount());}
});

it.each([undefined,'a'])('separates browsing but supplies every category to the unified author page (%s)',async targetCharacterId=>{
 const entries=[{_libraryId:'local-chat-outfit',_collection:'outfit',name:'整套搭配',parts:{css:'body {color:blue}'}},{_libraryId:'local-chat-box',name:'我的白框',parts:{css:'.sully-chat-root {color:red}'}},{_libraryId:'local-chat-schedule',name:'我的日程',parts:{schedule:{preset:'original'}}},{_libraryId:'local-chat-journal',name:'我的日记',parts:{journal:{preset:'original'}}}].map(p=>({...p,format:'sullyos-chat-decoration',version:1}));
 mocks.read.mockImplementation(async(key:string)=>key==='chat_decoration_presets_v1'?JSON.stringify(entries):null);
 mocks.wardrobe.mockClear();mocks.share.mockClear();
 const host=document.createElement('div');const root=createRoot(host);
 try{
  await act(async()=>root.render(React.createElement(BeautyShareChannel,{presets:[{id:'desktop',name:'桌面'} as any],onExport:vi.fn(),onImport:vi.fn(),onBusyChange:vi.fn(),targetCharacterId})));
  const visible=mocks.wardrobe.mock.calls.filter(call=>call[1]==='我的收藏').at(-1)![0].map((item:any)=>item.name);
  expect(visible).toEqual(targetCharacterId?['我的白框']:['桌面','我的日程','我的日记']);
  const tabs=host.querySelector('.wardrobe-categories')!.textContent!;
  expect(tabs.includes('心象')).toBe(!!targetCharacterId);expect(tabs.includes('日程表')).toBe(!targetCharacterId);
  const click=async(text:string)=>act(async()=>{Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes(text))!.click();});
  await click('分享装扮');await click('码分享');
  const author=mocks.share.mock.lastCall![0];expect(author.surface).toBe('author');expect(author.unified).toBe(true);
  expect(author.sources.map((item:any)=>item.name)).toEqual(['桌面','整套搭配','我的白框','我的日程','我的日记']);
 }finally{await act(async()=>root.unmount());mocks.read.mockImplementation(async()=>null);}
});
