import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { shareOrDownloadBlob } from '../../../../utils/shareExport';
import { remainingMarks, visible, type Sheet } from './ink';
import { fullPage, painting, postcard, samePixels, type Crop } from './studio';

import './album.css';

type Keep = 'first' | 'last' | 'both' | 'none';
export type WindowAlbumProps = {
    first:Sheet;
    last?:Sheet;
    name:string;
    user:string;
    only?:boolean;
    exchange?:boolean;
    onKeep?:(choice:Keep)=>void;
    onExport?:()=>void;
};

function Page({source,label,overlay,opacity=.5}:{source:HTMLCanvasElement;label:string;overlay?:HTMLCanvasElement;opacity?:number}) {
    const target=useRef<HTMLCanvasElement>(null);
    useLayoutEffect(()=>{
        const ctx=target.current?.getContext('2d');
        if(!ctx) return;
        ctx.clearRect(0,0,source.width,source.height);
        ctx.drawImage(source,0,0);
        if(overlay) {
            ctx.globalAlpha=opacity;
            ctx.drawImage(overlay,0,0);
            ctx.globalAlpha=1;
        }
    },[source,overlay,opacity]);
    return <canvas className="wp-page" width={source.width} height={source.height} ref={target}
        role="img" aria-label={label}/>;
}

function provenance(sheet:Sheet,name:string) {
    const marks=remainingMarks(sheet);
    const groups=new Set<string>();
    for(const e of marks) {
        const who=e.by==='partner'?name:'你';
        groups.add(e.source==='replay'?'重放'+who+'的笔迹':e.source==='seed'?'开场原笔':who+'新画');
    }
    return [...groups].join(' · ') || '留白';
}

function Preview({sheet,name,user,onExport,close}:{sheet:Sheet;name:string;user:string;onExport?:()=>void;close:()=>void}) {
    const [text,showText]=useState(false);
    const [handwriting,showHandwriting]=useState(false);
    const [names,showNames]=useState(false);
    const [crop,setCrop]=useState(fullPage);
    const [status,setStatus]=useState('');
    const [saving,setSaving]=useState(false);
    const previewRoot=useRef<HTMLDivElement>(null);
    useLayoutEffect(()=>{previewRoot.current?.focus();},[]);
    const alive=useRef(true);
    const busy=useRef(false);
    useEffect(()=>{
        alive.current=true;
        return ()=>{alive.current=false;};
    },[]);
    const core=useMemo(()=>painting(sheet,{text,handwriting}),[sheet,text,handwriting]);
    const page=useMemo(()=>postcard(core,crop,names ? user+'   ·   '+name : undefined),[core,crop,names,user,name]);
    const content=useMemo(()=>visible(sheet),[sheet]);
    useEffect(()=>{setStatus('');},[page]);
    async function download() {
        if(busy.current) return;
        busy.current=true;
        setSaving(true);
        try {
            // Exactly the buffer shown above. No transcript, source ids or embedded save payload.
            const blob=await new Promise<Blob>((resolve,reject)=>page.toBlob(
                value=>value?resolve(value):reject(new Error('PNG')),'image/png'));
            if(!alive.current) return;
            const result=await shareOrDownloadBlob({
                blob,fileName:'sully-sixth-minute.png',shareTitle:'第六分钟 · 窗前留画',preferDownloadOnWeb:true,
            });
            if(!alive.current) return;
            if(result!=='cancelled') onExport?.();
            setStatus(result==='shared'?'已分享。':result==='cancelled'?'已取消分享。':'已下载明信片。');
        } catch {
            if(alive.current) setStatus('这次没能保存。请稍后再试。');
        } finally {
            busy.current=false;
            if(alive.current) setSaving(false);
        }
    }
    function slider(field:keyof Crop,title:string,min:number,max:number) {
        return <label>{title}<input type="range" min={min} max={max} value={crop[field]} disabled={saving}
            onChange={e=>setCrop({...crop,[field]:Number(e.target.value)})}/></label>;
    }
    return <div className="wp-preview" ref={previewRoot} role="region" tabIndex={-1} aria-label="导出预览">
        <Page source={page} label="下载时将保留的内容"/>
        <div className="wp-privacy">
            <span>只导出上方画面。手写内容可能含私人信息，请先核对。</span>
            <div className="wp-row">
                <label><input type="checkbox" disabled={saving || !content.some(e=>e.kind==='pen')} checked={handwriting}
                    onChange={e=>showHandwriting(e.target.checked)}/> 手绘</label>
                <label><input type="checkbox" disabled={saving || !content.some(e=>e.kind==='text')} checked={text}
                    onChange={e=>showText(e.target.checked)}/> 题字</label>
                <label><input type="checkbox" disabled={saving} checked={names}
                    onChange={e=>showNames(e.target.checked)}/> 双方称呼</label>
            </div>
        </div>
        <details>
            <summary data-ink="crop">裁切画面</summary>
            <div className="wp-crop">
                {slider('left','左边',0,crop.right-20)}{slider('right','右边',crop.left+20,100)}
                {slider('top','上边',0,crop.bottom-20)}{slider('bottom','下边',crop.top+20,100)}
                <button type="button" disabled={saving} onClick={()=>setCrop(fullPage)}>还原尺寸</button>
            </div>
        </details>
        <div className="wp-row">
            <button type="button" data-ink="back-preview" disabled={saving} onClick={close}>返回相册</button>
            <button type="button" className="wp-gold" data-ink="download" disabled={saving}
                onClick={()=>void download()}>{saving?'正在保存…':'保存 PNG'}</button>
        </div>
        <span role="status">{status}</span>
    </div>;
}

