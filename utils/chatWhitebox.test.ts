// @vitest-environment jsdom
import {readdirSync,readFileSync} from 'node:fs';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect,vi} from 'vitest';
import {CHAT_PREVIEW_SCENES,CHAT_TYPE_SAMPLES} from './chatPreviewFixtures';
import {renderChatDecorationSample} from '../components/chat/ChatDecorationSample';
import LuckinCard from '../components/chat/LuckinCard';
import McdCard from '../components/chat/McdCard';
import PetChatCard from '../components/desktopPet/PetChatCard';
import Modal from '../components/os/Modal';
import StickerDeliveryCard from '../components/desktopPet/StickerDeliveryCard';
import {CHAT_ACTIONS,CHAT_CARD_KINDS,CHAT_DIALOGS,CHAT_DIALOG_ITEMS,CHAT_STRIPS,PILLS,SELECTION_ACTIONS,TOASTS,WHITEBOX_AI_PROMPT,WHITEBOX_SCOPE_REGEX,WHITEBOX_SCOPE_HINT,WHITEBOX_SELECTOR_GROUPS,describeChatClass} from './chatWhitebox';
import {BEAUTY_VALUES_SNAPSHOT} from './beautyNamesSnapshot';
import {validateScopedCss} from './scopedCss';
import {BUILTIN_WHITEBOX_PRESETS} from './builtinWhitebox';
import {validateDecoration,decorationPatches} from './chatDecoration';
import {resolvePsycheAppearance} from './psycheAppearance';
import type {CharacterProfile,OSTheme} from '../types';

const preset={format:'sullyos-chat-decoration',version:1,name:'完整白框',parts:{css:'.sully-psyche-card{color:rebeccapurple!important}',psyche:{styleId:'whisper',customCss:''}}};
const listed=new Set(WHITEBOX_SELECTOR_GROUPS.flatMap(group=>[...group.selectors]).flatMap(selector=>selector.match(/\.[\w-]+/g)||[]).map(name=>name.slice(1)));
// 稳定类名的前缀。契约票根和七夕卡沿用自己的前缀，双下划线属于名字的一部分
const STABLE_NAME=/(?:^|[^\w.-])((?:sully-(?:chat|bubble|voice-bar|psyche|html|emoji|collaboration-file|schedule-change|toast|pill)|tc-chat-ticket|qixi-chat-card)(?:[-_][a-z_-]*[a-z])?)(?![\w-])/g;
/** 源码里写进 className 的稳定类名。先去掉注释，只在注释里提到的不算；前面带点的是样式里的选择器，也不算。 */
const used=new Set(['components','apps'].flatMap(dir=>(readdirSync(dir,{recursive:true}) as string[]).filter(file=>file.endsWith('.tsx')).flatMap(file=>{
 const source=readFileSync(`${dir}/${file}`,'utf8');
 if(!source.match(STABLE_NAME))return [];
 const {outputText}=ts.transpileModule(source,{compilerOptions:{removeComments:true,jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ESNext}});
 return [...outputText.matchAll(STABLE_NAME)].map(match=>match[1]);
})));
/** 源码里有、但不推荐给作者的名字。 */
const UNLISTED:Record<string,string>={
 'sully-emoji-suggestions':'sully-chat-emoji-suggestions 的旧别名，保留给已发布的美化',
 'sully-chat-prose':'气泡译文的字体挂钩，只供 utils/fontLibrary.ts 使用，不作为美化名称公开',
};

