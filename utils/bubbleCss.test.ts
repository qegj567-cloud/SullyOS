// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import BubbleMaker from '../components/chat/BubbleMaker';
import { renderChatDecorationSample } from '../components/chat/ChatDecorationSample';
import { COLLABORATION_MAKER_MAP, installableToChatTheme, parseInstallableArtifactBlocks, validateInstallableArtifact } from '../features/collaboration/makers';
import { BUBBLE_SELECTOR_GROUPS } from './chatWhitebox';
import { decorationPatches, parseDecorationText, readBubbleDecoration } from './chatDecoration';
import { checkWorkshopCss, workshopPrompt } from './decorationWorkshop';
import { scopeBubbleThemeCss } from './bubbleCss';
import { decorationPreviewScenes } from './decorationPreviewScenes';
import { withdrawWhiteboxParts } from './whiteboxParts';
import type { CharacterProfile, OSTheme } from '../types';

vi.mock('../context/OSContext', () => ({useOS: () => ({ customThemes: [], characters: [], addToast: vi.fn() })}));

const root = '.sully-chat-root';
const wrapper = '.sully-chat-message-content div:has(> div > .sully-bubble-ai)';
const pair = ':is(.sully-bubble-user, .sully-bubble-ai)';
const css = [
    '/* .sully-chat-header, .sully-bubble-ai */ :where(.sully-bubble-ai, .sully-bubble-user)::before{content:""}',
    ':where(.sully-chat-root) .sully-bubble-ai/**/:hover{opacity:1}',
    '.sully-bubble-ai:where(.sully-chat-message-ai *) .sully-chat-reply + div{opacity:1}',
    root + ' ' + wrapper + '{padding:4px}',
    root + ' .sully-chat-message-content div:has(> div > ' + pair + ') > div{position:relative}',
    root + ' ' + pair + ':not(:has(.sully-voice-bar-shell)){color:teal}',
    root + ' .sully-bubble-user, .sully-bubble-ai::after{outline:none}',
    '@media (max-width:480px){:where(.sully-voice-bar, .sully-voice-bar-button){color:navy}}',
].join('\n');

const prompt = COLLABORATION_MAKER_MAP['bubble-theme'].prompt;
const [example] = parseInstallableArtifactBlocks(prompt).artifacts;
const withCss = (customCss: string) => ({...example, payload: {...example.payload, customCss}});

it('accepts only bubble-scoped alternatives in the maker and collaboration', () => {
    expect(prompt).toContain(wrapper);
    expect(workshopPrompt('bubbles')).toContain(wrapper);
    for (const value of [css, ...BUBBLE_SELECTOR_GROUPS.flatMap(group => group.selectors.map(s => s + '{color:red}'))]) {
        expect(checkWorkshopCss('bubbles', value)).toBe(value);
        expect(validateInstallableArtifact(withCss(value))).toEqual([]);
    }
    for (const invalid of [
        root, root + ' .sully-chat-header', '.sully-chat-message-content', 'body:has(.sully-bubble-user)',
        root + ' :is(.sully-bubble-user, .sully-chat-header)', ':not(.sully-bubble-ai)',
        wrapper + ' + div', wrapper + ' > button', wrapper.replace('ai)', 'ai, .sully-chat-header)'),
        '.sully-bubble-user:hover ~ .sully-chat-timestamp', pair + ', .sully-chat-inputbar',
        '.sully-bubble', '.sully-bubble-unknown', '.sully-bubble-ai2', '.sully-voice-bar-fake',
        ':where(.sully-bubble-ai, /* .sully-bubble-user */ .sully-chat-name)',
        '.sully-bubble-ai/**/:hover + .sully-chat-header',
    ]) {
        const value = invalid + '{color:red}';
        expect(() => checkWorkshopCss('bubbles', value), invalid).toThrow('超出限定范围');
        expect(validateInstallableArtifact(withCss(value)).join(), invalid).toContain('超出限定范围');
    }
});

