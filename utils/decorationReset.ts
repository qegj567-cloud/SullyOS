import type { CharacterProfile, ChatTheme, OSTheme } from '../types';
import type { BeautyCategory } from './beautyCategories';
import { decorationSelection, restoreChatBackground } from './decorationPriority';
import { type WhiteboxPart } from './whiteboxParts';
import { LAYOUT_DEFAULTS, resolveDecorationTheme } from './chatDecoration';
import { replaceWorkshopCss } from './decorationWorkshop';
import { resolveActiveSound, stripWhiteboxSoundDirective } from './whiteboxSound';

/** Explicit defaults override inherited global settings; saved presets remain intact. */
export function resetChatDecoration(category: BeautyCategory, char: CharacterProfile, theme: OSTheme, activeBubble: ChatTheme, recovered?: OSTheme['chatWhiteboxBackground']) {
    const character: Partial<CharacterProfile> = {};
    let bubble: ChatTheme | undefined;
    if (category === 'background') {
        const inheritImage = theme.chatWhiteboxBackground && theme.chatWhiteboxBackground.image === theme.chatBackground;
        return {character:restoreChatBackground(char, 'character', inheritImage ? undefined : '', recovered), bubble};
    }
    const effectiveCss = stripWhiteboxSoundDirective([resolveDecorationTheme(theme,char).chatChromeCustomCss, char.chromeCustomCss].filter(Boolean).join('\n'));
    if (category === 'avatar') {
        character.chatSound = resolveActiveSound(char.chromeCustomCss, char.chatSound, theme.chatChromeCustomCss, theme.chatSound) || { src: 'none' };
        character.chatSoundBound = false;
        bubble = structuredClone(activeBubble);
        bubble.id = 'decoration-reset-' + crypto.randomUUID();
        bubble.name += '（无头像框）';
        bubble.type = 'custom';
        for (const side of ['user', 'ai'] as const) {
            delete bubble[side].avatarDecoration;
            delete bubble[side].avatarDecorationX;
            delete bubble[side].avatarDecorationY;
            delete bubble[side].avatarDecorationScale;
            delete bubble[side].avatarDecorationRotate;
        }
        character.bubbleStyle = bubble.id;
        character.chromeCustomCss = replaceWorkshopCss(effectiveCss, 'avatar', '');
        character.chatDecorationCssIsolated = true;
    } else if (category === 'bubbles') {
        character.bubbleStyle = 'default';
    } else if (category === 'sound') {
        character.chromeCustomCss = stripWhiteboxSoundDirective(char.chromeCustomCss || '');
        character.chatSound = { src: 'none' };
        character.chatSoundBound = false;
    } else if (category === 'profile') {
        character.chatProfileAppearance = {customCss:''};
    } else if (category === 'psyche') {
        character.thinkingChainStyle = 'echo';
        character.thinkingChainCustomCss = '';
        character.thinkingChainCustomColors = undefined;
    } else if (category === 'whitebox') {
        character.chatWhiteboxBackground = null;
        character.chromeCustomCss = '';
        character.chatDecorationCssIsolated = true;
        character.chatAppearance = { ...LAYOUT_DEFAULTS, chatBackgroundStyle: char.chatAppearance?.chatBackgroundStyle };
        character.chatFineTune = { enabled: true };
        character.chatSound = resolveActiveSound(char.chromeCustomCss, char.chatSound, theme.chatChromeCustomCss, theme.chatSound) || { src: 'none' };
        character.chatSoundBound = false;
    }
    const parts: WhiteboxPart[] = category === 'avatar' ? ['avatar:user','avatar:ai'] : ['bubbles','profile','psyche'].includes(category) ? [category as WhiteboxPart] : [];
    return { character: decorationSelection(char,character,'character',parts,''), bubble };
}