// The mount, corners and postmarks are separate from the exported canvas.
function Binding({single}:{single:boolean}) {
    const id='brass'+React.useId().replace(/:/g,'');
    return <span className="wa-binding" aria-hidden="true">
        {['nw','ne','sw','se'].map((pos,i)=><svg key={pos} className={'wa-guard '+pos} viewBox="0 0 76 56">
            {!i&&<defs>
                <linearGradient id={id} x1="0" y1="0" x2=".55" y2=".85">
                    <stop stopColor="#86532e"/><stop offset=".14" stopColor="#fff4ca"/>
                    <stop offset=".25" stopColor="#d9a86a"/><stop offset=".42" stopColor="#ffecb8"/>
                    <stop offset=".64" stopColor="#ae7841"/><stop offset="1" stopColor="#ebcc96"/>
                </linearGradient>
            </defs>}
            <g stroke={'url(#'+id+')'} fill="none" strokeWidth="1.1">
                <path d="M4 48V8Q4 4 8 4H67 M26 9H53C48 15 43 10 47 8M9 26V51"/>
                <path d="M12 36Q26 31 19 20Q31 26 36 12M17 31Q24 19 31 17M23 34Q34 35 34 23M30 31C37 30 41 25 39 22C37 20 35 24 39 24"/>
                <path d="M12 47Q22 44 17 36Q14 33 13 38T17 38 M38 17C41 16 43 14 41 13Q38 11 37 16"/>
            </g>
            <path fill={'url(#'+id+')'} d="M1 36V6Q1 1 6 1H36L31 6H24Q24 12 15 15Q12 24 6 24V31Z M20 20Q34 14 31 12Q26 12 20 20M20 20Q14 34 12 31Q12 26 20 20M26 26L28 20L29 26L34 28L29 29L27 34L26 29L21 28Z"/>
            <path d="M4 27V7Q4 4 7 4H27M6 20L20 6" stroke="#9f713f" fill="none"/>
            <circle cx="8" cy="8" r="2.7" stroke="#976036" fill="#f4e4ac"/><circle cx="7.5" cy="7.5" r="1" fill="white"/>
        </svg>)}
        {!single && <span className="wa-fold"><i/><i/><i/></span>}
    </span>;
}

