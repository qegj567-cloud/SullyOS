import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {CharacterGroup,CharacterProfile} from '../../types';
import {characterRemark} from '../../utils/characterRemark';
import {isImageValue} from '../../utils/blobRef';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {filterCharactersByGroup,sortCharacterGroups,GROUP_FILTER_ALL,GROUP_FILTER_UNGROUPED} from '../character/CharacterGroupFilter';
import TokenImg from '../os/TokenImg';
import {MomentArt,type Festival} from './MomentArt';
import {FifthPresence} from './christmas/fifth/FifthPresence';
import './momentLobby.css';

type Invitation={
    kind:Festival; caption:string; pastCaption?:string; recordKey:string;
    pick:(id:string)=>void; remove?:(id:string)=>void;
};
// 活动日期按玩家所在地日历，与角色时区、剧情钟、活动入口是否可用分开。
const calendar:Record<Festival,{festival:string;name?:string;start:number;end?:number}>={
    christmas:{festival:'圣诞节',name:'第五分钟',start:1223,end:1225},
    qixi:{festival:'七夕',name:'星月梦境童话',start:819},
    tiny:{festival:'520',name:'如果 TA 变得小小的',start:520},
    white:{festival:'白色情人节',start:314},
    valentine:{festival:'情人节',start:214},
};
export function invitationLabel(kind:Festival,now:Date){
    const {start,end=start,festival,name}=calendar[kind];
    const day=(now.getFullYear()-2026)*10000+(now.getMonth()+1)*100+now.getDate();
    const status=day<start?'预热':day>end?'往期':'进行中';
    const stamp=(n:number)=>String(n).padStart(4,'0').replace(/^(..)/,'$1.');
    return {status,date:stamp(start)+(end===start?'':' – '+stamp(end)),occasion:name?festival:'',title:name||festival};
}

function useLocalDay(){
    const [today,setToday]=useState(()=>new Date());
    useEffect(()=>{
        let timer:ReturnType<typeof setTimeout>;
        function refresh(){
            clearTimeout(timer);
            const now=new Date();
            setToday(now);
            const next=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
            timer=setTimeout(refresh,Math.max(1,next.getTime()-now.getTime()));
        }
        refresh();
        document.addEventListener('visibilitychange',refresh);
        return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',refresh);};
    },[]);
    return today;
}
export type MomentView={
    kind?:Festival; query?:string; group?:string; recorded?:boolean;
    scroll?:number; listTop?:number; last?:string; focus?:Festival;
};
type LobbyProps={
    events:Invitation[]; characters:CharacterProfile[]; groups:CharacterGroup[]; current?:string;
    memory:React.MutableRefObject<MomentView>; close:()=>void; blocked:boolean; direct?:boolean; onHold?:(id:number)=>void;
};

function Icon({name}:{name:'back'|'next'|'find'|'close'|'filter'|'arrow'|'down'}){
    const paths={back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',find:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',close:'M6 6l12 12M6 18 18 6',filter:'M3 7h6m4 0h8M3 17h11m4 0h3M9 4v6m8 4v6',arrow:'M3 12h17m-6-6 6 6-6 6',down:'m5 9 7 7 7-7'};
    return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}

function Avatar({char}:{char:CharacterProfile}){
    const [failed,fail]=useState('');
    if(isImageValue(char.avatar)&&failed!==char.avatar)
        return <TokenImg alt="" className="sm-face" value={char.avatar} decoding="async" loading="lazy" draggable={false} onError={()=>fail(char.avatar)}/>;
    return <span className="sm-face" aria-hidden="true">{char.avatar&&char.avatar.length<8&&!isImageValue(char.avatar)?char.avatar:Array.from(char.name)[0]}</span>;
}
const clean=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const hasRecord=(c:CharacterProfile,key:string)=>!!c.specialMomentRecords?.[key];

