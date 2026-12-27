import {validateCollaborationAppearance, type CollaborationAppearance} from '../features/collaboration/appearance';
import {validateMeetingAppearance, type MeetingAppearance} from './meetingAppearance';
import {validateProfileAppearance,type ChatProfileAppearance} from './chatProfileAppearance';
import {validateJournalAppearance} from './journalAppearance';
import {localizeCssImages,portableCssImages} from './cssImageAssets';
import {validateScheduleAppearance} from './scheduleAppearance';
import {resolvePsycheAppearance,validatePsycheAppearance,type PsycheAppearance} from './psycheAppearance';
import type {CharacterProfile,OSTheme,ChatTheme,ScheduleCardAppearance,JournalAppearance} from '../types';
import {CHAT_FINE_TUNE_KEYS,mergeChatFineTune} from './chatFineTuneCss';
import {resolveActiveSound,stripWhiteboxSoundDirective,decodeSoundShare,parseWhiteboxSound,BUILTIN_SOUNDS} from './whiteboxSound';
import {resolveAcidOrbitCss} from './acidOrbitCompatibility';
import {resolveRefToDataUrl,blobToDataUrl,migrateDataUrlToRef,migrateChatThemeBlobRefs} from './blobRef';
import {extractShareFromPng,isPng,pngHasShare,SHARE_KINDS} from './pngShare';
import {decorationSelection,editedWhiteboxBackground} from './decorationPriority';
import {decorationCategories} from './beautyCategories';
import {embeddedWhiteboxParts, followedWhiteboxCss, mergeWhiteboxSelection, withdrawWhiteboxParts, type WhiteboxPart} from './whiteboxParts';
import {mergeAvatarFrameCss} from './avatarFrameTarget';
import {keepBubbleFrames} from './bubbleAvatarFrames';
import {PRESET_THEMES} from '../components/chat/ChatConstants';
import {replaceWorkshopCss,workshopBlock} from './decorationWorkshop';

