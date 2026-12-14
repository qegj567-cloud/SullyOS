import {BUILTIN_SULLY_ID} from '../../utils/sullyIdentity';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import studioStyles from './studioTide.css?inline';
import './studioShell.css';
import type {CharacterProfile,VectorPetStudioSlot} from '../../types';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {shareOrDownloadBlob} from '../../utils/shareExport';
import {openDB} from '../../utils/db';
import {SESSION_SPACE_ID} from '../../utils/userSpaces';
import {loadPetRuntime,studioBase,type Project} from '../../utils/desktopPet/runtime';
export async function saveVectorPet(id:string,project:Project){
    const runtime=await loadPetRuntime();
    const slot:VectorPetStudioSlot={project,img:await runtime.exportPetThumbnail(project),updatedAt:Date.now()};
    const db=await openDB();
    await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('characters','readwrite'),store=tx.objectStore('characters'),read=store.get(id);
        read.onsuccess=()=>{if(!read.result){tx.abort();return;}store.put({...read.result,chibiStudio:{...read.result.chibiStudio,vectorPet:slot}});};
        tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error || Error('造型保存失败'));
    });
    window.dispatchEvent(new CustomEvent('desktop-pet-costume',{detail:{id,slot}}));
}
type Tide='day'|'night';

// Reuse the editor's own controls (including the file input and draft handler).
// The standalone studio keeps its original toolbar and stylesheet.
function dressStudio(doc:Document,tide:Tide){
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
    save.setAttribute('aria-label','保存为桌宠');
    save.textContent='保存';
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

export function PetStudio({char,close,report,voice,voiceBusy,tide='day'}:{voice:()=>void;voiceBusy:boolean;char:CharacterProfile;close:()=>void;report:(text:string)=>void;tide?:Tide}){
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
        const menu=doc && dressStudio(doc,tide);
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
                case 'vector_pet_ready':
                    installTheme();
                    child.postMessage({type:'vector_pet_init',project:char.chibiStudio?.vectorPet?.project,charId:char.id,builtinSully:char.id===BUILTIN_SULLY_ID,charName:char.name,spaceId:SESSION_SPACE_ID},location.origin);break;
                case 'vector_pet_close':if(!saving.current)close();break;
                case 'vector_pet_style':
                case 'vector_pet_bundle':{
                    const {blob}=event.data;
                    if(!(blob instanceof Blob) || blob.type!=='application/json' || !blob.size || blob.size>16*1024*1024)return;
                    const style=event.data.type==='vector_pet_style';
                    const fileName=style && typeof event.data.fileName==='string' && /^cloth-\d{1,40}-[^\\/:*?"<>|\x00-\x1f]{1,60}\.json$/.test(event.data.fileName)
                        ? event.data.fileName : style?'单件款式.json':'造型和衣柜.json';
                    const title=style?'款式':'造型和衣柜';
                    void shareOrDownloadBlob({blob,fileName,nativeChunked:true,preferDownloadOnWeb:true})
                        .then(result=>{if(result!=='cancelled')report((result==='downloaded'?'已下载':'已分享')+title);})
                        .catch(()=>report(title+'导出失败，请重试'));
                    break;
                }
                case 'vector_pet_save':
                    if(saving.current)return;
                    saving.current=true;
                    void saveVectorPet(char.id,event.data.project).then(()=>{
                        child.postMessage({type:'vector_pet_saved'},location.origin);report('桌宠造型已保存');
                    }).catch(()=>report('造型保存失败，请重试')).finally(()=>{saving.current=false;});
            }
        }
        window.addEventListener('message',message);return ()=>window.removeEventListener('message',message);
    },[char,close,report,tide]);
    return <div className="pet-studio" data-pet-private data-tide={tide} data-phase={phase} data-build-badge={__BUILD_BADGE_VISIBLE__ || undefined}>
        {tools && createPortal(<button type="button" className="studio-voice" disabled={voiceBusy} onClick={voice}>语料工坊</button>,tools)}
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
