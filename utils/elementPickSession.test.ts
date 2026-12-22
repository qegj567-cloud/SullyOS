// @vitest-environment jsdom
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
const settle=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,40));});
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
  expect(choices.map(item=>item.getAttribute('aria-checked'))).toEqual(['false','true']);
  await press(picker(),'使用');
  expect(area('追加 CSS').value).toBe('.sully-chat-root [data-card-kind="music_card"] .sully-chat-card-title {\n  \n}');
  expect(vi.mocked(trackEvent).mock.calls.map(([name])=>name)).toEqual(['开始选择美化元素','使用所选美化元素']);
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
  expect(vi.mocked(trackEvent).mock.calls).toEqual([['开始选择美化元素',{编辑器:'白框'}],['取消选择美化元素',{编辑器:'白框'}]]);
  expect(area('白框 CSS').value).toBe('.a{}');
});
it('still restores the draft when the user reopened the editor while picking',async()=>{
  await render(whitebox());
  await type(area('白框 CSS'),'.draft{}');
  await start();
  await act(async()=>document.querySelector<HTMLElement>('#reopen')!.click());
  expect(area('白框 CSS').value).toBe('');
  await press(picker(),'取消');
  expect(area('白框 CSS').value).toBe('.draft{}');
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
it('says so when the starting chat was deleted instead of silently dropping the draft',async()=>{
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  await render(whitebox());await start();
  os.characters=[];
  await render(whitebox());
  await press(picker(),'取消');
  expect(os.addToast).toHaveBeenCalledWith('原聊天已删除，无法返回编辑器','error');
  expect(warn).toHaveBeenCalled();warn.mockRestore();
});
it('hides the button where no host can bring the editor back',async()=>{
  await act(async()=>root.render(React.createElement(CssCodeEditor,{value:'',onChange:()=>{},pick:{editor:'whitebox',field:'x'}})));
  expect(document.body.textContent).not.toContain('选择元素');
});
it('appends rules at the end and keeps an empty draft clean',()=>{
  expect(appendCssRule('','.a')).toBe('.a {\n  \n}');
  expect(appendCssRule('.b{}\n','.a')).toBe('.b{}\n\n.a {\n  \n}');
});