export function MomentLobby({events,characters,groups,current,memory,close,blocked,onHold,direct}:LobbyProps) {
    const {foreground}=React.useContext(FifthPresence);
    const today=useLocalDay();
    const [view,update]=useState(memory.current);
    const event=direct?events[0]:events.find(e=>e.kind===view.kind);
    const query=view.query||'';
    const input=useRef<HTMLInputElement>(null);
    const deck=useRef<HTMLDivElement>(null);
    const heading=useRef<HTMLHeadingElement>(null);
    function change(next:MomentView){ memory.current=next;update(next); }
    function filter(values:MomentView){ change({...view,...values,listTop:0,last:undefined}); }
    const back=()=>{
        if(input.current&&document.activeElement===input.current){input.current.blur();return true;}
        if(!event)return false;
        if(direct){close();return true;}
        change({scroll:view.scroll,focus:event.kind});return true;
    };
    useLocalBackHandler(back,15,foreground&&!!event&&!blocked);
    useEffect(()=>{
        if(!foreground||!event||blocked)return;
        const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing){e.preventDefault();back();}};
        window.addEventListener('keydown',escape);
        return ()=>window.removeEventListener('keydown',escape);
    });
    useLayoutEffect(()=>{
        if(event){heading.current?.focus({preventScroll:true});return;}
        if(deck.current){
            deck.current.scrollTop=view.scroll||0;
            if(view.focus)deck.current.querySelector<HTMLButtonElement>('[data-kind="'+view.focus+'"]')?.focus({preventScroll:true});
        }
    },[event?.kind]);
    const folders=useMemo(()=>sortCharacterGroups(groups),[groups]);
    const groupNames=useMemo(()=>new Map(folders.map(g=>[g.id,g.name])),[folders]);
    const group=view.group&&(view.group===GROUP_FILTER_UNGROUPED||groupNames.has(view.group))?view.group:GROUP_FILTER_ALL;
    const key=event?.recordKey;
    const matches=useMemo(()=>{
        if(!key)return [];
        const term=clean(query);
        return filterCharactersByGroup(characters,groups,group)
            .filter(c=>!term||clean(c.name).includes(term)||clean(characterRemark(c.description)).includes(term))
            .sort((a,b)=>Number(b.id===current)-Number(a.id===current)||
                Number(hasRecord(b,key))-Number(hasRecord(a,key))||
                (b.specialMomentRecords?.[key]?.timestamp||0)-(a.specialMomentRecords?.[key]?.timestamp||0));
    },[characters,groups,group,query,current,key]);
    const saved=useMemo(()=>key?matches.filter(c=>hasRecord(c,key)):[],[matches,key]);
    const rows=view.recorded?saved:matches;
    const grouped=folders.length>0;
    // 点别处或滑动列表时收键盘。按下时不收：键盘一收标题重新出现、列表下移，抬手会选中上一位。
    // 等 click（目标已定）或 pointercancel（浏览器开始滚动）再收；从搜索框里拖选文字到外面不算。
    const fromSearch=useRef(false);
    useEffect(()=>{if(blocked)input.current?.blur();},[blocked]); // 长按弹出确认框时没有 click
    const inSearch=(target:EventTarget)=>!!input.current?.parentElement?.contains(target as Node);
    const dismissKeyboard=(e:React.SyntheticEvent)=>{
        if(!fromSearch.current&&!inSearch(e.target))input.current?.blur();
    };
    return <section className="sm-lobby" data-kind={event?.kind} aria-label="特别时光"
        onPointerDownCapture={e=>{fromSearch.current=inSearch(e.target);}} onClickCapture={dismissKeyboard} onPointerCancelCapture={dismissKeyboard}>
        <header className="sm-header">
            <button type="button" onClick={()=>event?back():close()} aria-label={direct?'返回':event?'返回活动列表':'回到桌面'}><Icon name="back"/></button>
            <h1 ref={heading} tabIndex={-1}>{event?invitationLabel(event.kind,today).title:'特别时光'}</h1>
        </header>
        {!event?<div className="sm-deck" ref={deck}>
            <div className="sm-cards">{events.map(e=>({e,...invitationLabel(e.kind,today)}))
                .sort((a,b)=>Number(b.status==='进行中')-Number(a.status==='进行中')).map(({e,date,status,title,occasion})=>{
                const count=characters.reduce((n,c)=>n+Number(hasRecord(c,e.recordKey)),0);
                return <button type="button" key={e.kind} className="sm-invite" data-kind={e.kind}
                    onClick={()=>change({kind:e.kind,scroll:deck.current?.scrollTop})}>
                    <span className="sm-date"><span>{date}</span>{occasion&&<span>{occasion}</span>}
                        <span className="sm-state" data-live={status==='进行中'}>{status}</span>
                    </span>
                    <strong>{title}</strong>
                    <span className="sm-caption">{status==='往期'&&e.pastCaption||e.caption}</span>
                    <span className="sm-choose">选择角色 <Icon name="arrow"/>{!!count&&<small>{count} 位有记录</small>}</span>
                    <MomentArt kind={e.kind}/>
                </button>;
            })}</div>
        </div>:<div className="sm-picker">
            <div className="sm-intro"><h2>选择角色</h2><MomentArt kind={event.kind}/></div>
            <div className="sm-tools">
                <div className="sm-search">
                    <Icon name="find"/>
                    <input ref={input} enterKeyHint="search" placeholder="搜索名字或备注" aria-label="搜索名字或备注"
                        autoComplete="off" spellCheck={false} value={query} onChange={e=>filter({query:e.target.value})}
                        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur();}}/>
                    {!!query&&<button type="button" aria-label="清空搜索" onClick={()=>{filter({query:''});input.current?.focus();}}><Icon name="close"/></button>}
                </div>
                {grouped&&<label className="sm-groups" data-filtered={group!==GROUP_FILTER_ALL}>
                    <Icon name="filter"/><span>{group===GROUP_FILTER_ALL?'分组':groupNames.get(group)||'未分组'}</span><Icon name="down"/>
                    <select aria-label="按角色分组筛选" value={group} onChange={e=>filter({group:e.target.value})}>
                        <option value={GROUP_FILTER_ALL}>全部分组</option>
                        {folders.map(g=><option value={g.id} key={g.id}>{g.name}</option>)}
                        <option value={GROUP_FILTER_UNGROUPED}>未分组</option>
                    </select>
                </label>}
            </div>
            <div className="sm-tabs" role="group" aria-label="按活动记录筛选">
                <button type="button" aria-pressed={!view.recorded} onClick={()=>filter({recorded:false})}>全部 <span>{matches.length}</span></button>
                <button type="button" aria-pressed={!!view.recorded} onClick={()=>filter({recorded:true})}>有记录 <span>{saved.length}</span></button>
                <span className="sm-announce" role="status">找到 {rows.length} 位角色</span>
            </div>
            {rows.length?<MomentRows key={JSON.stringify([query,group,view.recorded])}
                {...{event,rows,groupNames,blocked,current,onHold}} top={view.listTop||0} last={view.last}
                choose={(id,top)=>{change({...view,listTop:top,last:id});event.pick(id);}}/>:
                <div className="sm-none"><p>{!characters.length?'还没有角色':!query&&view.recorded?'还没有这场活动的记录':'没找到符合条件的角色'}</p>
                    {!!characters.length&&<button type="button" onClick={()=>filter({query:'',group:GROUP_FILTER_ALL,recorded:false})}>查看全部角色</button>}
                </div>}
            {event.remove&&saved.length>0&&<small className="sm-hint">长按有记录的角色，可删除本活动记录</small>}
        </div>}
    </section>;
}

