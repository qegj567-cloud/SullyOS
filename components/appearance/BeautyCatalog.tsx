import React,{useEffect,useRef,useState} from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import {createPortal} from 'react-dom';
import {BEAUTY_CATEGORIES,belongsInBeautyLibrary,type BeautyCategory} from '../../utils/beautyCategories';
import {shuffleCatalog,type BeautyCatalogEntry} from '../../utils/beautyCatalogContract';
import {BEAUTY_CATALOG_URL,loadBeautyCatalog,loadCatalogPreview,sameCatalogTerms} from '../../utils/beautyCatalogClient';
import {beautyRequest,downloadBeauty} from '../../utils/beautyShareClient';
import type {BeautyShare} from '../../utils/beautyShareContract';
import {useWardrobeDetailDialog} from '../chat/ChatDecorationTrial';
import {useModalOpenMarker} from '../../utils/modalOpenMarker';
import {validateDecoration} from '../../utils/chatDecoration';
import BeautyPresetPreview from '../share/BeautyPresetPreview';
import Checkbox from '../os/Checkbox';
import SearchField from '../os/SearchField';
import {matchesSearch} from '../../utils/textSearch';
import {BEAUTY_CHECKBOX_CLASS} from '../share/BeautyShareContents';
import './BeautyWardrobe.css';
import './BeautyCatalog.css';
import OverflowRow from '../os/OverflowRow';
import {BeautyImportCancelledError,confirmImportedDecorations} from '../../utils/importedCssGate';
import {BEAUTY_REPORT_EMAIL,beautyReportMailto} from '../../utils/beautyReport';

// 举报入口只展示联系方式和作品标识，由用户自己发邮件；不发请求，也没有后端。
function CatalogReport({code}:{code:string}){
  const [notice,setNotice]=useState('');
  const copy=async(label:string,text:string)=>{try{await navigator.clipboard.writeText(text);setNotice('已复制'+label);}catch{setNotice('复制失败，请长按文字手动复制');}};
  return <details className="catalog-report"><summary>举报此作品</summary>
    <p>作品涉及侵权、盗用或不当内容时，请发邮件说明情况，并附上作品标识。</p>
    <p>联系邮箱：<span className="catalog-report-value">{BEAUTY_REPORT_EMAIL}</span><button type="button" onClick={()=>void copy('邮箱',BEAUTY_REPORT_EMAIL)}>复制</button></p>
    <p>作品标识：<span className="catalog-report-value">{code}</span><button type="button" onClick={()=>void copy('作品标识',code)}>复制</button></p>
    <p><a href={beautyReportMailto(code)}>用邮件应用发送</a></p>
    {notice&&<p role="status">{notice}</p>}
  </details>;
}

