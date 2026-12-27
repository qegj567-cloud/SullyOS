import {BUILTIN_SULLY_ID} from '../../utils/sullyIdentity';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import studioStyles from './studioTide.css?inline';
import './studioShell.css';
import type {CharacterProfile} from '../../types';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {shareOrDownloadBlob} from '../../utils/shareExport';
import {SESSION_SPACE_ID} from '../../utils/userSpaces';
import {studioBase,type Project} from '../../utils/desktopPet/runtime';
import {lookSaveMessage,saveVectorPet} from '../../utils/desktopPet/saveLook';
import {petEvent,recordStudioAction} from '../../utils/desktopPet/actions';
type Tide='day'|'night';

const studioExports={
    portrait:['桌宠透明立绘','image/png','png'],
    template:['造型底稿','image/png','png'],
    drawing:['手绘素材','image/svg+xml','svg'],
    svg:['分片造型','image/svg+xml','svg'],
    project:['分片造型','application/json','json'],
    artwork:['素材包','application/json','json'],
    closet:['衣柜收藏','application/json','json'],
    bundle:['造型和衣柜','application/json','json'],
    style:['单件款式','application/json','json'],
} as const;

// Embedded editors on older pages can still send the original bundle/style
// messages without a port. Newer editors wait for the actual share outcome.
export async function shareStudioFile(event:MessageEvent,report:(text:string)=>void){
    const {type,blob,fileName}=event.data;
    const kind=type==='vector_pet_style'?'style':type==='vector_pet_bundle'?'bundle':event.data.kind;
    const port=event.ports[0];
    if(typeof kind!=='string'||!Object.hasOwn(studioExports,kind)){
        port?.postMessage('failed');port?.close();return;
    }
    const [title,mime,extension]=studioExports[kind as keyof typeof studioExports];
    const safeName=typeof fileName==='string' && fileName.endsWith('.'+extension) &&
        /^[^.\\/:*?"<>|\x00-\x1f][^\\/:*?"<>|\x00-\x1f]{0,79}$/.test(fileName) &&
        (kind!=='style'||/^cloth-\d{1,40}-.{1,60}\.json$/.test(fileName));
    port?.postMessage('accepted');
    try{
        if(!(blob instanceof Blob)||!blob.size||blob.type.split(';')[0]!==mime)throw Error();
        if((kind==='bundle'||kind==='style'||kind==='artwork')&&blob.size>16*1024*1024)throw Error();
        const result=await shareOrDownloadBlob({blob,fileName:safeName?fileName:title+'.'+extension,nativeChunked:true});
        port?.postMessage(result);
        if(result==='cancelled')report('已取消分享');
        else{
            if(kind==='portrait')petEvent('导出透明立绘');
            report((result==='downloaded'?'已下载':'已分享')+title);
        }
    }catch{
        port?.postMessage('failed');
        if(kind==='portrait')petEvent('立绘导出失败');
        report(title+'导出失败，请重试');
    }finally{port?.close();}
}

// Reuse the editor's own controls (including the file input and draft handler).
// The standalone studio keeps its original toolbar and stylesheet.
function dressStudio(doc:Document,tide:Tide,temporary:boolean){
    doc.documentElement.dataset.tide=tide;
    const previous=doc.getElementById('studioFiles');
    if(previous)return previous;
    const toolbar=doc.querySelector('header .actions');
    const save=doc.getElementById('petSave');
    if(!toolbar || !save)return null;
    const style=doc.createElement('style');
    style.textContent=studioStyles;
    doc.head.append(style);
    const menu=doc.createElement('details'), trigger=doc.createElement('summary'), files=doc.createElement('div');
    menu.id='studioMenu';
    trigger.setAttribute('aria-label','更多造型工具');
    trigger.title='更多造型工具';
    files.id='studioFiles';
    files.append(...Array.from(toolbar.children).filter(item=>item!==save && item.id!=='petBack'));
    menu.append(trigger,files);
    toolbar.append(menu);
    save.setAttribute('aria-label',temporary?'用于年度报告':'保存为桌宠');
    save.textContent=temporary?'使用':'保存';
    // Keep fittings unobstructed until the canvas itself is touched. Precise
    // adjustments and layer editing always retain the editor's native handles.
    const board=doc.querySelector('.board');
    doc.addEventListener('pointerdown',event=>{
        const target=event.target as Element;
        if(target.closest('.board'))board?.classList.add('editing');
        else if(target.closest('aside'))board?.classList.remove('editing');
    },true);
    doc.addEventListener('click',event=>{
        if(menu.open && !trigger.contains(event.target as Node))menu.open=false;
    });
    doc.addEventListener('keydown',event=>{
        if(menu.open && event.key==='Escape'){menu.open=false;trigger.focus();}
    });
    return files;
}

