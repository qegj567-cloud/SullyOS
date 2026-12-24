// @vitest-environment jsdom
import {afterEach,expect,it} from 'vitest';
import {describeChatClass,CHAT_CARD_KINDS,WHITEBOX_SCOPE_HINT,WHITEBOX_SCOPE_REGEX} from './chatWhitebox';
import {validateScopedCss} from './scopedCss';
import {CHAT_PREVIEW_SCENES} from './chatPreviewFixtures';
import {renderChatDecorationSample} from '../components/chat/ChatDecorationSample';
import {workshopScope} from './decorationWorkshop';
import {describeSystemClass} from './systemBeautyNames';
import {TAP_THROUGH_NAMES,compactElementHtml,describeCardKind,pickDown,pickForAi,pickUnder,pickUp,resolvePick,tapThroughNames} from './elementPicker';

const whitebox=workshopScope('whitebox'),bubbles=workshopScope('bubbles'),psyche=workshopScope('psyche');
const at={x:0,y:0};
const mount=(html:string)=>{document.body.innerHTML=`<div class="sully-chat-root">${html}</div>`;return document.body;};
const row=(who:'user'|'ai',inner:string)=>`<div class="sully-chat-message sully-chat-message-${who} sully-chat-message-group-last"><div class="sully-chat-message-content">${inner}</div></div>`;
const musicCard=row('ai',`<div class="sully-chat-card" data-card-kind="music_card" data-card-variant=""><div class="sully-chat-card-surface"><div class="sully-chat-card-content">
  <div class="sully-chat-card-face w-60"><div class="sully-chat-card-body p-2"><div id="song" class="truncate text-sm sully-chat-card-title" style="color:#fff"><span id="inner">晚风来信</span></div></div></div></div></div></div>`);
const selectors=(result:ReturnType<typeof resolvePick>)=>result.candidates.map(item=>item.selector);
afterEach(()=>{document.body.innerHTML='';});