/** 每种样例卡片必须带的部件；带点的是专属类名。少一个就等于用户点不到那处文字。 */
const CARD_MUST_HAVE:Record<string,string>={
 friend_feed_share_card:'header subtitle desc value body label item note',
 friend_feed_card:'header icon title action desc item label',
 collaboration_file:'badge footer .sully-collaboration-file-name',
 social_card:'title body avatar subtitle desc footer source',
 social_profile_card:'body header avatar title subtitle desc item value label footer source',
 chat_forward:'header icon title body item footer note action',
 xhs_card:'label body title desc avatar subtitle value footer source action',
 score_card:'icon title body note desc footer',
 music_card:'header avatar icon label desc cover body title subtitle footer source',
 mcd_card:'header icon label title desc footer',
 luckin_card:'header icon label title desc footer',
 news_card:'header label time source body title desc footer note',
 vr_card:'header icon label title time body desc quote footer note source',
 trpg_card:'header icon label title body item subtitle footer note source',
 novel_card:'header icon label title body item desc footer note source',
 world_card:'header icon label title time body subtitle desc badge quote footer note source',
 sim_card:'header icon label title time body badge desc subtitle footer note source',
 year_review_card:'cover body title subtitle note',
 phone_card:'header icon label title time body desc footer note source',
 webpage_card:'body source title note',
 theater_card:'header icon label title time body item desc footer note badge',
 room_card:'header icon label time body desc',
 life_card:'body header icon title subtitle footer',
 group_topic_card:'header icon label title body desc footer note value',
 app_shortcut_card:'body header icon title subtitle item label value action',
 quiz_card:'value note body title subtitle footer',
 guidebook_card:'header avatar label title value body quote item desc footer source',
 whiteday_card:'header avatar label title value badge body quote footer source',
 like520_card:'cover title footer time subtitle action badge',
 lifesim_reset_card:'header avatar label title body subtitle desc note value footer source',
 diary_card:'header avatar label title time item subtitle desc footer note source',
 invite_card:'body header icon label title quote action',
 call_card:'header avatar title subtitle quote',
 contract_card:'.tc-chat-ticket-title .tc-chat-ticket-brand .tc-chat-ticket-badge .tc-chat-ticket-meta .tc-chat-ticket-foot',
 qixi_event_card:'.qixi-chat-card__title .qixi-chat-card__eyebrow .qixi-chat-card__summary .qixi-chat-card__footer',
};

