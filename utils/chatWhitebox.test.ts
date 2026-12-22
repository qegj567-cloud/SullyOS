// @vitest-environment jsdom
import {readdirSync,readFileSync} from 'node:fs';
import {describe,it,expect,vi} from 'vitest';
import {CHAT_PREVIEW_SCENES,CHAT_TYPE_SAMPLES} from './chatPreviewFixtures';
import {renderChatDecorationSample} from '../components/chat/ChatDecorationSample';
import {CHAT_CARD_KINDS,CHAT_CARD_PARTS,WHITEBOX_AI_PROMPT,WHITEBOX_SCOPE_REGEX,WHITEBOX_SCOPE_HINT,WHITEBOX_SELECTOR_GROUPS,describeChatClass} from './chatWhitebox';
import {validateScopedCss} from './scopedCss';
import {validateDecoration,decorationPatches} from './chatDecoration';
import {resolvePsycheAppearance} from './psycheAppearance';
import type {CharacterProfile,OSTheme} from '../types';

const preset={format:'sullyos-chat-decoration',version:1,name:'完整白框',parts:{css:'.sully-psyche-card{color:rebeccapurple!important}',psyche:{styleId:'whisper',customCss:''}}};
const listed=new Set(WHITEBOX_SELECTOR_GROUPS.flatMap(group=>[...group.selectors]).flatMap(selector=>selector.match(/\.[\w-]+/g)||[]).map(name=>name.slice(1)));
/** 源码里写进 className 的稳定类名；前面带点的是样式或注释里的选择器，不算。 */
const classesIn=(dir:string)=>new Set((readdirSync(dir,{recursive:true}) as string[]).filter(file=>file.endsWith('.tsx'))
 .flatMap(file=>[...readFileSync(`${dir}/${file}`,'utf8').matchAll(/(?:^|[^\w.-])(sully-[a-z-]*[a-z])(?![\w-])/g)].map(match=>match[1])));

describe('stable class names',()=>{
 it('finds every listed class in the source, with a Chinese label and an accepted scope',()=>{
  const used=new Set([...classesIn('components'),...classesIn('apps')]);
  for(const name of listed){
   expect(used.has(name),`${name} 在 components/ 和 apps/ 里找不到`).toBe(true);
   expect(describeChatClass(name),`${name} 缺中文说明`).toMatch(/[\u4e00-\u9fff]/);
   expect('.'+name).toMatch(WHITEBOX_SCOPE_REGEX);
   expect(WHITEBOX_AI_PROMPT).toContain('.'+name);
  }
  expect(describeChatClass('.sully-chat-card-title')).toBe('卡片标题');
  expect(describeChatClass('rounded-2xl')).toBeUndefined();
 });
 it('lists every stable class used by the chat components',()=>{
  const missing=[...classesIn('components/chat')].filter(name=>/^sully-(?:chat|bubble|voice-bar|psyche|html|collaboration-file|schedule-change)(?:-|$)/.test(name)&&!listed.has(name));
  expect(missing).toEqual([]);
 });
 it('names the parts inside every sample card, so no card needs nth-child',()=>{
  const chat=document.createElement('div');
  chat.innerHTML=renderChatDecorationSample(preset,'all').markup;
  const part=(kind:string,name:string)=>chat.querySelector(`[data-card-kind="${kind}"] .sully-chat-card-${name}`)?.textContent;
  expect(part('music_card','title')).toBe('晚风来信');
  expect(part('music_card','subtitle')).toBe('示例歌手');
  expect(part('music_card','source')).toBe('Shizuku Music');
  expect(part('call_card','title')).toContain('通了电话');
  const parts=Object.keys(CHAT_CARD_PARTS).map(name=>`.sully-chat-card-${name}`).join();
  for(const card of chat.querySelectorAll<HTMLElement>('[data-card-kind]')){
   const {cardKind,cardVariant}=card.dataset;
   expect(CHAT_CARD_KINDS).toContain(cardKind);
   // 转账、契约、七夕有自己的整套类名，HTML 卡片内容在 iframe 里
   if(['transfer','contract_card','html_card'].includes(cardKind!)||cardVariant==='qixi_event_card')continue;
   expect(card.querySelector(parts),cardVariant||cardKind).not.toBeNull();
  }
 });
});
describe('complete whitebox contract',()=>{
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
    || ['like520_card','qixi_event_card'].includes(card.dataset.cardVariant!);
   expect(card.querySelectorAll('.sully-chat-card-face'),card.dataset.cardVariant || card.dataset.cardKind)
    .toHaveLength(dedicated ? 0 : 1);
  }
  expect(chat.querySelector('[data-card-kind="chat_forward"] .sully-chat-card-face')?.textContent).toContain('点击查看');
  expect(chat.querySelector('[data-card-kind="collaboration_file"] button.sully-chat-card-face')).toBeTruthy();
  expect(chat.querySelector('[data-card-kind="friend_feed_share_card"] details.sully-chat-card-face > summary')).toBeTruthy();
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
