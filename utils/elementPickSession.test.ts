// @vitest-environment jsdom
import { settleTurns } from './testSettle';
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import CssCodeEditor from '../components/chat/CssCodeEditor';
import ElementPickerSlot from '../components/os/ElementPickerSlot';
import DecorationDraftEditor from '../components/chat/DecorationDraftEditor';
import BubbleMaker from '../components/chat/BubbleMaker';
import ChromeCssEditor from '../components/chat/ChromeCssEditor';
import {makeWorkshopPreset} from './decorationWorkshop';
import {ElementPickOrigin,appendCssRule,endElementPick,usePickReopen} from './elementPickSession';
import {trackEvent} from './analytics';
import {handleLocalBack} from './localBackHandlers';
import {AppID} from '../types';

vi.mock('./analytics',()=>({trackEvent:vi.fn()}));
vi.mock('../components/share/BeautyPresetPreview',()=>({default:()=>null}));
const os={characters:[{id:'c1'}] as {id:string}[],groups:[{id:'g1'}],setActiveCharacterId:vi.fn(),openApp:vi.fn(),addToast:vi.fn(),customThemes:[],closeApp:vi.fn()};
vi.mock('../context/OSContext',()=>({useOS:()=>os}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
class FakePointerEvent extends MouseEvent {
  pointerId=1;isPrimary=true;
}
let root:Root,host:HTMLElement;
beforeEach(()=>{
  vi.stubGlobal('PointerEvent',FakePointerEvent);vi.clearAllMocks();os.characters=[{id:'c1'}];
  host=document.body.appendChild(document.createElement('div'));root=createRoot(host);
});
afterEach(async()=>{await act(async()=>{endElementPick();root.unmount();});document.body.innerHTML='';vi.unstubAllGlobals();});

/** 和 Chat 一样的宿主：打开时挂着编辑器，close 后卸载，回来时重新打开。 */
function Host({children}:{children:React.ReactNode}){
  const [open,setOpen]=React.useState(true);
  const round=usePickReopen(AppID.Chat,origin=>origin.characterId==='c1',()=>setOpen(true));
  return React.createElement(React.Fragment,null,
    React.createElement('button',{id:'reopen',onClick:()=>setOpen(true)}),
    React.createElement('div',{className:'sully-chat-header'},React.createElement('b',{id:'name',className:'sully-chat-name'},'小明')),
    React.createElement('div',{id:'bubble',className:'sully-bubble-user'}),
    React.createElement('div',{'data-card-kind':'music_card'},React.createElement('b',{id:'song',className:'sully-chat-card-title'},'晚风来信')),
    open&&React.createElement(ElementPickOrigin.Provider,{key:round,value:{appId:AppID.Chat,characterId:'c1',close:()=>setOpen(false),onError:os.addToast}},children),
    React.createElement(ElementPickerSlot));
}
const settle=()=>act(async()=>{await settleTurns(40);});
const render=async(editor:React.ReactNode)=>{await act(async()=>root.render(React.createElement(React.StrictMode,null,React.createElement(Host,null,editor))));await settle();};
const press=async(scope:ParentNode,label:string)=>{const button=[...scope.querySelectorAll('button')].filter(item=>item.textContent===label).pop();expect(button,label).toBeTruthy();await act(async()=>button!.click());await settle();};
const overlay=()=>document.querySelector('[role=dialog][aria-label="选择元素"]') as HTMLElement|null;
const picker=()=>overlay()!.shadowRoot!;
const start=async()=>{await press(document,'选择元素');await vi.waitFor(()=>expect(overlay()?.shadowRoot?.textContent).toContain('浏览'));};
const tap=async(target:Element)=>{await act(async()=>{for(const type of ['pointerdown','pointerup'])target.dispatchEvent(new FakePointerEvent(type,{bubbles:true,composed:true,cancelable:true,button:0}));});};
const type=async(area:HTMLTextAreaElement,text:string)=>act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(area,text);area.dispatchEvent(new Event('input',{bubbles:true}));});
const area=(label:string)=>document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!;

const whitebox=()=>React.createElement(DecorationDraftEditor,{preset:makeWorkshopPreset('whitebox'),origin:{kind:'self'},theme:{} as any,sources:[],maker:'whitebox',onOpenWorkshop:()=>{},onClose:()=>{},onSaved:()=>{}});