describe('stable class names',()=>{
 it('finds every listed class in the source, with a Chinese label and an accepted scope',()=>{
  for(const name of listed){
   expect(used.has(name),`${name} 在 components/ 和 apps/ 里找不到`).toBe(true);
   expect(describeChatClass(name),`${name} 缺中文说明`).toMatch(/[\u4e00-\u9fff]/);
   expect('.'+name).toMatch(WHITEBOX_SCOPE_REGEX);
   expect(WHITEBOX_AI_PROMPT).toContain('.'+name);
  }
  expect(describeChatClass('.sully-chat-card-title')).toBe('卡片标题');
  expect(describeChatClass('rounded-2xl')).toBeUndefined();
 });
 it('lists every stable class used in components and apps',()=>{
  expect([...used].filter(name=>!listed.has(name)&&!Object.hasOwn(UNLISTED,name))).toEqual([]);
  for(const name of Object.keys(UNLISTED))expect(used.has(name),`${name} 已不在源码里，请移除例外`).toBe(true);
 });
 it('marks every plus-panel button with a listed action, icon and label',()=>{
  const found=['components/chat/ChatInputArea.tsx','apps/GroupChat.tsx'].flatMap(file=>{
   const source=readFileSync(file,'utf8');
   const ids=[...source.matchAll(/data-chat-action="([\w-]+)"/g)].map(match=>match[1]);
   expect(source.match(/[`"]sully-chat-action(?: |\$)/g),file).toHaveLength(ids.length);
   expect(source.match(/"sully-chat-action-label /g),file).toHaveLength(ids.length);
   expect(source.match(/[`"]sully-chat-action-icon /g),file).toHaveLength(ids.length);
   return ids;
  });
  expect([...new Set(found)].sort()).toEqual(Object.keys(CHAT_ACTIONS).sort());
  for(const id of Object.keys(CHAT_ACTIONS))expect(WHITEBOX_AI_PROMPT).toContain(id);
 });
 it('registers every dialog, menu item, pill, strip and selection button used in the source',()=>{
  const sources=['components','apps'].flatMap(dir=>(readdirSync(dir,{recursive:true}) as string[]).filter(file=>file.endsWith('.tsx')&&!file.includes('.test.')).map(file=>readFileSync(`${dir}/${file}`,'utf8')));
  for(const [pattern,labels] of [
   [/(?:data-chat-dialog|chatDialog)=["']([\w-]+)["']/g,CHAT_DIALOGS],[/data-chat-dialog-item=["']([\w-]+)["']/g,CHAT_DIALOG_ITEMS],[/data-pill=["']([\w-]+)["']/g,PILLS],
   [/data-chat-strip=["']([\w-]+)["']/g,CHAT_STRIPS],[/data-selection-action=["']([\w-]+)["']/g,SELECTION_ACTIONS],
  ] as const){
   const used=new Set(sources.flatMap(source=>[...source.matchAll(pattern)].map(match=>match[1])));
   expect([...used].sort(),String(pattern)).toEqual(Object.keys(labels).sort());
   expect(new Set(Object.values(labels)).size,String(pattern)).toBe(Object.keys(labels).length);
   for(const id of used)expect(WHITEBOX_AI_PROMPT,id).toContain(id);
  }
  // 浮动提示的标识就是提示类型，取值清单由 TOASTS 的类型约束和下面的快照钉住
  expect(sources.filter(source=>source.includes('data-toast=')).flatMap(source=>source.match(/data-toast=\S+/g))).toEqual(['data-toast={toast.type}']);
  expect(WHITEBOX_AI_PROMPT).toContain('data-toast 区分，可取 success 成功、error 失败、info 普通');
  // 拼出来的标识核对不到，也进不了快照。公共 Modal 转交调用方的标识，不算
  expect(sources.filter(source=>!source.includes('const Modal:')).join('\n')).not.toMatch(/(?:data-(?:chat-dialog(?:-item)?|pill|chat-strip|selection-action)|chatDialog)=\{/);
  for(const [attribute,labels] of Object.entries({'data-card-kind':Object.fromEntries(CHAT_CARD_KINDS.map(kind=>[kind,kind])),'data-chat-action':CHAT_ACTIONS,'data-chat-dialog':CHAT_DIALOGS,'data-chat-dialog-item':CHAT_DIALOG_ITEMS,'data-pill':PILLS,'data-chat-strip':CHAT_STRIPS,'data-selection-action':SELECTION_ACTIONS,'data-toast':TOASTS}))
   expect(Object.keys(labels).sort(),`${attribute} 的取值不得改名或删除，新登记的须写进 beautyNamesSnapshot.ts`).toEqual([...BEAUTY_VALUES_SNAPSHOT[attribute]].sort());
 });
 it('passes a dialog id to every shared modal opened inside a chat',()=>{
  // 群聊列表页不加载白框
  const skipped=['创建群聊'];
  const files=['apps/Chat.tsx','apps/GroupChat.tsx','components/voice/DialogueVoicePanel.tsx','components/os/CloudGenSheet.tsx',...(readdirSync('components/chat') as string[]).filter(file=>file.endsWith('.tsx')&&!file.includes('.test.')).map(file=>`components/chat/${file}`)];
  const missing=files.flatMap(file=>readFileSync(file,'utf8').split(/<Modal(?=\s)/).slice(1)
   .filter(rest=>!/^(?:[^>]|=>)*?\bchatDialog=/.test(rest)&&!skipped.some(title=>rest.slice(0,120).includes(title))).map(rest=>`${file}: ${rest.trim().slice(0,60)}`));
  expect(missing).toEqual([]);
 });
 it('names shared modals only when a chat dialog id is passed',()=>{
  const modal=(chatDialog?:keyof typeof CHAT_DIALOGS)=>renderToStaticMarkup(React.createElement(Modal,{isOpen:true,title:'标题',onClose:()=>{},footer:'底部',chatDialog,children:'内容'}));
  const named=modal('settings');
  for(const part of ['backdrop','header','title','close','body','footer'])expect(named).toContain(`sully-chat-dialog-${part}`);
  expect(named.match(/data-chat-dialog="settings"/g)).toHaveLength(2);
  expect(modal()).not.toMatch(/sully-chat|data-chat-dialog/);
  expect(named.replace(/ sully-chat-dialog(?:-[a-z]+)?(?=[ "])| data-chat-dialog="settings"/g,'')).toBe(modal());
 });
 it('names the parts inside every sample card, so no card needs nth-child',()=>{
  const chat=document.createElement('div');
  chat.innerHTML=renderChatDecorationSample(preset,'all').markup;
  const part=(kind:string,name:string)=>chat.querySelector(`[data-card-kind="${kind}"] .sully-chat-card-${name}`)?.textContent;
  expect(part('music_card','title')).toBe('晚风来信');
  expect(part('music_card','subtitle')).toBe('示例歌手');
  expect(part('music_card','source')).toBe('Shizuku Music');
  expect(part('call_card','title')).toContain('通了电话');
  const seen=new Set<string>();
  for(const card of chat.querySelectorAll<HTMLElement>('[data-card-kind]')){
   const kind=card.dataset.cardKind!,variant=card.dataset.cardVariant!;
   expect(CHAT_CARD_KINDS).toContain(kind);
   // 转账有自己的整套类名，HTML 卡片内容在 iframe 里
   if(['transfer','html_card'].includes(kind)||variant==='christmas_event_card')continue;// 圣诞卡是整幅画面，只按子类型整体选中
   const key=kind==='score_card'&&variant?variant:kind;
   seen.add(key);
   expect(CARD_MUST_HAVE[key],`${key} 缺必有部件表`).toBeTruthy();
   for(const part of CARD_MUST_HAVE[key].split(' ')){
    expect(card.querySelector(part.startsWith('.')?part:`.sully-chat-card-${part}`),`${key} 缺 ${part}`).not.toBeNull();
   }
  }
  expect([...seen].sort()).toEqual(Object.keys(CARD_MUST_HAVE).sort());
 });
 it('uses the same part for the same information on compact and full order cards',()=>{
  const card=(node:React.ReactElement)=>{const host=document.createElement('div');host.innerHTML=renderToStaticMarkup(node);return (name:string)=>[...host.querySelectorAll(`.sully-chat-card-${name}`)];};
  const texts=(nodes:Element[])=>nodes.map(node=>node.textContent);
  for(const [Card,brand] of [[LuckinCard,'瑞幸咖啡'],[McdCard,'麦当劳']] as const){
   const cart=card(React.createElement(Card,{toolName:'cart',kind:'cart',cartItems:[{name:'有图',image:'https://example.com/a.png',price:9,qty:1},{name:'无图',qty:2}]}));
   expect(texts(cart('label'))[0]).toBe(brand);
   expect(texts(cart('title'))).toEqual(['想要下单','有图','无图']);
   expect(cart('cover').map(node=>node.tagName)).toEqual(['IMG','SPAN']);
   const order=card(React.createElement(Card,{toolName:'order',kind:'order',result:{orderId:'1',total:20,takeMealCodeInfo:{code:'88'}}}));
   expect(texts(order('label'))).toEqual([brand,'订单','合计',...(Card===LuckinCard?['取餐码']:[])]);
   expect(texts(order('price'))).toEqual(['¥20.00']);
  }
 });
 it('names the cards sent by the desktop pet',()=>{
  const sticker=renderToStaticMarkup(React.createElement(StickerDeliveryCard,{card:{type:'pet_sticker_pack',packId:'1',charName:'示例角色',projectRef:'',items:[{pose:'a',label:'a',hash:'a',url:'blobref:a'}]}}));
  for(const part of ['header','icon','title','badge','body','cover','footer','subtitle','value','note'])expect(sticker,part).toContain(`sully-chat-card-${part}`);
  const view=renderToStaticMarkup(React.createElement(PetChatCard,{data:{type:'pet_view_card',title:'标题',text:'正文'}}));
  for(const part of ['body','label','title','desc'])expect(view,part).toContain(`sully-chat-card-${part}`);
 });
 it('gives every label its own wording and ignores names from the prototype',()=>{
  const labels=[...listed].map(name=>describeChatClass(name));
  expect(labels.filter((label,index)=>labels.indexOf(label)!==index)).toEqual([]);
  for(const name of ['constructor','toString','__proto__'])expect(describeChatClass(name)).toBeUndefined();
 });
 it('accepts ticket and qixi names in the strict scope, with or without the chat root',()=>{
  for(const selector of ['.sully-chat-root .tc-chat-ticket-title','.tc-chat-ticket','.tc-chat-ticket-title','.sully-chat-root .qixi-chat-card__title','.qixi-chat-card__title']){
   expect(validateScopedCss(`${selector}{color:red}`,WHITEBOX_SCOPE_REGEX,WHITEBOX_SCOPE_HINT).errors,selector).toEqual([]);
  }
  expect('.tc-chat-ticketing').not.toMatch(WHITEBOX_SCOPE_REGEX);
 });
});
describe('complete whitebox contract',()=>{
 it('keeps the first-emotion hook and exposes all labels and the token count in the snow preset preview',()=>{
  const preset=BUILTIN_WHITEBOX_PRESETS.find(item=>item.id==='builtin-snow-knit')!.read();
  const {markup,css}=renderChatDecorationSample(preset,'conversation');
  const chat=document.createElement('div');
  chat.innerHTML=markup;
  expect(chat.querySelector('.sully-chat-buff-signature')?.textContent).toBe('安心');
  expect(chat.querySelector('.sully-chat-buff-signature')?.getAttribute('data-labels')).toBe('安心 | 期待见面');
  expect(chat.querySelector('.sully-chat-token')?.firstChild?.textContent).toBe('1200');
  expect(css).toContain('.sully-chat-trigger[data-icon="stop"]');
  expect(css).toContain('content: attr(data-labels)');
  expect(css).toContain('mask: var(--portrait-cutout)');
  expect(WHITEBOX_AI_PROMPT).toContain('.sully-chat-buff-signature');
 });
 it('matches the winter illustrations to private menu icons by function, including the voice shortcut',()=>{
  const winter=BUILTIN_WHITEBOX_PRESETS.find(item=>item.id==='builtin-snow-knit')!.read();
  const {markup}=renderChatDecorationSample(winter,'conversation',undefined,{panel:true});
  const menu=document.createElement('div');
  menu.innerHTML=markup;
  const buttons=menu.querySelectorAll('.sully-chat-inputbar[data-panel="actions"] .sully-chat-action-page button');
  const ids=Array.from(buttons,button=>button.querySelector('[data-action-icon]')?.getAttribute('data-action-icon'));
  expect(ids).toContain('send-voice');
  expect(new Set(ids).size).toBe(buttons.length);
  for(const id of ids){
   expect(id).toBeTruthy();
   expect(WHITEBOX_AI_PROMPT).toContain(id);
   expect(winter.parts.css).toContain(`[data-action-icon="${id}"]`);
  }
 });
 it('renders the quote, original message and translation together in the reply preview',()=>{
  const chat=document.createElement('div');
  chat.innerHTML=renderChatDecorationSample(preset,'reply').markup;
  expect(chat.querySelector('.sully-chat-reply-text')?.textContent).toContain('周末有什么安排？');
  expect(chat.querySelector('.sully-chat-prose')?.textContent).toContain('明天一起看海。');
  expect(chat.querySelector('.sully-chat-prose')?.textContent).toContain('Let’s see the sea tomorrow.');
 });
 it('isolates catalog parts while keeping individual previews in the full chat',()=>{
  const psyche=renderChatDecorationSample(preset,'psyche','psyche').markup;
  expect(psyche).toContain('sully-psyche-card');
  expect(psyche).not.toContain('sully-chat-header');
  expect(psyche).not.toContain('sully-chat-inputbar');
  expect(psyche).not.toContain('回来就好');
  const bubbles=renderChatDecorationSample(preset,'conversation','bubbles').markup;
  expect(bubbles).toContain('sully-bubble');
  expect(bubbles).not.toContain('sully-chat-header');
  const background=renderChatDecorationSample(preset,'conversation','background').markup;
  expect(background).not.toContain('sully-chat-message');
  expect(renderChatDecorationSample(preset,'psyche').markup).toContain('sully-chat-inputbar');
 });
 it('allows card and psyche hooks while rejecting page-wide styles',()=>{
  expect(validateScopedCss('.sully-chat-card[data-card-kind="music_card"] .sully-chat-card-surface{padding:8px}.sully-psyche-body{color:red}',WHITEBOX_SCOPE_REGEX,WHITEBOX_SCOPE_HINT).isValid).toBe(true);
  expect(validateScopedCss('body{display:none}',WHITEBOX_SCOPE_REGEX,WHITEBOX_SCOPE_HINT).isValid).toBe(false);
  expect(WHITEBOX_AI_PROMPT).toContain('.sully-psyche-body');
  expect(WHITEBOX_AI_PROMPT).toContain('data-card-kind');
  expect(WHITEBOX_AI_PROMPT).toContain('.sully-collaboration-file-action');
  expect(WHITEBOX_AI_PROMPT).toContain('.sully-chat-action-voice');
  expect(WHITEBOX_AI_PROMPT).toContain('.sully-chat-input-wrap:has(> .sully-chat-voice-button)');
  expect(WHITEBOX_AI_PROMPT).toContain('.sully-schedule-change');
  expect(WHITEBOX_AI_PROMPT).toContain('diary_card');
  expect(WHITEBOX_AI_PROMPT).toContain('其他 App 卡片仅在用户明确点名时增加样式');
  expect(WHITEBOX_AI_PROMPT).toContain('完整接口说明');
  expect(WHITEBOX_AI_PROMPT).toContain('横屏展开面板或弹出键盘时应用会将该内边距清零');
 });
 it.each(CHAT_PREVIEW_SCENES.map(scene=>[scene.id,scene.label]))('renders real fixture %s (%s) without network or data writes',(id)=>{
  const fetchSpy=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Preview must not fetch'));
  try{const {markup}=renderChatDecorationSample(preset,id);expect(markup).toContain('sully-chat-messages');expect(markup).not.toContain('NaN');expect(fetchSpy).not.toHaveBeenCalled();}finally{fetchSpy.mockRestore();}
 });
 it('includes every message type and expanded psyche and transfer states',()=>{
  const fullConversation=CHAT_PREVIEW_SCENES.find(scene=>scene.id==='all')!;
  expect(new Set(fullConversation.messages.map(message=>message.type))).toEqual(new Set(Object.keys(CHAT_TYPE_SAMPLES)));
  expect(renderChatDecorationSample(preset,'psyche-open').markup).toContain('sully-psyche-body');
  expect(renderChatDecorationSample(preset,'music_card').markup).toContain('data-card-kind="music_card"');
  expect(renderChatDecorationSample(preset,'transfer-accepted').markup).toContain('data-status="accepted"');
 });
 it('puts the theme on each painted card and leaves collectible artwork and embeds independent',()=>{
  const chat=document.createElement('div');
  chat.innerHTML=renderChatDecorationSample(preset,'all').markup;
  for(const card of chat.querySelectorAll<HTMLElement>('[data-card-kind]')){
   const dedicated=['transfer','html_card','contract_card'].includes(card.dataset.cardKind!)
    || ['like520_card','qixi_event_card','christmas_event_card'].includes(card.dataset.cardVariant!);
   expect(card.querySelectorAll('.sully-chat-card-face'),card.dataset.cardVariant || card.dataset.cardKind)
    .toHaveLength(dedicated ? 0 : 1);
  }
  expect(chat.querySelector('[data-card-kind="chat_forward"] .sully-chat-card-face')?.textContent).toContain('点击查看');
  expect(chat.querySelector('[data-card-kind="collaboration_file"] button.sully-chat-card-face')).toBeTruthy();
  expect(chat.querySelector('[data-card-kind="friend_feed_share_card"] details.sully-chat-card-face > summary')).toBeTruthy();
 });
 it('marks only fallback score covers so a themed banner never replaces an explicit cover',()=>{
  const sample=CHAT_TYPE_SAMPLES.score_card;
  const scene={id:'score-cover-test',label:'封面',messages:[sample,{...sample,id:900,
   metadata:{...sample.metadata,scoreCard:{...sample.metadata!.scoreCard,coverStyle:'sunset'}}}]};
  CHAT_PREVIEW_SCENES.push(scene);
  try{
   const chat=document.createElement('div');
   chat.innerHTML=renderChatDecorationSample(preset,scene.id).markup;
   const covers=chat.querySelectorAll<HTMLElement>('.sully-chat-card-media');
   expect(Array.from(covers,cover=>cover.dataset.defaultCover)).toEqual(['true',undefined]);
  }finally{CHAT_PREVIEW_SCENES.pop();}
 });
 it('includes the collapsible friend-feed layouts in focused and combined previews',()=>{
  for(const [scene,selector] of [['friend_feed_card','.friend-feed-note'],['friend_feed_share_card','.friend-feed-share-card']]){
   expect(renderChatDecorationSample(preset,scene).css).toContain(selector);
   expect(renderChatDecorationSample(preset,'all').css).toContain(selector);
   expect(renderChatDecorationSample(preset,'conversation').css).not.toContain(selector);
  }
 });
 it('keeps appearance separate from reasoning preferences and preserves legacy presets',async()=>{
  const sanitized=validateDecoration({...preset,parts:{psyche:{styleId:'ink',customCss:'',enabled:false,customPrompt:'DO NOT EXPORT',password:'private'}}});
  expect(sanitized.parts.psyche).toEqual({styleId:'ink',customCss:''});
  const char={id:'test',name:'Test',avatar:'',description:'',systemPrompt:'keep',memories:[],thinkingChainCustomPrompt:'keep'} as CharacterProfile;
  const patch=await decorationPatches(sanitized,['psyche'],'character',char,{} as OSTheme);
  expect(patch.character.thinkingChainStyle).toBe('ink');
  expect(patch.character).not.toHaveProperty('thinkingChainCustomPrompt');
  expect(patch.character).not.toHaveProperty('thinkingChainEnabled');
  expect(validateDecoration({format:'sullyos-chat-decoration',version:1,name:'旧白框',parts:{css:'.sully-chat-root{}'}}).parts.psyche).toBeUndefined();
  expect(resolvePsycheAppearance({chatPsyche:{styleId:'ink'}},{thinkingChainStyle:'neon'}).styleId).toBe('neon');
  expect(resolvePsycheAppearance({chatPsyche:{styleId:'ink'}}).styleId).toBe('ink');
 });
});
