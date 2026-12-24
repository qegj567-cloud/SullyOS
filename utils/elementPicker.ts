// 「选择元素」的纯逻辑：从点到的 DOM 元素算出稳定名字、上下层、候选选择器和提示。不依赖 React，不改 DOM。
// 用法、规则和取舍见 docs/beauty-element-picker.md。
import {HIDDEN_APP_NAMES,INSTALLED_APPS} from '../constants';
import {CHAT_PREVIEW_SCENES} from './chatPreviewFixtures';
import {describeProfileClass} from './chatProfileAppearance';
import {CHAT_ACTIONS,CHAT_DIALOGS,CHAT_DIALOG_ITEMS,CHAT_STRIPS,PILLS,SELECTION_ACTIONS,describeChatClass} from './chatWhitebox';
import {compactCssImages} from './cssImagePlaceholders';
import {getInstalledCustomAppsSnapshot} from './customApps/installed';
import {describeJournalClass} from './journalAppearance';
import {CUSTOM_APP_ENTRY_PREFIX} from './launcherLayout';
import {BUILTIN_WIDGET_KINDS} from './launcherWidgetKinds';
import {describeScheduleClass} from './scheduleAppearance';
import {describeSystemClass} from './systemBeautyNames';

export interface PickCandidate {selector:string;label:string}
/** 作用域检查沿用各编辑器自己的那一份，见 decorationWorkshop.ts 的 workshopScope。 */
export interface PickScope {name:string;test:(selector:string)=>boolean}
export interface PickResult {
  /** 实际选中的元素；祖先链上没有任何名字时为 null。 */
  element:Element|null;
  className:string;
  title:string;
  /** 从宽到窄，面板默认选中最后一条；为空时不能「使用」。 */
  candidates:PickCandidate[];
  notices:string[];
}

/** 一套稳定名字的来源。要支持新的界面，在 PICK_NAME_SOURCES 里追加一项，拾取器其余部分不用改。 */
export interface PickNameSource {
  /** 类名（不带点）的中文说明，没有登记返回 undefined。 */
  describe:(className:string)=>string|undefined;
  /** 同一元素带多个登记类名时取分高的；同分取段数多的，再同取写在后面的。 */
  rank:(className:string)=>number;
  /** 比「.类名」更窄的写法，从宽到窄。suffix 接在标题后面，说明元素在哪里。 */
  narrow:(element:Element,className:string,label:string)=>{candidates:PickCandidate[];suffix?:string};
}

// 预览场景里没有同名场景、场景名只说了其中一种，或样例只在部分构建里有的卡片（备份带来的旧卡片仍要有名字）
const CARD_KIND_LABELS:Record<string,string>={score_card:'成绩与纪念',call_card:'通话回忆',sully_help_card:'使用帮助',app_shortcut_card:'应用快捷方式'};
// 桌宠发来的卡片也存成 score_card，预览场景里没有样例
const PET_CARD_LABELS=new Map([['pet_sticker_pack','桌宠表情'],['pet_postcard','桌宠旅行'],['pet_view_card','桌宠观察']]);
export function describeCardKind(kind:string,variant=''):string|undefined{
  const name=(kind==='score_card'&&(CHAT_PREVIEW_SCENES.find(scene=>scene.id!=='all'&&variant&&scene.messages.some(message=>message.metadata?.scoreCard?.type===variant))?.label||PET_CARD_LABELS.get(variant)))
    ||(Object.prototype.hasOwnProperty.call(CARD_KIND_LABELS,kind)?CARD_KIND_LABELS[kind]:undefined)||CHAT_PREVIEW_SCENES.find(scene=>scene.id===kind)?.label.split(' · ')[0];
  return name&&(name.endsWith('卡片')?name:`${name}卡片`);
}

