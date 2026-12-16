import { expect, it } from 'vitest';
import type { CharacterProfile, OSTheme } from '../types';
import { PRESET_THEMES } from '../components/chat/ChatConstants';
import { decorationPatches, exportDecoration, validateDecoration } from './chatDecoration';
import { decorationPreviewScenes } from './decorationPreviewScenes';
import { withdrawWhiteboxParts } from './whiteboxParts';

const whitebox = [
    '.sully-bubble-ai{--ink:var(--base);--base:purple;--unused:yellow;background:navy}',
    '.sully-bubble-ai::after,.sully-voice-bar::before{content:"old tail"}',
    '@media(min-width:1px){.sully-bubble-ai > .border-l-2,.sully-bubble-user > div[class*="border-l"]{color:var(--ink)!important}}',
    '.sully-bubble-ai div:first-child > span.truncate:before{content:"quote"}',
    '.sully-chat-reply-text{letter-spacing:1px}',
].join('\n');
const quoteLimit = ':where(.sully-chat-reply, .sully-chat-reply *)';
const pack = (parts: Record<string, unknown>) => validateDecoration({format:'sullyos-chat-decoration',version:1,name:'测试',parts});

it('preserves legacy quote descendants and tokens, without applying the old paint to the replacement bubble', () => {
    const css = withdrawWhiteboxParts(whitebox, ['bubbles']);
    expect(css).toContain('.sully-bubble-ai > .border-l-2' + quoteLimit);
    expect(css).toContain('.sully-bubble-user > div[class*="border-l"]' + quoteLimit);
    expect(css).toContain('span.truncate' + quoteLimit + ':before');
    expect(css).toContain('.sully-chat-reply-text{letter-spacing:1px}');
    expect(css).toContain('--ink:var(--base);--base:purple');
    expect(css).not.toMatch(/--unused|background:navy|old tail/);
    expect(withdrawWhiteboxParts(css, ['bubbles'])).toBe(css);
});

it.each(['global','character'] as const)('keeps quotes through separate bubble selection and export/import at %s scope', async scope => {
    const role = {id:'test'} as CharacterProfile, theme = {} as OSTheme;
    const skin = await decorationPatches(pack({css:whitebox}), ['css'], scope, role, theme, 'trial');
    const selected = {...PRESET_THEMES.dream,customCss:'.sully-bubble-ai .sully-chat-reply{color:teal!important}'};
    const wearing = {...role,...skin.character}, base = {...theme,...skin.theme};
    const swapped = await decorationPatches(pack({bubbles:selected}), ['bubbles'], scope, wearing, base, 'trial');
    const snapshot = await exportDecoration('导出', {...base,...swapped.theme}, scope==='global' ? undefined : {...wearing,...swapped.character}, swapped.bubble!);
    const imported = validateDecoration(JSON.parse(JSON.stringify(snapshot)));
    const restored = await decorationPatches(imported, ['css','bubbles'], scope, role, theme, 'trial');
    const css = scope==='global' ? restored.theme.chatChromeCustomCss : restored.character.chromeCustomCss;
    expect(css).toContain('.border-l-2' + quoteLimit);
    expect(css).not.toContain('old tail');
    expect(restored.bubble?.customCss).toBe(selected.customCss);
});

it('preserves native nested declarations, conditional groups and literal ampersands', () => {
    const nested = '.sully-bubble-ai{background:navy;--quote:lime;&>.border-l-2,[data-label="&"]{color:var(--quote);@supports(display:grid){& span.truncate::before{content:"&"}}}background:pink}';
    const css = withdrawWhiteboxParts(nested, ['bubbles']);
    expect(css).not.toMatch(/background:(?:navy|pink)/);
    expect(css).toContain('--quote:lime');
    expect(css).toContain('.sully-bubble-ai>.border-l-2' + quoteLimit);
    expect(css).toContain('.sully-bubble-ai [data-label="&"]' + quoteLimit);
    expect(css).toContain('@supports(display:grid)');
    expect(css).toContain('span.truncate' + quoteLimit + '::before');
    expect(withdrawWhiteboxParts(css,['bubbles'])).toBe(css);
});

it('follows a reverse-ordered variable chain and ignores unrelated cyclic definitions', () => {
    const aliases = Array.from({length:400}, (_, i) => `--v${i+1}:var(--v${i})`).join(';');
    const css = withdrawWhiteboxParts(`.sully-bubble-ai{--v0:tomato;${aliases};--unused:var(--loop);--loop:var(--unused)}.sully-chat-reply{color:var(--v400)}`, ['bubbles']);
    expect(css).toContain('--v0:tomato');
    expect(css).not.toMatch(/--unused|--loop/);
});

it('keeps nesting specificity when one parent selector is more specific', () => {
    const css = '.sully-bubble-ai,.sully-bubble-user#featured{background:navy;& > .border-l-2{color:green}}';
    const result = withdrawWhiteboxParts(css, ['bubbles']);
    expect(result).toContain(':is(.sully-bubble-ai,.sully-bubble-user#featured) > .border-l-2' + quoteLimit);
    expect(result).not.toContain('background:navy');
});

it('retires oversized native bubble rules without losing the rest of the whitebox', () => {
    const header = '.sully-chat-header{color:navy}';
    const quote = '.sully-chat-reply{color:green}';
    const deep = '.sully-bubble-ai{' + '@media(min-width:1px){'.repeat(36) + 'color:red' + '}'.repeat(37);
    const many = '.sully-bubble-user{' + ' & > .bubble-option-with-long-tag{color:red}'.repeat(7000) + '}';
    const css = withdrawWhiteboxParts(header + deep + many + quote, ['bubbles']);
    expect(css).toBe(header + quote);
});

it('previews quotes for both explicit reply hooks and legacy selectors', () => {
    for (const css of ['.sully-chat-reply-text{color:red}', whitebox]) {
        expect(decorationPreviewScenes(pack({css})).map(item=>item.id)).toContain('reply');
    }
    expect(decorationPreviewScenes(pack({css:'.sully-bubble-ai{color:red}'})).map(item=>item.id)).not.toContain('reply');
});

it('keeps legacy quote rules anchored on message containers when layout is withdrawn', () => {
    const css = [
        '.sully-chat-message-avatar{display:none!important}',
        '.sully-chat-message-ai .border-l-2{background:pink!important;color:purple!important}',
        '.sully-chat-message-user div[class*="border-l"]{border-color:gold!important}',
        '.sully-chat-message-content .bg-black\\/5{border-radius:10px!important}',
        '.sully-chat-timestamp{display:none!important}',
    ].join('\n');
    const withoutLayout = withdrawWhiteboxParts(css, ['layout']);
    expect(withoutLayout).toContain('.sully-chat-message-ai .border-l-2');
    expect(withoutLayout).toContain('.sully-chat-message-user div[class*="border-l"]');
    expect(withoutLayout).toContain('.sully-chat-message-content .bg-black\\/5');
    expect(withoutLayout).not.toContain('.sully-chat-message-avatar');
    expect(withoutLayout).not.toContain('.sully-chat-timestamp');
});
