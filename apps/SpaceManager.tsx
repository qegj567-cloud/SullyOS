import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowClockwise, Check, ImageBroken, MagnifyingGlass, ShieldCheck, Trash, X, Images, ClockCounterClockwise, Star } from '@phosphor-icons/react';
import BackButton from '../components/os/BackButton';
import { useOS } from '../context/OSContext';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { useAppLocks } from '../utils/appLock';
import { RELEASE_CHANNEL } from '../utils/releaseChannel';
import { markAmsgStateDirty } from '../utils/amsgStateSync';
import { formatBytes } from '../utils/storageStats';
import { canSelectPicture as selectable, cleanPictures, groupScheduleCovers, pictureBytes, pictureLocked, picturePreview, scanPictures, suggested, titleOf, type Picture } from '../utils/spaceManager';
import { recordPictureClean, recordPictureFilter, recordPictureScan } from '../utils/spaceManagerAnalytics';
import TokenImg from '../components/os/TokenImg';
import sullySpaceManager from '../assets/sully-space-manager.png';
import './spaceManager.css';

const tabs = {all:'全部',suggest:'建议查看',missing:'已失效',favorite:'收藏保护'};
type Tab = keyof typeof tabs;
const size = (p:Picture)=>p.missing?'原图缺失':formatBytes(p.bytes);
const date = (p:Picture)=>p.scheduleDays?'':p.source.scheduleDate || (p.source.timestamp?new Date(p.source.timestamp).toLocaleDateString('zh-CN'):'');
function scheduleStorage(p: Picture) {
    if (p.missing) return;
    if (p.inlineScheduleDays) {
        const shared = (p.scheduleDays ?? 1) - p.inlineScheduleDays;
        const days = p.scheduleDays ? `有 ${p.inlineScheduleDays} 天` : '当天';
        return `${days}的日程单独保存了完整图片。${shared ? `其余 ${shared} 天使用共享文件。` : ''}可在「设置 → 使用情况 → 存储用量」点「一键优化」转为共享文件。`;
    }
    if (p.scheduleDays) return `${p.scheduleDays} 天的日程共用一份图片文件，每天仅保存图片编号。`;
}
const where = (p:Picture)=>p.pair?'相册和私聊':titleOf(p);
const actionText = (p:Picture)=>{
    if(p.protected)return '已收藏，无法在此清理。请先在收藏中取消收藏。';
    if(p.scheduleDays)return '展开使用位置后，可以按日期选择要移除的封面。日程内容会保留。';
    if(p.source.store==='daily_schedule' && p.source.action==='cover')return '保留日程内容和其他日期的封面。移除最新一天的封面后，新日程会恢复默认图。';
    if(p.source.store==='anniversaries' && p.source.action==='cover')return '仅移除封面，保留纪念日。';
    if(p.source.hasNotes || p.pair?.hasNotes)return '此消息关联了小秘密，请在聊天中查看和处理。';
    if(!selectable(p))return '仅供查看，请在原应用中更换或删除。';
    if(p.pair)return '同时删除相册照片和该次发送的私聊图片消息。';
    if(p.source.action==='gallery')return '仅删除相册记录。无法确定来源消息，聊天内容不变。';
    if(p.source.action==='chat')return '仅删除此私聊图片消息，不影响其他发送记录。';
    if(p.source.action==='photo')return '仅移除配图，保留生活记录。';
    return '仅移除此处封面，保留原记录、歌词和音频。';
};
function Thumb({item}:{item:Picture}) {
    const [value,setValue]=useState<string>();
    const [broken,setBroken]=useState(false);
    useEffect(()=>{
        let live=true;
        void picturePreview(item).then(v=>{if(live){setValue(v);setBroken(!v);}},()=>{if(live)setBroken(true);});
        return ()=>{live=false;};
    },[item]);
    if(item.missing || broken)return <span className="sp-broken"><ImageBroken size={27}/>{item.missing?'原图缺失':'无法预览'}</span>;
    return value?<TokenImg value={value} alt={item.title} loading="lazy" onError={()=>setBroken(true)}/>:null;
}

function AlbumArt() {
    return <img className="sp-art" src={sullySpaceManager} width={276} height={190} alt="" draggable={false} />;
}

