import {readLibraryDecorations,saveLibraryDecoration,deleteLibraryDecoration,type LibraryDecoration} from '../../utils/decorationLibrary';
import React,{useEffect,useRef,useState} from 'react';
import BeautyConfirmDialog from '../share/BeautyConfirmDialog';
import Checkbox from '../os/Checkbox';
import BeautySharePanel from '../share/BeautySharePanel';
import { useOS } from '../../context/OSContext';
import { AppID } from '../../types';
import { requestBeautyReceive } from '../../utils/beautyNavigation';
import { rememberBeautySource, decorationSourceKey } from '../../utils/beautyUsage';
import {FileOrImageImport} from '../share/FileOrImageImport';
import {DB} from '../../utils/db';
import {shareOrDownloadFile} from '../../utils/shareExport';
import {BeautyImportCancelledError,checkSharedBeauty,confirmImportedDecorations} from '../../utils/importedCssGate';
import {safeShareFileName} from '../../utils/pngShare';
import {readDecorationFile,validateDecoration,PART_LABELS,DecorationPart,DecorationPreset,DecorationImport} from '../../utils/chatDecoration';
import type {ChatTheme} from '../../types';
const STORE='chat_decoration_presets_v1';
interface Props{onBusyChange:(busy:boolean)=>void;target:string;scope:'character'|'global';currentBubble:ChatTheme;exportCurrent:(name:string)=>Promise<DecorationPreset>;onApply:(preset:DecorationPreset,parts:DecorationPart[])=>Promise<void>}
export default function ChatDecorationPresets({target,scope,currentBubble,exportCurrent,onApply,onBusyChange}:Props){
 const { openApp } = useOS();
 const [name,setName]=useState('我的聊天装扮');const [saved,setSaved]=useState<LibraryDecoration[]>([]);const [pending,setPending]=useState<DecorationImport|null>(null);const [parts,setParts]=useState<DecorationPart[]>([]);const [imageUse,setImageUse]=useState<'background'|'user'|'ai'>('background');const [deletingPreset,setDeletingPreset]=useState<LibraryDecoration|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [notice,setNotice]=useState('');const saveReady=useRef(false);
 useEffect(()=>{let alive=true;readLibraryDecorations().then(list=>{if(!alive)return;setSaved(list);saveReady.current=true;}).catch(()=>{if(alive)setError('预设列表读取失败，请重新打开后再保存。');});return()=>{alive=false;};},[]);
 const run=async(work:()=>Promise<void>)=>{setBusy(true);onBusyChange(true);setError('');setNotice('');try{await work();}catch(e){if(e instanceof BeautyImportCancelledError)setNotice(e.message);else setError(e instanceof Error?e.message:'操作失败，请重试');}finally{setBusy(false);onBusyChange(false);}};
 const stage=(item:DecorationImport)=>{setPending(item);setError('');setNotice('');if(item.kind==='preset')setParts(Object.keys(item.preset.parts) as DecorationPart[]);else setImageUse('background');};
 const save=()=>run(async()=>{if(!saveReady.current)throw Error('预设列表尚未加载，请稍后再试');const preset=await exportCurrent(name.trim()||'我的聊天装扮');await saveLibraryDecoration(preset,{kind:'self'});setSaved(await readLibraryDecorations());setNotice('整套装扮已存入我的预设。');});
 const share=()=>run(async()=>{const preset=await exportCurrent(name.trim()||'我的聊天装扮');const remoteStyles=checkSharedBeauty(preset);await shareOrDownloadFile({content:JSON.stringify(preset,null,2),fileName:safeShareFileName(preset.name)+'.json',mimeType:'application/json',card:{kind:'chat-decoration',title:preset.name}});setNotice('装扮文件已交给系统分享或下载。'+remoteStyles);});
 const apply=()=>run(async()=>{
  if(!pending)return;
  let preset:DecorationPreset;let selected=parts;
  if(pending.kind==='preset')preset=pending.preset;
  else if(imageUse==='background'){preset={format:'sullyos-chat-decoration',version:1,name:pending.name,parts:{background:{image:pending.image,style:'plain'}}};selected=['background'];}
  else{const bubble=(await exportCurrent(name)).parts.bubbles!;bubble.name=pending.name;bubble[imageUse].backgroundImage=pending.image;bubble[imageUse].backgroundImageOpacity=1;preset={format:'sullyos-chat-decoration',version:1,name:pending.name,parts:{bubbles:bubble}};selected=['bubbles'];}
  if(!selected.length)throw Error('请至少选择一项内容');await onApply(preset,selected);setPending(null);setNotice(`已应用到${target}。可以继续调整，或点「看效果」。`);
 });
 return <div className="chat-decoration-presets">
  <h3>预设</h3><p className="chat-decoration-note">将布局、气泡、背景、声音和进阶样式保存为一套预设，可随时应用或导出分享。CSS、TXT 和图片也可从此处导入，再选择用途。</p><p className="chat-decoration-note">确认后才会应用到 <b>{target}</b>，未勾选的部分保持原样。</p>
  <FileOrImageImport className="chat-decoration-import" disabled={busy} imageAccept="image/*" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(async()=>{const item=await readDecorationFile(file);if(item.kind==='preset')await confirmImportedDecorations([item.preset]);stage(item);});}}/>
  <BeautySharePanel initialTab="submit" onOpenReceiver={() => { requestBeautyReceive(); openApp(AppID.Appearance); }} kind="chat-decoration" onBusyChange={onBusyChange} sources={[{id:'current',name:'当前整套装扮',read:()=>exportCurrent(name.trim()||'我的聊天装扮')},...saved.map((preset,index)=>({id:preset._libraryId,bindingId:preset._libraryId,kind:'chat-decoration' as const,name:preset.name,revision:preset,read:async()=>preset}))]} onReceive={async(data,share)=>{const preset=validateDecoration(data);await confirmImportedDecorations([preset]);await rememberBeautySource(await decorationSourceKey(preset),share);stage({kind:'preset',preset});}}/>
  {error&&<p role="alert" className="chat-decoration-error">{error}</p>}{notice&&<p role="status" className="chat-decoration-note">{notice}</p>}
  {pending&&<section className="chat-decoration-import-review">
   <h3>{pending.kind==='image'?'选择图片用途':pending.preset.name}</h3>
   {pending.kind==='image'?<><img src={pending.image} className="chat-decoration-background" alt="待导入图片"/><div className="chat-decoration-image-choices">{([['background','聊天背景'],['user','我的气泡贴图'],['ai','角色气泡贴图']] as const).map(([id,label])=><button disabled={busy} key={id} aria-pressed={imageUse===id} onClick={()=>setImageUse(id)}>{label}</button>)}</div></>:<>
    {(Object.keys(pending.preset.parts) as DecorationPart[]).map(key=><Checkbox key={key} className="chat-decoration-part" disabled={busy} checked={parts.includes(key)} onChange={()=>setParts(value=>value.includes(key)?value.filter(k=>k!==key):[...value,key])} label={<>{PART_LABELS[key]} <small>{pending.preset.parts[key]===null?'清除 / 静音':key==='css'&&!pending.preset.parts.css?'清空 CSS':'替换此项'}</small></>}/>)}
    <details className="chat-decoration-sources"><summary>查看导入内容</summary>{pending.preset.parts.background?.image&&<img className="chat-decoration-background" alt="预设背景" src={pending.preset.parts.background.image}/>}<p>布局：{pending.preset.parts.layout?Object.keys(pending.preset.parts.layout).length+' 项':'未包含'}<br/>气泡：{pending.preset.parts.bubbles?.name||'未包含'}<br/>提示音：{pending.preset.parts.sound?.src?.startsWith('data:')?'内嵌音频':pending.preset.parts.sound?.src||'未包含或静音'}</p>{pending.preset.parts.css!==undefined&&<pre className="chat-decoration-code-preview">{pending.preset.parts.css||'（空）'}</pre>}</details>
   </>}
   <p className="chat-decoration-note">应用范围：{target}{scope==='global'?'，已有专属设置的角色仍保留自己的选择。':''}</p>
   <div className="chat-decoration-preset-actions"><button disabled={busy||(pending.kind==='preset'&&!parts.length)} onClick={apply}>{busy?'处理中…':'确认应用'}</button><button disabled={busy} onClick={()=>setPending(null)}>取消</button></div>
  </section>}
  <section className="chat-decoration-preset-save"><h3>保存当前整套装扮</h3><label className="chat-decoration-field">预设名称<input value={name} maxLength={60} onChange={e=>setName(e.target.value)} aria-label="装扮预设名称"/></label><p className="chat-decoration-note">包含当前布局、气泡、背景、声音和 CSS。本地图片会打包进文件，外链素材仍需联网。</p><div className="chat-decoration-preset-actions"><button disabled={busy} onClick={save}>存为预设</button><button disabled={busy} onClick={share}>导出分享</button></div></section>
  <section className="chat-decoration-preset-save"><h3>我的预设</h3>{saved.length?saved.map((preset,index)=><div key={index} className="chat-decoration-saved"><button disabled={busy} onClick={()=>stage({kind:'preset',preset})}>{preset.name}<small>查看并应用 →</small></button><button aria-label={`删除预设 ${preset.name}`} disabled={busy} onClick={()=>setDeletingPreset(preset)}>删除</button></div>):<p className="chat-decoration-note">暂无预设。保存当前装扮后，可整套应用。</p>}</section>
  {deletingPreset && (
   <BeautyConfirmDialog
    title="删除此预设？"
    confirm="删除"
    danger
    onClose={() => setDeletingPreset(null)}
    onConfirm={async () => {
     onBusyChange(true);
     setBusy(true);
     setError('');
     setNotice('');
     try {
      await deleteLibraryDecoration(deletingPreset._libraryId);
      setSaved(await readLibraryDecorations());
     } finally {
      setBusy(false);
      onBusyChange(false);
     }
    }}
   >
    <p>将从「我的预设」中删除「{deletingPreset.name}」，删除后不可恢复。</p>
   </BeautyConfirmDialog>
  )}
 </div>;
}
