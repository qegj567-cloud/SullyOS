// 「选择元素」一次拾取的会话：编辑器收起前把草稿留在这里，选完按出发点打开原来的 App，各层组件挂载时各自取回。
// 不靠「编辑器不卸载、只是藏起来」：用户会在选的过程中回桌面、换聊天，切 App 必然卸载编辑器。见 docs/beauty-element-picker.md。
import {createContext,useContext,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {AppID} from '../types';
import type {DecorationWorkshop} from './decorationWorkshop';
import {trackElementPick} from './beautyAnalytics';

export type PickEditor=Exclude<DecorationWorkshop,'sound'>;
export interface PickOrigin {
  appId:AppID;
  characterId?:string;
  groupId?:string;
  /** 收起编辑器，露出可以选的界面。 */
  close:()=>void;
  onError:(message:string)=>void;
}
interface PickSession {
  phase:'picking'|'returning';
  editor:PickEditor;
  field:string;
  /** 从放大窗口出发，回来时也打开放大窗口。 */
  expanded:boolean;
  origin:PickOrigin;
  drafts:Map<string,unknown>;
  selector?:string;
}

/** 能回得来的宿主才提供；没有提供的地方（见面、协同工作里的装扮页）不出现「选择元素」。 */
export const ElementPickOrigin=createContext<PickOrigin|null>(null);

// shortcut: 草稿只存在进程内存，刷新即丢；需要跨刷新时改为落盘
let session:PickSession|null=null;
const captures=new Map<string,()=>unknown>();
const listeners=new Set<()=>void>();
const setSession=(next:PickSession|null)=>{session=next;listeners.forEach(listener=>listener());};
const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};};
export const useElementPickSession=()=>useSyncExternalStore(subscribe,()=>session,()=>null);

export const loadElementPicker=()=>import('../components/os/ElementPicker');

async function startElementPick(origin:PickOrigin,editor:PickEditor,field:string,expanded:boolean){
  // 先确认拾取器能加载再收编辑器，断网或网页刚更新时草稿原地不动
  try{await loadElementPicker();}
  catch(error){console.error('[ElementPick] 拾取器加载失败',error);origin.onError('无法打开元素选择，请检查网络后重试');return;}
  if(session?.phase==='picking')return;
  setSession({phase:'picking',editor,field,expanded,origin,drafts:new Map([...captures].map(([key,capture])=>[key,capture()]))});
  trackElementPick('start',editor);
  origin.close();
}
/** 传选择器是「使用」，不传是「取消」。之后由调用方打开 origin 指向的 App。 */
export function returnFromElementPick(selector?:string){
  if(session)setSession({...session,phase:'returning',selector});
}
export const endElementPick=()=>setSession(null);

const returningTo=(origin:PickOrigin|null)=>session?.phase==='returning'&&!!origin
  &&session.origin.appId===origin.appId&&session.origin.characterId===origin.characterId&&session.origin.groupId===origin.groupId;

/** 编辑器链路上每个有自己状态的组件各登记一份草稿；从拾取返回时的首次渲染拿到它，其余情况是 undefined。 */
export function usePickDraft<T>(key:string,capture:()=>T):T|undefined{
  const origin=useContext(ElementPickOrigin);
  const [restored]=useState(()=>returningTo(origin)?session!.drafts.get(key) as T|undefined:undefined);
  const latest=useRef(capture);
  useLayoutEffect(()=>{latest.current=capture;});
  const active=!!origin;
  useLayoutEffect(()=>{
    if(!active)return;
    const run=()=>latest.current();
    captures.set(key,run);
    return ()=>{if(captures.get(key)===run)captures.delete(key);};
  },[key,active]);
  return restored;
}

/**
 * 宿主 App 用：选完回来且 ready 时重新打开编辑器。ready 不成立（角色还没切过去、聊天还锁着）会等到成立。
 * 返回值要拼进编辑器的 key：选的过程中用户可能自己又打开了装扮页，不换 key 就不会重新挂载、草稿也取不回来。
 */
export function usePickReopen(appId:AppID,ready:(origin:PickOrigin)=>boolean,reopen:(origin:PickOrigin)=>void){
  const current=useElementPickSession();
  const due=current?.phase==='returning'&&current.origin.appId===appId&&ready(current.origin)?current:null;
  const latest=useRef(reopen);
  useLayoutEffect(()=>{latest.current=reopen;});
  const [round,setRound]=useState(0);
  useEffect(()=>{
    // 编辑器在同一次提交里已经挂好并认领过结果时，不能再重挂一遍
    if(!due||session!==due)return;
    latest.current(due.origin);
    setRound(value=>value+1);
  },[due]);
  return round;
}

/** 接在末尾而不是光标处：光标可能停在别的规则块中间，插进去两条都会失效；写在后面也更容易覆盖前面的样式。 */
export const appendCssRule=(css:string,selector:string)=>`${css.trimEnd()}${css.trim()?'\n\n':''}${selector} {\n  \n}`;
/** appendCssRule 之后块内空行末尾的位置。 */
export const lastRuleCaret=(text:string)=>Math.max(0,text.length-2);
export function focusLastRule(textarea:HTMLTextAreaElement){
  const caret=lastRuleCaret(textarea.value);
  textarea.focus({preventScroll:true});
  textarea.setSelectionRange(caret,caret);
  textarea.scrollTop=textarea.scrollHeight;
}

/** CSS 编辑器用：返回开始拾取的函数，此处不支持拾取或正在拾取时返回 undefined。field 在同一条编辑器链路里不能重复。 */
export function useElementPick({editor,field,value,onChange,textarea,expand}:{
  editor?:PickEditor;field:string;value:string;onChange:(css:string)=>void;
  textarea:{readonly current:HTMLTextAreaElement|null};
  /** 重新打开放大窗口；inserted 为真时把光标放进新规则块。 */
  expand:(inserted:boolean)=>void;
}){
  const origin=useContext(ElementPickOrigin);
  const picking=useElementPickSession()?.phase==='picking';
  useEffect(()=>{
    if(!editor||!returningTo(origin)||session!.editor!==editor||session!.field!==field)return;
    const {selector,expanded}=session!;
    endElementPick();
    if(selector)onChange(appendCssRule(value,selector));
    if(expanded){expand(!!selector);return;}
    // 等新内容渲染进文本框再放光标
    requestAnimationFrame(()=>{
      const target=textarea.current;
      if(!target)return;
      if(selector)focusLastRule(target);
      target.scrollIntoView?.({block:'center'});
    });
    // 只在挂载时认领一次结果；value 和 onChange 就是刚恢复的草稿那一份
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  return editor&&origin&&!picking?(expanded:boolean)=>{void startElementPick(origin,editor,field,expanded);}:undefined;
}
