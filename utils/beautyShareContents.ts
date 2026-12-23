import {parseWhiteboxSound} from './whiteboxSound';
import {withCleanHomeShortcuts} from './homeShortcuts';
import {carryCustomAppEntries,removeCustomWidgetPatch,sanitizeHomeWidgetPage,withoutCustomAppEntries,withoutCustomAppIcons,withoutCustomAppWidgets} from './launcherLayout';
export type BeautyShareSelection = Record<string, boolean>;
export const DEFAULT_SHARE_SELECTION: BeautyShareSelection = {};
/** optIn：分享时默认不带，要主动勾选才带出去。 */
export interface BeautyShareContent {key:string;label:string;required?:boolean;optIn?:boolean}
const soundDirective = /\/\*\s*@sully-sound\b[^{}]*\{[^{}]*\}\s*\*\//gi;
const stripSound = (css: string) => css.replace(soundDirective, '');
const block = (kind:string) => new RegExp(`/\\* sully-composer:${kind} \\*/[\\s\\S]*?/\\* end-sully-composer:${kind} \\*/`, 'g');
const labels:Record<string,string>={collaboration:'协同工作（主题、头像样式与 CSS）',css:'白框 / 自定义样式',layout:'聊天布局',bubbles:'气泡预设',avatar:'头像框',background:'聊天背景',psyche:'心象',profile:'角色名片',sound:'聊天提示音',date:'见面界面',story:'剧情界面',schedule:'日程表',journal:'交换日记'};
const appearanceParts:Record<string,string>={css:'chatChromeCustomCss',background:'chatBackground',psyche:'chatPsyche',profile:'chatProfileAppearance',sound:'chatSound',story:'storyAppearance',schedule:'scheduleCardAppearance',journal:'journalAppearance'};
const specialChat=new Set([...Object.values(appearanceParts),'chatBackgroundStyle','chatWhiteboxBackground']);
const isLayout=(key:string)=>(key.startsWith('chat')&&!specialChat.has(key))||key==='acnhChatSync';
// 「桌面布局与组件」这一项管的主题字段：图标和组件的位置、加出来的组件和各自的设置、被移除的默认组件。
// 布局条目按 id 引用组件实例，拆开选会留下没有位置的组件或没有组件的位置，所以合成一项。
const desktopFields=['launcherLayouts','launcherAppOrder','launcherDockOrder','launcherPinwheelOrder','launcherWidgetInstances','launcherRemovedWidgets','launcherMusicVisible','launcherImageVisible','homeShortcuts','homeWidgetPage'];
const templatesOf=(theme:any):any[]=>Array.isArray(theme?.launcherCustomWidgets)?theme.launcherCustomWidgets.filter((item:any)=>item&&typeof item==='object'&&typeof item.id==='string'):[];
const photoConfigs=(theme:any):any[]=>[theme,theme?.homeWidgetPage].flatMap(page=>
  Object.values(page?.launcherWidgetInstances&&typeof page.launcherWidgetInstances==='object'?page.launcherWidgetInstances:{})
    .map((instance:any)=>instance?.config).filter((config:any)=>config&&typeof config==='object'&&config.image));
function partsOf(pack:any):any {
  if(pack?.format==='sullyos-chat-decoration')return pack.parts||{};
  if(pack?.type!=='sully_appearance_preset')return {};
  const parts:any={};
  for(const [key,field] of Object.entries(appearanceParts))if(pack.theme?.[field]!==undefined)parts[key]=pack.theme[field];
  if(pack.chatLayout||Object.keys(pack.theme||{}).some(isLayout))parts.layout=true;
  if(pack.chatThemes?.length)parts.bubbles=pack.chatThemes;
  return parts;
}
export function beautyShareContents(value: unknown):BeautyShareContent[] {
  const pack=value as any, parts=partsOf(pack), result:BeautyShareContent[]=[];
  if(pack?.type==='sully_appearance_preset'){
    result.push({key:'theme',label:'桌面外观（主体）',required:true});
    if(Object.keys(pack.customIcons||{}).length)result.push({key:'icons',label:'桌面图标'});
    // 每份预设都列：预设里没存布局时，应用它等于回到默认布局，同样会换掉本机的
    result.push({key:'desktop',label:'桌面布局与组件'});
    const templates=templatesOf(pack.theme);
    const photos=photoConfigs({...pack.theme,homeWidgetPage:sanitizeHomeWidgetPage(pack.theme?.homeWidgetPage)}).length;
    if(templates.length)result.push({key:'templates',label:`自制组件模板（${templates.length} 个）：`+templates.map(item=>item.name||item.id).join('、')});
    if(typeof pack.theme?.launcherWidgetCss==='string'&&pack.theme.launcherWidgetCss.trim())result.push({key:'widgetCss',label:'组件样式'});
    if(typeof pack.theme?.systemCustomCss==='string'&&pack.theme.systemCustomCss.trim())result.push({key:'systemCss',label:'系统样式'});
    if(photos)result.push({key:'photos',label:`照片组件里的照片（${photos} 张）`,optIn:true});
  }
  const css=parts.css||'';
  for(const key of Object.keys(labels)){
    let exists=parts[key]!==undefined;
    if(key==='css')exists=!!stripSound(css).replace(block('avatar'),'').replace(block('background'),'').trim();
    if(key==='avatar')exists=block('avatar').test(css);
    if(key==='background')exists=exists||block('background').test(css);
    if(key==='sound')exists=exists||!!parseWhiteboxSound(css);
    if(!exists)continue;
    let label=labels[key];
    if(key==='bubbles'){
      const list=Array.isArray(parts.bubbles)?parts.bubbles:[parts.bubbles];
      label+=`（${list.length} 套）：`+list.map((b:any)=>b.name||'未命名气泡').join('、');
      if(list.some((b:any)=>b.user?.avatarDecoration||b.ai?.avatarDecoration))label+='（含气泡内嵌头像框）';
    }
    result.push({key,label});
  }
  return result;
}
function selectCss(css:string,selection:BeautyShareSelection):string {
  if(selection.css===false) return ['avatar','background'].filter(k=>selection[k]!==false).flatMap(k=>css.match(block(k))||[]).join('\n');
  for(const key of ['avatar','background'])if(selection[key]===false)css=css.replace(block(key),'');
  return selection.sound===false?stripSound(css):css;
}
/** Only structured parts / explicitly marked CSS blocks can be split reliably.
 * Arbitrary handwritten CSS remains one selectable unit, never guessed apart.
 * keepAppWidget：只有套用预设（mergeAppliedTheme）传，判中的 App 自带组件留下；往外带时不传，全去掉。 */