const labelIn=(labels:Record<string,string>,id:string)=>Object.prototype.hasOwnProperty.call(labels,id)?labels[id]:undefined;
const TOAST_LABELS:Record<string,string>={success:'成功',error:'失败',info:'普通'};
/** 弹窗、提示条、胶囊在各处共用一套部件名，用外框上的标识收窄到点到的那一个。 */
const FRAMES=[
  {names:/^sully-chat-(?:dialog(?:-|$)|generation$)/,part:/^弹窗/,attribute:'data-chat-dialog',root:'sully-chat-dialog',where:(id:string)=>labelIn(CHAT_DIALOGS,id)&&`「${labelIn(CHAT_DIALOGS,id)}」弹窗`},
  {names:/^sully-chat-strip(?:-|$)/,part:/^聊天提示条/,attribute:'data-chat-strip',root:'sully-chat-strip',where:(id:string)=>labelIn(CHAT_STRIPS,id)&&`「${labelIn(CHAT_STRIPS,id)}」提示条`},
  {names:/^sully-pill(?:-|$)/,part:/^状态胶囊/,attribute:'data-pill',root:'sully-pill',where:(id:string)=>labelIn(PILLS,id)&&`「${labelIn(PILLS,id)}」胶囊`},
  {names:/^sully-toast(?:-|$)/,part:/^浮动提示/,attribute:'data-toast',root:'sully-toast',where:(id:string)=>labelIn(TOAST_LABELS,id)&&`${labelIn(TOAST_LABELS,id)}提示`},
];
/** 这两个弹窗的内部还会再开一个弹窗，只按外层标识收窄会连里面那个一起改。 */
const NESTED_DIALOGS:Record<string,string>={schedule:'schedule-item','subtitle-settings':'subtitle-save'};
function narrowInFrame(element:Element,name:string,label:string){
  const frame=FRAMES.find(item=>item.names.test(name)),host=frame&&element.closest(`[${frame.attribute}]`);
  const id=host?.getAttribute(frame!.attribute)||'',where=frame?.where(id);
  if(!frame||!host||!where)return null;
  const within=`[${frame.attribute}="${id}"]`,scope=`.${frame.root}${within}`,only=`仅${where}`;
  const nested=frame.root==='sully-chat-dialog'&&labelIn(NESTED_DIALOGS,id),outside=nested?`:not([data-chat-dialog="${nested}"] *)`:'';
  // 遮罩和弹窗整体是并列的两个元素，标识各带一份
  const candidates:PickCandidate[]=[host===element?{selector:`.${name}${within}`,label:name===frame.root?only:`${only}的${label.replace(frame.part,'')}`}
    :{selector:`${scope} .${name}${outside}`,label:`${only}的${label.replace(frame.part,'')}`}];
  // 菜单里每个按钮不同类，图标跟着所在的按钮走
  const item=/^sully-chat-dialog-(?:item(?:-title|-desc)?|icon)$/.test(name)?element.closest('[data-chat-dialog-item]'):null;
  const itemLabel=item&&labelIn(CHAT_DIALOG_ITEMS,item.getAttribute('data-chat-dialog-item')||'');
  if(item&&itemLabel){
    const own=`[data-chat-dialog-item="${item.getAttribute('data-chat-dialog-item')}"]`;
    candidates.push(item===element?{selector:`${scope} .${name}${own}`,label:`仅「${itemLabel}」按钮`}:{selector:`${scope} ${own} .${name}`,label:`仅「${itemLabel}」按钮的${label.replace(/^弹窗(?:条目)?/,'')}`});
  }else if(element.getAttribute('data-selected')==='true')candidates.push({selector:`${scope} .${name}[data-selected="true"]${outside}`,label:`${only}中选中的${label.replace(frame.part,'')}`});
  return {candidates};
}