function CatalogDetail({entry,onClose,onReceive}:{entry:BeautyCatalogEntry;onClose:()=>void;onReceive:(pack:unknown,share:BeautyShare)=>Promise<void>}){
  const {dialog,trial}=useWardrobeDetailDialog();
  useModalOpenMarker(!trial?.active);
  const [pack,setPack]=useState<unknown>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [terms,setTerms]=useState<BeautyShare>(entry),[accepted,setAccepted]=useState(false);
  useLocalBackHandler(()=>{if(!busy)onClose();return true;}, 40);
  const readCurrent = async () => {
    const latest = await beautyRequest<BeautyShare>(`/shares/${entry.code}`);
    if (!sameCatalogTerms(terms,latest)) {
      setTerms(latest); setAccepted(false);
      throw Error('作者已更新作品或使用规范，请重新阅读并确认。封面与预览仍为目录版本。');
    }
    return {latest,data:await downloadBeauty(latest,latest.kind)};
  };
  const canTry = trial && entry.kind==='chat-decoration' && !entry.categories.some(category=>['date','story','collaboration','journal','schedule'].includes(category));
  const run=async(work:()=>Promise<void>)=>{setBusy(true);setError('');setNotice('');try{await work();}catch(e){if(e instanceof BeautyImportCancelledError)setNotice(e.message);else setError(e instanceof Error?e.message:'操作失败，请重试');}finally{setBusy(false);}};
  return createPortal(<dialog ref={dialog} className="wardrobe-detail" aria-label={entry.metadata.name+'装扮详情'} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <header><button disabled={busy} aria-label="返回装扮库" onClick={onClose}>‹</button><span>装扮预览</span><span className="wardrobe-detail-label">公开作品</span></header>
    <div className="wardrobe-detail-scroll">
      <div className="wardrobe-detail-stage">{pack?<BeautyPresetPreview data={pack}/>:<><img className="catalog-detail-cover" src={BEAUTY_CATALOG_URL+'/'+entry.cover} alt={entry.metadata.name+'封面'}/><button className="catalog-preview-button" disabled={busy} onClick={()=>void run(async()=>setPack(await loadCatalogPreview(entry)))}>交互预览</button></>}</div>
      <div className="wardrobe-detail-info"><h2>{terms.metadata.name}</h2><p>作者 · {terms.metadata.credit}</p>
        <p>{terms.metadata.allowRemix?'允许二改':'禁止二改'} · {terms.metadata.allowRedistribute?'允许二次传播':'禁止二次传播'}</p>
        <p className="wardrobe-message">{terms.metadata.message}</p><p>Repo：{terms.metadata.platforms.join('、')}{terms.metadata.contact&&' · '+terms.metadata.contact}</p>
        <p>导出版本：{terms.metadata.exportVersion}</p><p>{terms.metadata.bugFeedback==='welcome'?'欢迎反馈 Bug':'Bug 请自行修复处理'}</p>
        <label className="catalog-accept"><Checkbox className={BEAUTY_CHECKBOX_CLASS} disabled={busy} checked={accepted} onChange={next=>setAccepted(next)}/>我已阅读作者的使用规范</label>
        {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
        <CatalogReport code={entry.code}/>
      </div>
    </div>
    <footer>{canTry?<button className="is-secondary" disabled={busy||!accepted} onClick={()=>void run(async()=>{
      const {data,latest}=await readCurrent();
      const preset=validateDecoration(data);
      // 试用会把样式放进真实聊天，点「使用」直接写给角色，不再经过领取
      await confirmImportedDecorations([preset],'允许并试用');
      await trial.start(preset,{kind:'imported',share:latest,credit:latest.metadata.credit,allowRemix:latest.metadata.allowRemix,allowRedistribute:latest.metadata.allowRedistribute},async()=>{await readCurrent();});
    })}>试用</button>:<span>先收藏，再选择角色应用</span>}<button disabled={busy||!accepted} onClick={()=>void run(async()=>{
      const {data,latest}=await readCurrent();await onReceive(data,latest);onClose();
    })}>{busy?'正在加载…':'领取装扮'}</button></footer>
  </dialog>,document.body);
}

export default function BeautyCatalog({onBack,onReceive,initialCategory='all'}:{initialCategory?:BeautyCategory;onBack:()=>void;onReceive:(pack:unknown,share:BeautyShare)=>Promise<void>}){
  const [entries,setEntries]=useState<BeautyCatalogEntry[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  const [category,setCategory]=useState<BeautyCategory>(initialCategory==='chat'?'all':initialCategory),[query,setQuery]=useState(''),[search,setSearch]=useState(false),[page,setPage]=useState(0);
  const [selected,setSelected]=useState<BeautyCatalogEntry>();
  const [lastClaim,setLastClaim]=useState<{name:string}>();
  useEffect(()=>{
    if(!lastClaim)return;
    const timer=window.setTimeout(()=>setLastClaim(undefined),3000);
    return ()=>window.clearTimeout(timer);
  },[lastClaim]);
  // Paging scrolls the whole page back to its top; aligning the list itself would tuck it under the sticky header.
  const pageTop=useRef<HTMLDivElement>(null);
  useEffect(()=>{pageTop.current?.querySelector('.wardrobe-categories [aria-pressed="true"]')?.scrollIntoView?.({block:'nearest',inline:'center'});},[category]);
  const closeSearch=()=>{setSearch(false);if(query){setQuery('');setPage(0);}};
  useLocalBackHandler(()=>{if(search)closeSearch();else onBack();return true;}, 30);
  useEffect(()=>{let alive=true;setLoading(true);setError('');loadBeautyCatalog().then(c=>{if(alive)setEntries(shuffleCatalog(c.entries.filter(e=>belongsInBeautyLibrary(e.categories as BeautyCategory[],'chat'))));}).catch(e=>{if(alive)setError(e instanceof Error?e.message:'装扮库加载失败');}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[attempt]);
  const filtered=entries.filter(e=>(category==='all'||e.categories.includes(category))&&matchesSearch(`${e.metadata.name} ${e.metadata.credit}`,query));
  const pages=Math.max(1,Math.ceil(filtered.length/12)),current=Math.min(page,pages-1);
  return <div className="beauty-wardrobe beauty-catalog" ref={pageTop}>
    <div className="wardrobe-navigation"><header className="wardrobe-topline"><button className="wardrobe-back" aria-label="返回聊天装扮" onClick={onBack}>‹</button><h2>装扮库 <small>测试版</small></h2><div className="wardrobe-header-actions"><button aria-label="搜索装扮库" aria-expanded={search} onClick={()=>search?closeSearch():setSearch(true)}><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg></button></div></header>
      <OverflowRow role="navigation" className="wardrobe-categories" aria-label="装扮库分类">{BEAUTY_CATEGORIES.filter(([id])=>id==='all'||(id!=='chat'&&belongsInBeautyLibrary([id],'chat'))).map(([id,label])=><button key={id} aria-pressed={category===id} onClick={()=>{setCategory(id);setPage(0);}}>{label}</button>)}</OverflowRow>
    </div>
    <div className="wardrobe-content">
      {search&&<SearchField autoFocus inputClassName="wardrobe-search" aria-label="搜索作品或作者" placeholder="搜索作品名或作者" value={query} onChange={next=>{setQuery(next);setPage(0);}}/>}
      <div className="wardrobe-list-caption"><h3>发现装扮</h3><span>{filtered.length} 款 <button disabled={loading} onClick={()=>{setPage(0);setAttempt(v=>v+1);}}>刷新目录</button> <button onClick={()=>{setEntries(v=>shuffleCatalog(v));setPage(0);}}>换一批</button></span></div>
      {loading?<p role="status">正在打开装扮库…</p>:error?<div role="alert"><p>{error}</p><button onClick={()=>setAttempt(v=>v+1)}>重试</button></div>:<>
        <div className="wardrobe-grid">{filtered.slice(current*12,current*12+12).map(entry=><article className="wardrobe-item" key={entry.code}><button className="wardrobe-tile" aria-label={'预览 '+entry.metadata.name} onClick={()=>setSelected(entry)}><div className="wardrobe-cover"><img loading="lazy" decoding="async" src={BEAUTY_CATALOG_URL+'/'+entry.cover} alt={entry.metadata.name} onError={e=>{e.currentTarget.style.visibility='hidden';}}/></div><strong>{entry.metadata.name}</strong><span className="wardrobe-credit">{entry.metadata.credit}</span></button></article>)}</div>
        {!filtered.length&&<div className="wardrobe-empty"><span>✧</span><h3>{query.trim()?'未找到匹配的装扮':'暂无公开装扮'}</h3><p>{query.trim()?'请尝试其他作品名或作者。':'经作者同意公开且审核通过的作品将显示在此处。'}</p>{query.trim()&&category!=='all'&&<button onClick={()=>setCategory('all')}>显示全部</button>}</div>}
        {pages>1&&<nav className="wardrobe-pagination" aria-label="装扮库分页"><button disabled={current===0} onClick={()=>{setPage(current-1);pageTop.current?.scrollIntoView({block:'start'});}}>上一页</button><span>{current+1} / {pages}</span><button disabled={current+1===pages} onClick={()=>{setPage(current+1);pageTop.current?.scrollIntoView({block:'start'});}}>下一页</button></nav>}
      </>}
    </div>
    <div className="catalog-claim-status" role="status">{lastClaim && `已收藏「${lastClaim.name}」`}</div>
    {selected&&<CatalogDetail key={selected.revision} entry={selected} onClose={()=>setSelected(undefined)} onReceive={async(data,share)=>{
      await onReceive(data,share);
      setLastClaim({name:share.metadata.name});
    }}/>}
  </div>;
}
