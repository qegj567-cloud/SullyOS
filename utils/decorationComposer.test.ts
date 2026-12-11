// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {Simulate} from 'react-dom/test-utils';
import DecorationDraftEditor from '../components/chat/DecorationDraftEditor';
import {PRESET_THEMES} from '../components/chat/ChatConstants';
import type {DecorationPreset} from './chatDecoration';
const mocks=vi.hoisted(()=>({save:vi.fn(),origin:vi.fn()}));
vi.mock('./decorationLibrary',async()=>({
 ...await vi.importActual<typeof import('./decorationLibrary')>('./decorationLibrary'),
 readDecorationOrigin:mocks.origin,saveLibraryDecoration:mocks.save,
 saveLibraryDecorationWithList:async(...args:Parameters<typeof import('./decorationLibrary').saveLibraryDecorationWithList>)=>{
  await mocks.save(...args);
  const item={...args[0],_libraryId:'saved-outfit'};
  return {item,list:[item]};
 },
}));
vi.mock('../components/share/BeautyPresetPreview',()=>({default:({data,sceneScope}:any)=>React.createElement('div',{'data-testid':'preview','data-scope':sceneScope},JSON.stringify(data.parts))}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
it('recovers the current legacy psyche CSS without a matching library preset and saves only that part',async()=>{
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const applied=vi.fn(), refreshed=vi.fn(async()=>{});mocks.save.mockClear();
 const css='.sully-psyche-card { color: purple; }';
 const click=async(label:string)=>act(async()=>{const buttons=Array.from(document.querySelectorAll('button')).filter(b=>b.textContent===label);expect(buttons.length).toBeGreaterThan(0);buttons[buttons.length-1].click();});
 try{
  await act(async()=>root.render(React.createElement(DecorationDraftEditor,{preset:{format:'sullyos-chat-decoration',version:1,name:'当前搭配',parts:{css:'.sully-chat-root{color:red}',psyche:{styleId:'custom',customColors:{bg:'#123456'},customCss:css}}},origin:{kind:'legacy'},theme:{} as any,sources:[],onClose:()=>{},onOpenWorkshop:()=>{},onSaved:()=>{},onApply:applied,onOutfitsChange:refreshed})));
  await act(async()=>{Array.from(document.querySelectorAll('.decoration-current-grid button')).find(b=>b.textContent?.includes('心象'))!.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  await click('编辑并另存当前心象');
  const editor=document.querySelector<HTMLTextAreaElement>('[aria-label="心象 CSS"]')!;
  expect(editor.value).toBe(css);
  await act(async()=>Simulate.change(editor,{target:{value:css.replace('purple','green')}} as any));
  await click('保存预设');
  expect(mocks.save).toHaveBeenLastCalledWith(expect.objectContaining({parts:{psyche:{styleId:'custom',customColors:{bg:'#123456'},customCss:css.replace('purple','green')}}}),expect.anything(),undefined,undefined);
  expect(refreshed).toHaveBeenCalledOnce();expect(applied).not.toHaveBeenCalled();
  expect(document.querySelector('[aria-label="心象 CSS"]')).toBeNull();
 }finally{await act(async()=>root.unmount());host.remove();}
});
it('keeps the preview mounted, combines a permitted preset, and rejects a locked one',async()=>{
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const source=(id:string,name:string)=>({id,name,kind:'chat-decoration' as const,categories:['psyche' as const],attributionKey:async()=>id,read:async()=>({format:'sullyos-chat-decoration',version:1,name,parts:{psyche:{styleId:'echo'}}})});
 mocks.origin.mockImplementation(async(key:string)=>({kind:'imported',allowRemix:key!=='locked',credit:key}));
 const click=async(label:string)=>act(async()=>{const button=Array.from(document.querySelectorAll('button')).find(item=>item.textContent?.includes(label));expect(button).toBeDefined();button!.click();});
 try{
  await act(async()=>root.render(React.createElement(DecorationDraftEditor,{preset:{format:'sullyos-chat-decoration',version:1,name:'测试组合',parts:{css:''}},origin:{kind:'self'},theme:{} as any,sources:[source('allowed','允许作品'),source('locked','锁定作品')],onClose:()=>{},onOpenWorkshop:()=>{},onSaved:()=>{}})));
  expect(document.querySelector('textarea')).toBeNull();
  expect(Array.from(document.querySelectorAll('.decoration-current-grid>button strong'), el=>el.textContent)).toEqual(['白框','气泡','头像框','聊天背景','心象','角色名片','提示音']);
  const preview=document.querySelector('[data-testid=preview]');
  expect(preview?.getAttribute('data-scope')).toBe('all');
  await click('心象');await click('锁定作品');
  expect(document.body.textContent).toContain('作者禁止二改');expect(preview?.textContent).not.toContain('psyche');
  await click('允许作品');expect(preview?.textContent).toContain('echo');
  expect(document.querySelector('textarea')).toBeNull();
  expect(document.querySelector('[data-testid=preview]')).toBe(preview);
  await click('应用搭配');
  expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({parts:expect.objectContaining({psyche:expect.objectContaining({styleId:'echo'})})}),expect.objectContaining({kind:'remix',credit:'allowed'}),undefined,'outfit');
 }finally{await act(async()=>root.unmount());host.remove();}
});

it('saves the current outfit as a new local preset without applying it',async()=>{
 HTMLDialogElement.prototype.showModal=function(){this.open=true;};HTMLDialogElement.prototype.close=function(){this.open=false;};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);const applied=vi.fn();const saved=vi.fn();const refreshed=vi.fn(async()=>{});mocks.save.mockClear();
 const click=async(label:string)=>act(async()=>{Array.from(document.querySelectorAll('button')).find(b=>b.textContent===label)!.click();});
 try{await act(async()=>root.render(React.createElement(DecorationDraftEditor,{preset:{format:'sullyos-chat-decoration',version:1,name:'Sully的搭配',parts:{css:'.sully-chat-root {color:red}'}},origin:{kind:'self'},theme:{} as any,sources:[],onClose:()=>{},onOpenWorkshop:()=>{},onSaved:saved,onApply:applied,onOutfitsChange:refreshed})));
 await click('保存当前搭配');expect(document.querySelector('dialog')?.textContent).toContain('保存这次组合');await click('保存到搭配栏');expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({name:'Sully的搭配'}),expect.objectContaining({kind:'self'}),undefined,'outfit');expect(applied).not.toHaveBeenCalled();expect(saved).not.toHaveBeenCalled();expect(refreshed).toHaveBeenCalledTimes(1);
 }finally{await act(async()=>root.unmount());host.remove();}
});

it('replaces a whitebox in the composer, then previews and saves an explicit avatar choice',async()=>{
 HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 HTMLDialogElement.prototype.close=function(){this.open=false;};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const applied=vi.fn();mocks.save.mockClear();mocks.origin.mockResolvedValue({kind:'self'});
 const make=(name:string,parts:DecorationPreset['parts']):DecorationPreset=>({format:'sullyos-chat-decoration',version:1,name,parts});
 const a=make('带紫气泡的白框',{css:'.sully-bubble-ai{color:purple}.sully-chat-timestamp{display:none}',bubbles:PRESET_THEMES.dream,layout:{chatAvatarPlacement:'above_group',chatAvatarLayoutManual:true,chatShowTimestamp:'never'}});
 const b=make('隐藏头像的白框',{css:'.sully-chat-header{color:green}.sully-chat-message-avatar{display:none!important}'});
 const sources=[a,b].map(p=>({id:p.name,name:p.name,kind:'chat-decoration' as const,categories:['whitebox' as const],attributionKey:async()=>p.name,read:async()=>p}));
 const click=async(selector:string,label?:string)=>act(async()=>{
  const button=Array.from(document.querySelectorAll<HTMLButtonElement>(selector)).find(el=>!label||el.textContent?.includes(label));
  expect(button).toBeDefined();button!.click();
 });
 const choose=async(name:string)=>{await click('.decoration-current-grid button','白框');await click('.decoration-shelf-results button',name);};
 const preview=()=>JSON.parse(document.querySelector('[data-testid=preview]')!.textContent!) as DecorationPreset['parts'];
 const save=async()=>{await click('button','保存当前搭配');await click('dialog button','保存到搭配栏');return mocks.save.mock.lastCall![0].parts;};
 try{
  await act(async()=>root.render(React.createElement(DecorationDraftEditor,{preset:make('我的搭配',{}),origin:{kind:'self'},theme:{} as any,sources,onClose:()=>{},onOpenWorkshop:()=>{},onSaved:()=>{},onApply:applied})));
  await choose(a.name);
  expect(preview().bubbles?.name).toBe(PRESET_THEMES.dream.name);
  await choose(b.name);
  const automatic=preview();
  expect(automatic.css).toBe(b.parts.css);
  expect(automatic.bubbles?.name).toBe(PRESET_THEMES.default.name);
  expect(automatic.layout).toMatchObject({chatShowTimestamp:'always',chatAvatarPlacement:'beside',chatAvatarLayoutManual:false});
  expect(await save()).toEqual(automatic);
  await click('button[aria-label="调整布局"]');
  await click('.decoration-layout-fields button','每轮气泡上方');
  const manual=preview();
  expect(manual.css).toBe(b.parts.css);
  expect(manual.layout).toMatchObject({chatAvatarLayoutManual:true,chatAvatarPlacement:'above_group',chatAvatarVisibility:'both'});
  expect(await save()).toEqual(manual);
  expect(applied).not.toHaveBeenCalled();
  await click('button','应用搭配');
  expect(applied.mock.lastCall![0].parts).toEqual(manual);
 }finally{await act(async()=>root.unmount());host.remove();}
});

it('coalesces rapid CSS edits for preview but saves the latest text immediately',async()=>{
 vi.useFakeTimers();mocks.save.mockClear();
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(React.createElement(DecorationDraftEditor,{maker:'whitebox',preset:{format:'sullyos-chat-decoration',version:1,name:'旧白框',parts:{css:'.flex{color:red}'}},origin:{kind:'self'},theme:{} as any,sources:[],onClose:()=>{},onOpenWorkshop:()=>{},onSaved:()=>{}})));
  const preview=document.querySelector('[data-testid=preview]')!;
  const textarea=document.querySelector('textarea[aria-label="白框 CSS"]') as HTMLTextAreaElement;
  const initial=preview.textContent;
  for(let i=0;i<20;i++){
   await act(async()=>{Simulate.change(textarea,{target:{value:`.flex{padding:${i}px}`} } as any);vi.advanceTimersByTime(10);});
   expect(preview.textContent).toBe(initial);
  }
  await act(async()=>{Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='保存预设')!.click();});
  expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({parts:{css:'.flex{padding:19px}'}}),expect.anything(),undefined,undefined);
  await act(async()=>vi.advanceTimersByTime(300));
  expect(document.querySelector('[data-testid=preview]')?.textContent).toContain('.flex{padding:19px}');
 }finally{await act(async()=>root.unmount());host.remove();vi.useRealTimers();}
});

