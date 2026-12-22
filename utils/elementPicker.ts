// 「选择元素」的纯逻辑：从点到的 DOM 元素算出稳定名字、上下层、候选选择器和提示。不依赖 React，不改 DOM。
// 用法、规则和取舍见 docs/beauty-element-picker.md。
import {CHAT_PREVIEW_SCENES} from './chatPreviewFixtures';
import {describeChatClass} from './chatWhitebox';
import {compactCssImages} from './cssImagePlaceholders';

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

// 预览场景里没有同名场景、或场景名只说了其中一种的卡片
const CARD_KIND_LABELS:Record<string,string>={score_card:'成绩与纪念',call_card:'通话回忆',sully_help_card:'使用帮助'};
// 桌宠发来的卡片也存成 score_card，预览场景里没有样例
const PET_CARD_LABELS=new Map([['pet_sticker_pack','桌宠表情'],['pet_postcard','桌宠旅行'],['pet_view_card','桌宠观察']]);
export function describeCardKind(kind:string,variant=''):string|undefined{
  const name=(kind==='score_card'&&(CHAT_PREVIEW_SCENES.find(scene=>scene.id!=='all'&&variant&&scene.messages.some(message=>message.metadata?.scoreCard?.type===variant))?.label||PET_CARD_LABELS.get(variant)))
    ||(Object.prototype.hasOwnProperty.call(CARD_KIND_LABELS,kind)?CARD_KIND_LABELS[kind]:undefined)||CHAT_PREVIEW_SCENES.find(scene=>scene.id===kind)?.label.split(' · ')[0];
  return name&&(name.endsWith('卡片')?name:`${name}卡片`);
}

const CHAT_NAMES:PickNameSource={
  describe:describeChatClass,
  rank:name=>/-(?:group-first|group-last|tail-visible|tail-hidden|module)$/.test(name)?0
    // 通用卡片名在各种卡片间共用，元素另有专属名字时用专属的
    :/^sully-chat-card(?:-|$)/.test(name)?1:2,
  narrow(element,name,label){
    const candidates:PickCandidate[]=[];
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
export const PICK_NAME_SOURCES:PickNameSource[]=[CHAT_NAMES];

function nameOf(element:Element){
  let best:{name:string;label:string;source:PickNameSource;score:number[]}|undefined;
  for(const name of element.classList)for(const source of PICK_NAME_SOURCES){
    const label=source.describe(name);
    if(!label)continue;
    const score=[source.rank(name),name.split('-').length];
    if(!best||score[0]>best.score[0]||(score[0]===best.score[0]&&score[1]>=best.score[1]))best={name,label,source,score};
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
export const TAP_THROUGH_NAMES=['sully-chat-avatar-frame','sully-chat-timestamp-slot','sully-chat-avatar-timestamp','sully-emoji-thumb','sully-chat-card-badge'];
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
  const found=element&&nameOf(element);
  if(!element||!found)return {element:null,className:'',title:'',candidates:[],notices:[...notices,'此处暂无可用于美化的名称']};
  const {name,label,source}=found;
  const under=point&&pickUnder(tapped,point),underName=under&&nameOf(under);
  if(underName)notices.push(`再次点按可选择下方的「${underName.label}」`);
  // 点在按钮的图标上时，选中按钮就是用户要的，不用提示
  if(element!==tapped&&!tapped.closest('svg'))notices.push(`此元素没有独立名称，已选中所在的「${label}」`);
  const {candidates:narrow,suffix}=source.narrow(element,name,label);
  const candidates=[{selector:`.${name}`,label:narrow.length?`所有${label}`:label},...narrow].filter(item=>scope.test(item.selector)).slice(0,3);
  if(!candidates.length)notices.push(`此元素不在${scope.name}样式的可用范围内`);
  const style=(element as HTMLElement).style;
  if(style&&(style.color||style.background||style.backgroundColor||style.backgroundImage))notices.push('此元素的颜色写在元素上，覆盖时需加 !important');
  if((element.getRootNode() as Partial<ShadowRoot>).host)notices.push('此元素位于预览中，实际效果以聊天界面为准');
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
