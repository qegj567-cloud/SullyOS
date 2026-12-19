import React,{lazy,Suspense,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useOS} from '../../context/OSContext';
import {AppID,type CharacterProfile} from '../../types';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {appShortcutLaunch} from '../../utils/appShortcutLaunch';
import {errands,type PetState} from '../../utils/desktopPet/state';
import {cardKey,dismissArrival,halfway,outingName} from '../../utils/desktopPet/raising';
import {petChat,petEvent} from '../../utils/desktopPet/actions';
import {isSelfPet,withSelfPet} from '../../utils/desktopPet/self';
import {changePets} from '../../utils/desktopPet/store';
import {PetRaising} from './PetRaising';
import './petRaising.css';
const Postcard=lazy(()=>import('./PostcardView'));
const PetCloset=lazy(()=>import('./PetCloset'));
export type PetMenuTab='journal'|'outing'|'growth'|'snacks'|'closet';
export default function PetCardMenu({state,char,anchor,onClose,onRun,onHide,onChat,onEat,busy,children,target}:{state:PetState;char:CharacterProfile;anchor:Element|null;onClose:()=>void;onRun:(mode:"text"|"image")=>void;onHide:()=>void;onChat:()=>void;onEat:(i:number)=>void;busy:boolean;children:React.ReactNode;target?:{tab?:PetMenuTab}}){
 const os=useOS(),menu=useRef<HTMLDivElement>(null),[tab,select]=useState(target?.tab==='closet'?'closet':''),p=state.pets[char.id];
 const latest=state.cards?.filter(c=>c.c.includes(char.id)).at(-1);
 const self=isSelfPet(char.id);
 const travelers=React.useMemo(()=>latest?.c.some(isSelfPet)?withSelfPet(os.characters,os.userProfile):os.characters,
    [latest,os.characters,os.userProfile]);
 const fresh=latest&&!latest.read,incident=p.outing?.event&&p.outing.choice==null&&Date.now()>=halfway(p.outing);
 const back=()=>{if(tab)select('');else onClose();return true;};
 useLocalBackHandler(back,90,tab!=='closet');
 useEffect(()=>{if(tab==='closet')return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!menu.current?.querySelector('dialog[open]')){e.preventDefault();e.stopImmediatePropagation();back();}};window.addEventListener('keydown',key,true);return ()=>window.removeEventListener('keydown',key,true);},[tab,onClose]);
 useLayoutEffect(()=>{
    const el=menu.current,stage=el?.closest('.pet-stage');if(!el||!stage||!anchor)return;
    function place(){
        const base=stage!.getBoundingClientRect(),a=anchor!.getBoundingClientRect(),pad=6;
        const vis=window.visualViewport,top=Math.max(0,(vis?.offsetTop??0)-base.top),bottom=Math.min(base.height,(vis?vis.offsetTop+vis.height:innerHeight)-base.top);
        const above=a.top-base.top-top-pad,below=bottom-(a.bottom-base.top)-pad,up=above>below;
        const room=Math.max(60,up?above:below),width=Math.min(324,base.width-2*pad);
        Object.assign(el!.style,{left:Math.max(pad,Math.min(base.width-width-pad,a.left+a.width/2-base.left-width/2))+'px',width:width+'px',maxHeight:room+'px',top:up?'auto':(bottom-room)+'px',bottom:up?(base.height-top-room)+'px':'auto'});
    }
    place();const ro=new ResizeObserver(place);ro.observe(stage);ro.observe(anchor);
    window.visualViewport?.addEventListener('resize',place);window.visualViewport?.addEventListener('scroll',place);
    return ()=>{ro.disconnect();window.visualViewport?.removeEventListener('resize',place);window.visualViewport?.removeEventListener('scroll',place);};
 },[anchor,tab==='closet']);
 function home(entry:string){appShortcutLaunch.request({appId:AppID.DesktopPet,entryId:entry,characterId:char.id});onClose();os.openApp(AppID.DesktopPet);}
 function openTab(k:string){
    if(k==='outing'&&tab!==k&&fresh&&latest.arrival&&latest.pendingNote){home('travel');return;}
    select(k===tab?'':k);
    if(k==='outing'&&tab!==k&&fresh){let marked=false;void changePets(s=>{const c=s.cards?.find(x=>cardKey(x)===cardKey(latest));if(c&&!c.read){dismissArrival(s,cardKey(c));c.read=true;marked=true;}}).then(()=>{if(marked)petEvent('收明信片');}).catch(()=>{});}
 }
 const opened=useRef<typeof target>();
 useEffect(()=>{
    if(!target || target===opened.current)return;
    opened.current=target;
    if(!target.tab)select('');
    else if(target.tab!==tab)openTab(target.tab);
 },[target]);
 if(tab==='closet')return <Suspense fallback={<button type="button" className="pet-menu pet-c2" onClick={onClose}>正在打开衣柜…</button>}>
    <PetCloset char={char} onClose={onClose} still={!!state.stillIds?.includes(char.id)} fromPhone={!anchor}/>
 </Suspense>;
 return <div ref={menu} className="pet-menu pet-c2" role="group" aria-label={char.name+'的快捷操作'}>
 <div className="c2-dossier"><div className="c2-left"><div className="c2-title-row"><strong>{char.name}</strong><small>{p.title||'初来乍到'}</small></div><small>团子币 {state.coins}</small><span className="c2-status">{p.outing?outingName(p.outing):p.task?errands[p.task.kind].name:fresh?'收到新明信片！':'闲逛中'}</span></div>
 <div className="c2-bars">{[['心情',p.mood,'#de9298'],['饱食',p.satiety,'#d6a667'],['元气',p.energy,'#88b7a2']].map(([name,val,color])=><div className="c2-bar-line" key={name}><span>{name}</span><div className="c2-track"><i style={{width:val+'%',background:String(color)}}/></div><span>{val}</span></div>)}</div><button className="pet-c2-close" aria-label="收起快捷操作" onClick={onClose}>×</button></div>
 <div className="c2-actions">
    <button className="pm-btn-hero" disabled={self||busy} onClick={()=>select(tab==='view'?'':'view')}>
        {self?'自己的桌宠无法借眼':busy?'正在听…':'吐槽当前页'}
    </button>
    {!self&&<button className="c2-sec-btn" onClick={onChat}>去私聊</button>}
    <button className="c2-peek-btn" onClick={onHide}>{p.peek?'展开桌宠':'贴边藏好'}</button>
 </div>
 {!self&&tab==='view'&&<div className="pet-paper-buttons"><p>让{char.name}看这一屏，短评会发到你们的私聊。</p><button onClick={()=>onRun('text')}>只看文字</button><button onClick={()=>onRun('image')}>看图</button></div>}
 <div className="c2-tabs">{['snacks','outing','journal','closet','growth'].map((k,i)=><button className="c2-tab" aria-expanded={tab===k} key={k} onClick={()=>openTab(k)}>{['点心铺','出门','手记','衣柜','成长'][i]}{k==='outing'&&(fresh||incident)&&<i aria-label="有新动态"/>}</button>)}</div>
 {tab&&<div className="pet-c2-drawer" key={tab}>
 {(tab==='snacks'||tab==='growth'||tab==='outing')&&<PetRaising state={state} char={char} section={tab} onEat={onEat}/>}
 {tab==='outing'&&latest&&<><Suspense fallback="正在拆信…"><Postcard card={latest} characters={travelers} notify={s=>os.addToast(s,'info')}/></Suspense><button onClick={()=>{if(latest.arrival&&!latest.pendingNote)void changePets(s=>dismissArrival(s,cardKey(latest))).then(()=>home('travel')).catch(()=>os.addToast('保存失败','error'));else home('travel');}}>本地群岛相册</button></>}
 {tab==='journal'&&state.journal.flatMap(e=>e.lines).filter(l=>l.charId===char.id).slice(-4).reverse().map((l,i)=>
    self?<div className="pet-paper-row" key={i}>{l.text}</div>
        :<button className="pet-paper-row" key={i} onClick={()=>petChat(os,l)}>{l.borrowed||l.sentToChat?'本人借看 · ':''}{l.text} ↗</button>)}
 {tab==='journal'&&!state.journal.some(e=>e.lines.some(l=>l.charId===char.id))&&<small>还没有手记</small>}
 {tab==='growth'&&<>{children}<div className="pet-paper-buttons"><button onClick={()=>void changePets(s=>{s.auto=!s.auto;}).catch(()=>os.addToast('保存失败','error'))}>本地碎碎念 {state.auto?'开':'关'}</button><button onClick={()=>home('care')}>进入桌宠主页</button></div></>}
 </div>}</div>;
}
