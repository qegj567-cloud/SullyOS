import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {CaretLeft, Check, DotsThree, MagnifyingGlass, Plus, X} from '@phosphor-icons/react';
import type {CharacterProfile} from '../../types';
import {useOS} from '../../context/OSContext';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {SESSION_SPACE_ID} from '../../utils/userSpaces';
import {BUILTIN_SULLY_ID} from '../../utils/sullyIdentity';
import {petEvent,recordStudioAction} from '../../utils/desktopPet/actions';
import {changePets} from '../../utils/desktopPet/store';
import {setStillPet} from '../../utils/desktopPet/state';
import {lookSaveMessage,saveVectorPet} from '../../utils/desktopPet/saveLook';
import {loadPetRuntime,type ClosetChange,type ClosetIndex,type ClosetRow,type PetClosetSession,type Project,type QuickLookSummary} from '../../utils/desktopPet/runtime';
import {matchesSearch} from '../../utils/textSearch';
import SearchField from '../os/SearchField';
import './petCloset.css';

type Visit = {session:PetClosetSession; base?:Project; catalog:ClosetIndex};
type Choice = {id:string; name:string; saved?:ClosetRow; preset?:QuickLookSummary};
type Preview = {src:string; fits:boolean};
type Action = 'add'|'rename'|'delete'|'assign'|'save';
type Props = {char:CharacterProfile; still:boolean; onClose:()=>void; fromPhone?:boolean};
const slotLabels:Record<string,string>={headwear:'头饰',face:'面饰',coat:'上装',sleeve:'袖子',legwear:'腿部',collar:'衣领',bow:'领结',bottom:'下装',back:'背饰',shoe:'鞋子',sock:'袜子',bag:'包袋'};
const rowHeight=142, columns=3;

// Keep only the visible rows plus one on each side. Avoid overlapping expensive
// SVG work when a fling or search replaces the current set of cards.
function ClothesGrid({items,preview,select,selected,organize}:{items:Choice[];preview:(item:Choice)=>Promise<Preview>;select:(item:Choice)=>void;selected?:string;organize:(row:ClosetRow)=>void}){
    const grid=useRef<HTMLDivElement>(null);
    const [range,setRange]=useState({first:0,count:columns*4});
    const cache=useMemo(()=>new Map<string,Preview>(),[preview]);
    const [,refresh]=useState(0);
    const running=useRef<Promise<void>|undefined>(undefined);
    useLayoutEffect(()=>{
        const el=grid.current!;
        el.scrollTop=0;
        let frame=0;
        const measure=()=>{
            frame=0;
            const first=Math.max(0,Math.floor(el.scrollTop/rowHeight)-1)*columns;
            const count=(Math.ceil(el.clientHeight/rowHeight)+3)*columns;
            setRange(prev=>prev.first===first && prev.count===count?prev:{first,count});
        };
        const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure);};
        const observer=new ResizeObserver(schedule);
        observer.observe(el);
        el.addEventListener('scroll',schedule,{passive:true});
        measure();
        return ()=>{observer.disconnect();el.removeEventListener('scroll',schedule);cancelAnimationFrame(frame);};
    },[items]);
    const visible=useMemo(()=>items.slice(range.first,range.first+range.count),[items,range]);
    useEffect(()=>{
        let stopped=false,frame=0;
        const fill=async()=>{
            if(running.current)await running.current;
            if(stopped)return;
            const item=visible.find(x=>!cache.has(x.id));
            if(!item)return;
            running.current=preview(item).catch(()=>({src:'',fits:true})).then(result=>{
                if(stopped)return;
                cache.set(item.id,result);
                if(cache.size>36){
                    const old=[...cache.keys()].find(k=>!visible.some(x=>x.id===k));
                    if(old)cache.delete(old);
                }
                refresh(n=>n+1);
                frame=requestAnimationFrame(fill);
            });
        };
        frame=requestAnimationFrame(fill);
        return ()=>{stopped=true;cancelAnimationFrame(frame);};
    },[cache,visible,preview]);
    return <div className="pc-grid" ref={grid} aria-label="试穿款式">
        <div style={{height:Math.ceil(items.length/columns)*rowHeight}}>
            <div className="pc-cards" style={{transform:'translateY('+range.first/columns*rowHeight+'px)',gridAutoRows:rowHeight}}>
                {visible.map(item=>{
                    const img=cache.get(item.id),row=item.saved;
                    const kind=row?(row.kind==='outfit'?'整套':row.shelfLabel || slotLabels[row.slots[0]] || '单件'):item.preset?.style;
                    return <div key={item.id} className="pc-entry">
                        <button type="button" aria-pressed={selected===item.id} aria-label={'试穿'+item.name} onClick={()=>select(item)} disabled={img?.fits===false}>
                            {img?.src?<img alt="" src={img.src} decoding="async"/>:<span className="pc-dummy">{img?'查看':'…'}</span>}
                            <b>{item.name}</b><small>{img?.fits===false?'其他素体':kind}</small>
                        </button>
                        {row&&<button className="pc-move" aria-label={'分类 '+row.name} onClick={()=>organize(row)}><DotsThree weight="bold" size={20}/></button>}
                    </div>;
                })}
            </div>
        </div>
    </div>;
}