const CHAT_NAMES:PickNameSource={
  describe:describeChatClass,
  rank:name=>/-(?:group-first|group-last|tail-visible|tail-hidden|module)$/.test(name)?0
    // 通用卡片名在各种卡片间共用，元素另有专属名字时用专属的
    :/^sully-chat-card(?:-|$)/.test(name)?1:2,
  narrow(element,name,label){
    const framed=narrowInFrame(element,name,label);
    if(framed)return framed;
    const candidates:PickCandidate[]=[];
    if(name==='sully-chat-selection-action'){
      const id=element.getAttribute('data-selection-action')||'',own=labelIn(SELECTION_ACTIONS,id);
      return {candidates:own?[{selector:`.${name}[data-selection-action="${id}"]`,label:`仅「${own}」按钮`}]:[]};
    }
    if(name==='sully-chat-selection-check'&&element.getAttribute('data-selected')==='true')return {candidates:[{selector:`.${name}[data-selected="true"]`,label:'仅已勾选的圆圈'}]};
    if(/^sully-chat-forward-/.test(name)){
      const row=element.closest('.sully-chat-forward-message'),role=row?.getAttribute('data-role');
      if(!row||(role!=='user'&&role!=='assistant'))return {candidates:[]};
      const side=`.sully-chat-forward-message[data-role="${role}"]`,who=role==='user'?'用户':'对方';// 展开页里另一侧可能是多个角色
      return {candidates:[{selector:row===element?side:`${side} .${name}`,label:`仅${who}一侧的${label}`}]};
    }
    const button=/^sully-chat-(?:action(?:-icon|-label)?|badge-dot)$/.test(name)?element.closest('[data-chat-action]'):null;
    const action=button?.getAttribute('data-chat-action')||'';
    if(button&&Object.prototype.hasOwnProperty.call(CHAT_ACTIONS,action)){
      const only=`仅「${CHAT_ACTIONS[action as keyof typeof CHAT_ACTIONS]}」按钮`;
      candidates.push(button===element?{selector:`.${name}[data-chat-action="${action}"]`,label:only}
        :{selector:`.sully-chat-root [data-chat-action="${action}"] .${name}`,label:`${only}的${label.replace(/^加号功能/,'')}`});
      return {candidates};
    }
    if(/^sully-(?:chat-card|html)(?:-|$)/.test(name)){
      const card=element.closest('[data-card-kind]');
      const kind=card?.getAttribute('data-card-kind')||'',variant=card?.getAttribute('data-card-variant')||'';
      const kindLabel=describeCardKind(kind);
      if(card&&kindLabel){
        const only=(where:string)=>`仅${/^\w/.test(where)?' ':''}${where}`;
        const add=(attributes:string,where:string)=>candidates.push(card===element
          ?{selector:`.${name}${attributes}`,label:only(where)}
          // 不写死 .sully-chat-card：契约票根和通话回忆卡的外层没有这个类名
          :{selector:`.sully-chat-root ${attributes} .${name}`,label:`${only(where)}的${label.replace(/^卡片/,'')}`});
        add(`[data-card-kind="${kind}"]`,kindLabel);
        const variantLabel=kind==='score_card'&&/^[\w-]+$/.test(variant)?describeCardKind(kind,variant):undefined;
        if(variantLabel&&variantLabel!==kindLabel)add(`[data-card-kind="${kind}"][data-card-variant="${variant}"]`,variantLabel);
        return {candidates,suffix:variantLabel||kindLabel};
      }
    }
    if(!/-(?:user|ai)$/.test(name))for(const [prefix,where] of [['sully-chat-message','消息'],['sully-bubble','气泡']]){
      const side=element.parentElement?.closest(`.${prefix}-user,.${prefix}-ai`);
      if(!side)continue;
      const who=side.classList.contains(`${prefix}-user`)?'user':'ai';
      candidates.push({selector:`.${prefix}-${who} .${name}`,label:`仅${who==='user'?'用户':'角色'}${where}中的${label}`});
    }
    return {candidates};
  },
};
const appNameOf=(id:string)=>INSTALLED_APPS.find(app=>app.id===id)?.name??HIDDEN_APP_NAMES[id as keyof typeof HIDDEN_APP_NAMES]
  ??(id.startsWith(CUSTOM_APP_ENTRY_PREFIX)?getInstalledCustomAppsSnapshot().apps.find(app=>app.id===id.slice(CUSTOM_APP_ENTRY_PREFIX.length))?.name:undefined)??id;
