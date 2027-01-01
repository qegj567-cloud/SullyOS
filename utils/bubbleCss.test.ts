// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import BubbleMaker from '../components/chat/BubbleMaker';
import { renderChatDecorationSample } from '../components/chat/ChatDecorationSample';
import { COLLABORATION_MAKER_MAP, installableToChatTheme, validateInstallableArtifact } from '../features/collaboration/makers';
import { parseReplyWorks } from '../features/collaboration/replyWorks';
import { BUBBLE_SELECTOR_GROUPS } from './chatWhitebox';
import { decorationPatches, parseDecorationText, readBubbleDecoration } from './chatDecoration';
import { checkWorkshopCss, makeWorkshopPreset, workshopPrompt } from './decorationWorkshop';
import { scopeBubbleThemeCss } from './bubbleCss';
import { decorationPreviewScenes } from './decorationPreviewScenes';
import { withdrawWhiteboxParts } from './whiteboxParts';
import { DB } from './db';
import type { CharacterProfile, ChatTheme, OSTheme } from '../types';

const os = { customThemes: [] as ChatTheme[], characters: [], addToast: vi.fn(), addCustomTheme: vi.fn() };
vi.mock('../context/OSContext', () => ({useOS: () => os}));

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
    '.sully-chat-message-ai .sully-voice-bar{outline:none}',
].join('\n');

const prompt = COLLABORATION_MAKER_MAP['bubble-theme'].prompt;
const [example] = parseReplyWorks(prompt).installables;
const withCss = (customCss: string) => ({...example, payload: {...example.payload, customCss}});
const legacyCss = [
    '.sully-chat-root {--accent:teal}',
    '.sully-chat-root *:not(pre):not(code) {color:var(--accent)}',
    '.chat-profile-sheet * {font-weight:500}',
    '.sully-chat-transfer-dialog {padding:8px}',
    'div[class*="max-w-sm"]:has(button) {border-radius:10px}',
    '.sully-bubble-user::after {content:"";color:var(--accent)}',
].join('\r\n');

async function withMaker(props: React.ComponentProps<typeof BubbleMaker>, verify: (host: HTMLElement) => Promise<void>) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const view = createRoot(host);
    try {
        await act(async () => view.render(React.createElement(BubbleMaker, props)));
        await verify(host);
    } finally {
        await act(async () => view.unmount());
        os.customThemes = [];
        os.addToast.mockClear();
        os.addCustomTheme.mockClear();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    }
}

async function click(host: HTMLElement, text: string, index = 0) {
    const button = [...host.querySelectorAll('button')].filter(b => b.textContent?.trim().endsWith(text))[index];
    expect(button, text).toBeTruthy();
    await act(async () => button.click());
}

async function editCss(host: HTMLElement, value: string) {
    const textarea = host.querySelector('textarea')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, value);
        textarea.dispatchEvent(new Event('input', {bubbles: true}));
    });
}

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
    const onSaveTheme = vi.fn(async () => {});
    await withMaker({embedded: true, initialTheme: installableToChatTheme(withCss(css)), onSaveTheme}, async host => {
        expect(host.querySelector(root)).toBeNull();
        expect(host.querySelector('[data-bubble-preview="A"] ' + wrapper)).toBeTruthy();
        expect(host.textContent).toContain('[data-bubble-preview="A"] ' + wrapper);
        await click(host, '保存');
        expect(onSaveTheme).toHaveBeenCalledWith(expect.objectContaining({ customCss: css }));
    });
});