it('renders and saves the reported selectors without adding a chat root around the editor', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const view = createRoot(host);
    const onSaveTheme = vi.fn(async () => {});
    try {
        await act(async () => view.render(React.createElement(BubbleMaker, {
            embedded: true, initialTheme: installableToChatTheme(withCss(css)), onSaveTheme,
        })));
        expect(host.querySelector(root)).toBeNull();
        expect(host.querySelector('[data-bubble-preview="A"] ' + wrapper)).toBeTruthy();
        expect(host.textContent).toContain('[data-bubble-preview="A"] ' + wrapper);
        await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === '保存')!.click());
        expect(onSaveTheme).toHaveBeenCalledWith(expect.objectContaining({ customCss: css }));
    } finally {
        await act(async () => view.unmount());
        vi.unstubAllGlobals();
    }
});

it('scopes each list item after the chat root, leaving nested commas, strings and keyframes untouched', () => {
    const other = '@keyframes fade{from{opacity:0}to{opacity:1}}';
    const scoped = scopeBubbleThemeCss(css + other + '.sully-bubble-ai::after{content:",.sully-bubble-user"}', '.member');
    expect(scoped).toContain(root + ' .member ' + wrapper);
    expect(scoped).toContain('/* .sully-chat-header, .sully-bubble-ai */ .member :where(.sully-bubble-ai, .sully-bubble-user)::before');
    expect(scoped).toContain('.member .sully-bubble-ai:where(.sully-chat-message-ai *) .sully-chat-reply + div');
    expect(scoped).toContain(':where(.sully-chat-root) .member .sully-bubble-ai/**/:hover');
    expect(scoped).toContain(root + ' .member ' + pair + ':not(:has(.sully-voice-bar-shell))');
    expect(scoped).toContain('.member .sully-bubble-user, .member .sully-bubble-ai::after');
    expect(scoped).toContain('{.member :where(.sully-voice-bar, .sully-voice-bar-button)');
    expect(scoped).toContain(other + '.member .sully-bubble-ai::after{content:",.sully-bubble-user"}');
});

it('treats the wrapper as part of the bubble when switching styles and selecting preview scenes', () => {
    const layout = '.sully-chat-message-content div{margin:1px}';
    const removed = withdrawWhiteboxParts(css + layout, ['bubbles']);
    expect(removed).toContain(layout);
    expect(removed).not.toContain('div:has(');
    const bubbles = installableToChatTheme(withCss(css));
    const scenes = (extra = '') => decorationPreviewScenes({ parts: { bubbles, css: extra } }).map(s => s.id);
    expect(scenes()).toEqual(expect.arrayContaining(['conversation', 'voice']));
    expect(scenes()).not.toContain('transfer');
    expect(scenes(root + ' .sully-bubble-ai, .sully-chat-header{color:red}')).toContain('transfer');
});

it('round-trips the prompted example, the reported CSS and a legacy theme through the actual preview and installer', async () => {
    for (const artifact of [example, withCss(css), withCss('.sully-bubble-user{color:pink}')]) {
        expect(validateInstallableArtifact(artifact)).toEqual([]);
        const theme = installableToChatTheme(artifact);
        const exported = await readBubbleDecoration(theme);
        const restored = parseDecorationText(JSON.stringify(exported));
        const sample = renderChatDecorationSample(restored, 'conversation', 'bubbles');
        const host = document.createElement('div');
        host.innerHTML = sample.markup;
        expect(host.querySelector(root + ' ' + wrapper)).toBeTruthy();
        expect(sample.css).toContain(theme.customCss);
        const patch = await decorationPatches(restored, ['bubbles'], 'character', {id:'role'} as CharacterProfile, {} as OSTheme);
        expect(patch.bubble?.customCss).toBe(theme.customCss);
        expect(patch.character.bubbleStyle).toBe(patch.bubble?.id);
        expect(patch.character.chromeCustomCss).toBeUndefined();
    }
});
