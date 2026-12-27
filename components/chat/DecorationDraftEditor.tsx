import {COLLABORATION_UI_THEMES} from '../../features/collaboration/appearance';
import { imageFailure } from '../../hooks/useImagePicker';
import {AVATAR_FRAME_TARGETS,setAvatarFrameSlot,type AvatarFrameTarget} from '../../utils/avatarFrameTarget';
import type {WardrobeUsageReader} from '../../utils/wardrobeUsage';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import SearchField from '../os/SearchField';
import Switch from '../os/Switch';
import {matchesSearch} from '../../utils/textSearch';
import {MEETING_APPEARANCES} from '../../utils/meetingAppearance';
import {PROFILE_SELECTORS} from '../../utils/chatProfileAppearance';
import CssCodeEditor from './CssCodeEditor';
import {usePickDraft} from '../../utils/elementPickSession';
import AvatarFrameImageEditor from './AvatarFrameImageEditor';
import {trackBeauty,trackWhiteboxSave} from '../../utils/beautyAnalytics';
import OutfitCollection from './OutfitCollection';
import {usePreviewDraft} from '../../hooks/usePreviewDraft';
import {JOURNAL_APPEARANCE_PRESETS} from '../../utils/journalAppearance';
import {SCHEDULE_CARD_PRESETS} from '../../utils/scheduleAppearance';
import {embeddedWhiteboxParts,mergeWhiteboxSelection,withdrawWhiteboxParts,type WhiteboxPart} from '../../utils/whiteboxParts';
import {keepBubbleFrames} from '../../utils/bubbleAvatarFrames';
import {parseWhiteboxSound,stripWhiteboxSoundDirective} from '../../utils/whiteboxSound';
import React,{useLayoutEffect,useMemo,useState} from 'react';
import {createPortal,flushSync} from 'react-dom';
import {type DecorationPreset,LAYOUT_DEFAULTS,validateDecoration} from '../../utils/chatDecoration';
import {canEditDecoration,canUpdateDecorationOriginal,remixOrigin,readDecorationOrigin,saveLibraryDecoration,saveLibraryDecorationWithList,type LibraryDecoration,deleteLibraryDecoration,combineDecorationOrigins,type DecorationOrigin} from '../../utils/decorationLibrary';
import BeautyConfirmDialog from '../share/BeautyConfirmDialog';
import BeautyPresetPreview from '../share/BeautyPresetPreview';
import type {WardrobeEntry} from '../appearance/BeautyWardrobe';
import ChatLayoutSettings from './ChatLayoutSettings';
import {ChatAvatarControls} from './ChatFineTunePanel';
import {WHITEBOX_AI_PROMPT} from '../../utils/chatWhitebox';
import {PRESET_THEMES} from './ChatConstants';
import WhiteboxSoundEditor from './WhiteboxSoundEditor';
import DecorationPresetThumb,{DecorationMiniPreview} from './DecorationPresetThumb';
import type {ChatAvatarChoice,OSTheme} from '../../types';
import './DecorationDraftEditor.css';
import {DECORATION_WORKSHOPS,workshopCss,replaceWorkshopCss,projectWorkshopPreset,checkWorkshopCss,workshopPrompt,type DecorationWorkshop} from '../../utils/decorationWorkshop';
type Shelf=DecorationWorkshop;
const shelves=DECORATION_WORKSHOPS;
interface Props {getUsage?:WardrobeUsageReader;outfits?:WardrobeEntry[];onOutfitsChange?:()=>Promise<void>;preset:DecorationPreset;origin:DecorationOrigin;initialOrigins?:Record<string,DecorationOrigin>;originalKey?:string;theme:OSTheme;sources:WardrobeEntry[];onOpenWorkshop:()=>void;onClose:()=>void;onSaved:(preset:LibraryDecoration,list:LibraryDecoration[])=>void;onShareSaved?:(id:string)=>Promise<void>;maker?:Shelf;characterName?:string;onApply?:(preset:DecorationPreset,origin:DecorationOrigin)=>void|Promise<void>
 onPersonalAvatarChange?:(choice:ChatAvatarChoice)=>void;
}
/** 去选元素期间留存的编辑状态。 */
interface PickedDraft {draft:DecorationPreset;extraCss:string;origins:Record<string,DecorationOrigin>;labels:Partial<Record<Shelf,string>>;avatarSideLabels:{user?:string;ai?:string};personalAvatar?:ChatAvatarChoice;editCurrentPsyche:boolean;shelf:Shelf|null;update:boolean;loadedOutfit:{id:string;canUpdate:boolean}|null;updateOutfit:boolean}
export default function DecorationDraftEditor({getUsage,outfits=[],onOutfitsChange,preset,origin,initialOrigins,originalKey,theme,sources,onOpenWorkshop,onClose,onSaved,onShareSaved,maker,characterName,onApply,onPersonalAvatarChange}:Props){
 // 去选元素时编辑器会卸载，回来从这份草稿恢复；「我的搭配」里再打开心象制作器时两层各存各的
 const pickKey='draft-editor:'+(maker||'outfit');
 const picked=usePickDraft(pickKey,():PickedDraft=>({draft,extraCss,origins,labels,avatarSideLabels,personalAvatar,editCurrentPsyche,shelf,update,loadedOutfit,updateOutfit}));
 const [draft,setDraft]=useState(()=>picked?.draft??structuredClone(preset));
 const [extraCss,setExtraCss]=useState(picked?.extraCss??'');
 const [origins,setOrigins]=useState<Record<string,DecorationOrigin>>(()=>picked?.origins??(initialOrigins!==undefined?{...initialOrigins}:Object.fromEntries(Object.keys(preset.parts).map(key=>[key,origin]))));
 const [labels,setLabels]=useState<Partial<Record<Shelf,string>>>(picked?.labels??{});
 const [avatarShelfTarget,setAvatarShelfTarget]=useState<AvatarFrameTarget>('both');
 const [avatarSideLabels,setAvatarSideLabels]=useState<{user?:string;ai?:string}>(picked?.avatarSideLabels??{});
 const [outfitOpen,setOutfitOpen]=useState(false);const [deleteOutfit,setDeleteOutfit]=useState<WardrobeEntry|null>(null);
 const [sideOpen,setSideOpen]=useState(false);const [saveOpen,setSaveOpen]=useState(false);
 const [layoutOpen,setLayoutOpen]=useState(false);
 const [personalAvatar,setPersonalAvatar]=useState<ChatAvatarChoice|undefined>(picked?.personalAvatar);
 const [editCurrentPsyche,setEditCurrentPsyche]=useState(false);
 // 两层都挂在 body 下、按先后叠放。同一次渲染里恢复的话内层先进 DOM，会被这一层盖住，所以等这一层挂好再打开
 useLayoutEffect(()=>{if(picked?.editCurrentPsyche)setEditCurrentPsyche(true);},[]);
 const [category,setCategory]=useState<Shelf>(maker||'whitebox');
 const [shelf,setShelf]=useState<Shelf|null>(picked?.shelf??null);
 const [query,setQuery]=useState('');const [page,setPage]=useState(0);
 const canOverwriteOriginal=Boolean(originalKey&&canUpdateDecorationOriginal(origin));
 const [update,setUpdate]=useState(picked?.update??canOverwriteOriginal);const [loadedOutfit,setLoadedOutfit]=useState<{id:string;canUpdate:boolean}|null>(picked?.loadedOutfit??null);const [updateOutfit,setUpdateOutfit]=useState(picked?.updateOutfit??true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [notice,setNotice]=useState('');
 const combinedOrigin=useMemo(()=>combineDecorationOrigins(Object.values(origins)),[origins]);
 useLocalBackHandler(()=>{
   if(busy)return true;
   if(editCurrentPsyche)setEditCurrentPsyche(false);
   else if(saveOpen)setSaveOpen(false);
   else if(layoutOpen)setLayoutOpen(false);
   else if(outfitOpen)setOutfitOpen(false);
   else if(shelf)setShelf(null);
   else if(sideOpen)setSideOpen(false);
   else onClose();
   return true;
 }, 30);
 const locked=!canEditDecoration(combinedOrigin);
 const personalOnly=locked&&!maker&&!!onPersonalAvatarChange;
 const applyPersonalAvatar=(patch:ChatAvatarChoice)=>{
   const layout={...LAYOUT_DEFAULTS,...draft.parts.layout,...personalAvatar,...patch};
   const choice={chatAvatarLayoutManual:true,chatAvatarPlacement:layout.chatAvatarPlacement,chatAvatarVisibility:layout.chatAvatarVisibility,chatSnapToEdge:layout.chatSnapToEdge};
   onPersonalAvatarChange?.(choice);
   setPersonalAvatar(choice);
 };
 const backgroundBlock=/\/\* sully-composer:background \*\/\n?([\s\S]*?)\/\* end-sully-composer:background \*\//;
 const categoryCss=workshopCss(draft,category);
 const setCategoryCss=(css:string)=>setDraft(old=>{
   if(category==='date'||category==='story')return {...old,parts:{[category]:{preset:'novel',...old.parts[category],customCss:css}}};
   if(category==='collaboration')return {...old,parts:{collaboration:{uiTheme:'sully',avatarMode:'theme',avatarStyle:'circle',...old.parts.collaboration,customCss:css}}};
   if(category==='profile')return {...old,parts:{...old.parts,profile:{customCss:css}}};
   if(category==='journal')return {...old,parts:{...old.parts,journal:{...old.parts.journal,customCss:css}}};
   if(category==='schedule')return {...old,parts:{...old.parts,schedule:{...old.parts.schedule,customCss:css}}};
   if(category==='bubbles')return {...old,parts:{...old.parts,bubbles:{...(old.parts.bubbles||structuredClone(PRESET_THEMES.default)),customCss:css}}};
   if(category==='psyche')return {...old,parts:{...old.parts,psyche:{styleId:'echo',...old.parts.psyche,customCss:css}}};
   if(category==='background'||category==='avatar')return {...old,parts:{...old.parts,css:replaceWorkshopCss(old.parts.css||'',category,css)}};
   return {...old,parts:{...old.parts,css}};
 });
 const preview=useMemo(()=>({...draft,parts:{...draft.parts,...(extraCss.trim()?{css:[draft.parts.css,extraCss].filter(Boolean).join('\n')}: {})}}),[draft,extraCss]);
 const settledPreview=usePreviewDraft(preview,!!maker);
 const renderedPreview=personalOnly&&personalAvatar?{...settledPreview,parts:{...settledPreview.parts,layout:{...settledPreview.parts.layout,...personalAvatar}}}:settledPreview;
 const save=async(apply=false,share=false)=>{if(busy)return;
   let saveStage:'validation'|'write'|'done'='validation';
   if(maker==='whitebox')trackWhiteboxSave('start');
   // Release both WebKit previews before validating the current CSS and writing the library.
   if(maker==='whitebox')flushSync(()=>setBusy(true));else setBusy(true);
   setError('');try{
   if(!canEditDecoration(combinedOrigin))throw Error('作者禁止二改');
   if(share&&combinedOrigin.allowRedistribute===false)throw Error('作者禁止二次传播，此作品无法投稿分享');
   if(!draft.name.trim())throw Error('请填写预设名称');
   const checkedCss=maker?checkWorkshopCss(maker,maker==='whitebox'?preview.parts.css||'':categoryCss):undefined;
   if(maker==='avatar'&&!categoryCss.trim())throw Error('请先选择头像框图片或填写头像框 CSS');
   const result=maker?projectWorkshopPreset({...preview,name:draft.name.trim()},maker):{...preview,name:draft.name.trim()};
   if(maker==='whitebox')result.parts.css=checkedCss;
   if(apply&&onApply){await onApply(result,combinedOrigin);return;}
   saveStage='write';
   const {item,list}=await saveLibraryDecorationWithList(result,remixOrigin(combinedOrigin),update?originalKey:undefined,maker?undefined:'outfit');
   saveStage='done';
   trackBeauty('save',maker||'outfit');
   if(share&&onShareSaved)await onShareSaved(item._libraryId);else onSaved(item,list);
 }catch(e){
   if(maker==='whitebox'&&saveStage!=='done')trackWhiteboxSave(saveStage);
   setError(e instanceof Error?e.message:'保存失败');
 }finally{setBusy(false);}};
 const choose=async(entry:WardrobeEntry)=>{if(!shelf)return;setBusy(true);setError('');try{
   const nextOrigin=await readDecorationOrigin(await entry.attributionKey());
   if(!canEditDecoration(nextOrigin))throw Error('作者禁止二改，请返回装扮库整套应用此作品。');
   const next=validateDecoration(await (entry.readLocal || entry.read)());
   const embedded=embeddedWhiteboxParts(next.parts.css||'');
   const frameParts=(['user','ai'] as const).filter(side=>(shelf==='whitebox'&&embedded.has(side==='user'?'avatar:user':'avatar:ai')) || next.parts.bubbles?.[side].avatarDecoration);
   const included=[...Object.keys(next.parts),...embedded];
   if(shelf==='whitebox'){
    setDraft(old=>{
     const personalReading={
      ...(old.parts.layout?.chatBubbleFontSize!==undefined?{chatBubbleFontSize:old.parts.layout.chatBubbleFontSize}:{}),
      ...(old.parts.layout?.chatBubbleLineHeight!==undefined?{chatBubbleLineHeight:old.parts.layout.chatBubbleLineHeight}:{}),
      ...(old.parts.layout?.chatEmojiSize!==undefined?{chatEmojiSize:old.parts.layout.chatEmojiSize}:{}),
      ...(old.parts.layout?.chatHideHeaderBuffs!==undefined?{chatHideHeaderBuffs:old.parts.layout.chatHideHeaderBuffs}:{}),
      ...(old.parts.layout?.chatHideToolTrace!==undefined?{chatHideToolTrace:old.parts.layout.chatHideToolTrace}:{}),
     };
     const parts={...old.parts,...next.parts,layout:{...LAYOUT_DEFAULTS,...personalReading,...next.parts.layout}};
     for(const part of embedded){
      if(part!=='avatar:user'&&part!=='avatar:ai'&&part!=='layout'&&next.parts[part]===undefined)delete parts[part];
     }
     const chosen=Object.keys(next.parts).filter(key=>key!=='css'&&key!=='sound') as WhiteboxPart[];
     const pair=next.parts.layout&&next.parts.bubbles&&frameParts.length>0;
     parts.css=mergeWhiteboxSelection(stripWhiteboxSoundDirective(old.parts.css),next.parts.css||'',pair?[...chosen,'avatar:user','avatar:ai']:chosen);
     const sound=parseWhiteboxSound(next.parts.css);
     if(sound && next.parts.sound===undefined)parts.sound=sound;
     const baseBubble=next.parts.bubbles||PRESET_THEMES.default;
     parts.bubbles=keepBubbleFrames(baseBubble,old.parts.bubbles,pair?['user','ai']:frameParts);
     return {...old,parts};
    });
   }
   else if(shelf==='avatar'){
    const css=workshopCss(next,'avatar');
    const fields=['avatarDecoration','avatarDecorationX','avatarDecorationY','avatarDecorationScale','avatarDecorationRotate'] as const;
    if(maker){
     setDraft(old=>{const bubbles=structuredClone(old.parts.bubbles||PRESET_THEMES.default);if(next.parts.bubbles)for(const side of ['user','ai'] as const)for(const field of fields)(bubbles[side] as any)[field]=next.parts.bubbles[side][field];return {...old,parts:{...old.parts,...(next.parts.bubbles?{bubbles}:{}),css:replaceWorkshopCss(old.parts.css||'','avatar',css)}};});
    }else{
     const hasBubbleFrame=Boolean(next.parts.bubbles?.user.avatarDecoration||next.parts.bubbles?.ai.avatarDecoration);
     if(!css.trim()&&!hasBubbleFrame)throw Error('此预设不含头像框');
     const targetSides=avatarShelfTarget==='both'?(['user','ai'] as const):([avatarShelfTarget] as const);
     setDraft(old=>{
      let bubbles=old.parts.bubbles?structuredClone(old.parts.bubbles):undefined;
      if(css.trim()){
       if(bubbles)for(const side of targetSides)for(const field of fields)delete (bubbles[side] as any)[field];
       return {...old,parts:{...old.parts,...(bubbles?{bubbles}:{}),css:setAvatarFrameSlot(withdrawWhiteboxParts(old.parts.css||'',targetSides.map(side=>side==='user'?'avatar:user':'avatar:ai')),avatarShelfTarget,css)}};
      }
      bubbles=bubbles||structuredClone(PRESET_THEMES.default);
      if(next.parts.bubbles){
       for(const side of targetSides){
        const sourceSide=next.parts.bubbles[side].avatarDecoration?next.parts.bubbles[side]:avatarShelfTarget!=='both'?(next.parts.bubbles.ai.avatarDecoration?next.parts.bubbles.ai:next.parts.bubbles.user):next.parts.bubbles[side];
        for(const field of fields){if(sourceSide[field]!==undefined)(bubbles[side] as any)[field]=sourceSide[field];else delete (bubbles[side] as any)[field];}
       }
      }
      return {...old,parts:{...old.parts,bubbles,css:setAvatarFrameSlot(withdrawWhiteboxParts(old.parts.css||'',targetSides.map(side=>side==='user'?'avatar:user':'avatar:ai')),avatarShelfTarget,'')}};
     });
    }
   }
   else if(shelf==='background'){
    const cssBlock=(next.parts.css||'').match(backgroundBlock)?.[0];
    if(!next.parts.background&&!cssBlock)throw Error('此预设不含聊天背景');
    setDraft(old=>({...old,parts:{...old.parts,background:next.parts.background||{image:null,style:'plain'},css:[withdrawWhiteboxParts(old.parts.css||'',['background']).trim(),cssBlock].filter(Boolean).join('\n')}}));
   }
   else if(shelf==='bubbles'&&next.parts.bubbles){
    const input=next.parts.bubbles;
    const owned:WhiteboxPart[]=['bubbles',...frameParts.map(side=>side==='user'?'avatar:user' as const:'avatar:ai' as const)];
    setDraft(old=>({...old,parts:{...old.parts,...(old.parts.css?{css:withdrawWhiteboxParts(old.parts.css,owned)}:{}),bubbles:keepBubbleFrames(input,old.parts.bubbles)}}));
   }
   else {const part=next.parts[shelf];if(part===undefined)throw Error('此预设不含对应内容');setDraft(old=>({...old,parts:{...old.parts,...(old.parts.css?{css:shelf==='sound'?stripWhiteboxSoundDirective(old.parts.css):withdrawWhiteboxParts(old.parts.css,[shelf])}:{}),[shelf]:part}}));}
   if(!maker&&shelf==='avatar'){
    setOrigins(old=>{
     const copy={...old};
     if(avatarShelfTarget==='both'){copy['avatar:user']=nextOrigin;copy['avatar:ai']=nextOrigin;delete copy.avatar;}
     else{if(copy.avatar){copy['avatar:user']??=copy.avatar;copy['avatar:ai']??=copy.avatar;delete copy.avatar;}copy['avatar:'+avatarShelfTarget]=nextOrigin;}
     return copy;
    });
    const nextSideLabels=avatarShelfTarget==='both'?{user:entry.name,ai:entry.name}:{...avatarSideLabels,[avatarShelfTarget]:entry.name};
    const summary=nextSideLabels.user&&nextSideLabels.ai&&nextSideLabels.user===nextSideLabels.ai?nextSideLabels.user:[nextSideLabels.user?`我：${nextSideLabels.user}`:'',nextSideLabels.ai?`TA：${nextSideLabels.ai}`:''].filter(Boolean).join(' · ');
    setAvatarSideLabels(nextSideLabels);
    setLabels(prev=>({...prev,avatar:summary||entry.name}));
   }else{
    setOrigins(old=>{
     const copy={...old,...Object.fromEntries((shelf==='whitebox'?included:[shelf]).map(key=>[key,nextOrigin]))};
     if(shelf==='whitebox'){
      for(const side of ['user','ai'] as const)if(old.bubbles&&draft.parts.bubbles?.[side].avatarDecoration&&!frameParts.includes(side))copy['avatar:'+side]??=old.bubbles;
      if(!included.includes('bubbles'))delete copy.bubbles;
      if(!included.includes('layout'))delete copy.layout;
      for(const side of frameParts)copy['avatar:'+side]=nextOrigin;
      if(frameParts.length===2)delete copy.avatar;
      if(embedded.has('background')||next.parts.background)delete copy['background:css'];
     }
     if(shelf==='background')delete copy['background:css'];
     return copy;
    });
    if(shelf==='whitebox'){
     setAvatarSideLabels(old=>({...old,...Object.fromEntries(frameParts.map(side=>[side,entry.name]))}));
     setLabels(old=>({...old,bubbles:undefined,...Object.fromEntries(included.map(part=>[part,entry.name])),...(frameParts.length?{avatar:entry.name}:{}),whitebox:entry.name}));
    }else setLabels(old=>({...old,[shelf]:entry.name}));
   }
   setShelf(null);setNotice('已加入搭配');setSideOpen(false);
 }catch(e){setError(e instanceof Error?e.message:'无法读取预设');}finally{setBusy(false);}};
 const matches=sources.filter(entry=>entry.kind==='chat-decoration'&&(!shelf||entry.categories?.includes(shelf))&&matchesSearch(entry.name,query));
 const pageCount=Math.max(1,Math.ceil(matches.length/8));const currentPage=Math.min(page,pageCount-1);
 const loadOutfit=async(entry:WardrobeEntry)=>{setBusy(true);setError('');try{const nextOrigin=await readDecorationOrigin(await entry.attributionKey());if(!canEditDecoration(nextOrigin))throw Error('作者禁止二改');const next=validateDecoration(await (entry.readLocal || entry.read)());setDraft(next);setExtraCss('');setOrigins(Object.fromEntries(Object.keys(next.parts).map(key=>[key,nextOrigin])));setLabels({});setAvatarSideLabels({});const canReplace=entry.id.startsWith('local-chat-')&&canUpdateDecorationOriginal(nextOrigin);setLoadedOutfit(canReplace?{id:entry.id,canUpdate:true}:null);setUpdateOutfit(canReplace);setSideOpen(false);setOutfitOpen(false);setNotice('已载入搭配，点击应用搭配后才会更改角色。');}catch(e){setError(e instanceof Error?e.message:'读取失败');}finally{setBusy(false);}};
 return createPortal(<div data-dress-guide={!maker?'outfit':undefined} className={`decoration-draft sully-side-inset ${maker?'decoration-maker':'decoration-current'}`} role="dialog" aria-modal="true" aria-label={maker?`${shelves.find(([id])=>id===maker)?.[1]}制作器`:'我的搭配'}>
  <header className="sully-side-bleed"><button data-dress-guide={!maker?'outfit-back':undefined} disabled={busy} onClick={onClose}>‹ 返回</button><strong>{maker?`${shelves.find(([id])=>id===maker)?.[1]}制作器`:'我的搭配'}</strong><button disabled={busy||locked} onClick={()=>save(!maker)}>{busy?'保存中…':maker?'保存预设':'应用搭配'}</button></header>
  <div className="decoration-composer-body"><div className="decoration-composer-preview">
   {!(busy && maker==='whitebox') && <BeautyPresetPreview data={renderedPreview} sceneScope={!maker||maker==='whitebox'?'all':'preset'}/>}
   {(!maker||maker==='whitebox')&&<button className="decoration-layout-orb" disabled={busy||(locked&&!personalOnly)} aria-label={personalOnly?'调整个人头像':'调整布局'} aria-expanded={layoutOpen} onClick={()=>setLayoutOpen(!layoutOpen)}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M4 7h16M4 17h16"/><rect x="7" y="4" width="4" height="6" rx="2"/><rect x="14" y="14" width="4" height="6" rx="2"/></svg><span>{personalOnly?'头像':'布局'}</span></button>}
   {layoutOpen&&<aside className="decoration-layout-popover" aria-label="布局浮窗"><header><div><strong>{personalOnly?'聊天头像':'布局微调'}</strong><small>{personalOnly?`仅对 ${characterName||'当前角色'} 生效，点选即保存`:'调整时实时预览'}</small></div><button className="before:absolute before:-inset-0.5 before:content-[''] relative" aria-label="收起布局浮窗" onClick={()=>setLayoutOpen(false)}>×</button></header><div className="decoration-layout-fields">
    {personalOnly?<ChatAvatarControls value={renderedPreview.parts.layout||{}} onChange={applyPersonalAvatar}/>
     :<ChatLayoutSettings theme={{...theme,...LAYOUT_DEFAULTS,...draft.parts.layout}} updateTheme={patch=>setDraft(old=>({...old,parts:{...old.parts,layout:{...old.parts.layout,...patch}}}))}/>}
   </div></aside>}
  </div>
  {!maker&&<button className="decoration-side-toggle" aria-expanded={sideOpen} onClick={()=>setSideOpen(!sideOpen)}>搭配 <span aria-hidden="true">☷</span></button>}
  {!maker&&<button className="decoration-outfit-toggle" aria-label="打开搭配收藏" aria-expanded={outfitOpen} onClick={()=>{setSideOpen(false);setLayoutOpen(false);setError('');setOutfitOpen(true);}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M5 4h14v17l-7-4-7 4z"/><path d="M9 8h6"/></svg><span>收藏</span></button>}
  {!maker&&sideOpen&&<button className="decoration-side-scrim" aria-label="收起搭配侧栏" onClick={()=>setSideOpen(false)}/>}
  <aside className="decoration-composer-controls" data-open={sideOpen}>{!maker&&<header className="decoration-side-header"><strong>我的选择</strong><button aria-label="关闭搭配侧栏" onClick={()=>setSideOpen(false)}>×</button></header>}{locked&&<p role="status">当前搭配包含禁止二改的作品。{personalOnly?'可点击预览旁的「头像」，调整此聊天中的头像。':'可以返回装扮库更换作品。'}</p>}
   {!maker&&<p className="decoration-current-character">当前角色：{characterName||'当前角色'} · 点选预设搭配</p>}
   {maker&&<label className="decoration-name">名称<input disabled={busy} value={draft.name} maxLength={60} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>}
   {(maker==='story'||maker==='date')&&onShareSaved&&<div><button className="decoration-save-outfit" disabled={busy||locked||combinedOrigin.allowRedistribute===false} onClick={()=>void save(false,true)}>保存并投稿云端</button><p>先保存到本机，再确认作品、署名和使用规范。人工审核通过后获得分享码；公开展示需另行勾选。</p></div>}
   {canOverwriteOriginal
    ?<label className="decoration-update-toggle flex items-center gap-2"><Switch size="sm" disabled={busy} checked={update} onChange={setUpdate}/>更新原预设，否则另存一份</label>
    :maker&&canEditDecoration(origin)&&(origin.kind==='imported'
     ?<p className="decoration-save-hint">导入原件会保留，本次保存为二改副本；之后编辑该副本即可开启「更新原预设」。</p>
     :!originalKey&&origin.kind==='legacy'
      ?<p className="decoration-save-hint">旧版收藏会保留，本次保存为新版预设；之后编辑新预设即可开启「更新原预设」。</p>
      :null)}
   {!maker&&<button className="decoration-save-outfit" disabled={busy||locked} onClick={()=>setSaveOpen(true)}>保存当前搭配</button>}
   {!maker&&<div className="decoration-current-grid">{shelves.filter(([id])=>id!=='schedule'&&id!=='journal'&&id!=='date'&&id!=='story'&&id!=='collaboration').map(([id,label])=><button key={id} disabled={busy||locked} onClick={()=>{setShelf(id);setQuery('');setPage(0);setError('');}}><span className="decoration-current-image"><DecorationMiniPreview preset={renderedPreview} category={id}/></span><small>{labels[id]||'当前使用'}</small><strong>{label}</strong></button>)}</div>}
   {maker&&<div key={category} className="decoration-category-panel" aria-label={`${shelves.find(([id])=>id===category)?.[1]}设置`}>
    <details open className="decoration-composer-section"><summary>选择预设</summary><button className="decoration-preset-choice" disabled={busy} onClick={()=>{setShelf(category);setQuery('');setPage(0);setError('');}}><span className="decoration-selected-thumb">{!(busy && maker==='whitebox') && <DecorationMiniPreview preset={renderedPreview} category={category}/>}</span><span className="decoration-selected-copy"><small>{labels[category]?'当前搭配':'效果预览'}</small><strong>{labels[category]||`选择${shelves.find(([id])=>id===category)?.[1]}预设`}</strong><em>点击选择更多款式</em></span><span className="decoration-choice-arrow" aria-hidden="true">›</span></button></details>
    <details open className="decoration-composer-section"><summary>{category==='date'||category==='story'?'阅读样式':category==='sound'?'制作提示音':`${shelves.find(([id])=>id===category)?.[1]} CSS`}</summary>
     {category==='collaboration'&&<><p>全局协同工作外观，不含任务记录、上传文件或 API 配置。</p><label>基础主题<select value={draft.parts.collaboration?.uiTheme||'sully'} onChange={e=>setDraft(old=>({...old,parts:{collaboration:{customCss:'',avatarMode:'theme',avatarStyle:'circle',...old.parts.collaboration,uiTheme:e.target.value as any}}}))}>{COLLABORATION_UI_THEMES.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label></>}
     {category==='journal'&&<label>日记主题<select aria-label="日记主题" value={draft.parts.journal?.preset||'original'} onChange={e=>setDraft(old=>({...old,parts:{...old.parts,journal:{...old.parts.journal,preset:e.target.value as any}}}))}>{JOURNAL_APPEARANCE_PRESETS.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
     {category==='schedule'&&<div><p>全局样式：同步桌面组件与聊天日程表，不更改日程内容。</p><label>日程配色<select aria-label="日程配色" value={draft.parts.schedule?.preset||'original'} onChange={e=>setDraft(old=>({...old,parts:{...old.parts,schedule:{...old.parts.schedule,preset:e.target.value as any}}}))}>{SCHEDULE_CARD_PRESETS.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}<option value="custom">自定义配色</option></select></label>{draft.parts.schedule?.preset==='custom'&&(['background','textColor','accentColor'] as const).map((key,index)=><label key={key}>{['背景（颜色或渐变）','文字颜色','强调色'][index]}<input value={draft.parts.schedule?.[key]||''} onChange={e=>setDraft(old=>({...old,parts:{...old.parts,schedule:{...old.parts.schedule,[key]:e.target.value}}}))}/></label>)}</div>}
     {(category==='date'||category==='story')&&<label>阅读样式<select value={draft.parts[category]?.preset||'none'} onChange={e=>setDraft(old=>({...old,parts:{[category]:{...old.parts[category],preset:e.target.value}}} as DecorationPreset))}>{MEETING_APPEARANCES.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><small className="text-xs">选择阅读底稿后，可在下方编写 CSS；「无」恢复原界面。</small></label>}
     {category==='story'&&<small className="text-xs">旧作品沿用原布局。想用游戏式输入栏，选好阅读底稿，在 CSS 中写一条以 <code>.meeting-reading .meeting-story-v2</code> 开头的样式。复制 AI 提示词可获取示例。</small>}
     {category==='sound'?<WhiteboxSoundEditor sound={draft.parts.sound||null} bound={false} showBind={false} onChangeSound={sound=>setDraft(old=>({...old,parts:{...old.parts,sound}}))} onChangeBound={()=>{}}/>:<>
      <button onClick={async()=>{try{await navigator.clipboard.writeText(workshopPrompt(category));setNotice('已复制当前分类提示词');}catch{setError('复制失败');}}}>复制 AI 提示词</button>
      {category==='avatar'&&<AvatarFrameImageEditor css={categoryCss} disabled={busy} onChange={setCategoryCss} onBusy={setBusy} onError={setError}/>}
      {category==='background'&&<label>选择壁纸<input type="file" accept="image/*" disabled={busy} onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try{if(file.size>12*1024*1024)throw Error('请选择 12 MB 以内的图片');const {blobToDataUrl}=await import('../../utils/blobRef');const {processImageToBlob}=await import('../../utils/file');const image=await blobToDataUrl(await processImageToBlob(file,{skipCompression:true}));setDraft(old=>({...old,parts:{...old.parts,background:{image,style:old.parts.background?.style||'plain'}}}));}catch(e){setError(imageFailure('装扮壁纸',e,file));}}}/></label>}
      {category==='profile'&&<details><summary>名片选择器</summary><code style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{PROFILE_SELECTORS.join('\n')}</code></details>}
      <CssCodeEditor pick={category==='whitebox'||category==='psyche'||category==='profile'||category==='schedule'||category==='journal'?{editor:category,field:pickKey+':css'}:undefined} disabled={busy} aria-label={`${shelves.find(([id])=>id===category)?.[1]} CSS`} spellCheck={false} value={categoryCss} onChange={setCategoryCss} placeholder={category==='psyche'?'.sully-psyche-card { }':category==='background'?'.sully-chat-root { background: #f5f5f5; }':'在此编写或粘贴 CSS'}/>
      {category==='whitebox'&&<div className="decoration-extra-css"><span className="decoration-extra-css-title">追加 CSS</span><CssCodeEditor pick={{editor:'whitebox',field:pickKey+':extra'}} disabled={busy} aria-label="追加 CSS" spellCheck={false} value={extraCss} onChange={setExtraCss}/></div>}
     </>}
    </details>
   </div>}

   {combinedOrigin.credit&&<p>来源署名：{combinedOrigin.credit}</p>}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  </aside></div>
  {!maker&&outfitOpen&&<OutfitCollection getUsage={getUsage} entries={outfits} busy={busy} error={error} onClose={()=>setOutfitOpen(false)} onChoose={entry=>void loadOutfit(entry)} onDelete={setDeleteOutfit} onSave={()=>setSaveOpen(true)}/> }
  {deleteOutfit&&<BeautyConfirmDialog title="删除此搭配？" confirm="删除" danger onClose={()=>setDeleteOutfit(null)} onConfirm={async()=>{await deleteLibraryDecoration(deleteOutfit.id);await onOutfitsChange?.();}}><p>仅移除搭配收藏，已应用的效果和各部件原件会保留。</p></BeautyConfirmDialog>}
  {saveOpen&&<BeautyConfirmDialog title="保存当前搭配" confirm="保存到搭配栏" onClose={()=>setSaveOpen(false)} onConfirm={async()=>{if(!canEditDecoration(combinedOrigin))throw Error("作者禁止二改");if(!draft.name.trim())throw Error("请填写搭配名称");const result={...preview,name:draft.name.trim()};await saveLibraryDecoration(result,remixOrigin(combinedOrigin),loadedOutfit?.canUpdate&&updateOutfit?loadedOutfit.id:undefined,'outfit');trackBeauty('save','outfit');await onOutfitsChange?.();setNotice(loadedOutfit?.canUpdate&&updateOutfit?'已更新原搭配':'已保存到搭配栏');}}><p>保存当前组合，之后可整套应用。</p><label>搭配名称<input aria-label="搭配名称" maxLength={60} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>{loadedOutfit?.canUpdate&&<label className="flex items-center gap-2 mt-2"><Switch size="sm" disabled={busy} checked={updateOutfit} onChange={setUpdateOutfit}/>更新原搭配，否则另存一份</label>}</BeautyConfirmDialog>}
  {editCurrentPsyche&&<DecorationDraftEditor preset={projectWorkshopPreset({...draft,name:'当前心象'},'psyche')} origin={combinedOrigin} theme={theme} sources={sources} maker="psyche" onOpenWorkshop={onOpenWorkshop} onClose={()=>setEditCurrentPsyche(false)} onSaved={next=>{setDraft(old=>({...old,parts:{...old.parts,...(old.parts.css?{css:withdrawWhiteboxParts(old.parts.css,['psyche'])}:{}),psyche:next.parts.psyche}}));setEditCurrentPsyche(false);setShelf(null);void onOutfitsChange?.().catch(()=>setError('心象已保存，预设库刷新失败，请重新打开。'));setNotice('心象已保存到预设库；应用搭配后更新角色。');}}/>}
  {shelf&&<div className="decoration-shelf-overlay"><section role="dialog" aria-modal="true" aria-label="选择搭配预设"><header><strong>{shelves.find(([id])=>id===shelf)?.[1]}</strong><button disabled={busy} onClick={()=>setShelf(null)}>关闭</button></header>{!maker&&shelf==='avatar'&&<div className="decoration-avatar-target" role="group" aria-label="头像框应用对象">{AVATAR_FRAME_TARGETS.map(([id,label])=><button key={id} type="button" disabled={busy} aria-pressed={avatarShelfTarget===id} onClick={()=>setAvatarShelfTarget(id)}>{label}</button>)}</div>}{!maker&&shelf==='psyche'&&<button disabled={busy||locked} onClick={()=>setEditCurrentPsyche(true)}>编辑并另存当前心象</button>}<SearchField inputClassName="" aria-label="搜索搭配预设" placeholder="搜索预设名称" value={query} onChange={next=>{setQuery(next);setPage(0);}}/><div className="decoration-shelf-results decoration-shelf-grid">{matches.slice(currentPage*8,currentPage*8+8).map(entry=><DecorationPresetThumb getUsage={getUsage} key={entry.id} entry={entry} category={shelf} disabled={busy} onChoose={()=>{void choose(entry);}}/>)}{!matches.length&&<p>{query.trim()?'未找到匹配的预设':'暂无对应预设，请先在装扮库导入或保存。'}</p>}</div>{error&&<p role="alert">{error}</p>}<footer><button disabled={busy||currentPage===0} onClick={()=>setPage(currentPage-1)}>上一页</button><span>{currentPage+1} / {pageCount}</span><button disabled={busy||currentPage+1>=pageCount} onClick={()=>setPage(currentPage+1)}>下一页</button></footer></section></div>}
 </div>,document.body);
}