it('keeps the original mixed stylesheet when changing a tail, including after a textarea normalizes CRLF', async () => {
    const initialTheme = parseDecorationText(JSON.stringify(installableToChatTheme(withCss(legacyCss)))).parts.bubbles!;
    const onSaveTheme = vi.fn(async (_theme: ChatTheme) => {});
    await withMaker({embedded: true, initialTheme, onSaveTheme}, async host => {
        await click(host, '左右分屏');
        await click(host, '不显示');
        expect(host.querySelector(root)).toBeNull();
        expect(host.querySelector('[data-bubble-preview="A"] .sully-bubble-user.sully-bubble-tail-hidden')).toBeTruthy();
        expect(host.querySelector('[data-bubble-preview="B"] .sully-bubble-user.sully-bubble-tail-visible')).toBeTruthy();
        for (const panel of ['A', 'B']) {
            expect(host.textContent).toContain(`[data-bubble-preview="${panel}"]{--accent:teal}`);
            expect(host.textContent).toContain(`:where([data-bubble-preview="${panel}"]) .chat-profile-sheet *`);
        }
        const inserted = vi.spyOn(document.head, 'appendChild');
        await click(host, '保存');
        expect(inserted).not.toHaveBeenCalled();
        await click(host, '自定义CSS');
        expect(host.textContent).toContain('已兼容原有 CSS');
        expect(host.textContent).not.toContain('超出限定范围');
        await editCss(host, legacyCss.replace('--accent:teal', '--accent:red'));
        expect(host.textContent).toContain('5 处问题，仅显示前 3 处');
        expect(host.textContent?.match(/超出限定范围/g)).toHaveLength(3);
        await click(host, '保存');
        expect(onSaveTheme).toHaveBeenCalledTimes(1);
        await editCss(host, legacyCss.replace(/\r\n/g, '\n'));
        await click(host, '保存');
        expect(onSaveTheme).toHaveBeenCalledTimes(2);
        for (const [saved] of onSaveTheme.mock.calls) {
            expect(saved.customCss).toBe(legacyCss);
            const restored = parseDecorationText(JSON.stringify(await readBubbleDecoration(saved)));
            expect(restored.parts.bubbles).toMatchObject({customCss: legacyCss, user: {tailMode: 'none'}, ai: initialTheme.ai});
        }
        // Once an in-scope replacement has been saved, the old exemption expires.
        await editCss(host, '.sully-bubble-user{color:teal}');
        await click(host, '保存');
        await editCss(host, legacyCss);
        await click(host, '保存');
        expect(onSaveTheme).toHaveBeenCalledTimes(3);
        expect(host.textContent).toContain('超出限定范围');
    });
    expect(() => checkWorkshopCss('bubbles', legacyCss)).toThrow('超出限定范围');
    expect(validateInstallableArtifact(withCss(legacyCss)).join()).toContain('超出限定范围');
});