function Postmark({second}:{second:boolean}) {
    return <svg className="wa-imprint" viewBox="0 0 166 32" aria-hidden="true">
        <g stroke="currentColor" fill="none" strokeLinecap="round">
            <path d="M4 16H39M6 19H31M68 16H109M78 19H101"/>
            <path d="M29 14Q42 19 50 16T78 15M35 20L41 17M38 12L44 17M70 12L64 16M74 21L67 17"/>
            <path d="M42 10Q47 9 49 15Q43 15 42 10M66 10Q61 9 59 15Q65 15 66 10M43 23Q49 22 50 17Q44 17 43 23M65 23Q59 22 58 17Q64 17 65 23"/>
        </g>
        <path d="M54 4L56 13L63 16L56 18L54 27L52 18L45 16L52 13ZM0 16L4 14L4 18ZM112 16L108 14L108 18Z" fill="currentColor"/>
        <g className="wa-post" stroke="currentColor" fill="none" transform="rotate(-10 145 16)">
            <path d="M102 11Q110 6 118 10T135 11M102 15Q110 10 118 14T135 15M102 19Q110 14 118 18T135 19M102 23Q110 18 118 22T135 23" strokeWidth="1.2"/>
            <circle cx="145" cy="16" r="14.5" strokeWidth="1.6"/><circle cx="145" cy="16" r="11.5" strokeDasharray="1 2"/>
            {second?<path strokeWidth="1.6" d="M145 7V25M137 12L153 20M137 20L153 12M142 9L145 12L148 9M142 23L145 20L148 23M137 15L141 14L140 10M150 22L149 18L153 17M137 17L141 18L140 22M150 10L149 14L153 15"/>:
                <path strokeWidth="1.5" d="M145 8L140 15H143L138 21H152L147 15H150ZM145 21V25M138 23L152 23"/>}
        </g>
    </svg>;
}

const keepLabels:Record<Keep,string>={
    both:'两张都留',first:'只留第一张',last:'只留最后一张',none:'都不留',
};
const keepNotes:Record<Keep,string>={
    both:'第二轮的画也会留在约会记录里。',
    first:'第二轮和最后一轮的画不会保存。',
    last:'第一轮和第二轮的画不会保存。',
    none:'约会记录会保留，三轮窗画都不保存。',
};
type View='album'|'edit'|'tools'|'confirm';

