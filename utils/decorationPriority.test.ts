import {expect,it} from 'vitest';
import {decorationSelection} from './decorationPriority';
import {decorationPatches,resolveDecorationTheme,exportDecoration,validateDecoration} from './chatDecoration';
import {withdrawWhiteboxParts,mergeWhiteboxSelection} from './whiteboxParts';
import {prepareDecorationApplication} from './decorationApplication';
import {PRESET_THEMES} from '../components/chat/ChatConstants';
import type {CharacterProfile,OSTheme} from '../types';

const skin = '.sully-chat-root{background:purple!important;color:black;--ink:#456}.sully-chat-header{color:var(--ink)}@media(max-width:700px){.sully-bubble-ai,.sully-chat-back{border:4px solid red!important}}.sully-voice-bar::after{content:"old tail"}.sully-psyche-card{color:yellow}';
const pack = (parts:Record<string,unknown>)=>validateDecoration({format:'sullyos-chat-decoration',version:1,name:'A',parts});
const role={id:'a',bubbleStyle:'old'} as CharacterProfile;
const theme={chatChromeCustomCss:skin} as OSTheme;
const bubble=PRESET_THEMES.dream;
it('switches outfit → standalone → outfit in trial, application and exported snapshots',async()=>{
 const full=pack({css:skin,bubbles:bubble});
 const first=await decorationPatches(full,['css','bubbles'],'character',role,theme,'trial');
 const wearing={...role,...first.character};
 for(const mode of ['trial','apply'] as const){
  const next=await prepareDecorationApplication(pack({bubbles:bubble}),['bubbles'],[wearing],theme,[],{kind:'self'},async()=>({kind:'self'}),mode);
  const independent={...wearing,...next.prepared[0].changes.character};
  const exported=await exportDecoration('当前',theme,independent,next.bubbles[0]);
  expect(exported.parts.css).not.toMatch(/sully-bubble-ai|old tail/);
  expect(exported.parts.css).toContain('.sully-chat-back');
  expect(exported.parts.css).toContain('.sully-psyche-card');
  const again=await decorationPatches(pack({css:skin}),['css'],'character',independent,theme,mode);
  expect(again.character.bubbleStyle).toBe('default');
  expect(again.character.chromeCustomCss).toContain('old tail');
 }
 expect(full.parts.css).toBe(skin);
});
it('keeps inherited chrome live, respects a role override and releases it when following global',()=>{
 const chosen=decorationSelection(role,{bubbleStyle:'B'},'character');
 const own={...role,...chosen};
 const inherited=resolveDecorationTheme(theme,own).chatChromeCustomCss!;
 expect(inherited).not.toContain('old tail');
 expect(inherited).toContain('.sully-chat-back');
 expect(resolveDecorationTheme(theme,role).chatChromeCustomCss).toBe(skin);
 const follow=decorationSelection(own,{bubbleStyle:undefined},'character');
 expect(resolveDecorationTheme(theme,{...own,...follow}).chatChromeCustomCss).toBe(skin);
 const global=decorationSelection(theme,{chatDefaultBubbleStyle:'B'},'global');
 expect(global.chatChromeCustomCss).not.toContain('old tail');
 expect(theme.chatChromeCustomCss).toBe(skin);
 const isolated={...own,chromeCustomCss:skin,chatDecorationCssIsolated:true};
 const released={...isolated,...decorationSelection(isolated,{bubbleStyle:undefined},'character')};
 const live=resolveDecorationTheme({...theme,chatChromeCustomCss:skin.replace('old tail','global tail')},released);
 expect(live.chatChromeCustomCss).toContain('global tail');
 expect(live.chatChromeCustomCss).not.toContain('.sully-chat-header');
 expect(released.chromeCustomCss).not.toContain('old tail');
});
it('splits canvas paint, selector branches, avatar sides and omitted components without dropping unrelated CSS',()=>{
 const css=skin+'.sully-chat-avatar-wrap::after{background:red}:is(.sully-bubble-user,.sully-chat-name){color:pink}';
 const clean=withdrawWhiteboxParts(css,['background','bubbles','avatar:user','psyche']);
 expect(clean).not.toMatch(/background:purple|old tail|sully-bubble-user|sully-psyche-card/);
 expect(clean).toContain('color:black'); expect(clean).toContain('sully-chat-name');
 expect(clean).toContain('sully-chat-message-ai');
 const partial=mergeWhiteboxSelection(css,'.sully-chat-name{color:lime}',[]);
 expect(partial).toBe('.sully-chat-name{color:lime}');
});