it('uses only the current library selection as the baseline and respects remix restrictions', async () => {
    os.customThemes = [
        {...installableToChatTheme(withCss(legacyCss)), id: 'imported'},
        {...installableToChatTheme(withCss(css)), id: 'other'},
    ];
    const origin = {kind: 'imported', allowRemix: false, allowRedistribute: false, credit: '作者'};
    vi.spyOn(DB, 'getAsset').mockImplementation(async key => key === 'decoration_origin_bubble-imported' ? JSON.stringify(origin) : null);
    const write = vi.spyOn(DB, 'saveAsset').mockResolvedValue(undefined);
    await withMaker({}, async host => {
        await act(async () => host.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
        await click(host, '选择载入');
        await click(host, '保存');
        expect(os.addToast).toHaveBeenCalledWith(expect.stringContaining('作者禁止二改'), 'error');
        expect(os.addCustomTheme).not.toHaveBeenCalled();
        origin.allowRemix = true;
        await click(host, '仅组末');
        await click(host, '保存');
        const saved = os.addCustomTheme.mock.calls[0][0];
        expect(saved.id).not.toBe('imported');
        expect(saved).toMatchObject({customCss: legacyCss, user: {tailMode: 'last'}});
        expect(write).toHaveBeenCalledWith('decoration_origin_bubble-' + saved.id, expect.stringContaining('"allowRedistribute":false'));
        await click(host, '选择载入', 1);
        await click(host, '自定义CSS');
        await editCss(host, legacyCss);
        await click(host, '保存');
        expect(os.addCustomTheme).toHaveBeenCalledTimes(1);
        expect(host.textContent).toContain('超出限定范围');
    });
});

it.each([
    ['.sully-chat-root{color:teal', '不可渲染'],
    ['/* no rules */', '未生成有效规则'],
])('rejects broken or empty rules even when the original is unchanged: %s', async (source, message) => {
    const onSaveTheme = vi.fn(async () => {});
    await withMaker({embedded: true, initialTheme: installableToChatTheme(withCss(source)), onSaveTheme}, async host => {
        await click(host, '不显示');
        await click(host, '保存');
        expect(onSaveTheme).not.toHaveBeenCalled();
        expect(os.addToast).toHaveBeenCalledWith(expect.stringContaining(message), 'error');
    });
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

const sided = [
    '.sully-chat-message-ai .sully-voice-bar', '.sully-chat-message-user .sully-bubble-user::before',
    root + ' .sully-chat-message-ai .sully-voice-bar-shell > .sully-voice-bar',
    ':where(.sully-chat-root) .sully-chat-message-user .sully-voice-bar:hover',
    '.sully-chat-message-ai[data-selecting="a > b"] .sully-voice-bar',
    '.sully-chat-message-user:not([data-selecting]):hover\n  .sully-voice-bar-wave-segment',
    '.sully-chat-message-ai .sully-chat-message-content .sully-voice-bar',
    '.sully-chat-message-ai :is(.sully-voice-bar, .sully-voice-bar-button)',
];

it('lets a bubble or voice bar be limited to one side, but never the message row or anything else in it', () => {
    for (const selector of sided) {
        const value = selector + '{color:red}';
        expect(checkWorkshopCss('bubbles', value), selector).toBe(value);
        expect(validateInstallableArtifact(withCss(value)), selector).toEqual([]);
    }
    for (const invalid of [
        '.sully-chat-message-user', '.sully-chat-message-ai:hover', '.sully-chat-message-ai::before', '.sully-chat-message-ai:has(.sully-voice-bar)',
        '.sully-chat-message .sully-voice-bar', '.sully-chat-message-ai-x .sully-voice-bar', '.sully-chat-message-ai\\.x .sully-voice-bar',
        '.sully-chat-message-ai .sully-chat-avatar-wrap', '.sully-chat-message-user .sully-chat-card', '.sully-chat-message-ai .sully-chat-message-content',
        '.sully-chat-message-ai *', '.sully-chat-message-ai > div', '.sully-chat-message-ai div .sully-voice-bar', '.sully-chat-message-ai .sully-chat-message-user .sully-voice-bar',
        '.sully-chat-message-ai ~ .sully-chat-message-user .sully-voice-bar', '.sully-chat-message-ai + .sully-voice-bar', '.sully-chat-message-ai ~ .sully-bubble-ai',
        '.sully-chat-message-ai .sully-voice-bar + div', '.sully-chat-message-ai .sully-voice-bar ~ .sully-chat-timestamp',
        '.sully-chat-message-ai :is(.sully-voice-bar, .sully-chat-name)', '.sully-chat-message-ai :not(.sully-voice-bar)',
        '.sully-chat-message-ai .sully-voice-bar, .sully-chat-header', '.sully-chat-message-ai .sully-voice-bar, .sully-chat-message-ai',
    ]) {
        const value = invalid + '{color:red}';
        expect(() => checkWorkshopCss('bubbles', value), invalid).toThrow('超出限定范围');
        expect(validateInstallableArtifact(withCss(value)).join(), invalid).toContain('超出限定范围');
    }
    for (const text of [prompt, workshopPrompt('bubbles')]) expect(text).toContain('.sully-chat-message-ai .sully-voice-bar');
});

it('matches one side of the right member in groups and in the maker preview, where the scope sits on the row itself', () => {
    const row = (who: string, attributes: string) => `<div class="sully-chat-message sully-chat-message-${who} ${attributes}><div class="sully-chat-message-content"><div class="sully-voice-bar-shell"><button class="sully-voice-bar"></button></div></div></div>`;
    const host = document.createElement('div');
    host.className = 'sully-chat-root';
    host.innerHTML = row('ai', 'a"') + row('ai', 'b"') + row('user', 'me"') + row('ai', '" data-bubble-preview="A"') + row('user', '" data-bubble-preview="A"');
    const bars = [...host.querySelectorAll('.sully-voice-bar')];
    const hits = (scoped: string) => { const selector = scoped.slice(0, scoped.indexOf('{')); return bars.map(bar => bar.matches(selector)).map(Number).join(''); };
    for (const prefix of ['', root + ' ', ':where(.sully-chat-root) ']) {
        const ai = prefix + '.sully-chat-message-ai:not([data-x]) .sully-voice-bar{color:red}';
        expect(hits(scopeBubbleThemeCss(ai, '.a'))).toBe('10000');
        expect(hits(scopeBubbleThemeCss(ai, '.me'))).toBe('00000');
        expect(hits(scopeBubbleThemeCss(ai.replace('-ai', '-user'), '.me'))).toBe('00100');
        expect(hits(scopeBubbleThemeCss(ai, '[data-bubble-preview="A"]', 'preview'))).toBe('00010');
    }
    // 范围外的旧写法保持原来的处理，不因此在群聊里开始生效
    expect(scopeBubbleThemeCss('.sully-chat-message-ai{margin:0}', '.a')).toBe('.a .sully-chat-message-ai{margin:0}');
});

it('导出气泡前按导入的规则检查，对方无法导入时不导出', async () => {
    const theme = { ...makeWorkshopPreset('bubbles').parts.bubbles!, id: 'custom-1', name: '示例', type: 'custom' as const, customCss: '.sully-bubble-ai{color:red;&:hover{color:blue}}' };
    os.customThemes = [theme];
    await withMaker({}, async host => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.includes('我的自定义气泡'))!.click());
        await click(host, '导出');
        await vi.waitFor(() => expect(os.addToast.mock.calls).toEqual([['他人将无法导入此作品，请修改后再分享。此气泡样式包含嵌套规则，无法导入：.sully-bubble-ai', 'error']]));
    });
});