export function selectBeautyShareContents(value:unknown,selection:BeautyShareSelection=DEFAULT_SHARE_SELECTION,keepAppWidget?:(id:string)=>boolean):any {
  const pack=structuredClone(value) as any;
  const parts=partsOf(pack), embeddedSound=parseWhiteboxSound(parts.css);
  if(pack?.type==='sully_appearance_preset'){
    // 自定义 App 的图标条目是本机装了什么，不随预设出去；套用预设时也不认预设里的（本机自己的由 mergeAppliedTheme 接回）。
    // App 自带的组件往外带时全去；套用时只留本机装着、还登记着的（外来预设在进本机时已经去掉，见 incomingAppearanceTheme）
    if(pack.theme&&typeof pack.theme==='object'){
      pack.theme=withCleanHomeShortcuts(keepAppWidget?withoutCustomAppWidgets(withoutCustomAppIcons(pack.theme),keepAppWidget):withoutCustomAppEntries(pack.theme));
      delete pack.theme.chatWhiteboxBackground;
    }
    if(selection.icons===false)delete pack.customIcons;
    // 照片是用户自己的，分享出去就收不回来，所以要明确勾选才带；没勾时组件留在桌面上，领取的人看到的是「没图」的占位
    if(selection.photos!==true)for(const config of photoConfigs(pack.theme))delete config.image;
    // 不带模板时，用这些模板的组件连同它们的位置一起去掉，不留下画不出来的格子
    if(selection.templates===false){for(const item of templatesOf(pack.theme))Object.assign(pack.theme,removeCustomWidgetPatch(pack.theme,item.id));delete pack.theme.launcherCustomWidgets;}
    if(selection.widgetCss===false)delete pack.theme.launcherWidgetCss;
    if(selection.systemCss===false)delete pack.theme.systemCustomCss;
    if(selection.desktop===false)for(const field of desktopFields)delete pack.theme[field];
    if(selection.layout===false){delete pack.chatLayout;for(const key of Object.keys(pack.theme))if(isLayout(key))delete pack.theme[key];}
    for(const [key,field] of Object.entries(appearanceParts))if(key!=='css'&&selection[key]===false)delete pack.theme[field];
    if(selection.background===false)delete pack.theme.chatBackgroundStyle;
    if(selection.bubbles===false){delete pack.chatThemes;delete pack.theme.chatDefaultBubbleStyle;}
    if(typeof parts.css==='string'){
      const css=selectCss(parts.css,selection);if(css.trim())pack.theme.chatChromeCustomCss=css;else delete pack.theme.chatChromeCustomCss;
    }
    if(selection.css===false&&selection.sound!==false&&embeddedSound)pack.theme.chatSound=embeddedSound;
  }else if(pack?.format==='sullyos-chat-decoration'){
    for(const key of Object.keys(pack.parts))if(key!=='css'&&selection[key]===false)delete pack.parts[key];
    if(typeof parts.css==='string'){
      const css=selectCss(parts.css,selection);if(css.trim())pack.parts.css=css;else delete pack.parts.css;
    }
    if(selection.css===false&&selection.sound!==false&&embeddedSound&&pack.parts.sound===undefined)pack.parts.sound=embeddedSound;
  }
  return pack;
}
/**
 * 「按内容应用外观预设」「按内容导出外观预设」的统计属性，取值都是这里写死的字面量。
 * 只报有没有取消过勾选、桌面这一项换没换、照片带没带；勾了哪些别的、预设里是什么都不出去。
 */