// Explicit allowlist: presets never carry API keys, character prompts, history or system settings.
export const MAX_DECORATION_CSS_LENGTH = 8 * 1024 * 1024;
export const LAYOUT_DEFAULTS = {
 chatAvatarMode:'grouped',chatEmojiSize:'small',chatAvatarShape:'circle',chatAvatarSize:'medium',chatAvatarVisibility:'both',chatAvatarPlacement:'beside',chatAvatarLayoutManual:false,chatAvatarAlign:'bottom',chatAvatarOffsetY:0,
 chatBubbleFontSize:0,chatBubbleLineHeight:0,chatBubbleIndent:0,chatSnapToEdge:false,chatModuleAlign:'center',
 chatBubbleStyle:'modern',chatMessageSpacing:'default',chatShowTimestamp:'always',chatTimestampPosition:'below',chatTimestampLayoutManual:false,chatHeaderStyle:'default',chatInputStyle:'rounded',chatChromeStyle:'soft',
 chatHeaderAlign:'left',chatHeaderDensity:'default',chatStatusStyle:'subtle',chatSendButtonStyle:'circle',chatHideHeaderBuffs:false,chatHideToolTrace:false,
} satisfies Partial<OSTheme>;
const WHITEBOX_MESSAGE_DEFAULTS = {
 chatAvatarPlacement:LAYOUT_DEFAULTS.chatAvatarPlacement,chatAvatarAlign:LAYOUT_DEFAULTS.chatAvatarAlign,chatAvatarOffsetY:0,
 chatAvatarVisibility:LAYOUT_DEFAULTS.chatAvatarVisibility,chatAvatarMode:LAYOUT_DEFAULTS.chatAvatarMode,chatAvatarLayoutManual:false,
 chatAvatarShape:LAYOUT_DEFAULTS.chatAvatarShape,chatAvatarSize:LAYOUT_DEFAULTS.chatAvatarSize,chatBubbleStyle:LAYOUT_DEFAULTS.chatBubbleStyle,
 chatShowTimestamp:LAYOUT_DEFAULTS.chatShowTimestamp,chatTimestampPosition:LAYOUT_DEFAULTS.chatTimestampPosition,chatTimestampLayoutManual:false,
};
// Full visual layout defaults for switching away from an older full-layout outfit to a CSS-only whitebox,
// intentionally omitting personal reading/UI preferences (font size, line height, emoji size, buffs/tool trace).
const WHITEBOX_FULL_LAYOUT_DEFAULTS = {
 chatAvatarMode:LAYOUT_DEFAULTS.chatAvatarMode,chatAvatarShape:LAYOUT_DEFAULTS.chatAvatarShape,chatAvatarSize:LAYOUT_DEFAULTS.chatAvatarSize,
 chatAvatarVisibility:LAYOUT_DEFAULTS.chatAvatarVisibility,chatAvatarPlacement:LAYOUT_DEFAULTS.chatAvatarPlacement,chatAvatarLayoutManual:false,
 chatAvatarAlign:LAYOUT_DEFAULTS.chatAvatarAlign,chatAvatarOffsetY:0,chatBubbleIndent:0,chatSnapToEdge:false,chatModuleAlign:LAYOUT_DEFAULTS.chatModuleAlign,
 chatBubbleStyle:LAYOUT_DEFAULTS.chatBubbleStyle,chatMessageSpacing:LAYOUT_DEFAULTS.chatMessageSpacing,
 chatShowTimestamp:LAYOUT_DEFAULTS.chatShowTimestamp,chatTimestampPosition:LAYOUT_DEFAULTS.chatTimestampPosition,chatTimestampLayoutManual:false,
 chatHeaderStyle:LAYOUT_DEFAULTS.chatHeaderStyle,chatInputStyle:LAYOUT_DEFAULTS.chatInputStyle,chatChromeStyle:LAYOUT_DEFAULTS.chatChromeStyle,
 chatHeaderAlign:LAYOUT_DEFAULTS.chatHeaderAlign,chatHeaderDensity:LAYOUT_DEFAULTS.chatHeaderDensity,
 chatStatusStyle:LAYOUT_DEFAULTS.chatStatusStyle,chatSendButtonStyle:LAYOUT_DEFAULTS.chatSendButtonStyle,
} satisfies Partial<OSTheme>;
/** Older full layout snapshots already contain these fields, even when newer layout controls are absent. */
function whiteboxLayoutDefaults(previous?: Partial<OSTheme>) {
 const fullLayout = previous && previous.chatAvatarMode!==undefined && previous.chatBubbleStyle!==undefined &&
  previous.chatHeaderStyle!==undefined && previous.chatInputStyle!==undefined && previous.chatChromeStyle!==undefined;
 return fullLayout ? WHITEBOX_FULL_LAYOUT_DEFAULTS : WHITEBOX_MESSAGE_DEFAULTS;
}
export type DecorationLayout=Partial<Pick<OSTheme,keyof typeof LAYOUT_DEFAULTS>>;
const choices:Record<string,string[]>={chatAvatarMode:['grouped','every_message'],chatEmojiSize:['small','medium','large'],chatAvatarShape:['circle','rounded','square'],chatAvatarSize:['small','medium','large'],chatAvatarVisibility:['both','hide_ai','hide_user','hide_both'],chatAvatarPlacement:['beside','above_group'],chatAvatarAlign:['bottom','top','center'],chatModuleAlign:['anchor','center'],chatBubbleStyle:['modern','flat','outline','shadow','wechat','ios'],chatMessageSpacing:['compact','default','spacious'],chatShowTimestamp:['always','hover','never'],chatTimestampPosition:['below','below_avatar','top_center'],chatHeaderStyle:['default','minimal','gradient','wechat','telegram','discord','pixel'],chatInputStyle:['default','rounded','flat','wechat','ios','telegram','discord','pixel'],chatChromeStyle:['soft','flat','floating','pixel'],chatHeaderAlign:['left','center'],chatHeaderDensity:['compact','default','airy'],chatStatusStyle:['subtle','pill','dot'],chatSendButtonStyle:['circle','pill','minimal']};
const record=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function pickDecorationLayout(value:unknown):DecorationLayout{
 if(!record(value))throw Error('布局内容无效');const result:Record<string,unknown>={};
 for(const [key,def] of Object.entries(LAYOUT_DEFAULTS))if(value[key]!==undefined){const v=value[key];
  if(typeof v!==typeof def||choices[key]&&!choices[key].includes(v)||typeof v==='number'&&(!Number.isFinite(v)||Math.abs(v)>200))throw Error('布局选项无效：'+key);
  result[key]=v;
 }return result as DecorationLayout;
}
export function resolveDecorationLayout(theme:OSTheme,char?:CharacterProfile):OSTheme{
 const localLayout=pickDecorationLayout(char?.chatFineTune?.enabled===false?{}:char?.chatAppearance||{});
 const effective={...theme,...localLayout};
 // Legacy role whiteboxes predate explicit manual override flags. A newer global avatar/timestamp
 // choice follows a role with only a frame or wallpaper, but must not override a role's own whitebox.
 const hasOwnWhitebox = Boolean(char && (char.chatDecorationCssIsolated || stripWhiteboxSoundDirective(char.chromeCustomCss).replace(workshopBlock('avatar'),'').replace(workshopBlock('background'),'').trim()));
 if(hasOwnWhitebox){
  if(effective.chatAvatarLayoutManual && localLayout.chatAvatarLayoutManual===undefined) effective.chatAvatarLayoutManual=false;
  if(effective.chatTimestampLayoutManual && localLayout.chatTimestampLayoutManual===undefined) effective.chatTimestampLayoutManual=false;
 }
 const background=char?.chatAppearance?.chatBackgroundStyle;
 if(background&&['plain','grid','paper','mesh'].includes(background))effective.chatBackgroundStyle=background;
 return effective;
}
export function resolveDecorationTheme(theme:OSTheme,char?:CharacterProfile):OSTheme{
 const effective=resolveDecorationLayout(theme,char);
 if(char?.chatDecorationCssIsolated)effective.chatChromeCustomCss=followedWhiteboxCss(theme.chatChromeCustomCss||'',char.chatFollowWhiteboxParts);
 else if(theme.chatChromeCustomCss && Array.isArray(char?.chatIndependentParts)){
  const independent=char.chatIndependentParts.filter(part=>part!=='layout');
  if(independent.length)effective.chatChromeCustomCss=withdrawWhiteboxParts(theme.chatChromeCustomCss,independent);
 }
 return effective;
}
export const PART_LABELS={profile:'角色名片',collaboration:'协同工作（全局）',layout:'布局',bubbles:'气泡',background:'背景',sound:'声音',date:'见面界面',story:'剧情界面（全局）',css:'白框 CSS',psyche:'心象卡片',schedule:'日程表（全局）',journal:'交换日记'} as const;
export type DecorationPart=keyof typeof PART_LABELS;
export interface DecorationPreset{format:'sullyos-chat-decoration';version:1;name:string;parts:{profile?:ChatProfileAppearance;collaboration?:CollaborationAppearance;date?:MeetingAppearance;story?:MeetingAppearance;journal?:JournalAppearance;schedule?:ScheduleCardAppearance;psyche?:PsycheAppearance;layout?:DecorationLayout;bubbles?:ChatTheme;background?:{image:string|null;style:OSTheme['chatBackgroundStyle']};sound?:{src:string;volume?:number}|null;css?:string}}
function resource(value:unknown):string{
 if(typeof value!=='string'||value.length>40*1024*1024||!(/^(data:(image|audio)\/[\w.+-]+[;,]|https?:\/\/)/i.test(value)))throw Error('资源不是可分享的图片或音频，请重新导出原文件');return value;
}
export function validateBubble(value:unknown):ChatTheme{
 if(!record(value)||typeof value.name!=='string'||!record(value.user)||!record(value.ai))throw Error('气泡主题格式无效');
 const result:ChatTheme={id:'import-preview',name:value.name.slice(0,60),type:'custom',user:{} as any,ai:{} as any};
 for(const side of ['user','ai'] as const){const v=value[side],out:Record<string,any>={};
  for(const k of ['backgroundColor','textColor']){if(typeof v[k]!=='string'||v[k].length>300)throw Error('气泡颜色无效');out[k]=v[k];}
  for(const k of ['borderRadius','opacity','backgroundImageOpacity','borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius','decorationX','decorationY','decorationScale','decorationRotate','avatarDecorationX','avatarDecorationY','avatarDecorationScale','avatarDecorationRotate'])if(v[k]!==undefined){if(typeof v[k]!=='number'||!Number.isFinite(v[k])||Math.abs(v[k])>10000)throw Error('气泡数值无效');out[k]=v[k];}
  out.borderRadius??=20;out.opacity??=1;
  for(const k of ['backgroundImage','decoration','avatarDecoration'])if(v[k])out[k]=resource(v[k]);
  for(const k of ['voiceBarBg','voiceBarActiveBg','voiceBarBtnColor','voiceBarWaveColor','voiceBarTextColor'])if(typeof v[k]==='string'&&v[k].length<300)out[k]=v[k];
  if(['every','last','none'].includes(v.tailMode))out.tailMode=v.tailMode;
  result[side]=out as any;
 }
 if(value.customCss!==undefined){if(typeof value.customCss!=='string')throw Error('气泡 CSS 无效');result.customCss=value.customCss;}
 return result;
}
export function validateDecoration(value:unknown):DecorationPreset{
 if(!record(value)||value.format!=='sullyos-chat-decoration')throw Error('不是装扮预设');if(value.version!==1)throw Error('此装扮版本暂不支持，请更新应用');
 if(!record(value.parts))throw Error('装扮缺少内容');const p=value.parts,result:DecorationPreset={format:'sullyos-chat-decoration',version:1,name:typeof value.name==='string'?value.name.slice(0,60):'导入的装扮',parts:{}};
 if((p.schedule!==undefined||p.journal!==undefined)&&Object.keys(p).some(key=>key!=='schedule'&&key!=='journal'))throw Error('App 美化与聊天装扮请分别保存');
 if(p.schedule!==undefined&&p.journal!==undefined)throw Error('不同 App 的美化请分别保存');
 if((p.date!==undefined||p.story!==undefined)&&Object.keys(p).length!==1)throw Error('见面与剧情界面美化请单独保存');
 if(p.collaboration!==undefined){if(Object.keys(p).length!==1)throw Error('协同工作美化请单独保存');result.parts.collaboration=validateCollaborationAppearance(p.collaboration);}
 if(p.date!==undefined)result.parts.date=validateMeetingAppearance(p.date);
 if(p.story!==undefined)result.parts.story=validateMeetingAppearance(p.story);
 if(p.profile!==undefined)result.parts.profile=validateProfileAppearance(p.profile);
 if(p.journal!==undefined)result.parts.journal=validateJournalAppearance(p.journal);
 if(p.schedule!==undefined)result.parts.schedule=validateScheduleAppearance(p.schedule);
 if(p.psyche!==undefined)result.parts.psyche=validatePsycheAppearance(p.psyche);
 if(p.layout!==undefined)result.parts.layout=pickDecorationLayout(p.layout);
 if(p.bubbles!==undefined)result.parts.bubbles=validateBubble(p.bubbles);
 if(p.background!==undefined){if(!record(p.background)||!['plain','grid','paper','mesh'].includes(p.background.style))throw Error('背景格式无效');result.parts.background={image:p.background.image===null||p.background.image===''?null:resource(p.background.image),style:p.background.style};}
 if(p.sound!==undefined){if(p.sound===null||(record(p.sound)&&p.sound.src===''))result.parts.sound=null;else{if(!record(p.sound)||typeof p.sound.src!=='string')throw Error('提示音格式无效');const src=p.sound.src;if(src!=='none'&&!Object.prototype.hasOwnProperty.call(BUILTIN_SOUNDS,src))resource(src);if(p.sound.volume!==undefined&&(typeof p.sound.volume!=='number'||p.sound.volume<0||p.sound.volume>1))throw Error('音量无效');result.parts.sound={src,volume:p.sound.volume??.6};}}
 if(p.css!==undefined){if(typeof p.css!=='string'||p.css.length>MAX_DECORATION_CSS_LENGTH||/<\/?(?:script|html|iframe)\b/i.test(p.css))throw Error('CSS 内容无效');result.parts.css=resolveAcidOrbitCss(p.css);}
 if(!Object.keys(result.parts).length)throw Error('预设中没有可用的装扮内容');
 return result;
}
async function portable(value:string):Promise<string>{
 if(value.startsWith('blobref:')){const result=await resolveRefToDataUrl(value);if(!result||result.startsWith('blobref:'))throw Error('部分素材已丢失，请重新选择后导出');return result;}
 if(/^(blob:|\/|\.\.?\/)/.test(value)){const response=await fetch(value);if(!response.ok)throw Error('素材无法读取');return blobToDataUrl(await response.blob());}
 return value;
}
async function portableTree(value:any):Promise<any>{
 if(typeof value==='string'){
  if(/^(blobref:|blob:)/.test(value)||/^(\/(?![/*])|\.\.?\/)[^\s{}]+$/.test(value))return portable(value);
  value=await portableCssImages(value);
  const matches=[...value.matchAll(/url\(\s*['"]?((?:blobref:|blob:|\/|\.\.?\/)[^'"\s)]+)['"]?\s*\)/g)];
  for(const m of matches)value=value.replace(m[0],`url("${await portable(m[1])}")`);
  return value;
 }
 if(Array.isArray(value))return Promise.all(value.map(portableTree));
 if(record(value)){const out:Record<string,any>={};for(const [key,v]of Object.entries(value))out[key]=await portableTree(v);return out;}return value;
}
export async function portableDecoration(preset:DecorationPreset):Promise<DecorationPreset>{return validateDecoration(await portableTree(preset));}
// Local bubble themes may contain blobref assets; resolve them before the share-format validator.
export function readBubbleDecoration(bubbles:ChatTheme):Promise<DecorationPreset>{
 return portableDecoration({format:'sullyos-chat-decoration',version:1,name:bubbles.name,parts:{bubbles}});
}
export async function exportDecoration(name:string,theme:OSTheme,char:CharacterProfile|undefined,bubble:ChatTheme):Promise<DecorationPreset>{
 const result=await portableDecoration(await snapshotDecoration(name,theme,char,bubble));
 if(new Blob([JSON.stringify(result)]).size>40*1024*1024)throw Error('整套素材超过 40 MB，请精简背景或气泡图片后导出');return result;
}
/** Editable snapshot keeps primary CSS assets in IndexedDB. */
export async function snapshotDecoration(name:string,theme:OSTheme,char:CharacterProfile|undefined,bubble:ChatTheme):Promise<DecorationPreset>{
 const effective=resolveDecorationTheme(theme,char);
 const layout=char?{...effective,...mergeChatFineTune(effective,char.chatFineTune)}:theme;
 const css=[effective.chatChromeCustomCss,char?.chromeCustomCss].filter(Boolean).join('\n');
 const preset:DecorationPreset={format:'sullyos-chat-decoration',version:1,name,parts:{
  ...((char?.chatProfileAppearance||theme.chatProfileAppearance)?{profile:char?.chatProfileAppearance||theme.chatProfileAppearance}:{}),
  psyche:resolvePsycheAppearance(theme,char),
  layout:{...LAYOUT_DEFAULTS,...pickDecorationLayout(layout)},bubbles:structuredClone(bubble),background:{image:(char?.chatBackground??theme.chatBackground)||null,style:effective.chatBackgroundStyle||'plain'},
  sound:resolveActiveSound(char?.chromeCustomCss,char?.chatSound,effective.chatChromeCustomCss,theme.chatSound),css:stripWhiteboxSoundDirective(css),
 }};
 const {css:primaryCss,...other}=preset.parts;
 return validateDecoration({...preset,parts:{...await portableTree(other),css:primaryCss}});
}
export type DecorationImport={kind:'preset';preset:DecorationPreset}|{kind:'image';image:string;name:string};
export function parseDecorationText(text:string,name='导入的装扮'):DecorationPreset{
 const source=text.replace(/^\uFEFF/,'').trim().replace(/^```(?:css)?\s*\n([\s\S]*?)\n```$/i,'$1').trim();
 if(source.startsWith('SULLYSND1:')){const sound=decodeSoundShare(source);if(!sound)throw Error('声音分享码无效');return validateDecoration({format:'sullyos-chat-decoration',version:1,name,parts:{sound}});}
 if(/^[\[{]/.test(source)){let v;try{v=JSON.parse(source);}catch{if(source.startsWith('{'))throw Error('文件格式不完整，无法导入');}if(v!==undefined){if(v?.format==='sullyos-chat-decoration')return validateDecoration(v);if(v?.user&&v?.ai)return validateDecoration({format:'sullyos-chat-decoration',version:1,name:v.name||name,parts:{bubbles:v}});throw Error('此文件不是装扮、气泡或 CSS，请前往对应功能导入');}}
 if(!source||!/[{}]/.test(source)||!/[\w-]+\s*:[^{}]+[;}]/.test(source)||/<\/?(?:html|script|style|iframe)\b/i.test(source))throw Error('未识别到 CSS。请选择 CSS/TXT 原文件，或装扮预设');
 return validateDecoration({format:'sullyos-chat-decoration',version:1,name,parts:{css:source,...(parseWhiteboxSound(source)?{sound:parseWhiteboxSound(source)}:{})}});
}
export async function readDecorationFile(file:File):Promise<DecorationImport>{
 if(file.size>40*1024*1024)throw Error('文件超过 40 MB，请精简素材后重试');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(isPng(bytes)&&pngHasShare(bytes)){const {metadata,payload}=extractShareFromPng(bytes);if(!['chat-decoration','chrome-css','chat-theme','whitebox-sound'].includes(metadata.kind))throw Error(`此文件为${SHARE_KINDS[metadata.kind]}，请前往对应功能导入`);return {kind:'preset',preset:parseDecorationText(new TextDecoder().decode(payload),metadata.title)};}
 if(isPng(bytes)||/^image\/(jpeg|webp|gif|avif|bmp)$/.test(file.type))return {kind:'image',image:await blobToDataUrl(new Blob([bytes],{type:isPng(bytes)?'image/png':file.type})),name:file.name.replace(/\.[^.]+$/,'')};
 return {kind:'preset',preset:parseDecorationText(await file.text(),file.name.replace(/\.[^.]+$/,''))};
}
export async function decorationPatches(preset:DecorationPreset,parts:DecorationPart[],scope:'global'|'character',char:CharacterProfile,base:OSTheme,mode:'apply'|'trial'='apply',installBubble=true,currentBubble?:ChatTheme){
 const p=validateDecoration(preset).parts,character:Partial<CharacterProfile>={},theme:Partial<OSTheme>={};let bubble:ChatTheme|undefined;
 if(parts.includes('profile')&&p.profile){const value={customCss:mode==='trial'?p.profile.customCss:await localizeCssImages(p.profile.customCss)};if(scope==='global')theme.chatProfileAppearance=value;else character.chatProfileAppearance=value;}
 if(parts.includes('date')&&p.date)character.dateAppearance={...p.date,name:preset.name};
 if(parts.includes('story')&&p.story)theme.storyAppearance={...p.story,name:preset.name};
 if(parts.includes('journal')&&p.journal)theme.journalAppearance=p.journal;
 if(parts.includes('schedule')&&p.schedule)theme.scheduleCardAppearance=p.schedule;
 if(parts.includes('psyche')&&p.psyche){if(scope==='global')theme.chatPsyche=p.psyche;else{character.thinkingChainStyle=p.psyche.styleId;character.thinkingChainCustomColors={bg:'#1f2937',accent:'#fbbf24',text:'#f1f5f9',...p.psyche.customColors};character.thinkingChainCustomCss=p.psyche.customCss||'';}}
 if(parts.includes('layout')&&p.layout){
  if(scope==='global')Object.assign(theme,WHITEBOX_FULL_LAYOUT_DEFAULTS,p.layout);
  else{
   const enabled=char.chatFineTune?.enabled;
   const keptReading:Partial<OSTheme>={};
   for(const key of ['chatBubbleFontSize','chatBubbleLineHeight'] as const){
    if(p.layout[key]===undefined && enabled && char.chatFineTune?.[key]!==undefined)keptReading[key]=char.chatFineTune[key];
   }
   character.chatAppearance={...WHITEBOX_FULL_LAYOUT_DEFAULTS,...p.layout,...(char.chatAppearance?.chatBackgroundStyle?{chatBackgroundStyle:char.chatAppearance.chatBackgroundStyle}:{})};
   character.chatFineTune={enabled:true,...keptReading};
  }
 }
 if(parts.includes('background')&&p.background){const ref=p.background.image?(mode==='trial'?p.background.image:await migrateDataUrlToRef(p.background.image)):'';if(scope==='global'){theme.chatBackground=ref;theme.chatBackgroundStyle=p.background.style;}else{character.chatBackground=ref;character.chatAppearance={...(character.chatAppearance||char.chatAppearance),chatBackgroundStyle:p.background.style};}}
 const unchecked=(Object.keys(p) as DecorationPart[]).filter((part):part is Exclude<DecorationPart,'css'|'sound'>=>part!=='css'&&part!=='sound'&&!parts.includes(part));
 const incomingCss=parts.includes('css') && p.css!==undefined ? withdrawWhiteboxParts(p.css,unchecked) : undefined;
 const selected=parts.filter((part):part is Exclude<DecorationPart,'css'|'sound'>=>part!=='css'&&part!=='sound'&&p[part]!==undefined) as WhiteboxPart[];
 if(parts.includes('css')&&p.css!==undefined){
  const blocks=[...p.css.matchAll(/\/\* sully-composer:(avatar|background) \*\/\n?([\s\S]*?)\/\* end-sully-composer:\1 \*\//g)];
  const extraCss=p.css.replace(workshopBlock('avatar'),'').replace(workshopBlock('background'),'').trim();
  const isFullOutfit=Boolean(p.layout||extraCss||Object.keys(p).filter(key=>key!=='css').length>1);
  const scopedOnly=!isFullOutfit&&blocks.length>0;
  const replacesWhitebox=isFullOutfit && (Object.keys(p) as DecorationPart[]).every(part=>parts.includes(part));
  // Raw CSS works against the standard message layout, including avatar and time visibility.
  if(replacesWhitebox && !p.layout){
   const defaults=whiteboxLayoutDefaults(scope==='global'?base:char.chatAppearance);
   if(scope==='global')Object.assign(theme,defaults);
   else {
    const enabled=char.chatFineTune?.enabled;
    const previousLayout=enabled===false?{chatBackgroundStyle:char.chatAppearance?.chatBackgroundStyle}:char.chatAppearance;
    const nextAppearance:Partial<OSTheme>={...previousLayout,...(character.chatAppearance?{chatBackgroundStyle:character.chatAppearance.chatBackgroundStyle}:{}),...defaults};
    const nextFineTune={...(enabled?char.chatFineTune:{}),enabled:true};
    for(const key of CHAT_FINE_TUNE_KEYS)if(key in defaults)delete nextFineTune[key];
    for(const key of ['chatBubbleFontSize','chatBubbleLineHeight'] as const){
     if(enabled && char.chatFineTune?.[key]!==undefined)nextAppearance[key]=char.chatFineTune[key];
     else delete nextAppearance[key];
    }
    character.chatAppearance=nextAppearance;
    character.chatFineTune=nextFineTune;
   }
  }
  let appliedCss=incomingCss!;
  if(scopedOnly){
   appliedCss=scope==='global'?base.chatChromeCustomCss||'':char.chromeCustomCss||'';
   const owned=[...embeddedWhiteboxParts(p.css)];
   appliedCss=withdrawWhiteboxParts(appliedCss,owned);
   if(blocks.some(block=>block[1]==='avatar'))appliedCss=mergeAvatarFrameCss(appliedCss,p.css);
   for(const block of blocks)if(block[1]==='background')appliedCss=replaceWorkshopCss(appliedCss,'background',block[2]);
  }
  if(!scopedOnly && (p.css.trim() || replacesWhitebox)){
   if(replacesWhitebox && !p.layout)selected.push('layout');
   if(replacesWhitebox && !p.bubbles){
    selected.push('bubbles');
    if(scope==='global')theme.chatDefaultBubbleStyle='default';else character.bubbleStyle='default';
   }
   const before=scope==='global'?base.chatChromeCustomCss:[resolveDecorationTheme(base,char).chatChromeCustomCss,char.chromeCustomCss].filter(Boolean).join('\n');
   const ownsFramePair=parts.includes('layout')&&parts.includes('bubbles')&&blocks.some(block=>block[1]==='avatar');
   const previous=stripWhiteboxSoundDirective(before);
   const retained=followedWhiteboxCss(previous,unchecked);
   appliedCss=[retained,mergeWhiteboxSelection(previous,appliedCss,[...selected,...unchecked,...(ownsFramePair?['avatar:user','avatar:ai'] as const:[])])].filter(Boolean).join('\n');
  }
  if(mode==='apply')appliedCss=await localizeCssImages(appliedCss);
  // Importing just CSS must not silently change the current sound stored in a CSS comment.
  const keep=(p.sound===undefined ? parseWhiteboxSound(p.css) : null) ?? (scope==='global'?resolveActiveSound(undefined,undefined,base.chatChromeCustomCss,base.chatSound):resolveActiveSound(char.chromeCustomCss,char.chatSound,base.chatChromeCustomCss,base.chatSound));
  if(scope==='global'){theme.chatChromeCustomCss=stripWhiteboxSoundDirective(appliedCss);theme.chatSound=keep||{src:'none'};}
  else{character.chromeCustomCss=stripWhiteboxSoundDirective(appliedCss);if(!scopedOnly)character.chatDecorationCssIsolated=true;character.chatSoundBound=false;character.chatSound=keep||{src:'none'};}
 }
 if(parts.includes('sound')&&p.sound!==undefined){const sound=p.sound||{src:'none'};if(scope==='global'){theme.chatSound=sound;theme.chatChromeCustomCss=stripWhiteboxSoundDirective(theme.chatChromeCustomCss??base.chatChromeCustomCss??'');}else{character.chatSound=sound;character.chatSoundBound=false;character.chromeCustomCss=stripWhiteboxSoundDirective(character.chromeCustomCss??char.chromeCustomCss??'');}}
 if(installBubble){
  const reset=scope==='global'?theme.chatDefaultBubbleStyle==='default':character.bubbleStyle==='default';
  const frameParts=embeddedWhiteboxParts(incomingCss||'');
  const newFrames=(['user','ai'] as const).filter(side=>frameParts.has(`avatar:${side}`));
  const keepFrame=reset&&currentBubble&&(['user','ai'] as const).some(side=>currentBubble[side].avatarDecoration&&!newFrames.includes(side));
  const input=parts.includes('bubbles')&&p.bubbles || (keepFrame?PRESET_THEMES.default:undefined);
  if(input){
   bubble={...keepBubbleFrames(input,currentBubble,newFrames),id:'decoration-'+crypto.randomUUID(),type:'custom'};
   if(mode==='apply')bubble=await migrateChatThemeBlobRefs(bubble);
   if(scope==='global')theme.chatDefaultBubbleStyle=bubble.id;else character.bubbleStyle=bubble.id;
  }
 }
 // Capture only the wallpaper supplied by this outfit, including localized image references.
 // An independently selected background can then be removed after the outfit leaves the library.
 if(decorationCategories({...preset,parts:p}).includes('whitebox')){
  const hasImage=selected.includes('background');
  const ownsPaint=incomingCss && embeddedWhiteboxParts(incomingCss).has('background');
  if(hasImage || ownsPaint){
   const target=scope==='character'?character:theme;
   const css=scope==='character'?character.chromeCustomCss:theme.chatChromeCustomCss;
   target.chatWhiteboxBackground={image:target.chatBackground||'',style:hasImage?p.background!.style||'plain':'plain',
    css:ownsPaint?followedWhiteboxCss(css||'',['background']):undefined};
  }else if(incomingCss!==undefined&&!unchecked.includes('background')){
   const previous=scope==='character'?char:base;
   const previousStyle=scope==='character'?char.chatAppearance?.chatBackgroundStyle:base.chatBackgroundStyle;
   const wallpaper=previous.chatWhiteboxBackground;
   const target=scope==='character'?character:theme;
   target.chatWhiteboxBackground=null;
   if(wallpaper && (previous.chatBackground||'')===wallpaper.image && (previousStyle||'plain')===wallpaper.style){
    target.chatBackground='';
    if(scope==='global')theme.chatBackgroundStyle='plain';
    else character.chatAppearance={...(character.chatAppearance||char.chatAppearance),chatBackgroundStyle:'plain'};
   }
  }
 }
 return scope==='character'
  ? {character:decorationSelection(char,character,scope,selected,incomingCss) as Partial<CharacterProfile>,theme,bubble}
  : {character,theme:decorationSelection(base,theme,scope,selected,incomingCss) as Partial<OSTheme>,bubble};
}

/** Replacing CSS alone must not discard an audio track embedded by older presets. */
export function decorationCssPatch(value:string,scope:'character'|'global',char:CharacterProfile,theme:OSTheme,reset=false):Partial<CharacterProfile>&Partial<OSTheme>{
 const old=parseWhiteboxSound(scope==='global'?theme.chatChromeCustomCss:char.chromeCustomCss);
 const preserve=old&&!parseWhiteboxSound(value);
 const patch:Partial<CharacterProfile>&Partial<OSTheme>=scope==='global'?{chatChromeCustomCss:value,...(preserve?{chatSound:old}:{})}:{chromeCustomCss:value,...(preserve?{chatSound:old,chatSoundBound:false}:{}),...(reset?{chatDecorationCssIsolated:false}:{})};
 if(reset){
  if(scope==='global'){
   if(theme.chatAvatarLayoutManual) patch.chatAvatarLayoutManual=false;
   if(theme.chatTimestampLayoutManual) patch.chatTimestampLayoutManual=false;
  }
  if(scope==='character'){
   if(char.chatAppearance?.chatAvatarLayoutManual!==undefined || char.chatAppearance?.chatTimestampLayoutManual!==undefined) patch.chatAppearance={...char.chatAppearance,chatAvatarLayoutManual:undefined,chatTimestampLayoutManual:undefined};
   if(char.chatFineTune?.chatAvatarLayoutManual!==undefined || char.chatFineTune?.chatTimestampLayoutManual!==undefined || char.chatFineTune?.avatarWhileFollowing) patch.chatFineTune={...char.chatFineTune,chatAvatarLayoutManual:undefined,chatTimestampLayoutManual:undefined,avatarWhileFollowing:undefined};
  }
 }
 const previous=scope==='global'?theme:char;
 return decorationSelection(previous,{...patch,...editedWhiteboxBackground(previous,scope,value,reset)},scope,[],value);
}