it('leaves the editor, picks across the app and returns with the unsaved draft plus a new rule',async()=>{
  await render(whitebox());
  await type(area('白框 CSS'),'.sully-chat-root{color:red}');
  await type(area('追加 CSS'),'.sully-chat-name{color:blue}');
  await start();
  expect(area('白框 CSS')).toBeNull();
  const appClick=vi.fn();document.querySelector('#name')!.addEventListener('pointerdown',appClick);
  // 浏览状态：应用照常响应
  await tap(document.querySelector('#name')!);
  expect(appClick).toHaveBeenCalledTimes(1);
  await press(picker(),'选择');
  await tap(document.querySelector('#name')!);
  expect(appClick).toHaveBeenCalledTimes(1);
  expect(picker().textContent).toContain('顶栏名字');
  await press(picker(),'使用');
  expect(os.setActiveCharacterId).toHaveBeenCalledWith('c1');
  expect(os.openApp).toHaveBeenCalledWith(AppID.Chat);
  expect(overlay()).toBeNull();
  // 「选择元素」点的是最后一个（追加 CSS），规则只进那一个输入框
  expect(area('白框 CSS').value).toBe('.sully-chat-root{color:red}');
  expect(area('追加 CSS').value).toBe('.sully-chat-name{color:blue}\n\n.sully-chat-name {\n  \n}');
  expect(area('追加 CSS').selectionStart).toBe(area('追加 CSS').value.length-2);
});
it('preselects the narrowest candidate',async()=>{
  await render(whitebox());await start();
  await press(picker(),'选择');await tap(document.querySelector('#song')!);
  const choices=[...picker().querySelectorAll('.choices button')];
  expect(choices.map(item=>item.getAttribute('aria-checked'))).toEqual(['true','false']);
  await press(picker(),'使用');
  expect(area('追加 CSS').value).toBe('.sully-chat-root [data-card-kind="music_card"] .sully-chat-card-title {\n  \n}');
  expect(vi.mocked(trackEvent).mock.calls.map(([name])=>name)).toEqual(['开始选择美化元素','使用所选美化元素']);
});
it('puts the caret inside the new block even when a frame fires before the text updates',async()=>{
  vi.stubGlobal('requestAnimationFrame',(run:FrameRequestCallback)=>{if(!overlay())run(0);return 0;});
  await render(whitebox());
  await type(area('白框 CSS'),'.a{color:red}');
  await act(async()=>document.querySelector<HTMLButtonElement>('.css-code-pick-btn')!.click());
  await vi.waitFor(()=>expect(overlay()?.shadowRoot?.textContent).toContain('浏览'));
  await press(picker(),'选择');
  await tap(document.querySelector('#name')!);
  await press(picker(),'使用');
  const target=area('白框 CSS');
  expect(document.activeElement).toBe(target);
  expect(target.value.slice(target.selectionStart)).toBe('\n}');
});

