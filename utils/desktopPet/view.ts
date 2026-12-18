import {blocked,cleanSummary} from './commentary';
import {isSelfPet} from './self';
import type {AppID} from '../../types';
import type {PetState} from './state';

export type PetViewMode='text'|'image';
const omit='.pet-stage,[data-pet-private],[data-app-lock-screen],input,textarea,[contenteditable]:not([contenteditable="false"]),script,style,noscript,iframe';
const credential=/\b(?:sk-|eyJ|gh[pousr]_|github_pat_|Bearer\s+)[A-Za-z0-9_./+=-]{8,}|(?:密钥|API\s*Key|验证码|口令|密码)\s*[:：=]\s*\S+/i;
function visibleText(root:Element){
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    const parts:string[]=[];
    const visible=new WeakMap<Element,boolean>();
    function painted(el:Element):boolean{
        const cached=visible.get(el);
        if(cached!==undefined)return cached;
        const style=getComputedStyle(el);
        const result=style.display!=='none'&&style.opacity!=='0'&&(!el.parentElement||painted(el.parentElement));
        visible.set(el,result);return result;
    }
    let size=0;
    while(walker.nextNode() && size<12000){
        const node=walker.currentNode,el=node.parentElement;
        if(!el || !node.textContent?.trim() || el.closest(omit))continue;
        const box=el.getBoundingClientRect();
        if(box.bottom<=0 || box.right<=0 || box.top>=innerHeight || box.left>=innerWidth)continue;
        const style=getComputedStyle(el);
        if(style.visibility!=='visible'||!painted(el)||credential.test(node.textContent))continue;
        const range=document.createRange();
        let excerpt='';
        // A partially scrolled paragraph may have visible and off-screen text in the same node.
        for(let i=0;i<node.textContent.length && size+excerpt.length<12000;i+=12){
            range.setStart(node,i);range.setEnd(node,Math.min(i+12,node.textContent.length));
            const rects=Array.from(range.getClientRects());
            if(!rects.length||!rects.every(r=>r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&
                [r.left+.1,r.right-.1].every(x=>el===document.elementFromPoint(x,(r.top+r.bottom)/2))))continue;
            excerpt+=range.toString();
        }
        if(excerpt.trim()){parts.push(cleanSummary(excerpt));size+=excerpt.length+1;}
    }
    return parts.join('\n').slice(0,12000);
}
// html2canvas 1.4 cannot read the CSS Color 4 values used by several launcher themes.
function normalizeCaptureColors(doc:Document,root:Element){
    const ctx=doc.createElement('canvas').getContext('2d',{willReadFrequently:true});
    if(!ctx||!doc.defaultView)return;
    const cache=new Map<string,string>();
    const rgb=(value:string)=>{
        const saved=cache.get(value);if(saved)return saved;
        ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);
        const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
        const resolved='rgba('+[r,g,b,a/255].join(',')+')';cache.set(value,resolved);return resolved;
    };
    const props=['color','background-color','background-image','border-top-color','border-right-color','border-bottom-color','border-left-color','box-shadow','text-shadow','text-decoration-color','outline-color','-webkit-text-stroke-color'];
    for(const el of [root,...Array.from(root.querySelectorAll('*'))]){
        if(!(el as HTMLElement).style)continue;
        const css=doc.defaultView.getComputedStyle(el);
        for(const key of props){
            const value=css.getPropertyValue(key);
            const safe=value.replace(/(?:oklab|oklch|lab|lch|color)\([^()]+\)/gi,rgb);
            if(value!==safe)(el as HTMLElement).style.setProperty(key,safe,'important');
        }
    }
}
export async function capturePetView(charId:string,mode:PetViewMode,app:AppID,state:PetState,valid:()=>boolean){
    if(isSelfPet(charId)||!valid()||blocked(app,state))throw Error('此页已停止分享');
    if(!document.getElementById('root'))throw Error('当前界面未就绪');
    // SullyOS mounts some visible sheets next to #root through React portals.
    const root=document.body;
    if(mode==='text')return {text:visibleText(root)};
    const {default:render}=await import('html2canvas');
    if(!valid())throw Error('页面已变化');
    const canvas=await render(root,{
        scale:Math.min(1.5,1100/Math.max(innerWidth,innerHeight)),width:innerWidth,height:innerHeight,
        x:window.scrollX,y:window.scrollY,useCORS:true,allowTaint:false,logging:false,
        ignoreElements:el=>el.matches('.pet-stage,script,noscript'),
        onclone:doc=>{
            // Preserve layout while covering controls, private images, drafts and credential strings.
            const style=doc.createElement('style');
            style.textContent=omit.split(',').filter(s=>!['style','script','noscript'].includes(s)).join(',')+'{opacity:0!important}';
            doc.head.append(style);
            normalizeCaptureColors(doc,doc.documentElement);
            // An opaque cover retains each control's footprint and conceals the pixels behind it.
            for(const field of Array.from(doc.querySelectorAll<HTMLElement>('input,textarea,iframe,[contenteditable=true]'))){
                const box=field.getBoundingClientRect();
                if(!box.width||!box.height)continue;
                const cover=doc.createElement('div');
                cover.style.cssText='position:absolute;pointer-events:none;z-index:2147483647;background:#eee9e3';
                Object.assign(cover.style,{left:(box.left+(doc.defaultView?.scrollX||0))+'px',top:(box.top+(doc.defaultView?.scrollY||0))+'px',width:box.width+'px',height:box.height+'px'});
                doc.body.append(cover);
            }
            const w=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);
            while(w.nextNode())if(!w.currentNode.parentElement?.closest('script,style')&&credential.test(w.currentNode.textContent||''))w.currentNode.textContent='••••';
        },
    });
    if(!valid())throw Error('页面已变化');
    return {text:'本次用户分享了当前可见的一帧。',image:canvas.toDataURL('image/jpeg',.84)};
}
