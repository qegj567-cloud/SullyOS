import React,{useEffect,useRef,useState} from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { ConfirmDialogCard, CONFIRM_CANCEL_BUTTON_CLASS, confirmButtonClass } from '../os/ConfirmDialog';
import {createPortal} from 'react-dom';
import './BeautyConfirmDialog.css';
// 外观和 ConfirmDialog 共用一张卡片；仍用原生 <dialog>.showModal() 进顶层，好越过装扮面板的 transform 和高 z-index
export default function BeautyConfirmDialog({title,children,confirm='确认',danger=false,onConfirm,onClose}:{title:string;children:React.ReactNode;confirm?:string;danger?:boolean;onConfirm:()=>Promise<void>;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const inFlight=useRef(false);
 useLocalBackHandler(()=>{if(!inFlight.current)onClose();return true;}, 60);
 useModalOpenMarker(true);
 useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 const run=async()=>{if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');try{await onConfirm();onClose();}catch(e){setError(e instanceof Error?e.message:'操作失败，请重试');}finally{inFlight.current=false;setBusy(false);}};
 return createPortal(<dialog ref={ref} className="beauty-confirm-dialog beauty-confirm-card" aria-label={title} onCancel={e=>{e.preventDefault();if(!inFlight.current)onClose();}}>
  <ConfirmDialogCard title={title} variant={danger?'danger':'info'} actions={<>
   <button type="button" className={CONFIRM_CANCEL_BUTTON_CLASS} disabled={busy} onClick={onClose}>取消</button>
   <button type="button" className={confirmButtonClass(danger?'danger':'info')} disabled={busy} onClick={run}>{busy?'处理中…':confirm}</button>
  </>}>
   <div className="beauty-confirm-body">{children}</div>
   {error&&<p role="alert" className="mt-3 text-xs font-bold text-red-500">{error}</p>}
  </ConfirmDialogCard>
 </dialog>,document.body);
}
