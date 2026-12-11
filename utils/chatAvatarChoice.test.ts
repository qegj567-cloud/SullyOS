// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect, it, vi} from 'vitest';
import ChatFineTunePanel from '../components/chat/ChatFineTunePanel';
import {PRESET_THEMES} from '../components/chat/ChatConstants';
import type {CharacterProfile, ChatFineTuneFields, OSTheme} from '../types';
import {decorationCssPatch, decorationPatches, exportDecoration, resolveDecorationTheme, validateDecoration} from './chatDecoration';
import {decorationSelection} from './decorationPriority';
import {buildChatFineTuneCss, mergeChatFineTune, personalAvatarPatch} from './chatFineTuneCss';
import {replaceWorkshopCss} from './decorationWorkshop';

const css = '.sully-chat-avatar-wrap{display:none!important}.sully-chat-timestamp{color:green!important}';
const role = {id:'c'} as CharacterProfile;

it('重复点选气泡旁可显示白框藏起的头像，保留作者的时间样式和用户随后单独选择的隐藏侧', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    let value: ChatFineTuneFields = {chatAvatarPlacement:'beside',chatAvatarVisibility:'hide_both'};
    const render = () => root.render(React.createElement(ChatFineTunePanel, {value,onChange(patch) {
        expect(decorationSelection({chatChromeCustomCss:css},patch,'global')).not.toHaveProperty('chatChromeCustomCss');
        value = {...value,...patch};
        render();
    }}));
    const pick = (label: string) => act(() => [...host.querySelectorAll('button')].find(button => button.textContent?.startsWith(label))!.click());
    try {
        act(render);
        pick('气泡旁');
        expect(value).toMatchObject({chatAvatarLayoutManual:true,chatAvatarVisibility:'both',chatAvatarPlacement:'beside'});
        expect(buildChatFineTuneCss(value)).toContain('@layer sully-manual-avatar');
        pick('隐藏角色侧');
        expect(value).toMatchObject({chatAvatarVisibility:'hide_ai',chatSnapToEdge:true});
        pick('每轮气泡上方');
        expect(value).toMatchObject({chatAvatarPlacement:'above_group',chatAvatarVisibility:'hide_ai'});
        pick('全部显示');
        expect(value.chatAvatarVisibility).toBe('both');
    } finally {
        act(() => root.unmount());
        vi.unstubAllGlobals();
    }
});

it('角色保存、导出并再次穿戴手选结果后，下一套仅 CSS 的白框重新接管', async () => {
    const theme = {} as OSTheme;
    const equipped = {...role,chromeCustomCss:css,chatFineTune:{enabled:true,chatAvatarLayoutManual:true,chatAvatarPlacement:'above_group' as const}};
    const exported = await exportDecoration('带手选位置的搭配',theme,equipped,PRESET_THEMES.default);
    const imported = validateDecoration(JSON.parse(JSON.stringify(exported)));
    expect(imported.parts.layout).toMatchObject({chatAvatarLayoutManual:true,chatAvatarPlacement:'above_group'});
    expect(imported.parts.css).toContain('color:green');
    const worn = {...role,...(await decorationPatches(imported,['layout','css'],'character',role,theme,'trial')).character};
    const fineTune = (char: CharacterProfile) => mergeChatFineTune(resolveDecorationTheme(theme,char), char.chatFineTune);
    expect(fineTune(worn)).toMatchObject({chatAvatarLayoutManual:true,chatAvatarPlacement:'above_group'});
    const next = validateDecoration({format:'sullyos-chat-decoration',version:1,name:'新白框',parts:{css}});
    const switched = {...worn,...(await decorationPatches(next,['css'],'character',worn,theme,'trial')).character};
    expect(fineTune(switched)).toMatchObject({chatAvatarLayoutManual:false,chatAvatarPlacement:'beside'});
    expect(buildChatFineTuneCss(fineTune(switched))).not.toContain('@layer sully-manual-avatar');
    const following={...role,chatFineTune:{enabled:false,chatBubbleFontSize:16}};
    const personal={...following,...personalAvatarPatch(following,{chatAvatarLayoutManual:true,chatAvatarPlacement:'above_group'})};
    const replaced={...personal,...(await decorationPatches(next,['css'],'character',personal,theme,'trial')).character};
    expect(fineTune(replaced)).toMatchObject({chatAvatarLayoutManual:false,chatAvatarPlacement:'beside'});
});