function AlbumPages({first,last,name,user,only=false,exchange=false,onKeep,onExport}:WindowAlbumProps) {
    const [view,setView]=useState<View>('album');
    const [keep,select]=useState<Keep>('both');
    const [overlap,overlay]=useState(false);
    const [alpha,setAlpha]=useState(50);
    const [preview,showPreview]=useState<0|1>();
    const [compare,showComparison]=useState(false);
    const a=useMemo(()=>painting(first),[first]);
    const b=useMemo(()=>only||!last ? undefined : painting(last),[only,last]);
    const left=useMemo(()=>postcard(a),[a]);
    const right=useMemo(()=>b && postcard(b),[b]);
    const equal=useMemo(()=>compare && !!b && samePixels(a,b),[a,b,compare]);
    const choosing=!!right && !!onKeep;
    const tools=view==='tools';
    const controls=useRef<HTMLDivElement>(null);
    const description=React.useId();
    const lastPreview=useRef<0|1>();
    const fromCard=useRef(false);
    const previousView=useRef<View>('album');

    useLayoutEffect(()=>{
        if(preview!==undefined){lastPreview.current=preview;return;}
        const focus=(key:string)=>controls.current?.querySelector<HTMLElement>(key)?.focus();
        if(lastPreview.current!==undefined){
            focus('['+(fromCard.current?'data-card':'data-page')+'="'+lastPreview.current+'"]');
            fromCard.current=false;
            lastPreview.current=undefined;
        }else if(previousView.current!==view){
            const target={edit:'selection',tools:'side',confirm:'cancel-none',album:choosing?'options':'tools'};
            focus('[data-ink="'+target[view]+'"]');
            previousView.current=view;
        }
    },[view,preview,choosing]);
    if(preview!==undefined) return <Preview sheet={preview===0?first:last!} name={name}
        user={user} close={()=>showPreview(undefined)} onExport={onExport}/>;

    const pageTitle=(index:0|1)=>!right?'窗前留画':onKeep?(index?'最后一张':'第一张'):(index?'右图':'左图');
    const previewButton=(index:0|1)=> <button type="button" data-ink="preview" data-page={index}
        onClick={()=>showPreview(index)}>
        {right?'导出'+pageTitle(index):'预览并导出明信片'}
    </button>;
    const mounted=(index:0|1,sheet:Sheet,source:HTMLCanvasElement)=><figure>
        <button className="wa-paper" type="button" data-ink="postcard" data-card={index}
            aria-label={'预览并导出'+pageTitle(index)}
            onClick={()=>{fromCard.current=true;showPreview(index);}}>
            <Page source={source} label={pageTitle(index)}/>
            <Postmark second={index===1}/>
            <span className="wa-mounts" aria-hidden="true"><i/><i/><i/><i/></span>
        </button>
        <figcaption>{choosing && <strong>{pageTitle(index)}</strong>}{provenance(sheet,name)}</figcaption>
    </figure>;
    const panel=(target:View)=>()=>setView(target);
    const backFromTools=choosing?'edit':'album';
    const keepDetail=keepNotes[keep]+(exchange?(keep==='none'?'交换的明信片也不会保留。':'交换的明信片会另外保留。'):'');
    return <div className="wa-contents" ref={controls}>
        {tools && right && <div className="wp-compare wa-actions" role="group" aria-label="查看两张画">
            <button type="button" aria-pressed={!overlap} data-ink="side" onClick={()=>overlay(false)}>并排</button>
            <button type="button" aria-pressed={overlap} data-ink="overlay" onClick={()=>overlay(true)}>叠看</button>
            <button type="button" data-ink="compare" onClick={()=>showComparison(true)}>对照笔迹</button>
        </div>}
        {tools && right && overlap ? <>
            <Page source={left} overlay={right} opacity={alpha/100} label="两张画叠在一起"/>
            <label className="wp-slider">{pageTitle(0)}
                <input type="range" aria-label={pageTitle(1)+'的透明度'} min="0" max="100" value={alpha}
                    onChange={e=>setAlpha(Number(e.target.value))}/>{pageTitle(1)}
            </label>
        </> : <div className={'wp-pair wa-volume'+(right?'':' wa-single')}>
            <Binding single={!right}/>
            {mounted(0,first,left)}
            {right && last && mounted(1,last,right)}
        </div>}
        {tools && right && compare && <p className="wp-result" role="status">{equal ?
            '两张画的笔迹完全重合。' : '两张画的笔迹有些不同。'}只比较笔迹，不比较窗外的雪。</p>}
        {!right ? previewButton(0) : tools ? <>
            <div className="wa-actions">{previewButton(0)}{previewButton(1)}</div>
            <button type="button" className="wa-link" data-ink="back-tools" onClick={panel(backFromTools)}>
                {choosing?'返回保留选择':'收起工具'}
            </button>
        </> : !onKeep ? <button type="button" className="wa-link" data-ink="tools" onClick={panel('tools')}>
            对照笔迹或导出明信片
        </button> : view==='confirm' ? <>
            <p className="wp-result" id={description} role="alert">
                确定不留三轮窗画{exchange?'和交换的明信片':''}吗？完成后无法找回。约会文字和已下载的图片会保留。
            </p>
            <div className="wa-actions">
                <button type="button" data-ink="cancel-none" aria-describedby={description}
                    onClick={panel('edit')}>再看看</button>
                <button type="button" className="wa-discard" data-ink="confirm-none"
                    onClick={()=>onKeep('none')}>确认不留，结束约会</button>
            </div>
        </> : <>
            {view==='edit' && <label className="wa-choice">想留哪张？
                <select data-ink="selection" aria-describedby={description} value={keep}
                    onChange={e=>select(e.currentTarget.value as Keep)}>
                    {(Object.keys(keepLabels) as Keep[]).map(key=><option key={key} value={key}>{keepLabels[key]}</option>)}
                </select>
            </label>}
            <p className="wp-result" id={description} aria-live="polite">{keepDetail}</p>
            <button type="button" data-keep={keep} className="wa-commit" aria-describedby={description}
                onClick={()=>keep==='none'?setView('confirm'):onKeep(keep)}>
                {keep==='none'?'不留画，下一步':keepLabels[keep]+'，结束约会'}
            </button>
            {view==='album'?<button type="button" className="wa-link" data-ink="options" onClick={panel('edit')}>
                更改选择或导出
            </button>:<div className="wa-links">
                <button type="button" className="wa-link" data-ink="tools" onClick={panel('tools')}>叠看、对照或导出</button>
                <button type="button" className="wa-link" data-ink="back-options" onClick={panel('album')}>收起</button>
            </div>}
        </>}
    </div>;
}

export function WindowAlbum(props:WindowAlbumProps) {
    return <section className="wp-album wa-album" aria-label="玻璃画相册">
        {typeof document!=='undefined' && <AlbumPages {...props}/>}
    </section>;
}