/** 桌面组件的名字同时在系统清单里；单独成一项，好按组件种类收窄。 */
const WIDGET_NAMES:PickNameSource={
  describe:name=>/^sully-widget(?:-|$)/.test(name)?describeSystemClass(name):undefined,
  rank:()=>3,// 组件外框同时带系统清单里的 launcher-widget-face，用组件自己的名字
  narrow(element,name,label){
    const widget=element.closest('.sully-widget'),kind=widget?.getAttribute('data-widget-kind')||'';
    if(!widget||!Object.prototype.hasOwnProperty.call(BUILTIN_WIDGET_KINDS,kind))return {candidates:[]};
    const only=`仅「${BUILTIN_WIDGET_KINDS[kind].name}」组件`,selector=`.sully-widget[data-widget-kind="${kind}"]`;
    return {candidates:[widget===element?{selector,label:only}:{selector:`${selector} .${name}`,label:`${only}的${label.replace(/^组件/,'')}`}]};
  },
};
const SYSTEM_NAMES:PickNameSource={
  describe:name=>WIDGET_NAMES.describe(name)?undefined:describeSystemClass(name),
  rank:name=>/^launcher-(?:editing|edit-item|drop-slot|dock-drop)$/.test(name)?0:2,
  narrow(element,name,label){
    if(name==='sully-launcher-dot'&&element.getAttribute('data-active')==='true')return {candidates:[{selector:`.${name}[data-active="true"]`,label:'仅当前页的圆点'}]};
    const item=/^(?:sully-app-icon(?:-|$)|sully-dock-item$|launcher-cell-app$)/.test(name)?element.closest('[data-launcher-item]'):null,id=item?.getAttribute('data-launcher-item')||'';
    // 组件条目（自带 App 名字的自定义 App 组件）不按应用收窄
    if(!item||!/^[\w:.-]+$/.test(id)||id.startsWith('widget:'))return {candidates:[]};
    const attribute=`[data-launcher-item="${id}"]`;
    return {candidates:[{selector:item===element?`.${name}${attribute}`:`.launcher-desktop ${attribute} .${name}`,label:`仅「${appNameOf(id)}」的${label.replace(/^应用/,'')}`}]};
  },
};
/** 只有清单和说明的来源。states 是和主名字写在同一元素上的状态类：不单独当名字，作为更窄的一条给出。 */
const listNames=(describe:PickNameSource['describe'],states:RegExp):PickNameSource=>({
  describe,rank:name=>states.test(name)?0:2,
  narrow:(element,name)=>({candidates:[...element.classList].filter(other=>other!==name&&states.test(other)).flatMap(other=>{
    const label=describe(other);
    return label?[{selector:`.${other}`,label:`仅${label}`}]:[];
  })}),
});
// 聊天里的日程修改回执归聊天清单，按消息收窄的写法在那边
const SCHEDULE_NAMES=listNames(name=>/^sully-schedule-change/.test(name)?undefined:describeScheduleClass(name),/^sully-schedule-(?:card|widget|item-current)$/);
const JOURNAL_NAMES=listNames(describeJournalClass,/^sully-journal-(?:select|calendar|write|designed|theme-(?!art)[a-z]+|tab-active|paper-(?:user|char)|spread-(?:user|char)|theme-art-[a-z]+)$/);
const PROFILE_NAMES=listNames(describeProfileClass,/^chat-profile-(?:current)$/);
export const PICK_NAME_SOURCES:PickNameSource[]=[CHAT_NAMES,PROFILE_NAMES,SCHEDULE_NAMES,JOURNAL_NAMES,WIDGET_NAMES,SYSTEM_NAMES];