export default function PetCloset({char,still,onClose,fromPhone=false}:Props){
    const os=useOS();
    const [visit,setVisit]=useState<Visit>();
    const [looks,setLooks]=useState<QuickLookSummary[]>();
    const [builtIn,setBuiltIn]=useState(false);
    const [query,search]=useState('');
    const [category,filter]=useState<string>();
    const [kind,setKind]=useState<ClosetRow['kind']>();
    const [chosen,setChosen]=useState<{item:Choice;project?:Project;image?:string}>();
    const [action,edit]=useState<Action>();
    const [target,setTarget]=useState<ClosetRow>();
    const [name,rename]=useState('');
    const [busy,setBusy]=useState(false);
    const [error,warn]=useState('');
    const [retry,reload]=useState(0);
    const [loadFailed,setLoadFailed]=useState(false);
    const reportedOpen=useRef(false);
    const live=useRef(false),ticket=useRef(0),dialog=useRef<HTMLDialogElement>(null);
    const nav=useRef<HTMLElement>(null);
    useLayoutEffect(()=>{
        const bar=nav.current,active=bar?.querySelector<HTMLElement>('button[aria-pressed=true]');
        if(!bar||!active)return;
        const {left,right}=bar.getBoundingClientRect(),box=active.getBoundingClientRect();
        if(box.left<left||box.right>right)bar.scrollLeft+=box.left-left-(bar.clientWidth-box.width)/2;
    },[category,kind,builtIn,action]);
    const raw=char.chibiStudio?.vectorPet?.project;
    const session=visit?.session;
    const close=()=>{if(!busy){if(action){edit(undefined);warn('');}else onClose();}return true;};
    useLocalBackHandler(close,97);
    useLayoutEffect(()=>{
        const el=dialog.current!;
        el.showModal();
        return ()=>el.close();
    },[]);
    useEffect(()=>{
        live.current=true;
        return ()=>{live.current=false;ticket.current++;};
    },[]);
    useEffect(()=>{
        let stopped=false;
        setLoadFailed(false);warn('');
        void loadPetRuntime().then(async rt=>{
            const base=raw || (char.id===BUILTIN_SULLY_ID?rt.createSullyProject():undefined);
            if(stopped)return;
            const session=rt.petCloset(SESSION_SPACE_ID,base);
            const catalog=await session.list();
            if(stopped)return;
            setVisit({base,session,catalog});
            setBuiltIn(catalog.rows.length===0);
            if(!reportedOpen.current){
                reportedOpen.current=true;
                petEvent(fromPhone?'悬浮打开衣柜':'打开随行衣柜');
            }
        }).catch(()=>{
            if(!stopped){petEvent('衣柜读取失败');setLoadFailed(true);warn('暂时无法打开本机衣柜');}
        });
        return ()=>{stopped=true;};
    },[char.id,raw,retry,fromPhone]);
    useEffect(()=>{
        if(!builtIn || looks || !session)return;
        let stopped=false;
        void loadPetRuntime().then(rt=>rt.listQuickVectorLooks(true,session.body)).then(list=>{
            if(!stopped)setLooks(list);
        }).catch(()=>{if(!stopped){petEvent('衣柜读取失败');warn('内置穿搭载入失败');setLoadFailed(true);}});
        return ()=>{stopped=true;};
    },[builtIn,looks,session]);
    const options=useMemo(()=>({body:session?.body,seed:char.id,resetFace:!visit?.base}),[session,visit?.base,char.id]);
    const preview=React.useCallback(async (item:Choice):Promise<Preview>=>{
        if(item.saved)return session!.preview(item.saved);
        return {src:await item.preset!.preview!(visit?.base ?? null,options),fits:true};
    },[visit?.base,options,session]);
    const items=useMemo<Choice[]>(()=>{
        if(!visit)return [];
        if(builtIn){
            return (looks||[]).filter(row=>(!category||row.style===category)&&matchesSearch(row.name+' '+row.style,query))
                .map(preset=>({id:'look-'+preset.name,name:preset.name,preset}));
        }
        return visit.session.filter(visit.catalog.rows,{category,kind,query:''})
            .filter(row=>matchesSearch([row.name,row.category,row.kind==='outfit'?'整套':'单件',row.shelfLabel||''].join(' '),query)).map(saved=>({id:saved.id,name:saved.name,saved}));
    },[builtIn,visit,looks,category,query,kind]);
    const groups=builtIn?[...new Set(looks?.map(item=>item.style))]:(visit?.catalog.categories||[]);
    function switchTab(toBuiltIn:boolean){
        ticket.current++;setChosen(undefined);
        filter(undefined);setKind(undefined);search('');setBuiltIn(toBuiltIn);edit(undefined);warn('');
    }
    function start(mode:Action,row?:ClosetRow){
        edit(mode);setTarget(row);warn('');
        rename(mode==='rename'?category||'':'');
    }
    async function update(change?:ClosetChange){
        if(!visit || busy)return;
        setBusy(true);warn('');
        try{
            if(change)await visit.session.organize(change);
            else await visit.session.save(name,builtIn?'':category);
            if(change)recordStudioAction('closet-'+change.action);
            else petEvent('衣柜存整套');
            // A committed save must not be retried as a failed edit if refreshing
            // the index fails. Offer a fresh read without resubmitting the change.
            let catalog:ClosetIndex;
            try{catalog=await visit.session.list();}
            catch{
                if(!live.current)return;
                petEvent('衣柜读取失败');
                setVisit(undefined);switchTab(false);setLoadFailed(true);
                warn('已保存，衣柜列表暂时无法刷新');
                return;
            }
            if(!live.current)return;
            setVisit({...visit,catalog});
            switchTab(false);
            filter(change?.action==='delete'?undefined:change?.newName?.trim()??change?.name.trim()??(builtIn?undefined:category));
        }catch(err){
            petEvent('衣柜整理失败');
            warn(err instanceof Error?err.message:'整理失败，请重试');
        }finally{if(live.current)setBusy(false);}
    }
    async function tryOn(item:Choice){
        if(busy)return;
        const turn=++ticket.current;
        setChosen({item});warn('');
        try{
            const rt=await loadPetRuntime();
            if(ticket.current!==turn)return;
            const project=item.saved?await session!.tryOn(item.saved):await rt.seedQuickVectorProject(item.name,visit!.base,options,looks);
            if(ticket.current!==turn)return;
            const image=await rt.exportPetThumbnail(project);
            if(ticket.current!==turn)return;
            setChosen({item,project,image});
            petEvent('衣柜试穿成功');
        }catch(err){
            if(ticket.current!==turn)return;
            petEvent('衣柜试穿失败');setChosen(undefined);
            warn(err instanceof Error?err.message:'暂时无法试穿这件衣服');
        }
    }
    async function apply(){
        if(busy||!chosen?.project)return;
        setBusy(true);warn('');
        try{
            const slot=await saveVectorPet(char.id,chosen.project,chosen);
            petEvent('衣柜换装');
            let switched=true;
            if(still){
                try{await changePets(s=>setStillPet(s,char.id,false));petEvent('切回动态造型');}
                catch{switched=false;petEvent('形象切换写入失败');}
            }
            if(fromPhone)await import('../../utils/desktopPet/androidPet')
                .then(rt=>rt.waitForAndroidPetLook(char.id,slot)).catch(()=>false);
            os.addToast(switched?'已换上「'+chosen.item.name+'」':'穿搭已保存，请到「更多」切回动态造型',switched?'success':'error');
            if(live.current)onClose();
        }catch(err){
            if(live.current){warn(lookSaveMessage(err));setBusy(false);}
        }
    }
    const status=chosen?.item.name || (still?'换上后将显示动态造型':'选择衣服试穿');
    const loading=!visit || (builtIn && !looks);
    return <dialog className="pet-closet" ref={dialog} aria-label={char.name+'的衣柜'}
        onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===dialog.current)close();}}>
        <section>
            <header>
                <button aria-label={action?'返回衣柜':'关闭衣柜'} onClick={close}>{action?<CaretLeft size={20}/>:<X size={19}/>}</button>
                <strong tabIndex={-1} autoFocus>{char.name}的衣柜</strong>
                {!action&&<button disabled={!visit||busy||!visit.base} onClick={()=>start('save')}>存整套</button>}
            </header>
            {action?<div className="pc-edit">
                <h3>{{add:'新建分类',rename:'重命名分类',delete:'删除分类',assign:'移动到分类',save:'收藏现在穿的整套'}[action]}</h3>
                {action==='assign'?<>
                    <p>{target?.name}</p>
                    {['',...groups].map(g=><button key={g} disabled={busy||g===target?.category} onClick={()=>update({action:'assign',name:g,id:target?.id})}>
                        {g||'未分类'}{g===target?.category&&<Check/>}
                    </button>)}
                    <button disabled={busy} onClick={()=>start('add',target)}><Plus/> 新建分类</button>
                </>:action==='delete'?<>
                    <p>删除「{category}」分类？里面的衣服会保留在「未分类」。</p>
                    <button disabled={busy} onClick={()=>update({action:'delete',name:category!})}>确认删除分类</button>
                    <button disabled={busy} onClick={close}>取消</button>
                </>:<form onSubmit={e=>{e.preventDefault();void update(action==='save'?undefined:action==='rename'?
                    {action,name:category!,newName:name}:{action:'add',name,id:target?.id});}}>
                    <input ref={el=>el?.focus()} aria-label={action==='save'?'收藏名称':'分类名称'} placeholder={action==='save'?'给这套衣服起个名字':'输入分类名'} maxLength={action==='save'?60:24} value={name} onChange={e=>rename(e.target.value)}/>
                    <button disabled={busy||!name.trim()} type="submit">{busy?'保存中…':'保存'}</button>
                    {action==='rename'&&<button disabled={busy} type="button" className="pc-remove" onClick={()=>start('delete')}>删除分类</button>}
                </form>}
            </div>:<>
                <div className="pc-sources">
                    <button aria-pressed={!builtIn} onClick={()=>switchTab(false)}>我的收藏</button>
                    <button aria-pressed={builtIn} onClick={()=>switchTab(true)}>内置穿搭</button>
                    <label><MagnifyingGlass/><SearchField icon={false} className="flex-1 -mr-2.5" inputClassName="" value={query} onChange={search} placeholder="搜索" aria-label="搜索衣服或分类"/></label>
                </div>
                <div className="pc-filters">
                    <nav ref={nav} aria-label="衣柜分类" onWheel={e=>{if(!e.deltaX)e.currentTarget.scrollLeft+=e.deltaY;}}>
                    <button aria-pressed={category===undefined&&!kind} onClick={()=>{filter(undefined);setKind(undefined);}}>全部</button>
                    {!builtIn&&(['outfit','item'] as const).map(k=><button key={k} aria-pressed={kind===k} onClick={()=>{setKind(k);filter(undefined);}}>{k==='outfit'?'整套':'单件'}</button>)}
                    {(builtIn?groups:[...groups,'']).map(g=><button key={'g-'+g} aria-pressed={category===g} onClick={()=>{setKind(undefined);filter(g);}}>{g||'未分类'}</button>)}
                    </nav>
                    {!builtIn&&<>{category&&<button onClick={()=>start('rename')} aria-label="管理当前分类">管理</button>}<button aria-label="新建分类" disabled={!visit} onClick={()=>start('add')}><Plus size={18}/></button></>}
                </div>
                {loading||!items.length?<p className="pc-empty">{loadFailed?<button onClick={()=>reload(n=>n+1)}>重新载入</button>:loading?'正在打开衣柜…':
                    query.trim()?<>未找到匹配的衣服{(category!==undefined||kind)&&<button onClick={()=>{filter(undefined);setKind(undefined);}}>显示全部</button>}</>:category!==undefined?'这个分类还没有衣服':'还没有收藏，点「存整套」收藏当前穿搭'}</p>
                    :<ClothesGrid preview={preview} items={items} select={tryOn} selected={chosen?.item.id} organize={row=>start('assign',row)}/>}
                <footer>
                    {(chosen?.image||char.chibiStudio?.vectorPet?.img)&&<img src={chosen?.image||char.chibiStudio?.vectorPet?.img} alt="穿搭预览"/>}
                    <div><b>{status}</b><small>{chosen?(chosen.project?'试穿中，尚未保存':'正在试穿…'):'本机衣柜'}</small></div>
                    <button disabled={busy||!chosen?.project} onClick={apply}>{busy?'换装中…':'换上'}</button>
                </footer>
            </>}
            {error&&<p role="alert">{error}</p>}
        </section>
    </dialog>;
}
