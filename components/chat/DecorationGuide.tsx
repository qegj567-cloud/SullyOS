import React,{useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import './DecorationGuide.css';
import {packageHas} from '../../utils/iosPackage';
const steps=[
 ['collection','聊天装扮收藏','这里展示你制作和导入的白框、气泡、头像框、聊天背景、心象与提示音。可按分类选择，点击即可预览。','下一步'],
 ['mine','查看当前角色的搭配','点击右上角「我的」，进入该角色的搭配。',''],
 ['outfit','这是当前聊天角色的搭配','可在搭配栏中自由组合已收藏的作品。「保存当前搭配」仅存入搭配栏，不会加入作品预设。此处的预览使用示例聊天。','知道了'],
 ['outfit-back','返回作品收藏','点击左上角「返回」，继续了解导入和分享。',''],
 ['import','导入装扮','点击「导入装扮」。分享码、CSS、文件和分享图片，都从同一个入口导入。',''],
 ['import-page','多种导入方式','分享码会自动识别类型；旧 CSS 没有署名时，需先确认自制或外部导入。文件与相册也可以分别选择。','查看分享'],
 ['share','分享作品','点击「分享装扮」，进入统一的作者页面。',''],
 // iOS 包不带美化投稿（见 docs/ios-package.md），这一步不介绍码分享。
 packageHas('beautySubmission')
  ?['share-page','文件、图片或分享码','文件分享和图片分享可直接导出。码分享需要投稿审核，通过后获得专属码；所有分类的作品和提交都在同一个作者页面。','完成引导']
  :['share-page','文件，或一张分享图片','文件分享和图片分享可直接导出，对方可通过「导入装扮」导入。','完成引导'],
] as const;
export default function DecorationGuide({step,onNext,onSkip}:{step:number;onNext:()=>void;onSkip:()=>void}){
 const item=steps[step];const [blocked,setBlocked]=useState(()=>!!document.querySelector('dialog[open]'));
 useEffect(()=>{const check=()=>setBlocked(!!document.querySelector('dialog[open]'));const observer=new MutationObserver(check);observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});check();return()=>observer.disconnect();},[]);
 const [rect,setRect]=useState<{left:number;top:number;width:number;height:number}|null>(null);
 useEffect(()=>{
  setRect(null);
  if(!item||blocked)return;
  const target=document.querySelector<HTMLElement>(`[data-dress-guide="${item[0]}"]`);
  if(!target)return;
  target.scrollIntoView?.({block:'nearest',inline:'nearest'});
  const place=()=>{const r=target.getBoundingClientRect();setRect({left:r.left,top:r.top,width:r.width,height:r.height});};
  const observer=new ResizeObserver(place);observer.observe(target);place();
  window.addEventListener('resize',place);document.addEventListener('scroll',place,true);
  return()=>{observer.disconnect();window.removeEventListener('resize',place);document.removeEventListener('scroll',place,true);};
 },[step,item,blocked]);
 if(!item||blocked)return null;
 return createPortal(<div className="dress-guide-layer">
  {rect&&<div aria-hidden="true" className="dress-guide-focus" style={rect}/>}
  <section role="region" aria-label="聊天装扮使用引导" aria-live="polite" className="dress-guide-note">
   <header><small>认识聊天装扮 · {step+1}/{steps.length}</small><button onClick={onSkip}>跳过引导</button></header>
   <h3>{item[1]}</h3><p>{item[2]}</p>
   {item[3]?<button className="dress-guide-next" onClick={onNext}>{item[3]} →</button>:<small className="dress-guide-wait">轻点高亮的按钮以继续</small>}
  </section>
 </div>,document.body);
}
