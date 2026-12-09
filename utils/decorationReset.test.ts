import { describe, it, expect } from 'vitest';
import {decorationCssPatch,decorationPatches, exportDecoration, validateDecoration, resolveDecorationTheme} from './chatDecoration';
import {decorationSelection} from './decorationPriority';
import {recoverWhiteboxBackground} from './decorationLibrary';
import {decorationSourceKey} from './beautyUsage';
import {resetChatDecoration} from './decorationReset';
import { PRESET_THEMES } from '../components/chat/ChatConstants';
import { resolveActiveSound } from './whiteboxSound';
import type { CharacterProfile, OSTheme } from '../types';

const char = { id: 'c', chromeCustomCss: '/* @sully-sound {"src":"ding"} */' } as CharacterProfile;
const theme = { chatSound: { src: 'chime' }, chatBackground: 'global-image' } as OSTheme;
describe('分类恢复默认', () => {
    it('removes legacy bubble frames without altering the saved bubble or its colors', () => {
        const bubble = structuredClone(PRESET_THEMES.default);
        bubble.user.avatarDecoration = 'old-frame';
        bubble.ai.avatarDecoration = 'old-frame';
        const result = resetChatDecoration('avatar', char, theme, bubble);
        expect(result.bubble?.user.avatarDecoration).toBeUndefined();
        expect(result.bubble?.ai.avatarDecoration).toBeUndefined();
        expect(result.bubble?.user.backgroundColor).toBe(bubble.user.backgroundColor);
        expect(bubble.user.avatarDecoration).toBe('old-frame');
        expect(result.character.chromeCustomCss).not.toContain('sully-composer:avatar');
    });
    it('explicitly disables inherited sound and background', () => {
        const sound = { ...char, ...resetChatDecoration('sound', char, theme, PRESET_THEMES.default).character };
        expect(resolveActiveSound(sound.chromeCustomCss, sound.chatSound, undefined, theme.chatSound)?.src).toBe('none');
        expect(resetChatDecoration('background', char, theme, PRESET_THEMES.default).character.chatBackground).toBe('');
    });
    it('restores only the applied whitebox background after multiple overrides and a reload', async () => {
        const css = '.sully-chat-root{background-image:url(https://example.org/paint);color:pink}.sully-chat-header{color:gold}';
        const outfit = validateDecoration({format:'sullyos-chat-decoration',version:1,name:'skin',parts:{
            css, background:{image:'https://example.org/original',style:'paper'},
        }});
        const worn = {...char,...(await decorationPatches(outfit,['background','css'],'character',char,theme)).character};
        const picked = {...worn,...decorationSelection(worn,{chatBackground:'manual'},'character')};
        expect(picked.chromeCustomCss).not.toContain('/paint');
        const background = validateDecoration({format:outfit.format,version:1,name:'replacement',parts:{
            background:{image:'https://example.org/temp',style:'grid'},
            css:'/* sully-composer:background */\n.sully-chat-messages{background:red}\n/* end-sully-composer:background */',
        }});
        const next = {...picked,...(await decorationPatches(background,['background','css'],'character',picked,theme)).character};
        next.chromeCustomCss += '.sully-chat-header{border:3px solid blue}';
        const exported = await exportDecoration('组合',theme,next,PRESET_THEMES.default);
        expect(JSON.stringify(exported)).not.toMatch(/example.org\/(?:paint|original)/);
        const soundReset = resetChatDecoration('sound',next,theme,PRESET_THEMES.default);
        const loaded = JSON.parse(JSON.stringify({...next,...soundReset.character}));
        for (const changes of [resetChatDecoration('background',loaded,theme,PRESET_THEMES.default).character,
            decorationSelection(loaded,{chatBackground:undefined},'character')]) {
            expect(changes.chatBackground).toBe('https://example.org/original');
            expect(changes.chatAppearance?.chatBackgroundStyle).toBe('paper');
            expect(changes.chromeCustomCss).toContain('/paint');
            expect(changes.chromeCustomCss).toContain('border:3px solid blue');
            expect(changes.chromeCustomCss).not.toMatch(/background:red|composer:background/);
            expect(changes.chatSound).toBeUndefined();
        }
    });
    it('keeps the covered whitebox through CSS edits and OSContext’s second selection pass', async () => {
        const skin = '.sully-chat-root{background-image:url(https://example.org/skin)}.sully-chat-header{color:gold}';
        const outfit = validateDecoration({format:'sullyos-chat-decoration',version:1,name:'白框',parts:{css:skin}});
        const before = {...char,...(await decorationPatches(outfit,['css'],'character',char,theme)).character};
        const wearing = {...before,...decorationSelection(before,{chatBackground:'photo'},'character')};
        const appended = wearing.chromeCustomCss + '.sully-chat-root::after{content:"";background:rgba(0,0,0,.5)}';
        const patch = decorationCssPatch(appended,'character',wearing,theme);
        const saved = {...wearing,...decorationSelection(wearing,patch,'character')};
        expect(saved.chatBackground).toBe('photo');
        const clear = resetChatDecoration('background',saved,theme,PRESET_THEMES.default).character;
        expect(clear.chromeCustomCss).toContain('example.org/skin');
        expect(clear.chromeCustomCss).toContain('rgba(0,0,0,.5)');
        expect(decorationSelection(saved,clear,'character')).toEqual(clear);
        const explicit = {...saved,...decorationCssPatch('', 'character',saved,theme,true)};
        expect(resetChatDecoration('background',explicit,theme,PRESET_THEMES.default).character.chromeCustomCss).not.toContain('example.org/skin');
        const removedActiveWallpaper = {...before,...decorationCssPatch('.sully-chat-header{color:blue}','character',before,theme)};
        expect(resetChatDecoration('background',removedActiveWallpaper,theme,PRESET_THEMES.default).character.chromeCustomCss).not.toContain('example.org/skin');
    });
    it('restores global wallpaper without exporting its dormant layer or changing unrelated settings', async () => {
        const style = '.sully-chat-root{background-image:url(https://example.org/g)}.sully-chat-header{color:red}';
        const outfit = validateDecoration({format:'sullyos-chat-decoration',version:1,name:'全局白框',parts:{css:style}});
        const changes = await decorationPatches(outfit,['css'],'global',char,theme);
        const worn = {...theme,...changes.theme};
        const picked = {...worn,...decorationSelection(worn,{chatBackground:'photo'},'global')};
        const cleared = {...picked,...decorationSelection(picked,{chatBackground:undefined},'global')};
        expect(picked.chatChromeCustomCss).not.toContain('example.org/g');
        expect(cleared.chatChromeCustomCss).toContain('example.org/g');
        expect(cleared.chatChromeCustomCss).toContain('color:red');
        expect(cleared.chatSound).toEqual(worn.chatSound);
    });
    it('recovers withdrawn legacy wallpaper only from the exact saved revision, preserving the active chrome', async () => {
        const original = validateDecoration({format:'sullyos-chat-decoration',version:1,name:'同名',parts:{css:'.sully-chat-root{background:gold}.sully-chat-header{color:red}'}});
        const other = {...original,parts:{css:'.sully-chat-root{background:pink}'}};
        const originalKey = await decorationSourceKey(original);
        expect(await recoverWhiteboxBackground(originalKey,[()=>other])).toBeUndefined();
        const recovered = await recoverWhiteboxBackground(originalKey,[()=>other,()=>original]);
        const legacy = {...char,chatBackground:'temp',chromeCustomCss:'.sully-chat-header{color:blue}'};
        const result = resetChatDecoration('background',legacy,theme,PRESET_THEMES.default,recovered).character;
        expect(result.chromeCustomCss).toContain('background:gold');
        expect(result.chromeCustomCss).toContain('color:blue');
        expect(result.chromeCustomCss).not.toContain('color:red');
    });
    it('restores the live global whitebox for a character following global',() => {
        const global = {...theme,chatChromeCustomCss:'.sully-chat-root{background:gold}'};
        const own = {...char,...decorationSelection(char,{chatBackground:'chosen'},'character')};
        expect(resolveDecorationTheme(global,own).chatChromeCustomCss).not.toContain('gold');
        const cleared = {...own,...resetChatDecoration('background',own,global,PRESET_THEMES.default).character};
        expect(resolveDecorationTheme(global,cleared).chatChromeCustomCss).toContain('gold');
    });
    it('whitebox reset preserves the bound sound and resets layout', () => {
        const result = resetChatDecoration('whitebox', char, theme, PRESET_THEMES.default).character;
        expect(result.chatSound?.src).toBe('ding');
        expect(result.chatAppearance?.chatAvatarShape).toBe('circle');
        expect(result.chromeCustomCss).toBe('');
        expect(result.chatDecorationCssIsolated).toBe(true);
    });
});