export function presetSelectionAnalytics(value:unknown,selection:BeautyShareSelection,mode:'apply'|'share'):Record<string,string> {
  const contents=beautyShareContents(value),off=(key:string)=>selection[key]===false;
  const partial=contents.some(item=>!item.required&&!(mode==='share'&&item.optIn)&&off(item.key));
  if(mode==='apply')return {范围:partial?'部分':'全部',桌面布局与组件:off('desktop')?'保留本机的':'换成预设的'};
  const photos=contents.some(item=>item.key==='photos');
  return {范围:partial?'部分':'全部',照片:!photos?'没有照片':selection.photos===true&&!off('desktop')?'带':'不带'};
}
/**
 * 应用外观预设时算出最终主题：勾选的部分用预设的，取消勾选的部分保留本机现有的。
 * 预设里本来就没有的部分不在勾选项里，照旧跟着预设整份替换；系统样式和特殊皮肤的快捷入口、组件页例外，沿用本机的。
 * 自制组件模板是本机的模板库，只往里加（同 id 的换成预设里的），应用预设不会删掉本机已有的模板。
 * keepAppWidget 判断预设里的 App 自带组件还有没有主人（本机装着、还登记着，见 customAppWidgetKeeper），有主人的照预设原样恢复；
 * 不传时一个都不留。
 */
export function mergeAppliedTheme(preset:any,local:any,selection:BeautyShareSelection=DEFAULT_SHARE_SELECTION,keepAppWidget:(id:string)=>boolean=()=>false):any {
  const off=(key:string)=>selection[key]===false;
  // 应用方向照片默认带上，只有明确取消才去掉
  const theme=selectBeautyShareContents({type:'sully_appearance_preset',theme:preset},{...selection,photos:!off('photos')},keepAppWidget).theme;
  const keep=(field:string)=>{if(local?.[field]===undefined)delete theme[field];else theme[field]=local[field];};
  for(const [key,field] of Object.entries(appearanceParts))if(key!=='css'&&off(key))keep(field);
  if(off('background'))keep('chatBackgroundStyle');
  if(off('background')&&off('css'))keep('chatWhiteboxBackground');
  if(off('bubbles'))keep('chatDefaultBubbleStyle');
  if(off('layout'))for(const key of Object.keys(local||{}))if(isLayout(key))keep(key);
  if(off('widgetCss'))keep('launcherWidgetCss');
  // 预设里没有系统样式（功能上线前存的都没有）时沿用本机的：整段手写的 CSS 不能不声不响地没了。预设写了空的才算清掉。
  if(off('systemCss')||typeof theme.systemCustomCss!=='string'){
    if(typeof local?.systemCustomCss==='string')theme.systemCustomCss=local.systemCustomCss;else delete theme.systemCustomCss;
  }
  if(off('desktop'))for(const field of desktopFields)keep(field);
  else if(theme.launcherLayouts)theme.launcherLayouts=carryCustomAppEntries(theme.launcherLayouts,local?.launcherLayouts);
  // 旧预设不含特殊皮肤的快捷入口和组件页，沿用本机设置。
  if(!theme.homeShortcuts)keep('homeShortcuts');
  if(!theme.homeWidgetPage)keep('homeWidgetPage');
  if(['css','avatar','background','sound'].some(off)){
    // 白框 CSS 里的正文、头像框块、背景块、提示音声明各自按勾选取：预设那边已经去掉了没勾的，本机这边只留没勾的
    const localCss=typeof local?.chatChromeCustomCss==='string'?local.chatChromeCustomCss:'';
    const kept=selectCss(localCss,{css:off('css'),avatar:off('avatar'),background:off('background'),sound:off('sound')});
    const css=(off('css')?[kept,theme.chatChromeCustomCss]:[theme.chatChromeCustomCss,kept]).filter(part=>typeof part==='string'&&part.trim()).join('\n');
    if(css)theme.chatChromeCustomCss=css;else delete theme.chatChromeCustomCss;
    // 本机的提示音写在白框正文里时（它优先于单独存的那份），正文换成预设的之后要另存，不然就跟着正文一起没了
    const localSound=parseWhiteboxSound(localCss);
    if(off('sound')&&!off('css')&&localSound)theme.chatSound=localSound;
  }
  const templates=new Map<string,any>([...templatesOf(local),...templatesOf(theme)].map(item=>[item.id,item]));
  if(templates.size)theme.launcherCustomWidgets=[...templates.values()];else delete theme.launcherCustomWidgets;
  return theme;
}

/**
 * 外来的外观预设（别人分享的、文件导入的、用码领取的、装扮库里装的、投稿更新下来的）进本机时的主题：
 * 去掉夹带的 App 自带组件，连实例带两个方向的坐标，组件页里的也去，再清理特殊皮肤快捷入口。
 * 别人的 App 组件在本机没有意义，进门时就去掉，套用时不用再分辨预设是不是自己存的。
 */
export function incomingAppearanceTheme(theme:any):any {
  return withCleanHomeShortcuts(theme&&typeof theme==='object'?withoutCustomAppWidgets(theme):theme);
}
