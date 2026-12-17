import React,{useRef,useState} from 'react';
import {CaretLeft, SquaresFour} from '@phosphor-icons/react';
import type {OSTheme} from '../../types';
import {trackWidgetPage} from '../../utils/homeShortcutAnalytics';
import {HomeShortcuts} from './HomeShortcuts';
import './specialHomePages.css';

const controls='button,a,input,select,textarea,[contenteditable="true"],[role="dialog"],[role="slider"],[role="button"],[data-launcher-control]';
type Start={x:number;y:number;id:number};

// Use the unoccupied part of the wallpaper. A canvas owns its camera or
// character gestures, so offer the edge button even on full-screen scenes.
export function SpecialHomePages({skin,staticPreview,home,board}:{
    skin:OSTheme['skin'];
    staticPreview:boolean;
    home:(covered:boolean)=>React.ReactNode;
    board:(back:()=>void)=>React.ReactNode;
}){
    const [open,setOpen]=useState(false);
    const start=useRef<Start>();
    const tab=useRef<HTMLButtonElement>(null);
    // The docked home chat is an ordinary part of the first page. The
    // composer still owns its gestures through controls above.
    const blocked=()=>!!tab.current?.parentElement?.querySelector('[data-home-overlay-open],dialog[open],[role="dialog"]:not(.home-life-chat),.homely-drawer,.homely-panel');
    const show=(swiped:boolean)=>{
        if(staticPreview || open)return;
        start.current=undefined;
        setOpen(true);
        trackWidgetPage(skin,swiped);
    };
    const back=()=>{
        start.current=undefined;
        setOpen(false);
        requestAnimationFrame(()=>tab.current?.focus({preventScroll:true}));
    };
    function begin(target:EventTarget,x:number,y:number,id:number){
        start.current=undefined;
        if(staticPreview || !(target instanceof Element) || target.closest(controls))return;
        if(open){
            const pages=target.closest('.launcher-pages');
            if(!pages || pages.scrollLeft>1 || pages.closest('.launcher-editing') || target.closest('.launcher-widget-face'))return;
        }else if(target.closest('canvas,video,[data-home-gesture]') || blocked())return;
        start.current={x,y,id};
    }
    function finish(x:number,y:number,id:number){
        const first=start.current;
        start.current=undefined;
        if(!first || first.id!==id)return;
        const dx=x-first.x;
        if(Math.abs(dx)<60 || Math.abs(dx)<Math.abs(y-first.y)*1.6)return;
        if(open && dx>0 && !tab.current?.closest('.special-home-pages')?.querySelector('.launcher-editing'))back();
        else if(!open && dx<0 && !blocked())show(true);
    }
    return <div data-special-home={skin} className="special-home-pages"
        onTouchStartCapture={e=>{
            if(e.touches.length!==1){start.current=undefined;return;}
            const t=e.touches[0];begin(e.target,t.clientX,t.clientY,t.identifier);
        }}
        onTouchEndCapture={e=>{
            const t=e.changedTouches[0];if(t)finish(t.clientX,t.clientY,t.identifier);
        }}
        onTouchCancelCapture={()=>{start.current=undefined;}}
        onPointerDownCapture={e=>{if(e.pointerType==='mouse' && e.button===0)begin(e.target,e.clientX,e.clientY,e.pointerId);}}
        onPointerUpCapture={e=>{if(e.pointerType==='mouse')finish(e.clientX,e.clientY,e.pointerId);}}
    >
        <div className="special-home-front" aria-hidden={open || undefined} {...(open?{inert:''}:{})}>
            {staticPreview ? home(false) : <HomeShortcuts>{home(open)}</HomeShortcuts>}
            {!staticPreview && <button ref={tab} type="button" className="special-widget-tab" aria-label="打开桌面组件页" onClick={()=>show(false)}>
                <span><SquaresFour size={17} weight="duotone"/><b>组件</b><CaretLeft size={10} weight="bold"/></span>
            </button>}
        </div>
        {open && <div className="special-widget-board">{board(back)}</div>}
    </div>;
}