it('replaces an outfit with a header-only whitebox in chat, including old visibility and timestamp settings',async()=>{
 const oldLayout={chatAvatarLayoutManual:true,chatAvatarVisibility:'hide_both',chatAvatarPlacement:'above_group',chatShowTimestamp:'never',chatTimestampPosition:'top_center',chatBubbleStyle:'wechat',chatHeaderStyle:'telegram',chatBubbleIndent:9,chatMessageSpacing:'spacious'};
 const first=await decorationPatches(pack({css:skin,layout:oldLayout,bubbles:bubble}),['css','layout','bubbles'],'character',role,theme,'trial');
 const wearing={...role,...first.character,chatFineTune:{enabled:true,chatAvatarLayoutManual:true,chatAvatarVisibility:'hide_ai' as const}};
 const css='.sully-chat-header{color:green}';
 const second=await prepareDecorationApplication(pack({css}),['css'],[wearing],theme,[first.bubble!],{kind:'self'},async()=>({kind:'self'}),'trial');
 const changed={...wearing,...second.prepared[0].changes.character};
 const expected={chatAvatarLayoutManual:false,chatAvatarVisibility:'both',chatAvatarPlacement:'beside',chatShowTimestamp:'always',chatTimestampPosition:'below',chatBubbleStyle:'modern',chatHeaderStyle:'default',chatBubbleIndent:0,chatMessageSpacing:'default'};
 expect(changed.bubbleStyle).toBe('default');
 expect(changed.chromeCustomCss).toBe(css);
 expect(changed.chatFineTune).toEqual({enabled:true});
 expect(resolveDecorationTheme(theme,changed)).toMatchObject(expected);
 const exported=await exportDecoration('切换后',theme,changed,PRESET_THEMES.default);
 expect(exported.parts.css).toBe(css);
 expect(exported.parts.layout).toMatchObject(expected);
 expect(exported.parts.bubbles?.name).toBe(PRESET_THEMES.default.name);
 const oldGlobal=await decorationPatches(pack({css:skin,layout:oldLayout,bubbles:bubble}),['css','layout','bubbles'],'global',role,theme,'trial');
 const global=await decorationPatches(pack({css}),['css'],'global',role,{...theme,...oldGlobal.theme},'trial');
 expect(global.theme).toMatchObject({...expected,chatChromeCustomCss:css,chatDefaultBubbleStyle:'default'});
 expect(global.character).toEqual({});
});

it('keeps unchecked bubble and layout components, including their older CSS, during a partial import',async()=>{
 const role={id:'a',bubbleStyle:'user-bubble',chromeCustomCss:'.sully-bubble-ai{color:purple}.sully-chat-timestamp{color:gold}'} as CharacterProfile;
 const next=pack({css:'.sully-chat-header{color:green}.sully-bubble-ai{color:blue}.sully-chat-timestamp{display:none}',bubbles:bubble,layout:{chatShowTimestamp:'never'}});
 const result=(await decorationPatches(next,['css'],'character',role,theme,'trial')).character;
 expect(result.bubbleStyle).toBeUndefined();
 expect(result.chatAppearance).toBeUndefined();
 expect(result.chromeCustomCss).toContain('color:purple');
 expect(result.chromeCustomCss).toContain('color:gold');
 expect(result.chromeCustomCss).toContain('color:green');
 expect(result.chromeCustomCss).not.toMatch(/color:blue|display:none/);
});

it('retains separately composed frames and wallpaper but retires ordinary CSS supplied by the old whitebox',()=>{
 const previous=skin+'.sully-chat-root{--frame:var(--blue);--blue:#123456;--unused:#ffffff}@keyframes shimmer{to{opacity:0.8}}@keyframes oldSpinner{to{opacity:0}}'
  +'/* sully-composer:avatar */.sully-chat-avatar-wrap::after{content:"frame";color:var(--frame);animation:shimmer 1s}/* end-sully-composer:avatar */'
  +'/* sully-composer:background */.sully-chat-root{background:#559988}/* end-sully-composer:background */';
 const next=mergeWhiteboxSelection(previous,'.sully-chat-header{color:green}',[]);
 expect(next).toContain('content:"frame"');
 expect(next).toContain('#559988');
 expect(next).toContain('--blue:#123456');
 expect(next).toContain('@keyframes shimmer');
 expect(next).not.toMatch(/old tail|purple|sully-psyche-card|--unused|oldSpinner/);
});

it('releases the outgoing whitebox wallpaper while preserving a separate photo and legacy frame',async()=>{
 const a=pack({background:{image:'https://example.org/a.png',style:'paper'},css:skin});
 const applied=(await decorationPatches(a,['background','css'],'character',role,theme,'trial')).character;
 const b=pack({css:'.sully-chat-header{color:green}'});
 const framed=structuredClone(PRESET_THEMES.dream);
 framed.user.avatarDecoration='https://example.org/frame.png';
 const next=await decorationPatches(b,['css'],'character',{...role,...applied},theme,'trial',true,framed);
 expect(next.character.chatWhiteboxBackground).toBeNull();
 expect(next.character.chatBackground).toBe('');
 expect(next.character.chatAppearance?.chatBackgroundStyle).toBe('plain');
 expect(next.bubble?.user).toMatchObject({backgroundColor:PRESET_THEMES.default.user.backgroundColor,avatarDecoration:framed.user.avatarDecoration});
 const withPhoto={...role,...applied,chatBackground:'https://example.org/personal.png'};
 const standalone=(await decorationPatches(b,['css'],'character',withPhoto,theme,'trial')).character;
 expect({...withPhoto,...standalone}).toMatchObject({chatBackground:withPhoto.chatBackground,chatWhiteboxBackground:null});
});

