import {CollaborationStore} from '../../features/collaboration/store';
import {COLLABORATION_UI_THEMES,validateCollaborationAppearance,type CollaborationAppearance} from '../../features/collaboration/appearance';
import {localizeCssImages} from '../../utils/cssImageAssets';
import {AVATAR_FRAME_TARGETS,hasAvatarFrameCss,hasSplitAvatarFrames,readAvatarFrameSlots,readAvatarFrameTarget,withAvatarFrameTarget,type AvatarFrameTarget} from '../../utils/avatarFrameTarget';
import {createWardrobeUsageReader} from '../../utils/wardrobeUsage';
import {personalAvatarPatch} from '../../utils/chatFineTuneCss';
import {BUILTIN_SOUNDS} from '../../utils/whiteboxSound';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import {MEETING_APPEARANCES} from '../../utils/meetingAppearance';
import {trackBeauty, trackBuiltinWhiteboxApplied} from '../../utils/beautyAnalytics';
import {migrateLegacyWhiteboxPresets, WHITEBOX_PRESETS} from '../../utils/legacyWhiteboxPresets';
import {trackEvent} from '../../utils/analytics';
import {BUILTIN_WHITEBOX_PRESETS} from '../../utils/builtinWhitebox';
import {BUILTIN_APPEARANCE_PRESETS,isBuiltinAppearance} from '../../utils/builtinAppearance';
import DecorationGuide from '../chat/DecorationGuide';
import {needsDecorationGuide,finishDecorationGuide} from '../../utils/decorationGuide';
import {useFirstUseGuideStep} from '../../utils/firstUseGuide';
import {SCHEDULE_CARD_PRESETS} from '../../utils/scheduleAppearance';
import {JOURNAL_APPEARANCE_PRESETS} from '../../utils/journalAppearance';
import {belongsInBeautyLibrary,isAppDecoration} from '../../utils/beautyCategories';
import BeautyImportHub from '../share/BeautyImportHub';
import {stampBeautyCss,cssImportPreset,isCssImportCandidate,readLegacyWhiteboxShare} from '../../utils/beautyCssAttribution';
import {PROFILE_PRESETS} from '../../presets/chat/profilePresets';
import {PSYCHE_STYLE_LIST} from '../../utils/psycheStyleCatalog';
import React, { useEffect, useState, useRef, useMemo, lazy, Suspense } from 'react';
import {createPortal} from 'react-dom';
import {DecorationTrialContext, type ChatDecorationTrial} from '../chat/ChatDecorationTrial';
import { AppID, type CharacterProfile, type AppearancePreset } from '../../types';
import { useOS, DEFAULT_PAPER_APPEARANCE, DEFAULT_WALLPAPER } from '../../context/OSContext';
import { resetChatDecoration } from '../../utils/decorationReset';
import { DB } from '../../utils/db';
import { validateDecoration, type DecorationPart, type DecorationPreset } from '../../utils/chatDecoration';
import { embeddedWhiteboxParts } from '../../utils/whiteboxParts';
import { prepareDecorationApplication } from '../../utils/decorationApplication';
import { downloadBeauty,readBeautyPackage } from '../../utils/beautyShareClient';
import type { BeautyShare } from '../../utils/beautyShareContract';
import { BEAUTY_CATEGORIES, decorationCategories, decorationContents, type BeautyCategory } from '../../utils/beautyCategories';
import { hasBeautyReceiveRequest, clearBeautyReceiveRequest,readBeautyLibraryRequest,clearBeautyLibraryRequest } from '../../utils/beautyNavigation';
import { rememberBeautySource, decorationSourceKey, startBeautyUsage, readBeautyUsage } from '../../utils/beautyUsage';
import BeautyConfirmDialog from '../share/BeautyConfirmDialog';
import WardrobeConfirmAction from './WardrobeConfirmAction';
import Checkbox from '../os/Checkbox';
import { FIELD_CLASS } from '../os/fieldStyles';
import {useModalOpenMarker} from '../../utils/modalOpenMarker';
import {decorationAppliedKey,decorationSlotsKey,readLibraryDecorations,recoverWhiteboxBackground,deleteLibraryDecoration,replaceReceivedDecoration,remixOrigin,type LibraryDecoration} from '../../utils/decorationLibrary';
import BeautySharePanel from '../share/BeautySharePanel';
import BeautyPresetPicker from '../share/BeautyPresetPicker';
import BeautyShareContents,{BeautyContentsDialog,BEAUTY_CHECKBOX_CLASS} from '../share/BeautyShareContents';
import {presetSelectionAnalytics,selectBeautyShareContents,type BeautyShareSelection} from '../../utils/beautyShareContents';
import { BeautyRepoLibrary } from '../share/BeautyRepoInvitation';
import {useBeautyUpdateHints} from '../../hooks/useBeautyUpdateHints';
import BeautyWardrobe, { type WardrobeEntry } from './BeautyWardrobe';
import DecorationDraftEditor from '../chat/DecorationDraftEditor';
import {readDecorationFile,portableDecoration,readBubbleDecoration} from '../../utils/chatDecoration';
import {readDecorationOrigin,writeDecorationOrigin,saveLibraryDecoration,saveLibraryDecorationWithList,saveLibraryDecorationBatch,canEditDecoration,canUpdateDecorationOriginal,importedOrigin,type DecorationOrigin} from '../../utils/decorationLibrary';
import {shareOrDownloadBlob} from '../../utils/shareExport';
import {stripImageMetadataInText} from '../../utils/imageMetadata';
import {safeShareFileName,isPng,pngHasShare,extractShareFromPng} from '../../utils/pngShare';
import {snapshotDecoration} from '../../utils/chatDecoration';
import {PRESET_THEMES} from '../chat/ChatConstants';
import {DECORATION_WORKSHOPS,workshopCss,makeWorkshopPreset,projectWorkshopPreset,type DecorationWorkshop} from '../../utils/decorationWorkshop';
import {combineDecorationOrigins,writeDecorationOrigin as writeOrigin} from '../../utils/decorationLibrary';
import './BeautyCatalog.css';
import {packageHas} from '../../utils/iosPackage';
import {BeautyImportCancelledError,checkSharedBeauty,confirmImportedDecorations} from '../../utils/importedCssGate';
import {usePickDraft} from '../../utils/elementPickSession';
import OverflowRow from '../os/OverflowRow';
const BeautyCatalog=lazy(()=>import('./BeautyCatalog'));
const BubbleMaker=lazy(()=>import('../chat/BubbleMaker'));