it('keeps whitebox hidden-avatar and reply CSS when adjusting timestamp or font size, and preserves font size across whitebox switches',async()=>{
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 mocks.origin.mockResolvedValue({kind:'self'});
 const whiteboxCss='.sully-chat-message-avatar{display:none!important}.sully-chat-timestamp{display:none!important}.sully-chat-message-ai .border-l-2{background:pink!important}';
 const nextWhitebox={format:'sullyos-chat-decoration' as const,version:1 as const,name:'白框二',parts:{css:'.sully-chat-header{color:teal}'}};
 const sources=[{id:'wb2',name:'白框二',kind:'chat-decoration' as const,categories:['whitebox' as const],attributionKey:async()=>'wb2',read:async()=>nextWhitebox}];
 const click=async(selector:string,label?:string)=>act(async()=>{
  const button=Array.from(document.querySelectorAll<HTMLButtonElement>(selector)).find(el=>!label||el.textContent?.includes(label));
  expect(button).toBeDefined();button!.click();
 });
 const preview=()=>JSON.parse(document.querySelector('[data-testid=preview]')!.textContent!) as DecorationPreset['parts'];
 try{
  await act(async()=>root.render(React.createElement(DecorationDraftEditor,{preset:{format:'sullyos-chat-decoration',version:1,name:'当前搭配',parts:{css:whiteboxCss,layout:{chatShowTimestamp:'never'}}},origin:{kind:'self'},theme:{} as any,sources,onClose:()=>{},onOpenWorkshop:()=>{},onSaved:()=>{}})));
  await click('button[aria-label="调整布局"]');
  await click('.decoration-layout-fields button','始终显示');
  await click('.decoration-layout-fields button','16px');
  const afterLayout=preview();
  expect(afterLayout.css).toBe(whiteboxCss);
  expect(afterLayout.layout).toMatchObject({chatShowTimestamp:'always',chatTimestampLayoutManual:true,chatBubbleFontSize:16});
  await click('.decoration-current-grid button','白框');
  await click('.decoration-shelf-results button','白框二');
  const afterSwitch=preview();
  expect(afterSwitch.css).toBe(nextWhitebox.parts.css);
  expect(afterSwitch.layout).toMatchObject({chatBubbleFontSize:16,chatTimestampLayoutManual:false});
 }finally{await act(async()=>root.unmount());host.remove();}
});