export default function SpaceManager(){
    const {characters,closeApp,userProfile,groups,realtimeConfig}=useOS();
    const locks=useAppLocks();
    const {requestConfirm,confirmDialog}=useConfirmDialog({portal:true});
    const [data,setData]=useState<Picture[]|null>(null);
    const [busy,setBusy]=useState<'scan'|'clean'|null>(null);
    const [progress,setProgress]=useState(0);
    const [notice,setNotice]=useState('');
    const [tab,setTab]=useState<Tab>('all');
    const [app,setApp]=useState(''),[owner,setOwner]=useState('');
    const [order,setOrder]=useState('size');
    const [file,setFile]=useState('');
    const [selected,setSelected]=useState(new Set<string>());
    const [preview,setPreview]=useState<string|null>(null);
    const [page,setPage]=useState(0);
    const scan=useRef<AbortController|null>(null);
    const scroll=useRef<HTMLDivElement>(null);
    const names=useMemo(()=>new Map(characters.map(c=>[c.id,c.name])),[characters]);
    const ownerKey=(p:Picture)=>!p.source.charId?'#none':names.has(p.source.charId)?p.source.charId:'#gone';
    const ownerLabel=(id:string)=>id==='#none'?'无角色归属':id==='#gone'?'已删除角色':names.get(id);
    const photos=useMemo(()=>data?.filter(p=>!pictureLocked(p,locks)) || [],[data,locks]);
    const sourceList=useMemo(()=>file?photos.filter(p=>p.identity===file):groupScheduleCovers(photos),[photos,file]);
    const apps=[...new Set(sourceList.flatMap(p=>p.pair?[titleOf(p),'聊天记录']:[titleOf(p)]))];
    const scoped=sourceList.filter(p=>!app || app===titleOf(p) || p.pair && app==='聊天记录');
    const owners=[...new Set(scoped.map(ownerKey))];
    const matches=scoped.filter(p=>!owner || ownerKey(p)===owner);
    const lists={all:matches,suggest:matches.filter(p=>suggested(p)),missing:matches.filter(p=>p.missing),favorite:matches.filter(p=>p.protected)};
    const rows=[...lists[tab]].sort((a,b)=>order==='size'?b.bytes-a.bytes:((a.source.timestamp||0)-(b.source.timestamp||0))*(order==='old'?1:-1));
    const currentPage=Math.min(page,Math.max(0,Math.ceil(rows.length/36)-1));
    const shown=rows.slice(currentPage*36,currentPage*36+36);
    const chosen=rows.filter(p=>selected.has(p.id)&&selectable(p));
    const eligible=shown.filter(selectable);
    const full=eligible.every(p=>selected.has(p.id));
    const detail=preview && sourceList.find(p=>p.id===preview);
    const storageNote=detail && scheduleStorage(detail);
    const top=()=>{scroll.current?.scrollTo(0,0);scroll.current?.parentElement?.scrollTo(0,0);};
    const reset=()=>{setPage(0);setSelected(new Set());setPreview(null);top();};
    const toggle=(p:Picture)=>{
        if(!selectable(p))return;
        const next=new Set(selected);if(next.has(p.id))next.delete(p.id);else next.add(p.id);setSelected(next);
    };
    useEffect(()=>()=>scan.current?.abort(),[]);
    const back=()=>{
        if(busy==='clean')return;
        if(busy==='scan'){scan.current?.abort();return;}
        if(detail){setPreview(null);return;}
        if(chosen.length){setSelected(new Set());return;}
        if(file){setFile('');setOwner('');setApp('');reset();return;}
        closeApp();
    };
    useLocalBackHandler(()=>{back();return true;},60,!!(detail || chosen.length || busy || file));
    const refresh=async(note='')=>{
        scan.current?.abort();
        const controller=new AbortController();scan.current=controller;
        setProgress(0);setBusy('scan');setNotice(note);reset();
        try{
            const items=await scanPictures(characters,controller.signal,(n,total)=>setProgress(n/total));
            controller.signal.throwIfAborted();
            setData(items);setTab('all');setApp('');setOwner('');setFile('');
            recordPictureScan(items.length?'done':'empty');
        }catch{
            if(!controller.signal.aborted){setData(null);setNotice(note+' 扫描未完成，请重试。');}
            recordPictureScan(controller.signal.aborted?'cancelled':'failed');
        }finally{if(scan.current===controller)setBusy(null);}
    };
    const remove=async()=>{
        if(!chosen.length||busy)return;
        const chats=chosen.filter(p=>p.pair||p.source.action==='chat').length;
        const albums=chosen.filter(p=>p.source.action==='gallery').length;
        const covers=chosen.length-chats-albums+chosen.filter(p=>p.pair).length;
        const summary=[albums && albums+' 张相册照片',chats && chats+' 条私聊图片消息',covers && covers+' 处封面或配图'].filter(Boolean).join('、');
        if(!await requestConfirm({title:'清理选中的 '+chosen.length+' 项？',variant:'danger',confirmText:'确认清理',
            message:<div className="space-y-2 text-left"><p>将移除{summary}。此操作无法撤销。</p>
                {albums>0 && <p>相册照片的点评和随图记录也会删除。</p>}
                {chats>0 && <p>图片消息会从聊天和后续上下文移除。已有文字总结不变。</p>}
                {RELEASE_CHANNEL==='canary' && <p>两个版本共用本机数据，切回正式版也无法恢复。</p>}
                <p>收藏、其他使用位置、歌词和音频会保留。已有备份不会改变。</p></div>}))return;
        setBusy('clean');setPreview(null);
        const recommended=chosen.every(p=>suggested(p));
        let note='';
        try{
            const result=await cleanPictures(chosen,characters,id=>{
                const char=characters.find(c=>c.id===id);
                if(char)markAmsgStateDirty({char,userProfile,groups,realtimeConfig},'invalidate');
            });
            recordPictureClean(result.musicFailed?'partial':result.skipped?'skipped':result.deferred?'deferred':'done',recommended);
            note='已清理 '+result.removed+' 项。'+(result.musicFailed?'部分音乐封面未能清理。':result.skipped?'已跳过 '+result.skipped+' 项已变化或受保护的内容。':'')
                +(result.deferred?'仍被引用或暂不适合回收的文件会保留。':'');
        }catch{recordPictureClean('failed',recommended);note='清理未完成，请核对重新扫描的结果。';}
        await refresh(note);
    };
    const changePage=(by:number)=>{setPage(currentPage+by);top();};
    return <div className={'sp-root '+(!data || busy?'sp-welcome':'sp-results')}>
        <header className="sully-side-bleed"><BackButton onClick={back} className="text-slate-600"/>
            <b>空间管家</b>
            <button aria-label="重新扫描" disabled={!data || !!busy} onClick={()=>void refresh()}>{data&&!busy&&<ArrowClockwise size={21}/>}</button>
        </header>
        {(!data || busy)?<div className="sp-intro">
            <AlbumArt/>
            <h1>{busy==='clean'?'正在清理选中的图片':busy?'正在整理图片…':'整理本机图片'}</h1>
            <p>{busy==='clean'?'正在核对收藏与共享文件，请稍候。':busy?'在本机检查图片来源、收藏和聊天范围。':'查看图片的存储位置，选择需要清理的图片。'}</p>
            {busy==='scan' && <progress value={progress} max={1}/>}
            {!busy&&<>
                <div className="sp-guide">
                    <div><Images weight="duotone"/><span><b>按应用和角色找图</b>聊天照片、专辑封面和其他配图</span></div>
                    <div><ClockCounterClockwise weight="duotone"/><span><b>查看可清理的图片</b>检查失效引用和已退出上下文的旧图</span></div>
                    <div><Star weight="duotone"/><span><b>收藏自动保护</b>已收藏的图片无法在此删除</span></div>
                </div>
                <button className="sp-primary" onClick={()=>void refresh()}><MagnifyingGlass size={19}/>扫描本机图片</button>
                <small><ShieldCheck size={16}/>仅在本机扫描当前用户，图片不会上传</small></>}
            {busy==='scan'&&<button className="sp-link" onClick={back}>取消扫描</button>}
            {!busy&&notice&&<p role="alert">{notice}</p>}
        </div>:<>
            <div className="sp-workspace">
            <div className="sp-summary"><div><strong>{formatBytes(pictureBytes(matches))}</strong><span>{matches.length} {file?'个图片位置':'项'} · 共享文件只计一次</span></div>
                <AlbumArt/>
            </div>
            <div className="sp-filters">
                <select aria-label="按应用筛选" value={app} onChange={e=>{setApp(e.target.value);setOwner('');reset();recordPictureFilter('app');}}>
                    <option value="">全部应用</option>{apps.map(a=><option key={a}>{a}</option>)}</select>
                <select aria-label="按角色筛选" value={owner} onChange={e=>{setOwner(e.target.value);reset();recordPictureFilter('owner');}}>
                    <option value="">全部角色</option>{owners.map(k=><option key={k} value={k}>{ownerLabel(k)}</option>)}</select>
                <select aria-label="排序" value={order} onChange={e=>{setOrder(e.target.value);reset();recordPictureFilter('order');}}>
                    <option value="size">大图优先</option><option value="old">最早优先</option><option value="new">最新优先</option></select>
            </div>
            <nav>{(Object.keys(tabs) as Tab[]).map(t=><button key={t} aria-pressed={t===tab} onClick={()=>{setTab(t);reset();recordPictureFilter(t);}}>{tabs[t]} <small>{lists[t].length}</small></button>)}</nav>
            <div className="sp-scroll" ref={scroll}>
                {file&&<button className="sp-note" onClick={()=>{setFile('');setApp('');setOwner('');setTab('all');reset();}}>正在查看同一张图的使用位置<X size={16}/></button>}
                {notice&&<button className="sp-note" onClick={()=>setNotice('')}><span role="status">{notice}</span><X/></button>}
                <p className="sp-hint">{tab==='suggest'?'失效位置，以及超过 90 天且已退出当前上下文的单处私聊图。请逐张确认。':
                    tab==='favorite'?'收藏保护中的图片不能勾选，包括同一文件在其他地方的副本。':
                    tab==='missing'?'清理会删除对应的照片、图片消息或封面。如需从旧备份补图，请先保留。':'点击图片查看详情，点击右上角勾选。共享图片仅清理选中的位置。'}</p>
                {!!shown.length?<div className="sp-grid">{shown.map(item=><article key={item.id} data-selected={selected.has(item.id)}>
                    <button className="sp-tile" onClick={()=>setPreview(item.id)}>
                        <span className="sp-thumb"><Thumb item={item}/>{!item.missing&&<small>{size(item)}</small>}</span>
                        <b>{item.source.action==='music'||item.source.action==='cover'?item.title:where(item)}</b>
                        {item.scheduleDays&&<span className="sp-guard">{item.protected&&<ShieldCheck weight="fill" size={18}/>}{item.scheduleDays} 天</span>}
                        <span>{ownerLabel(ownerKey(item))} {item.source.scheduleDate && file?<time className="block">{date(item)}</time>:date(item)}</span>
                    </button>
                    {selectable(item)?<button className="sp-check" aria-label={'选择'+item.title} aria-pressed={selected.has(item.id)} onClick={()=>toggle(item)}><span>{selected.has(item.id)&&<Check weight="bold" size={15}/>}</span></button>
                    :!item.scheduleDays&&<span className="sp-guard">{item.protected?<ShieldCheck weight="fill" size={18}/>:'只读'}</span>}
                </article>)}</div>:<div className="sp-empty"><ShieldCheck size={36}/>{photos.length?'此范围暂无符合条件的图片':'当前用户暂无可显示的本机图片'}</div>}
                {rows.length>36&&<div className="sp-pages"><button disabled={!currentPage} onClick={()=>changePage(-1)}>上一页</button>{currentPage+1} / {Math.ceil(rows.length/36)}<button disabled={(currentPage+1)*36>=rows.length} onClick={()=>changePage(1)}>下一页</button></div>}
            </div></div>
            <footer className="sully-side-bleed">
                <button className="sp-link" disabled={!eligible.length} onClick={()=>{const next=new Set(selected);eligible.forEach(p=>full?next.delete(p.id):next.add(p.id));setSelected(next);}}>{eligible.length>0&&full?'取消本页':'全选本页'}</button>
                <span aria-live="polite">已选 {chosen.length} 项</span>
                <button className="sp-primary" disabled={!chosen.length} onClick={()=>void remove()}><Trash size={17}/>清理</button>
            </footer>
        </>}
        {detail&&<div className="sp-detail" role="dialog" aria-modal="true" aria-label="图片详情">
            <header><button autoFocus aria-label="关闭详情" onClick={()=>setPreview(null)}><X size={20}/></button><b>{where(detail)}</b><span/></header>
            <div className={'sp-large'+(detail.missing?' sp-lost':'')}><Thumb item={detail}/></div>
            <section><h2>{detail.title}{detail.scheduleDays && ' · 使用 '+detail.scheduleDays+' 天'}</h2>
            <small>{[ownerLabel(ownerKey(detail)),date(detail),detail.inlineScheduleDays && detail.scheduleDays?'单张 '+size(detail):size(detail),detail.uses>1?detail.uses+' 处使用':''].filter(Boolean).join(' · ')}</small>
            {storageNote && <p>{storageNote}</p>}
            {detail.context&&<p>{detail.context==='active'?'仍在当前聊天上下文中':detail.context==='outside'?'已退出当前聊天上下文':'无法确定当前聊天范围'}</p>}
            {detail.source.reviewKey && selectable(detail) && <p>此照片有点评，清理时将一并删除。</p>}
            {detail.missing&&<p>未找到原文件。如需从旧备份补图，请先保留。</p>}
            <p>{actionText(detail)}</p>
            {detail.uses>1&&!file&&<button className={detail.scheduleDays?'sp-primary':'sp-note'} onClick={()=>{
                setFile(detail.identity);setApp('');setOwner('');setTab('all');reset();recordPictureFilter('same');
            }}>查看此图片的 {detail.uses} 个使用位置 <MagnifyingGlass size={17}/></button>}
            {!detail.scheduleDays&&<button className="sp-primary" onClick={()=>{if(selectable(detail))toggle(detail);setPreview(null);}}>{selectable(detail)?selected.has(detail.id)?'取消选择':'选择此图片':'知道了'}</button>}
            </section>
        </div>}
        {confirmDialog}
    </div>;
}