// 只加载可见头像及前后几行。行高以 rem 标尺实测，字体和横竖屏变动时重新计算。
// 键盘弹着时只放行带 overflow-y-auto 类名的滚动区（见 utils/iosStandalone.ts），不带就滑不动、也收不了键盘。
function MomentRows({event,rows,top,last,groupNames,current,blocked,choose,onHold}:{
    event:Invitation; rows:CharacterProfile[]; top:number; last?:string; current?:string; blocked:boolean;
    groupNames:Map<string,string>; choose:(id:string,top:number)=>void; onHold?:LobbyProps['onHold'];
}){
    const list=useRef<HTMLDivElement>(null), ruler=useRef<HTMLDivElement>(null);
    const [windowed,setWindow]=useState({from:0,end:14});
    const height=useRef(76);
    const press=useRef<{id:string;x:number;y:number;timer:ReturnType<typeof setTimeout>}>();
    const ignored=useRef('');
    function cancel(){clearTimeout(press.current?.timer);press.current=undefined;}
    const refresh=()=>{
        const el=list.current;
        if(!el)return;
        const size=height.current=ruler.current?parseFloat(getComputedStyle(ruler.current).height)||76:76;
        const first=Math.floor(el.scrollTop/size);
        const from=Math.max(first-4,0),end=first+Math.ceil((el.clientHeight||600)/size)+5;
        setWindow(prev=>prev.from===from&&prev.end===end?prev:{from,end});
    };
    useLayoutEffect(()=>{
        if(list.current){
            list.current.scrollTop=top;
            const index=last?rows.findIndex(c=>c.id===last):-1;
            const size=ruler.current?parseFloat(getComputedStyle(ruler.current).height)||76:76;
            if(index>=0&&(index*size<top-size||(index+1)*size>top+list.current.clientHeight+size)){
                list.current.scrollTop=Math.max(0,index*size-list.current.clientHeight/2);
            }
        }
        refresh();
        const observer=typeof ResizeObserver==='function'?new ResizeObserver(refresh):null;
        if(list.current)observer?.observe(list.current);
        if(ruler.current)observer?.observe(ruler.current);
        return ()=>{observer?.disconnect();cancel();};
    },[]);
    const [target,focus]=useState<number>();
    useLayoutEffect(()=>{
        if(target===undefined)return;
        list.current?.querySelector<HTMLButtonElement>('[data-index="'+target+'"]')?.focus({preventScroll:true});
        focus(undefined);
    },[target,windowed]);
    function navigate(e:React.KeyboardEvent,index:number){
        const next=e.key==='ArrowDown'?index+1:e.key==='ArrowUp'?index-1:e.key==='Home'?0:e.key==='End'?rows.length-1:undefined;
        if(next===undefined||!list.current)return;
        e.preventDefault();
        const i=Math.max(0,Math.min(next,rows.length-1)),h=height.current,el=list.current;
        if(i*h<el.scrollTop)el.scrollTop=i*h;
        else if((i+1)*h>el.scrollTop+el.clientHeight)el.scrollTop=(i+1)*h-el.clientHeight;
        refresh();focus(i);
    }
    return <div className="sm-rows overflow-y-auto" role="list" aria-label="可选角色" ref={list} onScroll={()=>{cancel();refresh();}}>
        <div ref={ruler} className="sm-ruler" aria-hidden="true"/>
        <div style={{height:'calc(var(--row) * '+rows.length+')'}}>
            {rows.slice(windowed.from,windowed.end).map((char,k)=>{
                const index=k+windowed.from, record=hasRecord(char,event.recordKey);
                const remove=record?event.remove:undefined;
                const detail=[char.id===current?'当前角色':'',groupNames.get(char.groupId||''),char.chatShowRemark?characterRemark(char.description):''].filter(Boolean).join(' · ');
                return <div key={char.id} role="listitem" aria-setsize={rows.length} aria-posinset={index+1}
                    className="sm-row" style={{top:'calc(var(--row) * '+index+')'}}>
                    <button type="button" title={char.name} data-index={index} data-last={last===char.id}
                        onKeyDown={e=>{if(e.key==='Delete'&&remove&&!blocked){e.preventDefault();remove(char.id);}else navigate(e,index);}}
                        onPointerDown={e=>{
                            cancel();ignored.current='';
                            if(!remove||blocked||e.button!==0||!e.isPrimary)return;
                            press.current={id:char.id,x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
                                cancel();ignored.current=char.id;onHold?.(e.pointerId);remove(char.id);
                            },600)};
                        }}
                        onPointerMove={e=>{
                            const p=press.current;
                            if(p&&Math.hypot(p.x-e.clientX,p.y-e.clientY)>8){ignored.current=p.id;cancel();}
                        }}
                        onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
                        onContextMenu={e=>{
                            e.preventDefault();
                            if(remove&&!blocked&&ignored.current!==char.id){cancel();ignored.current=char.id;remove(char.id);}
                        }}
                        onClick={e=>{if(!blocked&&(e.detail===0||ignored.current!==char.id))choose(char.id,list.current?.scrollTop||0);}}>
                        <Avatar char={char}/>
                        <span className="sm-identity"><b>{char.name}</b>{!!detail&&<small>{detail}</small>}</span>
                        {record&&<span className="sm-record">有记录</span>}
                        <Icon name="next"/>
                    </button>
                </div>;
            })}
        </div>
    </div>;
}