it('shows the update-original switch for legacy and self whitebox presets and explains copy-on-save for imported originals',async()=>{
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 mocks.save.mockClear();
 try{
  await act(async()=>root.render(React.createElement(DecorationDraftEditor,{maker:'whitebox',originalKey:'local-chat-legacy',preset:{format:'sullyos-chat-decoration',version:1,name:'旧版白框',parts:{css:'.sully-chat-header{color:red}'}},origin:{kind:'legacy'},theme:{} as any,sources:[],onClose:()=>{},onOpenWorkshop:()=>{},onSaved:()=>{}})));
  expect(document.body.textContent).toContain('更新原预设，否则另存一份');
  await act(async()=>{Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='保存预设')!.click();});
  expect(mocks.save).toHaveBeenLastCalledWith(expect.objectContaining({name:'旧版白框'}),expect.objectContaining({kind:'legacy'}),'local-chat-legacy',undefined);

  await act(async()=>root.render(React.createElement(DecorationDraftEditor,{key:'imp',maker:'whitebox',originalKey:'local-chat-imp',preset:{format:'sullyos-chat-decoration',version:1,name:'导入白框',parts:{css:'.sully-chat-header{color:blue}'}},origin:{kind:'imported',allowRemix:true,credit:'原作者'},theme:{} as any,sources:[],onClose:()=>{},onOpenWorkshop:()=>{},onSaved:()=>{}})));
  expect(document.body.textContent).not.toContain('更新原预设，否则另存一份');
  expect(document.body.textContent).toContain('导入原件会保留，本次保存为二改副本');
 }finally{await act(async()=>root.unmount());host.remove();}
});