it('back clears the selection first, then cancels without touching the draft',async()=>{
  await render(whitebox());
  await type(area('白框 CSS'),'.a{}');
  await start();
  expect(handleLocalBack()).toBe(false);
  await press(picker(),'选择');await tap(document.querySelector('#name')!);
  await act(async()=>{expect(handleLocalBack()).toBe(true);});
  expect(picker().textContent).not.toContain('顶栏名字');
  await act(async()=>{handleLocalBack();});await settle();
  expect(overlay()).toBeNull();
  expect(vi.mocked(trackEvent).mock.calls).toEqual([['开始选择美化元素',{编辑器:'白框'}],['取消选择美化元素',{编辑器:'白框',遇到无名称元素:'否'}]]);
  expect(area('白框 CSS').value).toBe('.a{}');
});
it('ends the pick and restores the draft once when the user reopens the editor by hand',async()=>{
  await render(whitebox());
  await type(area('白框 CSS'),'.draft{}');
  await start();
  await act(async()=>document.querySelector<HTMLElement>('#reopen')!.click());await settle();
  expect(overlay()).toBeNull();
  expect(area('白框 CSS').value).toBe('.draft{}');
  expect(vi.mocked(trackEvent).mock.calls.map(([name])=>name)).toEqual(['开始选择美化元素','取消选择美化元素']);
  // 之后的修改不会再被出发时的草稿盖掉
  await type(area('白框 CSS'),'.draft{color:red}');await settle();
  expect(area('白框 CSS').value).toBe('.draft{color:red}');
});
it('does not start when the editor was closed while the picker was loading',async()=>{
  await render(whitebox());
  await act(async()=>{document.querySelector<HTMLButtonElement>('.css-code-pick-btn')!.click();root.render(React.createElement('div'));});
  await settle();
  expect(overlay()).toBeNull();
  expect(trackEvent).not.toHaveBeenCalled();
  // 之后再打开同类作品，不会被塞进规则或别人的草稿
  await render(whitebox());
  expect(area('白框 CSS').value).toBe('');
});
it('falls back to cancelling when the picker itself throws, and keeps the reason',async()=>{
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  await render(whitebox());
  await type(area('白框 CSS'),'.draft{}');
  (HTMLElement.prototype as any).showPopover=()=>{throw new Error('popover broken');};
  try{await act(async()=>document.querySelector<HTMLButtonElement>('.css-code-pick-btn')!.click());await settle();await settle();}
  finally{delete (HTMLElement.prototype as any).showPopover;}
  expect(error.mock.calls.some(([text,reason])=>text==='[ElementPick] 拾取器出错，已回到编辑器'&&reason?.message==='popover broken')).toBe(true);
  expect(overlay()).toBeNull();
  expect(area('白框 CSS').value).toBe('.draft{}');
  expect(document.querySelector('.css-code-pick-btn')).not.toBeNull();
  expect(vi.mocked(trackEvent).mock.calls.map(([name])=>name)).toEqual(['开始选择美化元素','取消选择美化元素']);
  error.mockRestore();
});
it('closes modal dialogs through their own handler before going back to the editor',async()=>{
  const matches=vi.spyOn(HTMLDialogElement.prototype,'matches').mockImplementation(function(this:HTMLDialogElement,selector){return selector===':modal'&&this.open;});
  await render(whitebox());await start();
  const own=document.body.appendChild(document.createElement('dialog')),plain=document.body.appendChild(document.createElement('dialog'));
  const onCancel=vi.fn((event:Event)=>{event.preventDefault();own.removeAttribute('open');});own.addEventListener('cancel',onCancel);
  plain.close=vi.fn(()=>plain.removeAttribute('open'));
  await act(async()=>{own.setAttribute('open','');plain.setAttribute('open','');});
  await press(picker(),'取消');
  expect(onCancel).toHaveBeenCalledTimes(1);expect(plain.close).toHaveBeenCalledTimes(1);
  expect([own.open,plain.open]).toEqual([false,false]);
  matches.mockRestore();
});
it('drops the focus and lets covered decorations take taps only while selecting',async()=>{
  await render(whitebox());await start();
  const input=document.body.appendChild(document.createElement('input'));input.focus();
  await press(picker(),'选择');
  expect(document.activeElement).not.toBe(input);
  const rules=()=>[...document.head.querySelectorAll('style')].map(style=>style.textContent).join();
  expect(rules()).toContain(':root .sully-chat-avatar-frame');
  await press(picker(),'浏览');
  expect(rules()).not.toContain('sully-chat-avatar-frame');
});
it('restores the bubble maker with its tab, dirty state and undo history',async()=>{
  await render(React.createElement(BubbleMaker,{embedded:true,initialTheme:makeWorkshopPreset('bubbles').parts.bubbles,onClose:()=>{},onSaveTheme:async()=>{}}));
  await act(async()=>[...document.querySelectorAll('button')].find(item=>/CSS/.test(item.textContent||''))!.click());
  const css=()=>document.querySelector<HTMLTextAreaElement>('textarea')!;
  await type(css(),'.sully-bubble-ai{color:red}');
  await start();
  await press(picker(),'选择');
  await tap(document.querySelector('#name')!);
  expect(picker().textContent).toContain('此元素不在气泡样式的可用范围内');
  expect([...picker().querySelectorAll('button')].find(item=>item.textContent==='使用')!.disabled).toBe(true);
  await tap(document.querySelector('#bubble')!);
  await press(picker(),'使用');
  expect(css().value).toBe('.sully-bubble-ai{color:red}\n\n.sully-bubble-user {\n  \n}');
  expect(css().selectionStart).toBe(css().value.length-2);
  await press(document,'撤销');
  expect(css().value).toBe('.sully-bubble-ai{color:red}');
  // 出发前的历史也在：一直撤销能回到最初的空白（严格模式会把同一步记两次，所以不数次数）
  const undo=()=>[...document.querySelectorAll('button')].find(item=>item.textContent==='撤销')!;
  while(!undo().disabled)await press(document,'撤销');
  expect(css().value).toBe('');
});
it('reopens the psyche maker above the outfit page it was opened from',async()=>{
  await render(React.createElement(DecorationDraftEditor,{preset:{...makeWorkshopPreset('whitebox'),parts:{}},origin:{kind:'self'},theme:{} as any,sources:[],onOpenWorkshop:()=>{},onClose:()=>{},onSaved:()=>{}}));
  await act(async()=>document.querySelector<HTMLElement>('.decoration-side-toggle')!.click());
  await act(async()=>[...document.querySelectorAll<HTMLElement>('.decoration-draft button')].find(item=>item.textContent?.endsWith('心象'))!.click());
  await press(document,'编辑并另存当前心象');
  await type(area('心象 CSS'),'.p{}');
  await start();await press(picker(),'取消');
  expect(area('心象 CSS').value).toBe('.p{}');
  // 都挂在 body 下，后面的盖住前面的
  expect([...document.querySelectorAll('.decoration-draft')].map(item=>item.getAttribute('aria-label'))).toEqual(['我的搭配','心象制作器']);
});
it('works from the group whitebox editor and reopens the enlarged window it started from',async()=>{
  const Group=()=>{const [css,setCss]=React.useState('.g{}');return React.createElement(ChromeCssEditor,{value:css,onChange:setCss});};
  await render(React.createElement(Group));
  await press(document,'放大');
  await start();
  expect(document.querySelector('.css-code-dialog')).toBeNull();
  await press(picker(),'选择');await tap(document.querySelector('#name')!);await press(picker(),'使用');
  const enlarged=document.querySelector<HTMLTextAreaElement>('.css-code-dialog-textarea')!;
  expect(enlarged.value).toBe('.g{}\n\n.sully-chat-name {\n  \n}');
  expect(enlarged.selectionStart).toBe(enlarged.value.length-2);
});
it('moves into the topmost modal dialog and back out when it closes',async()=>{
  // jsdom 没有顶层，:modal 恒为假；真实的 inert 和层叠要在浏览器里看
  const matches=vi.spyOn(HTMLDialogElement.prototype,'matches').mockImplementation(function(this:HTMLDialogElement,selector){return selector===':modal'&&this.open;});
  await render(whitebox());await start();
  const outer=document.body.appendChild(document.createElement('dialog')),inner=document.body.insertBefore(document.createElement('dialog'),outer);
  await act(async()=>outer.setAttribute('open',''));expect(overlay()!.parentNode).toBe(outer);
  await act(async()=>inner.setAttribute('open',''));expect(overlay()!.parentNode).toBe(inner);
  await act(async()=>inner.remove());expect(overlay()!.parentNode).toBe(outer);
  await act(async()=>outer.removeAttribute('open'));expect(overlay()!.parentNode).toBe(document.documentElement);
  matches.mockRestore();
});
/** 软键盘：可视范围变矮；iOS Safari 还会把整页往上推，fixed 元素的上半截在屏幕外。 */
const stubKeyboard=(full:number)=>{
  const page={top:0,height:full};
  const viewport=Object.assign(new EventTarget(),{height:full,pageTop:0});
  vi.stubGlobal('visualViewport',viewport);
  const rect=vi.spyOn(Element.prototype,'getBoundingClientRect').mockImplementation(function(this:Element){
    const host=overlay(),style=(this as HTMLElement).style;
    const hostTop=page.top+(parseFloat(host?.style.top||'')||0);
    if(this===host)return new DOMRect(0,hostTop,400,parseFloat(style.height)||page.height);
    if(this.classList.contains('bar'))return new DOMRect(parseFloat(style.left)||0,hostTop+(parseFloat(style.top)||0),220,54);
    return new DOMRect();
  });
  return {
    async resize(height:number,layout:{top?:number;height?:number}={}){
      Object.assign(viewport,{height});Object.assign(page,{top:0,height:full},layout);
      // 键盘是否弹着由 utils/iosStandalone.ts 判断并挂标记，错误读数不挂
      document.body.classList.toggle('ios-keyboard-open',height===360);
      await act(async()=>{viewport.dispatchEvent(new Event('resize'));});
    },
    restore:()=>{document.body.classList.remove('ios-keyboard-open');rect.mockRestore();},
  };
};
it('keeps the dragged bar above the keyboard and puts it back afterwards',async()=>{
  vi.stubGlobal('DOMRect',class{constructor(public left=0,public top=0,public width=0,public height=0){}});
  (HTMLElement.prototype as any).setPointerCapture=()=>{};
  const keyboard=stubKeyboard(700);
  try{
    await render(whitebox());await start();
    const drag=async(kind:string,x:number,y:number)=>act(async()=>{picker().querySelector('.grip')!.dispatchEvent(new FakePointerEvent(kind,{bubbles:true,composed:true,clientX:x,clientY:y}));});
    await drag('pointerdown',0,0);await drag('pointermove',20,600);await drag('pointerup',20,600);
    const top=()=>(picker().querySelector('.bar') as HTMLElement).getBoundingClientRect().top;
    expect(top()).toBe(600);
    // 三种键盘表现：盖住下半屏、整页被推上去、整个网页变矮（iOS 安装包，变矮发生在可视范围变化之后）
    for(const layout of [{},{top:-340},{height:360}]){
      await keyboard.resize(360,layout);
      expect(overlay()!.getBoundingClientRect()).toMatchObject({top:0,height:360});
      expect(top()).toBe(360-54-8);
      await keyboard.resize(700);
      expect(overlay()!.getBoundingClientRect()).toMatchObject({top:0,height:700});
      expect(top()).toBe(600);
    }
    // 下边距写死的话，网页随后变矮时会被扣两遍
    await keyboard.resize(360);
    expect(overlay()!.style.height).toBe('360px');
    // 键盘动画期间的错误读数不采用
    await keyboard.resize(80);
    expect(overlay()!.style.height).toBe('');
  }finally{keyboard.restore();delete (HTMLElement.prototype as any).setPointerCapture;}
});
it('scrolls the new rule into view again once the keyboard has opened',async()=>{
  const viewport=Object.assign(new EventTarget(),{height:700,pageTop:0});vi.stubGlobal('visualViewport',viewport);
  const scrolled:Element[]=[];(Element.prototype as any).scrollIntoView=function(this:Element){scrolled.push(this);};
  try{
    await render(whitebox());await start();
    await press(picker(),'选择');await tap(document.querySelector('#name')!);await press(picker(),'使用');
    const target=document.activeElement!;expect(target.tagName).toBe('TEXTAREA');
    scrolled.length=0;
    await act(async()=>{viewport.dispatchEvent(new Event('resize'));});await settle();
    expect(scrolled).toEqual([target]);
  }finally{delete (Element.prototype as any).scrollIntoView;}
});
it('says so when the starting chat was deleted instead of silently dropping the draft',async()=>{
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  await render(whitebox());await start();
  os.characters=[];
  await render(whitebox());
  await press(picker(),'取消');
  expect(os.addToast).toHaveBeenCalledWith('原聊天已删除，无法返回编辑器','error');
  expect(warn).toHaveBeenCalled();warn.mockRestore();
  expect(vi.mocked(trackEvent).mock.calls).toEqual([['开始选择美化元素',{编辑器:'白框'}],['美化元素选择失败',{原因:'原聊天已删除'}]]);
});
it('hides the button where no host can bring the editor back',async()=>{
  await act(async()=>root.render(React.createElement(CssCodeEditor,{value:'',onChange:()=>{},pick:{editor:'whitebox',field:'x'}})));
  expect(document.body.textContent).not.toContain('选择元素');
});
it('appends rules at the end and keeps an empty draft clean',()=>{
  expect(appendCssRule('','.a')).toBe('.a {\n  \n}');
  expect(appendCssRule('.b{}\n','.a')).toBe('.b{}\n\n.a {\n  \n}');
});