it('names the song title on a music card, from every card down to this kind only',()=>{
  const song=mount(musicCard).querySelector('#song')!;
  const result=resolvePick(song,whitebox);
  expect(result.title).toBe('卡片标题 · 音乐卡片');
  expect(result.candidates).toEqual([
    {selector:'.sully-chat-card-title',label:'所有卡片标题'},
    {selector:'.sully-chat-root [data-card-kind="music_card"] .sully-chat-card-title',label:'仅音乐卡片的标题'},
  ]);
  expect(result.notices).toEqual(['此元素的颜色写在元素上，覆盖时需加 !important']);
});
it('offers the tapped side of a voice-only message to the bubble editor',()=>{
  for(const [who,label] of [['ai','仅角色消息中的语音条'],['user','仅用户消息中的语音条']] as const){
    mount(row(who,'<div class="sully-voice-bar-shell"><button class="sully-voice-bar"></button></div>'));
    expect(resolvePick(document.querySelector('.sully-voice-bar')!,bubbles).candidates).toEqual([
      {selector:'.sully-voice-bar',label:'所有语音条'},{selector:`.sully-chat-message-${who} .sully-voice-bar`,label},
    ]);
  }
});
it('climbs to the nearest named ancestor and says so, never using utility classes',()=>{
  const result=resolvePick(mount(musicCard).querySelector('#inner')!,whitebox);
  expect(result.element?.id).toBe('song');
  expect(result.notices[0]).toBe('此元素没有独立名称，已选中所在的「卡片标题」');
  for(const selector of selectors(result))expect(selector).not.toMatch(/truncate|text-sm|nth-child/);
});
it('narrows by side in messages, and prefers the side-specific class over modifiers',()=>{
  mount(row('user','<img id="avatar" class="sully-chat-message-avatar-img"><div id="bubble" class="sully-bubble-user sully-bubble-group-last sully-bubble-tail-visible">在</div>'));
  expect(selectors(resolvePick(document.querySelector('#avatar')!,whitebox))).toEqual(['.sully-chat-message-avatar-img','.sully-chat-message-user .sully-chat-message-avatar-img']);
  for(const scope of [whitebox,bubbles])expect(resolvePick(document.querySelector('#bubble')!,scope)).toMatchObject({title:'用户气泡',candidates:[{selector:'.sully-bubble-user',label:'用户气泡'}],notices:[]});
  expect(resolvePick(document.querySelector('.sully-chat-message')!,whitebox).className).toBe('sully-chat-message-user');
});
it('picks the more specific name when an element carries several',()=>{
  mount('<div id="a" class="sully-chat-card-face sully-collaboration-file"></div><div id="b" class="sully-chat-avatar-timestamp sully-chat-timestamp"></div><div id="c" class="sully-voice-bar sully-voice-bar-loading"></div><div id="d" class="sully-chat-packet sully-chat-card-face"></div>');
  expect([...'abcd'].map(id=>resolvePick(document.getElementById(id)!,whitebox).className)).toEqual(['sully-collaboration-file','sully-chat-avatar-timestamp','sully-voice-bar-loading','sully-chat-packet']);
});
it('only offers what the starting editor can write',()=>{
  mount('<div class="sully-chat-header"><b id="name" class="sully-chat-name">小明</b></div>'+row('ai','<div class="sully-bubble-ai"><div id="reply" class="sully-chat-reply">引用</div></div><div id="mind" class="sully-psyche-title">心象</div>'));
  const pick=(id:string,scope:typeof bubbles)=>resolvePick(document.getElementById(id)!,scope);
  expect(pick('name',bubbles)).toMatchObject({title:'顶栏名字',candidates:[],notices:['此元素不在气泡样式的可用范围内']});
  expect(pick('name',whitebox).candidates).toHaveLength(1);
  // 单独的引用类名超出气泡范围，限定在气泡里才行
  expect(selectors(pick('reply',bubbles))).toEqual(['.sully-bubble-ai .sully-chat-reply']);
  expect(selectors(pick('mind',psyche))).toEqual(['.sully-psyche-title']);
  expect(pick('reply',psyche).candidates).toEqual([]);
});
it('explains places without a name, embedded pages and canvases',()=>{
  document.body.innerHTML='<div id="icon" class="flex"><canvas></canvas></div>';
  expect(resolvePick(document.querySelector('canvas')!,whitebox)).toMatchObject({element:null,candidates:[],notices:['画布中的内容无法选择','此处暂无可用于美化的名称']});
  mount(row('ai','<div class="sully-chat-card" data-card-kind="html_card"><div class="sully-html-wrap"><iframe></iframe></div></div>'));
  const wrap=document.querySelector('.sully-html-wrap')!;
  expect(resolvePick(wrap,whitebox,at).notices).toEqual(['内嵌网页中的内容无法选择']);
  expect(resolvePick(wrap,whitebox).notices).toEqual([]);
});
it('steps between named layers and comes back to the tapped one',()=>{
  mount(musicCard);
  const song=document.querySelector('#song')!,body=pickUp(song)!;
  expect(body.classList.contains('sully-chat-card-body')).toBe(true);
  expect(pickDown(body,song,at)).toBe(song);
  expect(pickDown(song,song,at)).toBeNull();
  expect(pickUp(document.querySelector('.sully-chat-root')!)).toBeNull();
});
it('resolves names inside a preview shadow root and points at the real chat',()=>{
  const host=document.body.appendChild(document.createElement('div'));
  host.attachShadow({mode:'open'}).innerHTML='<div class="sully-chat-header"></div>';
  expect(resolvePick(host.shadowRoot!.firstElementChild!,whitebox).notices).toEqual(['此元素位于预览中，实际效果以聊天界面为准']);
});
it('labels every card kind and every selector of the sample chat passes the strict scope check',()=>{
  for(const kind of CHAT_CARD_KINDS)expect(describeCardKind(kind),kind).toMatch(/卡片$/);
  expect(describeCardKind('score_card','quiz_card')).toBe('答题报告卡片');
  expect(describeCardKind('score_card','pet_postcard')).toBe('桌宠旅行卡片');
  expect(CHAT_PREVIEW_SCENES.length).toBeGreaterThan(0);
  const chat=document.createElement('div');
  chat.innerHTML=renderChatDecorationSample({format:'sullyos-chat-decoration',version:1,name:'示例',parts:{css:''}},'all').markup;
  const used=new Set([...chat.querySelectorAll('[class]')].flatMap(node=>selectors(resolvePick(node,whitebox))));
  expect(used.size).toBeGreaterThan(60);
  for(const selector of used){
    expect(validateScopedCss(`${selector}{color:red}`,WHITEBOX_SCOPE_REGEX,WHITEBOX_SCOPE_HINT).errors,selector).toEqual([]);
    expect(chat.querySelector(selector.replace(/^\.sully-chat-root /,'')),selector).not.toBeNull();
  }
});
it('recognizes the ticket, qixi and desktop pet cards',()=>{
  mount(row('user','<div class="sully-chat-contract-card" data-card-kind="contract_card"><button class="tc-chat-ticket"><strong id="ticket" class="tc-chat-ticket-title">约定</strong></button></div>')
    +row('ai','<div class="sully-chat-card" data-card-kind="score_card" data-card-variant="qixi_event_card"><div class="qixi-chat-card"><div id="qixi" class="qixi-chat-card__title">七夕</div></div></div>')
    +row('ai','<div class="sully-chat-card" data-card-kind="score_card" data-card-variant="pet_sticker_pack"><article class="sully-chat-card-face"><strong id="pet" class="sully-chat-card-title">专属表情</strong></article></div>'));
  const pick=(id:string)=>resolvePick(document.getElementById(id)!,whitebox);
  expect(pick('ticket')).toMatchObject({title:'契约票根标题',notices:[]});
  expect(selectors(pick('ticket'))).toEqual(['.tc-chat-ticket-title','.sully-chat-message-user .tc-chat-ticket-title']);
  expect(pick('qixi').title).toBe('七夕卡标题');
  expect(selectors(pick('qixi'))[0]).toBe('.qixi-chat-card__title');
  expect(pick('pet').title).toBe('卡片标题 · 桌宠表情卡片');
  expect(selectors(pick('pet')).pop()).toBe('.sully-chat-root [data-card-kind="score_card"][data-card-variant="pet_sticker_pack"] .sully-chat-card-title');
});
it('copies the structure for AI with images, icons and long text folded',()=>{
  mount(row('user',`<div class="sully-bubble-user"><img src="data:image/png;base64,${'A'.repeat(5000)}"><svg><path d="M0 0"/></svg>${'长'.repeat(200)}</div>`));
  const bubble=document.querySelector('.sully-bubble-user')!,html=compactElementHtml(bubble);
  expect(html).toContain('sully-embedded-image-1');
  expect(html).not.toMatch(/AAAA|<path/);
  expect(html.length).toBeLessThan(300);
  expect(bubble.querySelector('path')).not.toBeNull();
  const text=pickForAi(resolvePick(bubble,bubbles),bubbles);
  expect(text).toContain('用户气泡：.sully-bubble-user');
  expect(text).toContain('```html');
});
it('drops embedded pages and link parameters from the copied structure, and keeps class names whole',()=>{
  const long='很长的说明'.repeat(20),names='sully-chat-card-content '+'w-full '.repeat(20)+'overflow-hidden';
  document.body.innerHTML='<div class="'+names+'" title="'+long+'"><iframe srcdoc="'+'正文'.repeat(15000)+'"></iframe>'
    +'<a href="https://example.com/a?token=SECRET1#SECRET2">链接</a><img src="https://example.com/b.png?sig=SECRET3" alt="'+long+'">'
    +'<i style="color:red;background:url(\'https://example.com/c.png?key=SECRET4\')"></i><b class="sully-chat-card-footer">末尾</b></div>';
  const html=compactElementHtml(document.body.firstElementChild!);
  expect(html).not.toMatch(/srcdoc|正文|SECRET|\?/);
  expect(html).not.toContain(long);
  expect(html).toContain('href="https://example.com/a"');
  expect(html).toContain('src="https://example.com/b.png"');
  expect(html).toContain('color:red');
  expect(html).toContain(names);
  expect(html).toContain('sully-chat-card-footer');
  expect(html).not.toContain('其余结构已省略');
});
it('lists every registered name whose element lets taps through',()=>{
  // 新增一个不接收点按的登记元素而不放行，用户怎么点都选不到它
  const files=import.meta.glob(['../components/**/*.tsx','../apps/**/*.tsx'],{query:'?raw',import:'default',eager:true}) as Record<string,string>;
  const found=new Set<string>();
  for(const source of Object.values(files))for(const [text] of source.matchAll(/className=(?:"[^"]*"|\{`[^`]*`\})/g))
    if(/\bpointer-events-none\b/.test(text))for(const [name] of text.matchAll(/(?:sully|tc-chat|qixi-chat)-[\w-]+/g))if(describeChatClass(name)||describeSystemClass(name))found.add(name);
  found.delete('sully-chat-timestamp');// 与 sully-chat-avatar-timestamp 在同一个元素上，已放行
  found.delete('sully-launcher-glow');// 铺满整个桌面，放行后点哪里都是它
  found.delete('sully-floating-ball');// 只是定位用的外层，里面的球和面板各自接点按
  for(const name of ['sully-launcher-dot','sully-launcher-sticker','sully-chat-token','sully-chat-task-badge','sully-toast','sully-pill'])found.add(name);// 从上一层继承，或写在内联样式里
  expect([...found].sort()).toEqual([...TAP_THROUGH_NAMES].sort());
});
it('keeps a dialog selector out of the dialog opened inside it',()=>{
  for(const [outer,inner] of [['schedule','schedule-item'],['subtitle-settings','subtitle-save']]){
    document.body.innerHTML=`<div class="sully-chat-dialog" data-chat-dialog="${outer}"><h3 id="outer" class="sully-chat-dialog-title">外</h3><button id="chosen" class="sully-chat-dialog-choice" data-selected="true">甲</button>
      <div class="sully-chat-dialog" data-chat-dialog="${inner}"><h3 id="inner" class="sully-chat-dialog-title">内</h3><button class="sully-chat-dialog-choice" data-selected="true">乙</button></div></div>`;
    for(const id of ['outer','inner','chosen']){
      const element=document.getElementById(id)!,selector=resolvePick(element,whitebox).candidates.at(-1)!.selector;
      expect([...document.querySelectorAll(selector)],selector).toEqual([element]);
    }
  }
});
it('narrows dialogs, pills and strips to the tapped one',()=>{
  document.body.innerHTML=`<div id="back" class="sully-chat-dialog-backdrop" data-chat-dialog="message-options"></div>
    <div id="card" class="sully-chat-dialog" data-chat-dialog="message-options"><h3 id="title" class="text-lg sully-chat-dialog-title">消息操作</h3>
      <button id="delete" class="sully-chat-dialog-item" data-chat-dialog-item="delete"><svg id="icon" class="sully-chat-dialog-icon"></svg>删除消息</button>
      <button id="chosen" class="sully-chat-dialog-choice" data-selected="true">甲</button></div>
    <div id="pill" class="sully-pill" data-pill="memory"><span id="pill-note" class="sully-pill-note">第 2 批</span></div>
    <div class="sully-toast" data-toast="error"><span id="toast" class="sully-toast-text">失败</span></div>
    <button id="forward" class="sully-chat-selection-action" data-selection-action="forward">转发</button>
    <div class="sully-chat-forward-message" data-role="user"><p id="bubble" class="sully-chat-forward-bubble">在</p></div>`;
  const card='.sully-chat-dialog[data-chat-dialog="message-options"]';
  const last=(id:string)=>resolvePick(document.getElementById(id)!,whitebox).candidates.at(-1);
  expect(last('back')).toEqual({selector:'.sully-chat-dialog-backdrop[data-chat-dialog="message-options"]',label:'仅「消息操作」弹窗的遮罩'});
  expect(last('card')).toEqual({selector:card,label:'仅「消息操作」弹窗'});
  expect(resolvePick(document.getElementById('title')!,whitebox).candidates).toEqual([{selector:'.sully-chat-dialog-title',label:'所有弹窗标题'},{selector:`${card} .sully-chat-dialog-title`,label:'仅「消息操作」弹窗的标题'}]);
  expect(last('delete')).toEqual({selector:`${card} .sully-chat-dialog-item[data-chat-dialog-item="delete"]`,label:'仅「删除」按钮'});
  expect(last('icon')).toEqual({selector:`${card} [data-chat-dialog-item="delete"] .sully-chat-dialog-icon`,label:'仅「删除」按钮的图标'});
  expect(last('chosen')).toEqual({selector:`${card} .sully-chat-dialog-choice[data-selected="true"]`,label:'仅「消息操作」弹窗中选中的选项'});
  expect(last('pill')).toEqual({selector:'.sully-pill[data-pill="memory"]',label:'仅「记忆整理」胶囊'});
  expect(last('pill-note')?.selector).toBe('.sully-pill[data-pill="memory"] .sully-pill-note');
  expect(last('toast')).toEqual({selector:'.sully-toast[data-toast="error"] .sully-toast-text',label:'仅失败提示的文字'});
  expect(last('forward')).toEqual({selector:'.sully-chat-selection-action[data-selection-action="forward"]',label:'仅「转发」按钮'});
  expect(last('bubble')).toEqual({selector:'.sully-chat-forward-message[data-role="user"] .sully-chat-forward-bubble',label:'仅用户一侧的转发记录气泡'});
  // 给出的每条都选得中点到的元素，最窄的一条只选中它；弹窗归白框，不归气泡
  for(const id of ['back','card','title','delete','icon','chosen','pill','pill-note','toast','forward','bubble']){
    const element=document.getElementById(id)!;
    for(const item of resolvePick(element,whitebox).candidates)expect([...document.querySelectorAll(item.selector)],item.selector).toContain(element);
    expect([...document.querySelectorAll(last(id)!.selector)],id).toEqual([element]);
    expect(resolvePick(element,bubbles).candidates,id).toEqual([]);
  }
});
it('offers what a decoration covers when the same place is tapped again',()=>{
  document.body.innerHTML='<div class="sully-chat-message-user"><div class="sully-chat-avatar-wrap"><img class="sully-chat-message-avatar-img"><img class="sully-chat-avatar-frame"></div></div>';
  const [image,frame]=document.querySelectorAll('img'),wrap=image.parentElement!;
  (document as any).elementsFromPoint=()=>[frame,image,wrap,document.body];
  try{
    expect(pickUnder(frame,{x:1,y:1})).toBe(image);
    expect(pickUnder(image,{x:1,y:1})).toBeNull();
    const result=resolvePick(frame,workshopScope('whitebox'),{x:1,y:1});
    expect(result.className).toBe('sully-chat-avatar-frame');
    expect(result.notices.join()).toContain('再次点按可选择下方的');
  }finally{delete (document as any).elementsFromPoint;}
});

const system=workshopScope('system'),widgets=workshopScope('widgets');
const pickIn=(html:string,scope:typeof system)=>{document.body.innerHTML=html;return resolvePick(document.querySelector('#t')!,scope);};
it('narrows an app icon to that app, on the desktop and in the dock',()=>{
  const icon='<button class="sully-app-icon"><div class="sully-app-icon-tile"><i id="t" class="sully-app-icon-glyph"></i></div></button>';
  const grid=pickIn(`<div class="launcher-desktop"><div data-launcher-item="chat" class="launcher-cell launcher-cell-app">${icon}</div></div>`,system);
  expect(grid.candidates).toEqual([{selector:'.sully-app-icon-glyph',label:'所有应用图标内置图案'},{selector:'.launcher-desktop [data-launcher-item="chat"] .sully-app-icon-glyph',label:expect.stringMatching(/^仅「.+」的图标内置图案$/)}]);
  expect(selectors(resolvePick(document.querySelector('.launcher-cell')!,system))).toEqual(['.launcher-cell-app','.launcher-cell-app[data-launcher-item="chat"]']);
  // 角标是图标的兄弟，不在 .sully-app-icon 里面
  const dock=pickIn(`<div class="launcher-desktop"><div data-launcher-item="chat" class="sully-dock-item">${icon.replace(' id="t"','')}<div id="t" class="sully-app-icon-badge">1</div></div></div>`,system);
  expect(selectors(dock).pop()).toBe('.launcher-desktop [data-launcher-item="chat"] .sully-app-icon-badge');
  for(const result of [grid,dock])for(const selector of selectors(result))if(result===dock)expect(document.querySelector(selector),selector).not.toBeNull();
  // 没有登记的应用用标识，组件条目和奇怪的标识不按应用收窄
  const at=(id:string)=>pickIn(`<div class="launcher-desktop"><div data-launcher-item='${id}'><span id="t" class="sully-app-icon-label"></span></div></div>`,system).candidates;
  expect(at('capp:com.example').pop()).toEqual({selector:'.launcher-desktop [data-launcher-item="capp:com.example"] .sully-app-icon-label',label:'仅「capp:com.example」的名称'});
  for(const id of ['widget:capp:x','a"] html'])expect(at(id)).toEqual([{selector:'.sully-app-icon-label',label:'应用名称'}]);
});
it('offers the current page dot separately',()=>{
  const dot=(active:string)=>pickIn(`<b id="t" class="sully-launcher-dot" data-active="${active}"></b>`,workshopScope('system')).candidates.map(item=>item.selector);
  expect(dot('true')).toEqual(['.sully-launcher-dot','.sully-launcher-dot[data-active="true"]']);
  expect(dot('false')).toEqual(['.sully-launcher-dot']);
});
it('narrows a plus-panel button to that function',()=>{
  mount('<button id="b" class="sully-chat-action" data-chat-action="transfer"><span id="l" class="sully-chat-action-label">转账</span></button>');
  expect(resolvePick(document.querySelector('#b')!,whitebox).candidates).toEqual([{selector:'.sully-chat-action',label:'所有加号功能按钮'},{selector:'.sully-chat-action[data-chat-action="transfer"]',label:'仅「转账」按钮'}]);
  expect(resolvePick(document.querySelector('#l')!,whitebox).candidates.pop()).toEqual({selector:'.sully-chat-root [data-chat-action="transfer"] .sully-chat-action-label',label:'仅「转账」按钮的名称'});
});
it('names a widget rather than its layout wrapper, and narrows to that kind',()=>{
  const html='<div class="launcher-widget-face sully-widget" id="t" data-widget-kind="clock"><b class="sully-widget-title"></b></div>';
  for(const scope of [system,widgets])expect(pickIn(html,scope)).toMatchObject({title:'桌面组件',candidates:[{selector:'.sully-widget',label:'所有桌面组件'},{selector:'.sully-widget[data-widget-kind="clock"]',label:expect.stringMatching(/^仅「.+」组件$/)}]});
  expect(selectors(resolvePick(document.querySelector('.sully-widget-title')!,widgets)).pop()).toBe('.sully-widget[data-widget-kind="clock"] .sully-widget-title');
  expect(pickIn('<div id="t" class="sully-dock"></div>',widgets)).toMatchObject({candidates:[],notices:['此元素不在组件样式的可用范围内']});
});
it('covers schedule, journal and profile names, each only from its own editor',()=>{
  const schedule=workshopScope('schedule'),journal=workshopScope('journal'),profile=workshopScope('profile');
  expect(selectors(pickIn('<div id="t" class="sully-schedule-item sully-schedule-item-current"></div>',schedule))).toEqual(['.sully-schedule-item','.sully-schedule-item-current']);
  expect(selectors(pickIn('<div id="t" class="sully-journal-root sully-journal-select"></div>',journal))).toEqual(['.sully-journal-root','.sully-journal-select']);
  expect(pickIn('<div id="t" class="chat-profile-name"></div>',profile)).toMatchObject({title:'名片角色名',candidates:[{selector:'.chat-profile-name'}]});
  expect(resolvePick(document.querySelector('#t')!,whitebox).candidates).toEqual([]);
  // 日程修改回执仍按聊天的写法收窄，白框的结果不变
  mount(row('ai','<div id="c" class="sully-schedule-change-row"></div>'));
  expect(selectors(resolvePick(document.querySelector('#c')!,whitebox))).toEqual(['.sully-schedule-change-row','.sully-chat-message-ai .sully-schedule-change-row']);
});
it('releases system overlays only for editors that can write them',()=>{
  // 状态栏盖在聊天顶栏上方，从白框出发时放行会挡住顶栏
  expect(tapThroughNames(whitebox)).not.toContain('sully-statusbar');
  expect(tapThroughNames(whitebox)).toContain('sully-chat-avatar-frame');
  expect(tapThroughNames(system)).toEqual(TAP_THROUGH_NAMES.filter(name=>!['sully-toast','sully-pill'].includes(name)));
  // 提示和胶囊只有白框写得了，其他编辑器放行只会挡住下面的元素
  expect(tapThroughNames(whitebox)).toEqual(expect.arrayContaining(['sully-toast','sully-pill']));
  expect(tapThroughNames(bubbles)).not.toContain('sully-toast');
});
