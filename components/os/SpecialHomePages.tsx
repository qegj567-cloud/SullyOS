import React,{useLayoutEffect,useRef,useState} from 'react';
import {AppID,type OSTheme} from '../../types';
import {trackWidgetPage} from '../../utils/homeShortcutAnalytics';
import {usePickReopen} from '../../utils/elementPickSession';
import {HomeShortcuts} from './HomeShortcuts';
import './specialHomePages.css';

const controls='input,select,textarea,[contenteditable="true"],[role="dialog"],[role="slider"],[role="tablist"],video[controls],[data-launcher-control],[data-home-gesture]';
const overlays='[data-home-overlay-open],[data-photo-active="true"],dialog[open],[role="dialog"]:not(.home-life-chat),.homely-drawer,.homely-panel,.launcher-editing';
type Direction='left'|'right';
type Start={x:number;y:number;id:number;pages:HTMLElement|null;atFirst:boolean;atLast:boolean};

const atStart=(pages:HTMLElement)=>pages.scrollLeft<=1;
const atEnd=(pages:HTMLElement)=>pages.scrollLeft+pages.clientWidth>=pages.scrollWidth-1;
const outward=(start:Start,dx:number)=>dx>0?start.atFirst:start.atLast;
const horizontal=(dx:number,dy:number)=>Math.abs(dx)>=Math.abs(dy)*1.6;

// 横向列表和组件自己的滚动优先，普通按钮仍可作为划页起点。
function ownsSwipe(target:Element,boundary:Element){
    if(target.closest(controls))return true;
    // 居家第一视角不转镜头，陪伴立绘也只处理轻触。其他画布保留原有手势。
    if(target.closest('canvas')&&!target.closest('.homely-scene,.companion-stage-canvas'))return true;
    for(let el:Element|null=target;el&&el!==boundary;el=el.parentElement){
        if(el.scrollWidth>el.clientWidth+1&&/^(auto|scroll)$/.test(getComputedStyle(el).overflowX))return true;
    }
    return false;
}

