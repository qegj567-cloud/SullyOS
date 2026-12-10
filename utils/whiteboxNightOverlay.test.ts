import { expect, it } from 'vitest';
import type { CharacterProfile, OSTheme } from '../types';
import { PRESET_THEMES } from '../components/chat/ChatConstants';
import { decorationCssPatch, exportDecoration, resolveDecorationTheme } from './chatDecoration';
import { decorationSelection } from './decorationPriority';
import { embeddedWhiteboxParts, followedWhiteboxCss, withdrawWhiteboxParts } from './whiteboxParts';

const scrim = '.sully-chat-messages::after{content:"";position:absolute;inset:0;pointer-events:none}' +
    '@media(prefers-color-scheme:dark){.sully-chat-messages::after{background:var(--shade)}}';
const shade = '.sully-chat-root{--shade:rgba(0,0,0,.55)}';
const wallpaper = '.sully-chat-root{background-image:url(https://example.org/whitebox.jpg)!important}';
const photo = 'https://example.org/uploaded.jpg';
const role = { id:'role', chatBackground:photo } as CharacterProfile;

it('keeps a whitebox night scrim when an uploaded picture supersedes its wallpaper', async () => {
    const theme = { chatChromeCustomCss:shade + wallpaper + scrim } as OSTheme;
    const character = { ...role, ...decorationSelection(role, {chatBackground:photo}, 'character') };
    const effective = resolveDecorationTheme(theme, character).chatChromeCustomCss!;
    expect(effective).toContain(scrim);
    expect(effective).toContain(shade);
    expect(effective).not.toContain('whitebox.jpg');
    const exported = await exportDecoration('当前聊天', theme, character, PRESET_THEMES.default);
    expect(exported.parts.background?.image).toBe(photo);
    expect(exported.parts.css).toContain(scrim);
});

it('applying scrim-only custom CSS does not reset the character or global photo', () => {
    const theme = {chatBackground:photo} as OSTheme;
    for (const scope of ['global', 'character'] as const) {
        const patch = decorationCssPatch(shade + scrim, scope, role, theme);
        expect(patch).not.toHaveProperty('chatBackground');
    }
});

it('retains an image pseudo-element and its layout only with the wallpaper it draws', () => {
    const layer = '.sully-chat-root:before{position:absolute;inset:0;content:""}' +
        '.sully-chat-root:before{background:var(--picture)}';
    const css = '.sully-chat-root{--file:url(https://example.org/paper.jpg);--picture:var(--file)}' + layer + scrim;
    const removed = withdrawWhiteboxParts(css,['background']);
    expect(removed).not.toContain('.sully-chat-root:before');
    expect(removed).toContain(scrim);
    const onlyWallpaper = followedWhiteboxCss(css,['background']);
    expect(onlyWallpaper).toContain(layer);
    expect(onlyWallpaper).toContain('--file:url(');
    expect(onlyWallpaper).not.toContain('messages::after');
});

it('respects explicit background maker ownership even for a color-only pseudo-element', () => {
    const tagged = '/* sully-composer:background */\n' + scrim + '\n/* end-sully-composer:background */';
    expect(embeddedWhiteboxParts(tagged)).toContain('background');
    expect(followedWhiteboxCss(tagged,['background'])).toContain(scrim);
    expect(withdrawWhiteboxParts(tagged,['background']).trim()).toBe('');
});

it('keeps a translucent tint painted directly on the message area, including mixed image and color declarations', () => {
    const css = '.sully-chat-messages{background-image:url(cover.jpg);background-color:#0008}' +
        '@media(prefers-color-scheme:dark){.sully-chat-messages{background:rgb(0 0 0 / 65%)!important}}';
    const clean = withdrawWhiteboxParts(css,['background']);
    expect(clean).not.toContain('cover.jpg');
    expect(clean).toContain('background-color:#0008');
    expect(clean).toContain('background:rgb(0 0 0 / 65%)!important');
    expect(followedWhiteboxCss(css,['background'])).not.toContain('#0008');
});

it.each(['#101010', 'linear-gradient(#123, navy)'])('supersedes an opaque pseudo-element wallpaper painted with %s', paint => {
    const layer = '.sully-chat-root::before{content:"";position:absolute;inset:0;background:' + paint + '}';
    const gradientTint = '.sully-chat-messages::after{content:"";background:linear-gradient(#0009,rgba(0,0,0,.4))}';
    expect(withdrawWhiteboxParts(layer + gradientTint,['background'])).toBe(gradientTint);
    expect(followedWhiteboxCss(layer + gradientTint,['background'])).toBe(layer);
    expect(withdrawWhiteboxParts(layer + '.sully-chat-root::before{opacity:.5}',['background'])).toContain(layer);
});

it('keeps media and required tokens in a saved wallpaper, without unrelated typeface bytes', () => {
    const css = '@font-face{font-family:decor;src:url(font.woff2)}@media(min-width:320px){' + wallpaper + '}';
    expect(followedWhiteboxCss(css,['background'])).toBe('@media(min-width:320px){' + wallpaper + '}');
});