const candidatesOf=(source:PickNameSource,element:Element,name:string,label:string)=>{
  const {candidates:narrow,suffix}=source.narrow(element,name,label);
  return {candidates:[{selector:`.${name}`,label:narrow.length?`所有${label}`:label},...narrow],suffix};
};
/** 传 scope 时先用出发的编辑器写得了的名字：同一元素可能带着两套清单里的类名。 */
function nameOf(element:Element,scope?:PickScope){
  let best:{name:string;label:string;source:PickNameSource;score:number[]}|undefined;
  for(const name of element.classList)for(const source of PICK_NAME_SOURCES){
    const label=source.describe(name);
    if(!label)continue;
    const usable=!!scope&&candidatesOf(source,element,name,label).candidates.some(item=>scope.test(item.selector));
    const score=[Number(usable),source.rank(name),name.split('-').length];
    const at=best?score.findIndex((value,index)=>value!==best!.score[index]):0;
    if(!best||at<0||score[at]>best.score[at])best={name,label,source,score};
  }
  return best;
}
/** 祖先要能穿出 Shadow DOM（装扮预览、外挂字幕）。 */
const parentOf=(element:Element):Element|null=>element.parentElement??(element.getRootNode() as Partial<ShadowRoot>).host??null;
const nearestNamed=(element:Element|null)=>{while(element&&!nameOf(element))element=parentOf(element);return element;};

export const pickUp=(element:Element)=>nearestNamed(parentOf(element));
/** 下一层优先回到最初点到的位置，其次取点按位置下面的，都没有时取第一个。 */
export function pickDown(element:Element,tapped:Element,point:{x:number;y:number}):Element|null{
  const inside=[...element.querySelectorAll('[class]')].filter(node=>nameOf(node)&&pickUp(node)===element);
  return inside.find(node=>node.contains(tapped))
    ??inside.find(node=>rectHas(node,point))
    ??inside[0]??null;
}
function rectHas(element:Element,{x,y}:{x:number;y:number}){
  const rect=element.getBoundingClientRect();
  return x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom;
}

/**
 * 登记过、但平时让点按穿过去的元素（贴在别的元素上面的装饰和时间）。选择状态下放行，否则怎么点都选不到。
 * 给这类元素登记新名字时一起加进来；有测试按源码核对。
 */
export const TAP_THROUGH_NAMES=['sully-chat-avatar-frame','sully-chat-timestamp-slot','sully-chat-avatar-timestamp','sully-emoji-thumb','sully-chat-card-badge',
  'sully-chat-token','sully-chat-task-badge','sully-toast','sully-pill',
  'sully-statusbar','sully-launcher-dots','sully-launcher-dot','sully-launcher-sticker','sully-app-icon-image','sully-app-icon-badge',
  'sully-mini-player-state','sully-mini-player-cover','sully-statusbar-model-badge'];
/** 盖在应用上面的只在能写它们的编辑器里放行：状态栏盖在各应用顶栏上方，从白框出发时放行会挡住顶栏；提示和胶囊反过来，只对白框放行。 */
export const tapThroughNames=(scope:PickScope)=>TAP_THROUGH_NAMES.filter(name=>!describeSystemClass(name)&&!/^sully-(?:toast|pill)$/.test(name)||scope.test(`.${name}`));
/** 放行之后，被它们盖住的元素（头像框下面的头像图片）反而点不到了，由此取得。 */
export function pickUnder(tapped:Element,{x,y}:{x:number;y:number}):Element|null{
  if(!TAP_THROUGH_NAMES.some(name=>tapped.classList.contains(name)))return null;
  const parent=pickUp(tapped);
  for(const node of (tapped.getRootNode() as Partial<Document>).elementsFromPoint?.(x,y)??[]){
    const named=nearestNamed(node);
    if(named&&!named.contains(tapped)&&pickUp(named)===parent)return named;
  }
  return null;
}