export function SpecialHomePages({skin,staticPreview,home,board}:{
    skin:OSTheme['skin'];
    staticPreview:boolean;
    home:(covered:boolean)=>React.ReactNode;
    board:(back:()=>void)=>React.ReactNode;
}){
    const [entry,setEntry]=useState<Direction|null>(null);
    const open=entry!==null;
    // 「选择元素」从组件样式出发，回来时先翻到组件页，组件库由里面的网格桌面打开
    usePickReopen(AppID.Launcher,()=>!staticPreview,()=>setEntry(current=>current??'left'),'widgets');
    const start=useRef<Start>();
    const front=useRef<HTMLDivElement>(null),widgets=useRef<HTMLDivElement>(null);
    const suppressClick=useRef(false);
    const blocked=()=>!!(open?widgets:front).current?.querySelector(overlays);
    useLayoutEffect(()=>{
        const surface=widgets.current;
        if(!open||!surface)return;
        surface.focus({preventScroll:true});
        // Edge 在首尾继续划会穿透到浏览器历史。只接管从边界开始向外的单指横划，
        // 保留原生分页、横屏纵向滚动和编辑拖拽。移动期间不读布局。
        const guardHistory=(event:TouchEvent)=>{
            const gesture=start.current;
            if(!gesture?.pages||!event.cancelable||event.touches.length!==1)return;
            const touch=event.touches[0],dx=touch.clientX-gesture.x;
            if(touch.identifier===gesture.id&&Math.abs(dx)>5&&outward(gesture,dx)&&horizontal(dx,touch.clientY-gesture.y)){
                event.preventDefault();
            }
        };
        surface.addEventListener('touchmove',guardHistory,{passive:false,capture:true});
        return ()=>surface.removeEventListener('touchmove',guardHistory,true);
    },[open]);
    const show=(direction:Direction,swiped:boolean)=>{
        if(staticPreview || open)return;
        start.current=undefined;
        setEntry(direction);
        trackWidgetPage(skin,swiped);
    };
    const back=()=>{
        start.current=undefined;
        setEntry(null);
        requestAnimationFrame(()=>front.current?.focus({preventScroll:true}));
    };
    function begin(target:EventTarget,x:number,y:number,id:number){
        start.current=undefined;
        suppressClick.current=false;
        const surface=(open?widgets:front).current;
        if(staticPreview || !(target instanceof Element) || !surface?.contains(target))return;
        const pages=open?target.closest<HTMLElement>('.launcher-pages'):null;
        if((open&&!pages)||blocked()||ownsSwipe(target,pages||surface))return;
        // 滑动前已在边界，松手后仍在同一边界才返回。普通翻页即使刚好到头也不退出。
        const atFirst=!pages||atStart(pages);
        const atLast=!pages||atEnd(pages);
        if(atFirst||atLast)start.current={x,y,id,pages,atFirst,atLast};
    }
    function finish(x:number,y:number,id:number){
        const first=start.current;
        start.current=undefined;
        if(!first || first.id!==id)return;
        const dx=x-first.x;
        if(Math.abs(dx)<60 || !horizontal(dx,y-first.y) || blocked())return;
        const {pages}=first;
        if(pages){
            if(!widgets.current?.contains(pages))return;
            if(!outward(first,dx)||!(dx>0?atStart(pages):atEnd(pages)))return;
            back();
        }else if(!open)show(dx>0?'right':'left',true);
        // 由同一次手势合成的 click 不能穿透去启动应用或点击刚出现的组件。
        suppressClick.current=true;
    }
    return <div data-special-home={skin} className="special-home-pages"
        onClickCapture={e=>{
            if(suppressClick.current&&e.detail){e.preventDefault();e.stopPropagation();suppressClick.current=false;}
        }}
        onTouchStartCapture={e=>{
            if(e.touches.length!==1){start.current=undefined;return;}
            const t=e.touches[0];begin(e.target,t.clientX,t.clientY,t.identifier);
        }}
        onTouchEndCapture={e=>{
            if(e.touches?.length){start.current=undefined;return;}
            const t=e.changedTouches[0];if(t)finish(t.clientX,t.clientY,t.identifier);
        }}
        onTouchCancelCapture={()=>{start.current=undefined;}}
        onPointerDownCapture={e=>{if(e.pointerType!=='touch'&&e.button===0)begin(e.target,e.clientX,e.clientY,e.pointerId);}}
        onPointerUpCapture={e=>{if(e.pointerType!=='touch')finish(e.clientX,e.clientY,e.pointerId);}}
        onPointerCancelCapture={e=>{if(e.pointerType!=='touch')start.current=undefined;}}
    >
        <div ref={front} className="special-home-front" aria-hidden={open || undefined} {...(open?{inert:''}:{})}
            role="region" tabIndex={staticPreview?undefined:0} aria-label={staticPreview?'桌面预览':'桌面首页，按左或右方向键打开组件页'}
            aria-keyshortcuts={staticPreview?undefined:'ArrowLeft ArrowRight'}
            onKeyDown={e=>{
                if(e.target!==e.currentTarget||e.repeat||e.altKey||e.ctrlKey||e.metaKey||staticPreview||blocked())return;
                if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
                    e.preventDefault();
                    show(e.key==='ArrowRight'?'right':'left',false);
                }
            }}>
            {staticPreview ? home(false) : <HomeShortcuts>{home(open)}</HomeShortcuts>}
        </div>
        {open&&<div ref={widgets} className="special-widget-board" data-entry={entry} tabIndex={-1} role="region"
            aria-label="桌面组件页" aria-keyshortcuts="Escape" onKeyDown={e=>{
                if(e.key==='Escape'&&!e.defaultPrevented&&!blocked()&&e.currentTarget.contains(e.target as Node)){
                    e.preventDefault();e.stopPropagation();back();
                }
            }}>{board(back)}</div>}
    </div>;
}