const makeAppPreset=(kind:'schedule'|'journal',name:string,appearance:unknown):DecorationPreset=>validateDecoration({format:'sullyos-chat-decoration',version:1,name,parts:{[kind]:appearance||{preset:'original'}}});
const CHAT_PRESETS = 'chat_decoration_presets_v1';
const CAN_SUBMIT_BEAUTY=packageHas('beautySubmission');
interface Props {
  presets: AppearancePreset[];
  onExport: (id: string) => Promise<Blob>;
  /** 外来的预设进本机时去掉 App 自带组件；keepAppWidgets 只在「用当前桌面另存」时传，那是本机自己的桌面；local 表示编辑本机已有的预设，不做导入检查。 */
  onImport: (file: File, options?: { keepAppWidgets?: boolean; local?: boolean }) => Promise<string>;
  onBusyChange: (busy: boolean) => void;
  onBack?: () => void;
  targetCharacterId?: string;
  onCustomize?: () => void;
  onApplied?: () => void;
  onCollaborationApplied?: (appearance: CollaborationAppearance) => void;
  createDraft?: () => Promise<DecorationPreset>;
  onOpenWorkshop?:()=>void;
  onTrial?: (trial: ChatDecorationTrial) => void; trialActive?: boolean;
  initialMaker?: DecorationWorkshop; initialCategory?: BeautyCategory;
}
type OpenDraft={preset:DecorationPreset;origin:DecorationOrigin;initialOrigins?:Record<string,DecorationOrigin>;originalKey?:string;originalEntryId?:string;maker?:DecorationWorkshop};
export default function BeautyShareChannel({ presets, onExport, onImport, onBusyChange, onBack, targetCharacterId, onCustomize, onApplied, onCollaborationApplied, createDraft, onOpenWorkshop, initialMaker, initialCategory, onTrial, trialActive }: Props) {
  const { characters, activeCharacterId, theme, updateTheme, customIcons, setCustomIcon, deleteAppearancePreset, removeCustomTheme, replaceAppearancePreset, customThemes=[], applyAppearancePreset, addCustomTheme, updateCharacter, setActiveCharacterId, openApp, closeApp } = useOS();
  const libraryContext=targetCharacterId||initialCategory==='date'||initialCategory==='story'||initialCategory==='collaboration'?'chat':'appearance';
  const updateHints=useBeautyUpdateHints();
  const picked=usePickDraft('beauty-library',():{category:BeautyCategory;target:string;draft:OpenDraft|null}=>({category,target,draft}));
  const trackedOpen=useRef(false);
  useEffect(()=>{if(!picked&&!trackedOpen.current){trackedOpen.current=true;trackBeauty('library',libraryContext==='chat'?'chat':'appearance');if(initialMaker)trackBeauty('maker',initialMaker);}},[]);
  const firstGuideActive=useFirstUseGuideStep()!==null;
  const [guideStep,setGuideStep]=useState<number|null>(()=>!picked&&!initialMaker&&targetCharacterId&&needsDecorationGuide()?0:null);
  const endGuide=()=>{finishDecorationGuide();setGuideStep(null);};
  const [saveCurrent,setSaveCurrent]=useState<{preset:DecorationPreset;key:string}|null>(null);
  const [received, setReceived] = useState<{ kind: 'appearance'; id: string; name: string } | { kind: 'chat-decoration'; preset: DecorationPreset; name: string; afterApply?: () => void } | null>(null);
  // 「是否立即应用」是手写的全屏弹窗，打开时同样要压住悬浮球
  useModalOpenMarker(!!received);
  const [target, setTarget] = useState(picked?.target || targetCharacterId || activeCharacterId || characters[0]?.id || '');
  const targetCharacter = characters.find(character => character.id === target);
  const [collaborationAppearance,setCollaborationAppearance]=useState<CollaborationAppearance>();
  useEffect(()=>{let alive=true;CollaborationStore.loadSettings().then(value=>{if(alive)setCollaborationAppearance(validateCollaborationAppearance(value));}).catch(()=>{});return()=>{alive=false;};},[]);
  const applyCollaboration=async(value:CollaborationAppearance)=>{
    const next={...validateCollaborationAppearance(value),customCss:await localizeCssImages(value.customCss)};
    await CollaborationStore.applyAppearance(next);setCollaborationAppearance(next);onCollaborationApplied?.(next);
  };
  const getUsage=useMemo(()=>createWardrobeUsageReader(theme,targetCharacter,[...customThemes,...Object.values(PRESET_THEMES)].find(item=>item.id===(targetCharacter?.bubbleStyle||theme.chatDefaultBubbleStyle||'default'))||PRESET_THEMES.default,customIcons,undefined,collaborationAppearance),[theme,targetCharacter,customThemes,customIcons,collaborationAppearance]);
  const [avatarTarget,setAvatarTarget]=useState<AvatarFrameTarget>('both');
  useEffect(()=>{setApplySelection({});if(received?.kind==='chat-decoration')setAvatarTarget(readAvatarFrameTarget(received.preset.parts.css||''));},[received]);
  const [applyAll,setApplyAll]=useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [category, setCategory] = useState<BeautyCategory>(()=>picked?.category||initialCategory||initialMaker|| (targetCharacterId?'all':readBeautyLibraryRequest()||'all'));
  const [searchOpen, setSearchOpen] = useState(false);
  const [chosenShareMethod,setShareMethod]=useState<'file'|'image'|'code'>('file');
  // iOS 包不带美化投稿（原因见 docs/ios-package.md）：码分享这一种方式不存在，选到它也按文件分享处理。
  const shareMethod=chosenShareMethod==='code'&&!CAN_SUBMIT_BEAUTY?'file':chosenShareMethod;
  const [shareSource,setShareSource]=useState('');
  const [sharePack,setSharePack]=useState<unknown>(null);
  const [shareSelection,setShareSelection]=useState<BeautyShareSelection>({});
  const [applySelection,setApplySelection]=useState<BeautyShareSelection>({});
  const [exportPick,setExportPick]=useState<WardrobeEntry|null>(null);
  const presetPack=(id:string)=>{const preset=presets.find(item=>item.id===id);return preset&&{type:'sully_appearance_preset',...preset};};
  const [cssDraft,setCssDraft]=useState<{text:string;name:string}|undefined>();
  const [shareCredit,setShareCredit]=useState(()=>{try{return JSON.parse(localStorage.getItem('sully-beauty-author-defaults-v1')||'{}').credit||'';}catch{return '';}});
  const [page, setPage] = useState<'library' | 'receive' | 'submit' | 'mine' | 'catalog'>(() => hasBeautyReceiveRequest() ? 'receive' : 'library');
  useEffect(()=>{clearBeautyReceiveRequest();if(!targetCharacterId)clearBeautyLibraryRequest();}, []);
  const [saved, setSaved] = useState<LibraryDecoration[]>([]);
  const [legacyCss,setLegacyCss]=useState<DecorationPreset[]>([]);
  useEffect(()=>{let alive=true;migrateLegacyWhiteboxPresets(DB).then(list=>{if(alive&&Array.isArray(list))setLegacyCss(list.filter(item=>typeof item.code==='string').map(item=>validateDecoration({format:'sullyos-chat-decoration',version:1,name:item.name||'白框预设',parts:{css:item.code}})));}).catch(()=>setError('旧版白框预设读取失败'));return()=>{alive=false;};},[]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice,setNotice]=useState('');
  const restoreCategory = async () => {
    setBusy(true); onBusyChange(true); setError('');
    try {
      if (category === 'collaboration') {await applyCollaboration(validateCollaborationAppearance({}));await DB.saveAsset('decoration_global_collaboration','');}
      else if (category === 'story') await updateTheme({ storyAppearance: { preset: 'none' } });
      else if (category === 'date' && targetCharacter) await updateCharacter(targetCharacter.id, { dateAppearance: { preset: 'none' } });
      else if (category === 'schedule') await updateTheme({ scheduleCardAppearance: { preset: 'original', customCss: '' } });
      else if (category === 'journal') await updateTheme({ journalAppearance: { preset: 'original', customCss: '' } });
      else if (category === 'appearance') {
        await updateTheme({ ...DEFAULT_PAPER_APPEARANCE, wallpaper: DEFAULT_WALLPAPER, skin: 'default', darkMode: false, launcherWidgets: {}, desktopDecorations: [], customFont: '', preserveCustomIconOutlines: false, nowPlayingWidgetLight: true });
        for (const id of Object.keys(customIcons)) await setCustomIcon(id, undefined);
      } else if (targetCharacter) {
        const activeBubble = [...customThemes, ...Object.values(PRESET_THEMES)].find(item => item.id === (targetCharacter.bubbleStyle || theme.chatDefaultBubbleStyle || 'default')) || PRESET_THEMES.default;
        const rawSlots = await DB.getAsset(decorationSlotsKey(targetCharacter.id));
        const slots: Record<string, string> = rawSlots ? JSON.parse(rawSlots) : {};
        const backgroundSource = slots['whitebox:background'] || slots.css;
        const recovered = category==='background' && targetCharacter.chatWhiteboxBackground===undefined && backgroundSource
          ? await recoverWhiteboxBackground(backgroundSource, [
              ...[...await readLibraryDecorations(), ...legacyCss].map(preset=>()=>preset),
              ...BUILTIN_WHITEBOX_PRESETS.map(item=>item.read),
            ])
          : undefined;
        const reset = resetChatDecoration(category, targetCharacter, theme, activeBubble, recovered);
        if (reset.bubble) {
          await addCustomTheme(reset.bubble);
          await writeDecorationOrigin('bubble-' + reset.bubble.id, remixOrigin(await readDecorationOrigin('bubble-' + activeBubble.id)));
        }
        await updateCharacter(targetCharacter.id, reset.character);
        if (rawSlots) {
          if (category === 'avatar') { delete slots['css:avatar']; delete slots['css:avatar:user']; delete slots['css:avatar:ai']; }
          else if (category === 'background') {
            delete slots.background; delete slots['css:background'];
            if (backgroundSource && (recovered || slots['whitebox:background']) && reset.character.chatWhiteboxBackground) {
              slots['whitebox:background']=backgroundSource;
              slots.background=backgroundSource;
              if(reset.character.chatWhiteboxBackground.css)slots['css:background']=backgroundSource;
            }
          }
          else if (category === 'whitebox') { delete slots['whitebox:background']; delete slots['css']; delete slots['layout']; delete slots['css:avatar']; delete slots['css:avatar:user']; delete slots['css:avatar:ai']; delete slots['css:background']; }
          else delete slots[category];
          await DB.saveAsset(decorationSlotsKey(targetCharacter.id), JSON.stringify(slots));
          if (!Object.keys(slots).length) await DB.saveAsset(decorationAppliedKey(targetCharacter.id), '');
        } else if (category === 'whitebox') {
          await DB.saveAsset(decorationAppliedKey(targetCharacter.id), '');
        }
      }
      setNotice(category === 'avatar' ? '已摘下当前角色的头像框' : '已恢复本分类默认样式');
    } catch(error) { setError(error instanceof Error ? error.message : '恢复装扮失败'); }
    finally { setBusy(false); onBusyChange(false); }
  };
  const [restoreConfirm,setRestoreConfirm]=useState(false);
  const [deleteEntry,setDeleteEntry]=useState<WardrobeEntry|null>(null);
  const [updateEntry,setUpdateEntry]=useState<{entry:WardrobeEntry;share:BeautyShare;previous:string}|null>(null);
  const [desktopEdit,setDesktopEdit]=useState<{entry:WardrobeEntry;name:string;origin:DecorationOrigin;useCurrent:boolean}|null>(null);
  const [draft,setDraft]=useState<OpenDraft|null>(()=>picked?picked.draft:initialMaker?{preset:makeWorkshopPreset(initialMaker),origin:{kind:'self'},maker:initialMaker}:null);
  const openMaker=(kind:DecorationWorkshop)=>{trackBeauty('maker',kind);setDraft({preset:makeWorkshopPreset(kind),origin:{kind:'self'},maker:kind});};
  const refreshSaved=async()=>setSaved(await readLibraryDecorations());
  const editEntry=async(entry:WardrobeEntry)=>{
    setBusy(true);onBusyChange(true);setError('');
    try{const key=await entry.attributionKey();const origin=await readDecorationOrigin(key);if(!canEditDecoration(origin))throw Error('作者禁止二改，该作品已锁定编辑');if(entry.kind==='appearance'){setDesktopEdit({entry,name:entry.name,origin,useCurrent:false});return;}const preset=validateDecoration(await (entry.readLocal || entry.read)());const categories=decorationCategories(preset).filter(item=>item!=='chat');const maker=(categories.length===1?categories[0]:'whitebox') as DecorationWorkshop;setDraft({preset:projectWorkshopPreset(preset,maker),origin,originalKey:entry.id.startsWith('local-chat-')?key:undefined,originalEntryId:entry.id,maker});}
    catch(e){setError(e instanceof Error?e.message:'无法打开编辑');}finally{setBusy(false);onBusyChange(false);}
  };
  const customize=async()=>{setBusy(true);setError('');try{
    if(!targetCharacter)throw Error('请先选择角色');
    const key=await DB.getAsset(decorationAppliedKey(target));
    const slots=await DB.getAsset(decorationSlotsKey(target));
    const parsedSlots:Record<string,string>|null=slots?JSON.parse(slots):null;
    const slotOrigins:Record<string,DecorationOrigin>|undefined=parsedSlots?Object.fromEntries(await Promise.all(Object.entries(parsedSlots).flatMap(([slotKey,sourceKey])=>{
      if(slotKey==='whitebox:background')return [];
      const mappedKeys=slotKey==='css:avatar'?['avatar:user','avatar:ai']:slotKey.startsWith('css:avatar:')?['avatar:'+slotKey.slice(11)]:slotKey==='css:background'?['background:css']:[slotKey];
      return mappedKeys.map(async mapped=>[mapped,await readDecorationOrigin(sourceKey)] as const);
    }))):undefined;
    const origin:DecorationOrigin=slotOrigins!==undefined?combineDecorationOrigins(Object.values(slotOrigins)):key?await readDecorationOrigin(key):{kind:'self'};
    const bubbleId=targetCharacter.bubbleStyle||theme.chatDefaultBubbleStyle||'default';
    const preset=await snapshotDecoration(`${targetCharacter.name}的搭配`,theme,targetCharacter,customThemes.find(item=>item.id===bubbleId)||PRESET_THEMES[bubbleId]||PRESET_THEMES.default);
    setDraft({preset,origin,initialOrigins:slotOrigins});if(guideStep!==null)setGuideStep(2);
  }catch(e){setError(e instanceof Error?e.message:'无法创建草稿');}finally{setBusy(false);}};
  const importFile=async(file:File)=>{setBusy(true);onBusyChange(true);setError('');setNotice('');setApplyAll(false);setApplyError('');try{
    if(file.size>40*1024*1024)throw Error('文件超过 40 MB，请精简素材后重试');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const pngPackage=isPng(bytes)&&pngHasShare(bytes)?extractShareFromPng(bytes):null;
    if(pngPackage?.metadata.kind==='appearance'){const id=await onImport(new File([new Uint8Array(pngPackage.payload)],pngPackage.metadata.fileName,{type:pngPackage.metadata.mimeType}));setReceived({kind:'appearance',id,name:pngPackage.metadata.title});trackBeauty('import','image');return;}
    const cssText=pngPackage?new TextDecoder().decode(pngPackage.payload):/\.(css|txt)$/i.test(file.name)?await file.text():null;
    if(cssText&&isCssImportCandidate(cssText)){setCssDraft({text:cssText,name:pngPackage?.metadata.title||file.name.replace(/\.[^.]+$/,'')});setPage('receive');return;}
    const legacyText=pngPackage?new TextDecoder().decode(pngPackage.payload):/\.(json|txt|css)$/i.test(file.name)?await file.text():null;
    if(legacyText&&readLegacyWhiteboxShare(legacyText)){setCssDraft({text:legacyText,name:'旧版白框合集'});setPage('receive');return;}
    const desktopJson=/\.json$/i.test(file.name)&&JSON.parse(await file.text())?.type==='sully_appearance_preset';
    if(/\.zip$/i.test(file.name)||desktopJson){const id=await onImport(file);setReceived({kind:'appearance',id,name:file.name});trackBeauty('import','file');return;}
    const item=await readDecorationFile(file);
    const preset=item.kind==='preset'?item.preset:{format:'sullyos-chat-decoration' as const,version:1 as const,name:item.name,parts:{background:{image:item.image,style:'plain' as const}}};
    let origin:DecorationOrigin={kind:'imported'};if(pngPackage||/\.json$/i.test(file.name)){try{origin=importedOrigin(JSON.parse(pngPackage?new TextDecoder().decode(pngPackage.payload):await file.text()));}catch{/* Legacy CSS share images have no structured permissions. */}}
    await confirmImportedDecorations([preset]);
    await saveLibraryDecoration(preset,origin);await refreshSaved();setReceived({kind:'chat-decoration',preset,name:preset.name});trackBeauty('import',pngPackage?'image':'file');
  }catch(e){if(e instanceof BeautyImportCancelledError)setNotice(e.message);else setError(e instanceof Error?e.message:'导入失败');}finally{setBusy(false);onBusyChange(false);}};
  const exportEntry=async(entry:WardrobeEntry,image=false,cssOnly=false,selection:BeautyShareSelection={})=>{setBusy(true);onBusyChange(true);setError('');setNotice('');try{
    const origin=await readDecorationOrigin(await entry.attributionKey());
    if(origin.allowRedistribute===false)throw Error('作者禁止二次传播，该作品无法导出分享');
    const credit=origin.credit||shareCredit.trim();if(!credit)throw Error('请先填写分享署名');
    const publicOrigin={kind:origin.kind,credit,allowRemix:origin.allowRemix,allowRedistribute:origin.allowRedistribute};
    let content:Blob|string;let extension='.json';let remoteStyles='';
    if(cssOnly){const preset=validateDecoration(await entry.read());const category=(entry.categories?.filter(c=>c!=='chat')[0]||'whitebox') as DecorationWorkshop;
      const css=workshopCss(preset,category);
      if(!css?.trim())throw Error('该装扮不含可单独复制的 CSS，请使用文件或图片分享');
      const stamped=stampBeautyCss(css,{...publicOrigin,name:entry.name,category,...(category==='date'||category==='story'?{readingPreset:preset.parts[category]?.preset}:{})});
      // 对方粘贴后按署名里的分类还原成作品再检查，这里用同一步还原
      remoteStyles=checkSharedBeauty(cssImportPreset(stamped,entry.name).preset);
      await navigator.clipboard.writeText(await stripImageMetadataInText(stamped));setNotice('已复制带署名的 CSS（仅样式，完整素材请用文件分享）。'+remoteStyles);trackBeauty('share','css');return;
    }
    if(entry.kind==='appearance'){const {default:JSZip}=await import('jszip');const zip=await JSZip.loadAsync(await onExport(entry.id));const presetFile=zip.file('preset.json');if(!presetFile)throw Error('主题文件缺少预设信息');const data=selectBeautyShareContents(JSON.parse(await presetFile.async('string')),selection);remoteStyles=checkSharedBeauty(data);zip.file('preset.json',await stripImageMetadataInText(JSON.stringify({...data,beautyOrigin:publicOrigin})));content=await zip.generateAsync({type:'blob'});extension='.zip';trackEvent('按内容导出外观预设',presetSelectionAnalytics(presetPack(entry.id),selection,'share'));}
    else{const preset=await portableDecoration(validateDecoration(selectBeautyShareContents(await entry.read(),selection)));remoteStyles=checkSharedBeauty(preset);content=await stripImageMetadataInText(JSON.stringify({...preset,beautyOrigin:publicOrigin},null,2));}
    setNotice(remoteStyles);
    trackBeauty('share',image?'image':'file');
    await shareOrDownloadBlob({blob:typeof content==='string'?new Blob([content],{type:'application/json'}):content,fileName:safeShareFileName(entry.name)+extension,...(image?{card:{kind:entry.kind==='appearance'?'appearance' as const:'chat-decoration' as const,title:entry.name,author:credit,restrictions:origin.allowRemix===false?'禁止二改':undefined}}:{})});
  }catch(e){setError(e instanceof Error?e.message:'导出失败');}finally{setBusy(false);onBusyChange(false);}};
  useEffect(() => {
    let alive = true;
    readLibraryDecorations().then(list=>{if(alive)setSaved(list);}).catch(() => { if (alive) setError('美化预设读取失败，请重新打开此页。'); });
    return () => { alive = false; };
  }, []);
  const saveReceivedShare = async (data: unknown, share: BeautyShare) => {
    if (share.kind === 'appearance') {
      const id = await onImport(new File([JSON.stringify(data)], 'beauty-preset.json', { type: 'application/json' }));
      await rememberBeautySource(id, share);
      return { kind: 'appearance' as const, id, name: (data as AppearancePreset).name };
    }
    const preset = validateDecoration(data);
    await confirmImportedDecorations([preset]);
    const {list} = await saveLibraryDecorationWithList(preset, {kind:'imported', share});
    setSaved(list);
    return { kind: 'chat-decoration' as const, preset, name: preset.name };
  };
  const receive = async (data: unknown, share: BeautyShare) => {
    const item = await saveReceivedShare(data, share);
    setApplyError('');
    setCategory(item.kind === 'appearance' && !targetCharacterId ? 'appearance' : 'all');
    if (item.kind === 'chat-decoration') setApplyAll(false);
    setReceived(item);
  };
  const collectFromCatalog = async (data: unknown, share: BeautyShare) => {
    await saveReceivedShare(data, share);
    trackBeauty('import', 'catalog');
  };
  const prepareForCharacters = async (preset: DecorationPreset, targets: CharacterProfile[], origin: DecorationOrigin, mode: 'trial'|'apply') => {
    // The wardrobe lists layout-only skins as whiteboxes. An omitted stylesheet there means an empty one.
    const appliedPreset=preset.parts.layout&&preset.parts.css===undefined?{...preset,parts:{...preset.parts,css:''}}:preset;
    const parts = Object.keys(appliedPreset.parts) as DecorationPart[];
    const available = [...customThemes,...Object.values(PRESET_THEMES)];
    const result=await prepareDecorationApplication(appliedPreset,parts,targets,theme,available,origin,
      id=>customThemes.some(b=>b.id===id)?readDecorationOrigin('bubble-'+id):Promise.resolve({kind:'builtin'}),mode);
    return {...result,appliedPreset};
  };
  const applyToCharacters = async (preset: DecorationPreset, targets: CharacterProfile[], origin: DecorationOrigin, frameTarget: AvatarFrameTarget) => {
    const visual=hasAvatarFrameCss(preset)&&!hasSplitAvatarFrames(preset)?withAvatarFrameTarget(preset,frameTarget):preset;
    const key=await decorationSourceKey(preset);
    const {appliedPreset,prepared,bubbles,bubbleOrigins}=await prepareForCharacters(visual,targets,origin,'apply');
    const parts=Object.keys(appliedPreset.parts) as DecorationPart[];
    for(const bubble of bubbles){await addCustomTheme(bubble);await writeDecorationOrigin('bubble-'+bubble.id,bubbleOrigins.get(bubble.id)||origin);}
    for(const {character,changes} of prepared){
      await updateCharacter(character.id,changes.character);
      await DB.saveAsset(decorationAppliedKey(character.id),key);
      const rawSlots=await DB.getAsset(decorationSlotsKey(character.id));
      const slots:Record<string,string>=rawSlots?JSON.parse(rawSlots):{};
      if(!slots['whitebox:background'] && slots.css && (slots.background===slots.css || slots['css:background']===slots.css)) {
        slots['whitebox:background']=slots.css;
      }
      const css=appliedPreset.parts.css;
      const componentBlocks=css?[...css.matchAll(/\/\* sully-composer:(avatar|background) \*\/[\s\S]*?\/\* end-sully-composer:\1 \*\//g)]:[];
      const extraCss=css?css.replace(/\/\* sully-composer:(avatar|background) \*\/[\s\S]*?\/\* end-sully-composer:\1 \*\//g,'').trim():'';
      const isFullOutfit=Boolean(appliedPreset.parts.layout||extraCss||Object.keys(appliedPreset.parts).filter(k=>k!=='css').length>1);
      const componentOnly=!isFullOutfit&&componentBlocks.length>0;
      if(isFullOutfit && css!==undefined){
        const remaining=embeddedWhiteboxParts(changes.character.chromeCustomCss||'');
        delete slots.layout;
        if(changes.character.chatWhiteboxBackground===null){
          if(slots.background===slots['whitebox:background'])delete slots.background;
          delete slots['whitebox:background'];
        }
        if(!remaining.has('background'))delete slots['css:background'];
        for(const side of ['user','ai'] as const)if(!remaining.has(`avatar:${side}`))delete slots['css:avatar:'+side];
        if(!remaining.has('avatar:user')&&!remaining.has('avatar:ai'))delete slots['css:avatar'];
        if(slots.bubbles){
          const previousBubble=customThemes.find(b=>b.id===(character.bubbleStyle||theme.chatDefaultBubbleStyle));
          for(const side of ['user','ai'] as const){
            if(previousBubble?.[side].avatarDecoration&&!remaining.has(`avatar:${side}`)&&!appliedPreset.parts.bubbles?.[side].avatarDecoration)slots['css:avatar:'+side]=slots.bubbles;
          }
          delete slots.bubbles;
        }
      }
      if(isFullOutfit && (appliedPreset.parts.background || embeddedWhiteboxParts(css||'').has('background')))slots['whitebox:background']=key;
      for(const part of parts){
        if(part==='css'&&componentOnly){
          if(componentBlocks.some(block=>block[1]==='background'))slots['css:background']=key;
          if(componentBlocks.some(block=>block[1]==='avatar')){
            const frameSlots=readAvatarFrameSlots(css!);
            if(frameSlots.shared){
              slots['css:avatar:user']=key;slots['css:avatar:ai']=key;delete slots['css:avatar'];
            }else{
              // Migrate any legacy shared slot before overwriting only one side so the other side's attribution survives.
              if(slots['css:avatar']){slots['css:avatar:user']??=slots['css:avatar'];slots['css:avatar:ai']??=slots['css:avatar'];delete slots['css:avatar'];}
              if(frameSlots.user)slots['css:avatar:user']=key;
              if(frameSlots.ai)slots['css:avatar:ai']=key;
            }
          }
        }else{
          slots[part]=key;
          if(part==='css'){
            const owned=embeddedWhiteboxParts(css||'');
            if(slots['css:avatar']){
              for(const side of ['user','ai'])slots['css:avatar:'+side]??=slots['css:avatar'];
              delete slots['css:avatar'];
            }
            if(appliedPreset.parts.layout && appliedPreset.parts.bubbles && componentBlocks.some(block=>block[1]==='avatar')){
              delete slots['css:avatar:user'];delete slots['css:avatar:ai'];
            }
            for(const part of owned){
              if(part.startsWith('avatar:'))slots['css:'+part]=key;
              else if(part==='background'){slots['css:background']=key;slots.background=key;}
              else slots[part]=key;
            }
          }
          if(part==='background'&&!componentBlocks.some(block=>block[1]==='background')&&!embeddedWhiteboxParts(css||'').has('background'))delete slots['css:background'];
          if(part==='bubbles'&&!appliedPreset.parts.css&&!appliedPreset.parts.layout&&appliedPreset.parts.bubbles){
            for(const side of ['user','ai'] as const)if(appliedPreset.parts.bubbles[side].avatarDecoration){
              if(slots['css:avatar']){slots['css:avatar:user']??=slots['css:avatar'];slots['css:avatar:ai']??=slots['css:avatar'];delete slots['css:avatar'];}
              delete slots['css:avatar:'+side];
            }
          }
        }
      }
      await DB.saveAsset(decorationSlotsKey(character.id),JSON.stringify(slots));
      await startBeautyUsage(key,'chat:'+character.id);
    }
  };
  const live = useRef({characters,applyToCharacters});
  live.current = {characters,applyToCharacters};
  const mounted = useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const startTrial = async (preset: DecorationPreset, origin: DecorationOrigin, beforeCommit?: () => Promise<void>, afterCommit?: () => void) => {
    if (!onTrial || !targetCharacter) throw Error('请选择试用角色');
    const frameTarget = readAvatarFrameTarget(preset.parts.css || '');
    const visual = hasAvatarFrameCss(preset)&&!hasSplitAvatarFrames(preset)?withAvatarFrameTarget(preset,frameTarget):preset;
    const {prepared,bubbles} = await prepareForCharacters(visual,[targetCharacter],origin,'trial');
    if (!mounted.current) return;
    const patch = prepared[0].changes.character;
    onTrial({characterId:targetCharacter.id,patch,bubble:bubbles.find(b=>b.id===patch.bubbleStyle),showProfile:!!preset.parts.profile && Object.keys(preset.parts).length===1,
      commit: async () => {
        await beforeCommit?.();
        const character = live.current.characters.find(item=>item.id===targetCharacter.id);
        if (!character || !mounted.current) throw Error('试用角色已切换，请重新打开预览');
        await writeDecorationOrigin(await decorationSourceKey(preset),origin);
        await live.current.applyToCharacters(preset,[character],origin,frameTarget);
        afterCommit?.();
        trackBeauty('apply','chat');
      }});
  };
  const trialContext = onTrial ? {active:!!trialActive,start:startTrial} : null;
  const applyReceived = async () => {
    if (!received || applying) return;
    setApplying(true); onBusyChange(true); setApplyError('');
    try {
      if (received.kind === 'appearance') {
        const pack=presetPack(received.id);
        await applyAppearancePreset(received.id,applySelection);
        trackEvent('按内容应用外观预设',presetSelectionAnalytics(pack,applySelection,'apply'));
        onApplied?.();
        closeApp();
      } else if(received.preset.parts.collaboration){
        await applyCollaboration(received.preset.parts.collaboration);
        const key=await decorationSourceKey(received.preset);await DB.saveAsset('decoration_global_collaboration',key);await startBeautyUsage(key,'collaboration');
        setNotice('已应用到协同工作，所有协同窗口共用此外观');
      } else if(received.preset.parts.story){
        await updateTheme({storyAppearance:{...received.preset.parts.story,name:received.name}});
        setNotice('已应用剧情界面美化');
      } else if(isAppDecoration(received.preset)){
        const p=validateDecoration(received.preset).parts;await updateTheme({...p.schedule?{scheduleCardAppearance:p.schedule}:{},...p.journal?{journalAppearance:p.journal}:{}});
        const key=await decorationSourceKey(received.preset);for(const part of ['schedule','journal'] as const)if(p[part]){await DB.saveAsset('decoration_global_'+part,key);await startBeautyUsage(key,'appearance:'+part);}setNotice('已同步全局 App 样式，内容保持不变');
      } else {
        const targets=applyAll?characters:characters.filter(item=>item.id===target);
        if (!targets.length) throw Error('请选择要应用的角色');
        const origin=await readDecorationOrigin(await decorationSourceKey(received.preset));
        await applyToCharacters(received.preset,targets,origin,avatarTarget);
        setNotice(applyAll?`已应用到全部 ${targets.length} 个角色`:`已应用给 ${targets[0].name}`);
      }
      if (received.kind === 'chat-decoration') received.afterApply?.();
      trackBeauty('apply',received.kind==='appearance'?'appearance':received.preset.parts.collaboration?'collaboration':isAppDecoration(received.preset)?(received.preset.parts.schedule?'schedule':'journal'):'chat');
      setReceived(null);
    } catch (error) { setApplyError(error instanceof Error ? error.message : '应用失败，请重试'); }
    finally { setApplying(false); onBusyChange(false); }
  };
  const entries: (WardrobeEntry & { categories: BeautyCategory[] })[] = [
    ...presets.map(preset => ({ id: preset.id, bindingId:preset.id, name: preset.name, kind: 'appearance' as const, categories: ['appearance'] as BeautyCategory[], contents: '作者保存的桌面主题与搭配', revision: preset, attributionKey: async () => preset.id, read: async () => readBeautyPackage(new File([await onExport(preset.id)], 'preset.zip'), 'appearance') })),
    ...saved.map(preset => ({ id:preset._libraryId,bindingId:preset._libraryId, name: preset.name, kind: 'chat-decoration' as const, categories: decorationCategories(preset), contents: decorationContents(preset), revision: preset, attributionKey: async () => preset._libraryId, readLocal: async()=>preset, read: async()=>portableDecoration(preset), readCurrent: async () => {const latest=(await readLibraryDecorations()).find(item=>item._libraryId===preset._libraryId);if(!latest)throw Error('原装扮已删除');return portableDecoration(latest);} })),
    ...legacyCss.map((preset,index)=>({id:`legacy-${index}`,name:preset.name,kind:'chat-decoration' as const,categories:decorationCategories(preset),contents:decorationContents(preset),revision:preset,attributionKey:()=>decorationSourceKey(preset),read:async()=>preset})),
    ...customThemes.map(bubbles=>({id:'bubble-'+bubbles.id,bindingId:'bubble-'+bubbles.id,name:bubbles.name,kind:'chat-decoration' as const,categories:['bubbles'] as BeautyCategory[],contents:'聊天气泡',revision:bubbles,attributionKey:async()=>'bubble-'+bubbles.id,read:()=>readBubbleDecoration(bubbles)})),
  ];
  // 仅内置条目带上回调。预览期间可能重新渲染，按对象引用比对会漏记，按名称比对会误记同名作品。
  const builtinWhitebox: WardrobeEntry[] = BUILTIN_WHITEBOX_PRESETS.map(item=>({
    id:item.id, name:item.name, kind:'chat-decoration', categories:['chat','whitebox'],
    contents:'完整聊天装扮 · 布局、气泡、背景与心象', attributionKey:async()=>'', read:async()=>item.read(),
    afterApply:()=>trackBuiltinWhiteboxApplied(item.id),
  }));
  const builtinBubbles: WardrobeEntry[] = Object.values(PRESET_THEMES).map(bubbles=>({id:'builtin-bubble-'+bubbles.id,name:bubbles.name,kind:'chat-decoration',categories:['bubbles'],contents:'聊天气泡',attributionKey:async()=>'',read:async()=>validateDecoration({format:'sullyos-chat-decoration',version:1,name:bubbles.name,parts:{bubbles:structuredClone(bubbles)}})}));
  const builtinSounds:WardrobeEntry[]=[{src:'none',label:'静音（默认）'},...Object.entries(BUILTIN_SOUNDS).map(([src,item])=>({src,label:item.label}))].map(item=>({id:'builtin-sound-'+item.src,name:item.label,kind:'chat-decoration',categories:['sound'],contents:'消息提示音',attributionKey:async()=>'',read:async()=>validateDecoration({format:'sullyos-chat-decoration',version:1,name:item.label,parts:{sound:{src:item.src,volume:.6}}})}));
  const builtinAppearance: WardrobeEntry[] = BUILTIN_APPEARANCE_PRESETS.map(item=>({id:item.id,name:item.name,kind:'appearance',categories:['appearance'],contents:'紫色星光壁纸、手绘桌面图标与小组件，含同行、空间管家、应用管理、生活记录和随行桌宠',attributionKey:async()=>'',read:async()=>structuredClone(item)}));
  const builtinProfiles: WardrobeEntry[] = PROFILE_PRESETS.map(({id,name,customCss})=>({id:'profile-'+id,name,kind:'chat-decoration',categories:['profile'],contents:'角色名片',attributionKey:async()=>'',read:async()=>validateDecoration({format:'sullyos-chat-decoration',version:1,name,parts:{profile:{customCss}}})}));
  const builtinPsyche: WardrobeEntry[] = PSYCHE_STYLE_LIST.filter(style=>style.id!=='custom').map(style=>({id:'psyche-'+style.id,name:style.name,kind:'chat-decoration',categories:['psyche'],contents:style.sub,attributionKey:async()=>'',read:async()=>({format:'sullyos-chat-decoration',version:1,name:style.name,parts:{psyche:{styleId:style.id,customCss:''}}})}));
  const libraryEntries = entries;
  const outfitIds=new Set(saved.filter(p=>p._collection==='outfit').map(p=>p._libraryId));
  const outfitEntries=entries.filter(entry=>outfitIds.has(entry.id));
  const browsingEntries=entries.filter(entry=>!outfitIds.has(entry.id)&&belongsInBeautyLibrary(entry.categories,libraryContext));
  const builtinCollaborations:WardrobeEntry[]=COLLABORATION_UI_THEMES.map(item=>({id:'collaboration-'+item.id,name:item.label,kind:'chat-decoration',categories:['collaboration'],contents:item.caption,attributionKey:async()=>'',read:async()=>({format:'sullyos-chat-decoration',version:1,name:item.label,parts:{collaboration:validateCollaborationAppearance({uiTheme:item.id})}})}));
  const builtinMeetings:WardrobeEntry[]=(['date','story'] as const).flatMap(kind=>MEETING_APPEARANCES.filter(item=>item.id!=='none').map(item=>({id:kind+'-'+item.id,name:item.name,kind:'chat-decoration' as const,categories:[kind],contents:item.description,attributionKey:async()=>'',read:async()=>validateDecoration({format:'sullyos-chat-decoration',version:1,name:item.name,parts:{[kind]:{preset:item.id}}})})));
  const builtinApps:WardrobeEntry[]=[...SCHEDULE_CARD_PRESETS.map(item=>({id:'schedule-'+item.id,name:item.name,kind:'chat-decoration' as const,categories:['schedule'] as BeautyCategory[],contents:'日程表（全局）',attributionKey:async()=>'',read:async()=>makeAppPreset('schedule',item.name,{preset:item.id})})),...JOURNAL_APPEARANCE_PRESETS.map(item=>({id:'journal-'+item.id,name:item.name,kind:'chat-decoration' as const,categories:['journal'] as BeautyCategory[],contents:'交换日记',attributionKey:async()=>'',read:async()=>makeAppPreset('journal',item.name,{preset:item.id})}))];
  const visibleEntries = browsingEntries.filter(entry => category === 'all' || entry.categories.includes(category));
  const shareEntry=libraryEntries.find(entry=>entry.id===shareSource);
  const applyLocal = async (entry: WardrobeEntry) => {
    // 本机存的外观预设先进确认框勾选要换上的内容；内置主题只盖桌面样式、其余本来就沿用本机的，直接应用
    if (entry.kind === 'appearance' && !isBuiltinAppearance(entry.id)) { setReceived({kind:'appearance',id:entry.id,name:entry.name}); return; }
    setBusy(true); onBusyChange(true); setError('');
    try {
      if (entry.kind === 'appearance') { await applyAppearancePreset(entry.id); trackBeauty('apply','appearance'); closeApp(); }
      else {
        const preset = validateDecoration(await (entry.readLocal || entry.read)());
        if(entry.attributionKey){
          const sourceKey=await entry.attributionKey();
          const presetKey=await decorationSourceKey(preset);
          if(sourceKey!==presetKey)await writeDecorationOrigin(presetKey,await readDecorationOrigin(sourceKey));
        }
        setApplyError('');setApplyAll(false);
        setReceived({ kind: 'chat-decoration', preset, name: preset.name, afterApply: entry.afterApply });
      }
    } catch (e) { setError(e instanceof Error ? e.message : '应用失败，请重试'); }
    finally { setBusy(false); onBusyChange(false); }
  };
  const checkUpdate=async(entry:WardrobeEntry)=>{setBusy(true);onBusyChange(true);setError('');setNotice('');try{
    const origin=await readDecorationOrigin(await entry.attributionKey());
    if(origin.kind!=='imported'||!origin.share)throw Error('仅通过分享码导入的原件可检查更新');
    if(!entry.kind)throw Error('更新来源不匹配');
    const share=await updateHints.check(origin.share.code,entry.kind,true);
    if(share.revision===origin.share.revision){setNotice('已是最新审核通过的版本。');return;}
    setUpdateEntry({entry,share,previous:origin.share.revision});
  }catch(e){setError(e instanceof Error?e.message:'检查更新失败');}finally{setBusy(false);onBusyChange(false);}};
  const removeEntry=async(entry:WardrobeEntry)=>{
    if(entry.kind==='appearance')await deleteAppearancePreset(entry.id);
    else if(saved.some(item=>item._libraryId===entry.id)){await deleteLibraryDecoration(entry.id);await refreshSaved();}
    else if(entry.id.startsWith('bubble-'))await removeCustomTheme(entry.id.slice(7));
    else if(entry.id.startsWith('legacy-')){
      const index=Number(entry.id.slice(7));const list=await migrateLegacyWhiteboxPresets(DB);
      const old=list[index],expected=validateDecoration(await entry.read());
      if(!old||(old.name||'白框预设').slice(0,60)!==expected.name||old.code!==expected.parts.css)throw Error('预设列表已变化，请重新打开后删除');
      await DB.saveAssetRaw(WHITEBOX_PRESETS,list.filter((_,i)=>i!==index));
      setLegacyCss(items=>items.filter((_,i)=>i!==index));
    } else throw Error('未找到该本机收藏，请重新打开装扮列表');
    setNotice('已从本机收藏删除。');
  };
  const goBack = () => {
    if (busy || applying) return;
    if (restoreConfirm) { setRestoreConfirm(false); return; }
    if (deleteEntry) { setDeleteEntry(null); return; }
    if (updateEntry) { setUpdateEntry(null); return; }
    if (desktopEdit) { setDesktopEdit(null); return; }
    if (saveCurrent) { setSaveCurrent(null); return; }
    if (received) { setReceived(null); return; }
    if (draft) { setDraft(null); if (guideStep === 2 || guideStep === 3) setGuideStep(4); return; }
    if (searchOpen) { setSearchOpen(false); return; }
    if (page !== 'library') { setPage('library'); if (guideStep === 5 || guideStep === 7) setGuideStep(6); return; }
    (onBack || closeApp)();
  };
  useLocalBackHandler(() => { goBack(); return true; }, 20);
  if(page==='catalog')return <DecorationTrialContext.Provider value={trialContext}><Suspense fallback={<p role="status" className="text-slate-700 p-4">正在打开装扮库…</p>}><BeautyCatalog initialCategory={category} onBack={()=>setPage('library')} onReceive={collectFromCatalog}/></Suspense></DecorationTrialContext.Provider>;
  return <DecorationTrialContext.Provider value={trialContext}><div className="beauty-wardrobe">
    <div className="wardrobe-navigation">
      <header className="wardrobe-topline">
        <button className="wardrobe-back" disabled={busy || applying} aria-label={page === 'library' ? initialCategory==='collaboration' ? '返回协同设置' : targetCharacterId ? '返回聊天' : '返回外观设置' : '返回我的装扮'} onClick={goBack}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4-8 8 8 8"/></svg></button>
        <h2>{page === 'library' ? (initialCategory==='collaboration'?'协同工作装扮':libraryContext==='chat'?'聊天装扮':'外观装扮') : page==='receive'?'导入装扮':'分享装扮'}</h2>
        <div className="wardrobe-header-actions">{page==='library'&&<><button disabled={busy} aria-label="搜索本机装扮" onClick={() => { setPage('library'); setSearchOpen(v => !v); }}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg></button>{targetCharacterId&&<button disabled={busy||!targetCharacter} data-dress-guide="mine" aria-label="我 · 当前搭配" onClick={()=>void customize()}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4"/><path d="M3 21v-2c0-4 4-6 9-6s9 2 9 6v2z"/></svg></button>}</>}</div>
      </header>
      {page === 'library' && <OverflowRow className="wardrobe-categories" aria-label="按用途浏览本机装扮">
        {BEAUTY_CATEGORIES.filter(([value]) => value==='all'||(value!=='chat'&&belongsInBeautyLibrary([value],libraryContext))).map(([value, label]) => <button key={value} disabled={busy} aria-pressed={category === value} onClick={e => { setCategory(value); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }}>{label}</button>)}
      </OverflowRow>}
    </div>
    <div className="wardrobe-content">
    {page==='library'&&targetCharacterId&&<div className="wardrobe-character-context"><label>当前角色：<select aria-label="当前角色" disabled={busy||applying} value={target} onChange={e=>{setTarget(e.target.value);setNotice('');}}>{!characters.length&&<option value="">暂无角色</option>}{characters.map(character=><option key={character.id} value={character.id}>{character.name}</option>)}</select></label></div>}
    {page==='library'&&libraryContext==='chat'&&<button className="wardrobe-catalog-entry" disabled={busy} onClick={()=>{setGuideStep(null);setPage('catalog');}}><span>装扮库 <small>测试版</small></span><span aria-hidden="true">↗</span></button>}
    {page === 'library' && <div className="wardrobe-entrypoints">
      <button data-dress-guide="import" disabled={busy} onClick={() => {setPage('receive');if(guideStep!==null)setGuideStep(5);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5M8 8h8v8H8z"/></svg><span>导入装扮</span><small>›</small></button>
      <button data-dress-guide="share" disabled={busy} onClick={() => {setPage('mine');if(guideStep!==null)setGuideStep(7);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M5 14v6h14v-6"/></svg><span>分享装扮</span><small>›</small></button>
    </div>}
    {page==='library'&&<div className="wardrobe-file-actions">{category==='collaboration'&&<button disabled={busy} onClick={async()=>{setBusy(true);try{const preset=createDraft?await createDraft():{format:'sullyos-chat-decoration' as const,version:1 as const,name:'我的协同工作',parts:{collaboration:validateCollaborationAppearance(await CollaborationStore.loadSettings())}};setSaveCurrent({preset,key:'decoration_global_collaboration'});}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>保存当前样式</button>}{category==='avatar' ? <WardrobeConfirmAction key={target} label="摘下头像框" confirm="确认摘下" disabled={busy||applying||!targetCharacter} onConfirm={restoreCategory}>
      摘下与{targetCharacter?.name}聊天时双方的头像框？其他聊天装扮和收藏会保留。
    </WardrobeConfirmAction> : category!=='all'&&category!=='chat'&&<button disabled={busy||applying|| (!!targetCharacterId&&!targetCharacter)} onClick={()=>setRestoreConfirm(true)}>恢复默认</button>}{!targetCharacterId&&(category==='schedule'||category==='journal')&&<button disabled={busy} onClick={()=>setSaveCurrent({preset:makeAppPreset(category,'我的'+(category==='schedule'?'日程表':'交换日记'),category==='schedule'?theme.scheduleCardAppearance:theme.journalAppearance),key:'decoration_global_'+category})}>保存当前样式</button>}{DECORATION_WORKSHOPS.filter(([id])=>id===category&&belongsInBeautyLibrary([id],libraryContext)).map(([id,label])=><button key={id} disabled={busy} onClick={()=>openMaker(id)}>{label}制作器 ＋</button>)}</div>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {page === 'library' && <fieldset data-dress-guide="collection" disabled={busy} className="border-0 p-0 m-0 min-w-0">{!(['bubbles','psyche','profile','schedule','journal','date','story'].includes(category) && visibleEntries.length===0) && <BeautyWardrobe getUsage={getUsage} key={category} searchOpen={searchOpen} title={category === 'all' ? '我的收藏' : BEAUTY_CATEGORIES.find(([value]) => value === category)?.[1]} entries={visibleEntries} updateHints={libraryContext==='chat'?updateHints:undefined} onEdit={editEntry} onDelete={setDeleteEntry} onUpdate={checkUpdate} onShare={entry=>{setShareSource(entry.id);setPage('mine');}} onExport={entry=>{if(entry.kind==='appearance')setExportPick(entry);else void exportEntry(entry);}} onApply={entry => { void applyLocal(entry); }}/>}</fieldset>}
    {page==='receive'&&<div data-dress-guide="import-page"><BeautyImportHub key={cssDraft?.text} initialCss={cssDraft} initialCategory={category==='profile'||category==='collaboration'||category==='date'||category==='story'?category:undefined} busy={busy} onFile={file=>{void importFile(file);}} onCssBatch={async items=>{setNotice('');await confirmImportedDecorations(items.map(item=>item.preset));await saveLibraryDecorationBatch(items);trackBeauty('import','css');await refreshSaved();setNotice(`已导入 ${items.length} 份白框，请到收藏中选择应用`);}} onCss={async(preset,origin)=>{setNotice('');await confirmImportedDecorations([preset]);await saveLibraryDecoration(preset,origin);trackBeauty('import','css');await refreshSaved();setReceived({kind:'chat-decoration',preset,name:preset.name});setApplyAll(false);}} codePanel={<BeautySharePanel key="receiver" surface="receive" kind="appearance" unified embedded defaultOpen initialTab="receive" sources={[]} onBusyChange={value=>{setBusy(value);onBusyChange(value);}} onReceive={receive} receivedMessage="已保存到本机预设，可选择立即应用。"/>}/></div>}
    {(page==='mine'||page==='submit')&&<section data-dress-guide="share-page" className="wardrobe-share-hub">
      <nav className="wardrobe-share-methods" aria-label="分享方式">{([['file','文件分享'],['image','图片分享'],['code','码分享']] as const).filter(([id])=>id!=='code'||CAN_SUBMIT_BEAUTY).map(([id,label])=><button key={id} disabled={busy} aria-pressed={shareMethod===id} onClick={()=>setShareMethod(id)}>{label}</button>)}</nav>
      {shareMethod==='code'?<BeautySharePanel key="author" surface="author" kind="appearance" unified embedded defaultOpen initialTab="submit" initialSource={shareSource||undefined} onBusyChange={value=>{setBusy(value);onBusyChange(value);}} sources={libraryEntries.map(entry=>({...entry,beforeSubmit:async()=>{const origin=await readDecorationOrigin(await entry.attributionKey());if(origin.allowRedistribute===false)throw Error('作者禁止二次传播，该作品无法投稿分享');}}))} onReceive={receive}/>:<fieldset disabled={busy} className="beauty-share-panel">
        <p>{shareMethod==='image'?'制作可导入的分享图片，沿用原有的分享卡形式。':'导出预设原文件，接收方可直接导入。'}</p>
        <BeautyPresetPicker allowFile={false} sources={libraryEntries} source={shareSource} file={null} kind={shareEntry?.kind||'chat-decoration'} onSource={setShareSource} onFile={()=>{}} onPreview={pack=>{setSharePack(pack);setShareSelection({});}}/>
        {!!sharePack&&<BeautyShareContents pack={sharePack} selection={shareSelection} onChange={setShareSelection}/>}
        <label>分享署名<input maxLength={60} value={shareCredit} placeholder="填写你的作者署名；已有作者署名的作品会保留原署名" onChange={e=>setShareCredit(e.target.value)}/></label>
        {shareEntry?.kind==='chat-decoration'&&<button disabled={busy} onClick={()=>void exportEntry(shareEntry,false,true)}>复制带署名的 CSS</button>}
        <button disabled={!shareEntry||busy} onClick={()=>{if(shareEntry)void exportEntry(shareEntry,shareMethod==='image',false,shareSelection);}}>{busy?'正在准备…':shareMethod==='image'?'制作分享图片':'分享预设文件'}</button>
      </fieldset>}
    </section>}
    {page==='library'&&category==='collaboration'&&<BeautyWardrobe getUsage={getUsage} entries={builtinCollaborations} title="内置协同主题" onEdit={editEntry} onApply={entry=>void applyLocal(entry)}/>}
    {page==='library'&&(category==='date'||category==='story')&&<BeautyWardrobe getUsage={getUsage} entries={builtinMeetings.filter(item=>item.categories?.includes(category))} title={category==='date'?'内置见面美化':'内置剧情美化'} onApply={entry=>{void applyLocal(entry);}}/>}
    {page==='library'&&!targetCharacterId&&(category==='schedule'||category==='journal')&&<BeautyWardrobe getUsage={getUsage} entries={builtinApps.filter(item=>item.categories?.includes(category))} title={category==='schedule'?'内置日程表':'内置日记主题'} onApply={entry=>{void applyLocal(entry);}}/>}
    {saveCurrent&&<BeautyConfirmDialog title="保存当前样式" confirm="保存到装扮收藏" onClose={()=>setSaveCurrent(null)} onConfirm={async()=>{if(!saveCurrent.preset.name.trim())throw Error('请填写名称');const key=await DB.getAsset(saveCurrent.key);const origin=key?await readDecorationOrigin(key):{kind:saveCurrent.preset.parts.collaboration?'self' as const:'legacy' as const};await saveLibraryDecoration(saveCurrent.preset,origin);await refreshSaved();setNotice('已保存到装扮收藏');}}><label>美化名称<input value={saveCurrent.preset.name} maxLength={60} onChange={e=>setSaveCurrent({...saveCurrent,preset:{...saveCurrent.preset,name:e.target.value}})}/></label><p>只保存样式，不包含协同任务、文件、API、日程、日记内容或角色资料。</p></BeautyConfirmDialog>}
    {page === 'library' && libraryContext==='chat' && (category === 'all' || category === 'chat' || category === 'whitebox') && (
      <div className="wardrobe-builtin-whiteboxes">
        <BeautyWardrobe getUsage={getUsage} entries={builtinWhitebox} title="内置白框" onEdit={editEntry} onApply={entry=>{void applyLocal(entry);}}/>
      </div>
    )}
    {page === 'library' && libraryContext==='appearance' && (category === 'all' || category === 'appearance') && <BeautyWardrobe getUsage={getUsage} entries={builtinAppearance} title="内置桌面主题" onApply={entry=>{void applyLocal(entry);}}/>}
    {page === 'library' && libraryContext==='chat' && (category === 'all' || category === 'bubbles') && <BeautyWardrobe getUsage={getUsage} entries={builtinBubbles} title="内置气泡" onApply={entry=>{void applyLocal(entry);}} onEdit={editEntry}/>}
    {page==='library'&&libraryContext==='chat'&&(category==='all'||category==='sound')&&<BeautyWardrobe getUsage={getUsage} entries={builtinSounds} title="内置提示音" onApply={entry=>void applyLocal(entry)}/>}
    {page==='library' && libraryContext==='chat' && (category==='profile'||category==='all') && <BeautyWardrobe getUsage={getUsage} entries={builtinProfiles} title="内置角色名片" onApply={entry=>{void applyLocal(entry);}}/>}
    {page === 'library' && libraryContext==='chat' && category === 'psyche' && <BeautyWardrobe getUsage={getUsage} entries={builtinPsyche} title="内置心象" onApply={entry=>{void applyLocal(entry);}}/>}
    {page === 'library' && <><BeautyRepoLibrary/>{targetCharacterId&&<button className="dress-guide-replay" onClick={()=>setGuideStep(0)}>重新查看使用引导</button>}</>}
    {draft?.maker==='bubbles'?createPortal(<div className="decoration-bubble-maker sully-side-inset" role="dialog" aria-modal="true" aria-label="气泡制作器"><Suspense fallback={<p>正在打开气泡制作器…</p>}><BubbleMaker embedded initialTheme={draft.preset.parts.bubbles} onClose={()=>setDraft(null)} onSaveTheme={async bubbles=>{const preset=await portableDecoration({format:'sullyos-chat-decoration',version:1,name:bubbles.name,parts:{bubbles}});if(draft.originalEntryId?.startsWith('bubble-')&&canUpdateDecorationOriginal(draft.origin)){await addCustomTheme({...bubbles,id:draft.originalEntryId.slice(7)});await writeDecorationOrigin(draft.originalEntryId,remixOrigin(draft.origin));}else await saveLibraryDecoration(preset,remixOrigin(draft.origin),draft.originalKey&&canUpdateDecorationOriginal(draft.origin)?draft.originalKey:undefined);trackBeauty('save','bubbles');await refreshSaved();setDraft(null);setReceived({kind:'chat-decoration',preset,name:preset.name});setApplyAll(false);}}/></Suspense></div>,document.body):draft&&<DecorationDraftEditor onPersonalAvatarChange={targetCharacter&&!draft.maker?choice=>updateCharacter(targetCharacter.id,current=>personalAvatarPatch(current,choice)):undefined} getUsage={getUsage} {...draft} outfits={outfitEntries} onOutfitsChange={refreshSaved} characterName={targetCharacter?.name} theme={theme} sources={[...entries.filter(entry=>entry.kind==='chat-decoration'&&!outfitIds.has(entry.id)),...builtinWhitebox,...builtinBubbles,...builtinSounds,...builtinPsyche,...builtinProfiles,...builtinApps,...builtinMeetings]} onOpenWorkshop={()=>openMaker('bubbles')} onClose={()=>{setDraft(null);if(guideStep===2||guideStep===3)setGuideStep(4);}} onApply={async(preset,origin)=>{await writeOrigin(await decorationSourceKey(preset),origin);setDraft(null);if(guideStep===2||guideStep===3)setGuideStep(4);setApplyAll(false);setReceived({kind:'chat-decoration',preset,name:preset.name});}} onShareSaved={CAN_SUBMIT_BEAUTY?async id=>{await refreshSaved();setReceived(null);setShareSource(id);setShareMethod('code');setPage('mine');setDraft(null);}:undefined} onSaved={(preset,list)=>{setDraft(null);setSaved(list);setReceived({kind:'chat-decoration',preset,name:preset.name});setApplyAll(false);}}/>}
    </div>
    {guideStep!==null&&!firstGuideActive&&!draft?.maker&&<DecorationGuide step={guideStep} onSkip={endGuide} onNext={()=>{if(guideStep===7)endGuide();else if(guideStep===5){setPage('library');setGuideStep(6);}else setGuideStep(guideStep+1);}}/>}
    {deleteEntry&&<BeautyConfirmDialog title="删除此装扮？" confirm="删除" danger onClose={()=>setDeleteEntry(null)} onConfirm={()=>removeEntry(deleteEntry)}><p>「{deleteEntry.name}」将从本机收藏移除。</p><p>{deleteEntry.id.startsWith('bubble-')?'仍在使用此气泡的角色将恢复为默认气泡。':'已应用的装扮会保留。'}不会撤下已发布的分享码。</p></BeautyConfirmDialog>}
    {updateEntry&&<BeautyConfirmDialog title="发现新版装扮" confirm="同意规范并更新" onClose={()=>setUpdateEntry(null)} onConfirm={async()=>{
      const {entry,share,previous}=updateEntry;
      const pack=await downloadBeauty(share,share.kind);
      try{if(entry.kind==='appearance'){
        const origin=await readDecorationOrigin(entry.id);if(origin.share?.code!==share.code||origin.share?.revision!==previous)throw Error('本机版本已变化，请重新检查');
        await replaceAppearancePreset(entry.id,pack,{kind:'imported',share});
      }else{const next=validateDecoration(pack);await confirmImportedDecorations([next]);await replaceReceivedDecoration(entry.id,next,share,previous);await refreshSaved();}}
      catch(e){if(!(e instanceof BeautyImportCancelledError))throw e;setNotice('已取消更新');return;}
      trackBeauty('update',entry.kind==='appearance'?'appearance':'chat');setNotice('本机收藏已更新。当前角色的搭配保持原样，需要时可重新应用。');
    }}><p>{updateEntry.share.metadata.name} · {updateEntry.share.metadata.credit}</p><p>{updateEntry.share.metadata.message||'作者未填写更新说明。'}</p><p>{updateEntry.share.metadata.allowRemix?'允许二改':'禁止二改'} · {updateEntry.share.metadata.allowRedistribute?'允许二次传播':'禁止二次传播'}</p><p>导出版本：{updateEntry.share.metadata.exportVersion}</p><p>将替换本机的该收藏，不会自动改变角色的装扮。</p></BeautyConfirmDialog>}
    {desktopEdit&&<BeautyConfirmDialog title="编辑桌面主题" confirm="保存预设" onClose={()=>setDesktopEdit(null)} onConfirm={async()=>{
      if(!desktopEdit.name.trim())throw Error('请填写名称');
      const original=await desktopEdit.entry.read() as any;
      const currentTheme={...theme};if(currentTheme.wallpaper?.startsWith('blob:'))currentTheme.wallpaper=await DB.getAsset('wallpaper')||'';if(currentTheme.lockWallpaper?.startsWith('blob:'))currentTheme.lockWallpaper=await DB.getAsset('lock_wallpaper')||undefined;
      const pack={...original,name:desktopEdit.name.trim(),...(desktopEdit.useCurrent?{theme:currentTheme}:{})};
      // 用当前桌面替换时主题是本机自己的，App 自带组件留着；没替换时原预设是导出来的，本来就不带
      const own={keepAppWidgets:desktopEdit.useCurrent,local:true};
      if(canUpdateDecorationOriginal(desktopEdit.origin)){await replaceAppearancePreset(desktopEdit.entry.id,pack,remixOrigin(desktopEdit.origin),own);}
      else{const id=await onImport(new File([JSON.stringify(pack)],'preset.json'),own);await writeDecorationOrigin(id,remixOrigin(desktopEdit.origin));}
      setNotice('桌面主题已保存。');
    }}><label>预设名称<input value={desktopEdit.name} maxLength={60} onChange={e=>setDesktopEdit({...desktopEdit,name:e.target.value})}/></label><label><Checkbox className={BEAUTY_CHECKBOX_CLASS} checked={desktopEdit.useCurrent} onChange={next=>setDesktopEdit({...desktopEdit,useCurrent:next})}/>用当前桌面外观替换主题设置</label><p>{canUpdateDecorationOriginal(desktopEdit.origin)?'保存会更新原预设，保留投稿关联。':'保存为二改副本，保留原作者的使用规范。'}</p></BeautyConfirmDialog>}
    {restoreConfirm&&<BeautyConfirmDialog title={category==='appearance'?'恢复全部默认桌面外观？':`恢复「${BEAUTY_CATEGORIES.find(([value])=>value===category)?.[1]||'本分类'}」默认样式？`} confirm="确认恢复" danger onClose={()=>setRestoreConfirm(false)} onConfirm={restoreCategory}>{category==='appearance'?<><p>将把主题色、壁纸、字体与桌面风格还原为初始默认状态，清空全部桌面小组件与装饰贴纸，并删除所有自定义 App 图标。</p><p>已保存的外观预设与收藏不会被删除。</p></>:category==='background'?<p>移除单独设置的聊天背景，恢复当前白框自带的背景。</p>:<p>将清除「{BEAUTY_CATEGORIES.find(([value])=>value===category)?.[1]||'当前分类'}」的自定义样式与覆盖设置{targetCharacter&&category!=='collaboration'&&category!=='story'&&category!=='schedule'&&category!=='journal'?`（仅对 ${targetCharacter.name} 生效）`:''}，不会删除已收藏的装扮预设。</p>}</BeautyConfirmDialog>}
    {exportPick&&<BeautyContentsDialog mode="share" title={`导出「${exportPick.name}」`} confirm="导出" pack={presetPack(exportPick.id)} onClose={()=>setExportPick(null)} onConfirm={selection=>exportEntry(exportPick,false,false,selection)}/>}
    {received && <div role="dialog" aria-modal="true" aria-labelledby="beauty-apply-title" className="fixed inset-0 z-[100] bg-black/30 flex items-center justify-center p-5">
      <div className="bg-white rounded-2xl p-5 w-full max-w-sm max-h-[85dvh] overflow-y-auto shadow-xl text-slate-700">
        <h3 id="beauty-apply-title" className="text-lg font-medium">是否立即应用？</h3>
        <p className="text-sm mt-3 break-words">应用「{received.name}」</p>
        {received.kind === 'appearance' ? <><p className="text-xs text-slate-500 mt-2">应用后返回桌面，查看新的主题效果。</p><div className="mt-3 text-sm [&_label]:flex [&_label]:items-start [&_label]:gap-2 [&_label]:my-2 [&_small]:block [&_small]:text-xs [&_small]:text-slate-500"><BeautyShareContents mode="apply" pack={presetPack(received.id)} selection={applySelection} onChange={setApplySelection}/></div></> : received.preset.parts.collaboration?<p className="text-xs text-slate-500 mt-2">应用到所有协同窗口，只替换主题、头像样式和 CSS，任务记录与 API 配置保持不变。</p>:received.preset.parts.story?<p className="text-xs text-slate-500 mt-2">应用到剧情放映厅，不修改剧情内容或提示词。</p>:isAppDecoration(received.preset)?<p className="text-xs text-slate-500 mt-2">{received.preset.parts.schedule?'同步桌面组件及聊天内日程表的外观，不修改日程安排。':'同步交换日记 App 的外观，不修改日记内容。'}已收纳到外观 App。</p>:<>
          <label className="block text-sm mt-4">选择应用角色<select disabled={applying||applyAll} value={target} onChange={e => setTarget(e.target.value)} className={`${FIELD_CLASS} block mt-2`}>
            <option value="">请选择角色</option>{characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
          </select></label>
          {hasAvatarFrameCss(received.preset)&&!hasSplitAvatarFrames(received.preset)&&<label className="block text-sm mt-4">头像框应用对象<select aria-label="头像框应用对象" disabled={applying} value={avatarTarget} onChange={e=>setAvatarTarget(e.target.value as AvatarFrameTarget)} className={`${FIELD_CLASS} block mt-2`}>{AVATAR_FRAME_TARGETS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>}
          <label className="beauty-share-check"><Checkbox className={BEAUTY_CHECKBOX_CLASS} disabled={applying} checked={applyAll} onChange={next=>setApplyAll(next)}/>应用到所有角色（{characters.length}）</label>
          <p className="text-xs text-slate-500 mt-2">{applyAll?'将替换全部现有角色的对应装扮。':'只替换所选角色的对应装扮。'}{!characters.length && '暂无角色，可稍后创建角色再应用。'}</p>
        </>}
        {applyError && <p role="alert" className="text-sm text-red-600 mt-3">{applyError}</p>}
        <div className="flex justify-end gap-3 mt-5">
          <button disabled={applying} onClick={() => setReceived(null)} className="px-3 py-2 text-sm">暂不应用</button>
          <button disabled={applying || (received.kind === 'chat-decoration' && !isAppDecoration(received.preset) && !received.preset.parts.story && !received.preset.parts.collaboration && !target)} onClick={applyReceived} className="px-4 py-2 rounded-xl bg-slate-800 text-white text-sm disabled:opacity-40">{applying ? '正在应用…' : received.kind === 'appearance' ? '应用并查看桌面' : '立即应用'}</button>
        </div>
      </div>
    </div>}
  </div></DecorationTrialContext.Provider>;
}