/** tapped 是点到的元素（或上下层切换后的元素）；point 只在点按时传，用来认出点在内嵌网页上。 */
export function resolvePick(tapped:Element,scope:PickScope,point?:{x:number;y:number}):PickResult{
  const notices:string[]=[];
  if(tapped.tagName==='CANVAS')notices.push('画布中的内容无法选择');
  // 选择状态下 iframe 不接收点按，点到的是它外面那层
  if(point&&[...tapped.querySelectorAll('iframe')].some(frame=>rectHas(frame,point)))notices.push('内嵌网页中的内容无法选择');
  const element=nearestNamed(tapped);
  const found=element&&nameOf(element,scope);
  if(!element||!found)return {element:null,className:'',title:'',candidates:[],notices:[...notices,'此处暂无可用于美化的名称']};
  const {name,label,source}=found;
  const under=point&&pickUnder(tapped,point),underName=under&&nameOf(under);
  if(underName)notices.push(`再次点按可选择下方的「${underName.label}」`);
  // 点在按钮的图标上时，选中按钮就是用户要的，不用提示
  if(element!==tapped&&!tapped.closest('svg'))notices.push(`此元素没有独立名称，已选中所在的「${label}」`);
  const {candidates:all,suffix}=candidatesOf(source,element,name,label);
  const candidates=all.filter(item=>scope.test(item.selector)).slice(0,3);
  if(!candidates.length)notices.push(`此元素不在${scope.name}样式的可用范围内`);
  const style=(element as HTMLElement).style;
  if(style&&(style.color||style.background||style.backgroundColor||style.backgroundImage))notices.push('此元素的颜色写在元素上，覆盖时需加 !important');
  if((element.getRootNode() as Partial<ShadowRoot>).host)notices.push(`此元素位于预览中，实际效果以${source===SYSTEM_NAMES||source===WIDGET_NAMES?'桌面':'聊天界面'}为准`);
  return {element,className:name,title:suffix?`${label} · ${suffix}`:label,candidates,notices};
}

const MAX_HTML=20000,MAX_TEXT=40;
const stripUrl=(url:string)=>/^(?:data|blobref):/i.test(url)?url:url.replace(/[?#].*$/s,'');
/** 给 AI 看的结构：保留标签、类名和内联样式，折叠图片数据、图标路径、内嵌网页和长文字，链接只留地址本身（参数里可能有令牌）。 */
export function compactElementHtml(element:Element):string{
  const copy=element.cloneNode(true) as Element;
  copy.querySelectorAll('style,script').forEach(node=>node.remove());
  copy.querySelectorAll('svg').forEach(node=>node.replaceChildren());
  for(const node of [copy,...copy.querySelectorAll('*')])for(const {name,value} of [...node.attributes]){
    if(name==='srcdoc')node.removeAttribute(name);
    else if(/^(?:href|src|srcset|poster|action|data|xlink:href)$/.test(name))node.setAttribute(name,name==='srcset'?'…':stripUrl(value));
    else if(name==='style')node.setAttribute(name,value.replace(/url\((["']?)(.*?)\1\)/gi,(_,quote,url)=>`url(${quote}${stripUrl(url)}${quote})`));
    else if(name!=='class'&&value.length>MAX_TEXT)node.setAttribute(name,`${value.slice(0,MAX_TEXT)}…`);
  }
  const walker=document.createTreeWalker(copy,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
    const text=walker.currentNode.nodeValue||'';
    if(text.length>MAX_TEXT)walker.currentNode.nodeValue=`${text.slice(0,MAX_TEXT)}…`;
  }
  const html=compactCssImages(copy.outerHTML).text.replace(/data:[\w.+/-]+;base64,[a-z\d+/=]{64,}/gi,'data:…');
  return html.length>MAX_HTML?`${html.slice(0,MAX_HTML)}\n<!-- 其余结构已省略 -->`:html;
}
export function pickForAi({element,title,candidates,notices}:PickResult,scope:PickScope):string{
  return [
    `我正在为 SullyOS 编写${scope.name}样式，需要修改的元素：${title}`,
    `可用选择器：\n${candidates.map(item=>`- ${item.label}：${item.selector}`).join('\n')}`,
    ...(notices.length?[`说明：${notices.join('；')}`]:[]),
    `当前 HTML 结构（长文字和图片已折叠）：\n\`\`\`html\n${element?compactElementHtml(element):''}\n\`\`\``,
    '请使用以上选择器编写 CSS，不要依赖其他工具类名或 nth-child。',
  ].join('\n\n');
}