export function PetStudio({char,close,report,voice,voiceBusy,tide='day',onUse}:{onUse?:(project:Project)=>Promise<void>;voice?:()=>void;voiceBusy?:boolean;char:CharacterProfile;close:()=>void;report:(text:string)=>void;tide?:Tide}){
    const frame=useRef<HTMLIFrameElement>(null),saving=useRef(false);
    const [tools,setTools]=useState<HTMLElement|null>(null);
    const [attempt,setAttempt]=useState(0);
    const [phase,setPhase]=useState<'loading'|'ready'|'error'>('loading');
    const [failure,setFailure]=useState('');
    function retry(){
        setTools(null);setFailure('');setPhase('loading');setAttempt(n=>n+1);
    }
    // A loaded iframe can still contain the standalone toolbar or an inert,
    // empty stage. Preserve its viewport for layout, but never paint that state.
    function installTheme(){
        const doc=frame.current?.contentDocument;
        const menu=doc && dressStudio(doc,tide,!!onUse);
        if(menu)setTools(menu);
        else setPhase('error');
    }
    useLayoutEffect(()=>{if(tools)tools.ownerDocument.documentElement.dataset.tide=tide;},[tools,tide]);
    useLayoutEffect(()=>{
        if(!tools)return;
        const doc=tools.ownerDocument, main=doc.querySelector('main'), status=doc.getElementById('status');
        if(!main || !status){setPhase('error');return;}
        const check=()=>{
            if(!main.inert){
                observer.disconnect();
                setPhase('ready');
            }else if(status.querySelector('button')){
                observer.disconnect();
                setFailure(status.firstChild?.textContent || '');
                setPhase('error');
            }
        };
        const observer=new MutationObserver(check);
        observer.observe(main,{attributes:true,attributeFilter:['inert']});
        observer.observe(status,{childList:true});
        check();
        return ()=>observer.disconnect();
    },[tools]);
    useEffect(()=>{
        if(phase!=='loading')return;
        const timeout=window.setTimeout(()=>setPhase('error'),30000);
        return ()=>window.clearTimeout(timeout);
    },[phase,attempt]);
    useLocalBackHandler(()=>{
        if(saving.current)return true;
        if(phase==='ready')frame.current?.contentWindow?.postMessage({type:'vector_pet_back'},location.origin);
        else close();
        return true;
    },80);
    useLayoutEffect(()=>{
        function message(event:MessageEvent){
            const child=frame.current?.contentWindow;
            if(!child || event.source!==child || event.origin!==location.origin)return;
            switch(event.data?.type){
                case 'vector_pet_feedback':
                    recordStudioAction(event.data.action,event.data.format);break;
                case 'vector_pet_ready':
                    installTheme();
                    child.postMessage({type:'vector_pet_init',temporary:!!onUse,project:char.chibiStudio?.vectorPet?.project,charId:char.id,builtinSully:char.id===BUILTIN_SULLY_ID,charName:char.name,spaceId:SESSION_SPACE_ID},location.origin);break;
                case 'vector_pet_close':if(!saving.current)close();break;
                case 'vector_pet_portrait_failed':
                    petEvent('立绘导出失败');break;
                case 'vector_pet_export':
                case 'vector_pet_style':
                case 'vector_pet_bundle':
                    void shareStudioFile(event,report);break;
                case 'vector_pet_save':
                    if(saving.current)return;
                    saving.current=true;
                    if(onUse){
                        void onUse(event.data.project).catch(()=>report('造型载入失败，请检查部件后重试')).finally(()=>{saving.current=false;});
                        break;
                    }
                    void saveVectorPet(char.id,event.data.project).then(slot=>{
                        child.postMessage({type:'vector_pet_saved'},location.origin);
                        report(slot.img?'桌宠造型已保存':'造型已保存，暂未生成缩略图');
                    },error=>report(lookSaveMessage(error))).finally(()=>{saving.current=false;});
            }
        }
        window.addEventListener('message',message);return ()=>window.removeEventListener('message',message);
    },[char,close,report,tide,onUse]);
    return <div className="pet-studio" data-pet-private data-tide={tide} data-phase={phase} data-build-badge={__BUILD_BADGE_VISIBLE__ || undefined}>
        {tools && voice && createPortal(<button type="button" className="studio-voice" disabled={voiceBusy} onClick={voice}>语料工坊</button>,tools)}
        <iframe key={attempt} ref={frame} title="造型室" onLoad={installTheme} src={studioBase+'index.html?embed=desktop-pet'}/>
        {phase!=='ready' && <div className="pet-studio-wait">
            <button type="button" className="pet-studio-back" aria-label="返回" onClick={close}>
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4 7 12l8 8" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
            {phase==='error' ? <>
                <span role="alert">{failure || '造型室暂时无法打开'}</span>
                <button type="button" onClick={retry}>重新加载</button>
            </> : <span role="status">正在打开造型室</span>}
        </div>}
    </div>;
}