it('全局手选可跟随到普通角色或只选头像框的角色，已有独立白框继续依其自身显隐', () => {
    const theme = {chatAvatarLayoutManual:true} as OSTheme;
    expect(resolveDecorationTheme(theme,role).chatAvatarLayoutManual).toBe(true);
    const frame = replaceWorkshopCss('','avatar','.sully-chat-avatar-wrap::after{content:"♥"}');
    expect(resolveDecorationTheme(theme,{...role,chromeCustomCss:frame}).chatAvatarLayoutManual).toBe(true);
    expect(resolveDecorationTheme(theme,{...role,chromeCustomCss:css}).chatAvatarLayoutManual).toBe(false);
});

it('逐字改时间颜色保留手选头像，明确重置白框后恢复跟随', () => {
    const theme = {} as OSTheme;
    const equipped = {...role,chromeCustomCss:css,chatFineTune:{enabled:true,chatAvatarLayoutManual:true,chatTimestampLayoutManual:true}};
    const edited = {...equipped,...decorationCssPatch(css.replace('green','red'),'character',equipped,theme)};
    expect(edited.chatFineTune?.chatAvatarLayoutManual).toBe(true);
    expect(edited.chatFineTune?.chatTimestampLayoutManual).toBe(true);
    const reset = {...edited,...decorationCssPatch('','character',edited,theme,true)};
    expect(reset.chatFineTune?.chatAvatarLayoutManual).toBeUndefined();
    expect(reset.chatFineTune?.chatTimestampLayoutManual).toBeUndefined();
});

it('手选时间戳显示和字号调整不改动白框隐藏头像与引用美化，切换新白框后归位', async () => {
    const whiteboxCss = '.sully-chat-message-avatar{display:none!important}.sully-chat-timestamp{display:none!important}.sully-chat-message-ai .border-l-2{color:pink!important}';
    const theme = {chatTimestampLayoutManual:true} as OSTheme;
    expect(resolveDecorationTheme(theme, role).chatTimestampLayoutManual).toBe(true);
    expect(resolveDecorationTheme(theme, {...role, chromeCustomCss: whiteboxCss}).chatTimestampLayoutManual).toBe(false);
    const equipped = {...role, chromeCustomCss: whiteboxCss, chatAppearance:{chatShowTimestamp:'always' as const, chatTimestampLayoutManual:true}, chatFineTune:{enabled:true, chatTimestampLayoutManual:true, chatBubbleFontSize:16}};
    const fine = mergeChatFineTune(resolveDecorationTheme({} as OSTheme, equipped), equipped.chatFineTune);
    const fineCss = buildChatFineTuneCss({...fine, chatShowTimestamp:'always'});
    expect(fineCss).toContain('@layer sully-manual-timestamp');
    expect(fineCss).toContain('@layer sully-fine-tune-text');
    expect(fineCss).not.toContain('@layer sully-manual-avatar');
    const next = validateDecoration({format:'sullyos-chat-decoration',version:1,name:'新白框',parts:{css:whiteboxCss}});
    const switched = {...equipped, ...(await decorationPatches(next,['css'],'character',equipped,{} as OSTheme,'trial')).character};
    const nextFine = mergeChatFineTune(resolveDecorationTheme({} as OSTheme, switched), switched.chatFineTune);
    expect(nextFine.chatTimestampLayoutManual).toBe(false);
    expect(nextFine.chatBubbleFontSize).toBe(16);
});