it('keeps whitebox hidden avatars and legacy reply quotes when tweaking timestamp or font size in layout',()=>{
 const whiteboxCss=[
  '.sully-chat-message-avatar{display:none!important}',
  '.sully-chat-timestamp{display:none!important;color:#a78bfa}',
  '.sully-chat-message-ai .border-l-2{background:pink!important}',
  '.sully-bubble-ai .border-l-2{border-color:gold!important}',
 ].join('\n');
 const charWithWhitebox={...role,chromeCustomCss:whiteboxCss,chatDecorationCssIsolated:true} as CharacterProfile;
 const afterTimestamp=decorationSelection(charWithWhitebox,{chatAppearance:{chatShowTimestamp:'always',chatTimestampLayoutManual:true},chatFineTune:{enabled:true,chatTimestampLayoutManual:true}},'character');
 expect(afterTimestamp.chromeCustomCss).toBeUndefined();
 expect(afterTimestamp.chatIndependentParts).toBeUndefined();
 const afterFontSize=decorationSelection(charWithWhitebox,{chatAppearance:{chatBubbleFontSize:16},chatFineTune:{enabled:true,chatBubbleFontSize:16}},'character');
 expect(afterFontSize.chromeCustomCss).toBeUndefined();
 expect(afterFontSize.chatIndependentParts).toBeUndefined();
 const afterGlobalToggle=decorationSelection({chatChromeCustomCss:whiteboxCss},{chatShowTimestamp:'always',chatTimestampLayoutManual:true,chatBubbleFontSize:16},'global');
 expect(afterGlobalToggle.chatChromeCustomCss).toBeUndefined();
 // Also heals characters that already had stale 'layout' recorded in chatIndependentParts from older builds.
 const staleRole={...role,chatIndependentParts:['layout']} as CharacterProfile;
 const inherited=resolveDecorationTheme({chatChromeCustomCss:whiteboxCss} as OSTheme,staleRole);
 expect(inherited.chatChromeCustomCss).toBe(whiteboxCss);
});

it('preserves user font-size and line-height when switching to a CSS-only whitebox, while clearing old outfit 13px leaks',async()=>{
 const globalWithFont={...theme,chatBubbleFontSize:16,chatBubbleLineHeight:1.5} as OSTheme;
 const outfitA=pack({css:skin,layout:{chatAvatarMode:'every_message',chatBubbleStyle:'wechat',chatHeaderStyle:'telegram',chatInputStyle:'wechat',chatChromeStyle:'flat',chatShowTimestamp:'never',chatBubbleFontSize:13,chatBubbleLineHeight:1.35}});
 const appliedA=await decorationPatches(outfitA,['css','layout'],'character',role,globalWithFont,'trial');
 const wearingA={...role,...appliedA.character};
 const whiteboxB=pack({css:'.sully-chat-header{color:green}'});
 // Without per-character font override, switching away from outfitA clears outfitA's 13px and inherits global 16px.
 const switchedGlobal=(await decorationPatches(whiteboxB,['css'],'character',wearingA,globalWithFont,'trial')).character;
 expect(resolveDecorationTheme(globalWithFont,{...wearingA,...switchedGlobal})).toMatchObject({chatBubbleFontSize:16,chatBubbleLineHeight:1.5,chatShowTimestamp:'always',chatBubbleStyle:'modern'});
 // With explicit per-character font override, switching to CSS-only whitebox preserves it.
 const wearingCustomFont={...wearingA,chatFineTune:{enabled:true,chatBubbleFontSize:16,chatBubbleLineHeight:1.7,chatAvatarPlacement:'above_group' as const}};
 const switchedChar=(await decorationPatches(whiteboxB,['css'],'character',wearingCustomFont,theme,'trial')).character;
 expect(switchedChar.chatFineTune).toEqual({enabled:true,chatBubbleFontSize:16,chatBubbleLineHeight:1.7});
 expect(resolveDecorationTheme(theme,{...wearingCustomFont,...switchedChar})).toMatchObject({chatBubbleFontSize:16,chatBubbleLineHeight:1.7,chatAvatarPlacement:'beside'});
 // Global scope switch also preserves global font size.
 const globalA={...globalWithFont,...(await decorationPatches(outfitA,['css','layout'],'global',role,globalWithFont,'trial')).theme,chatBubbleFontSize:16,chatBubbleLineHeight:1.5};
 const globalB=(await decorationPatches(whiteboxB,['css'],'global',role,globalA,'trial')).theme;
 expect({...globalA,...globalB}).toMatchObject({chatBubbleFontSize:16,chatBubbleLineHeight:1.5,chatShowTimestamp:'always'});
});
