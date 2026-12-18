import { describe, expect, it } from 'vitest';
import { parse } from 'postcss';
import { resolveChatInputCss } from './chatInputCssCompatibility';

describe('legacy chat input CSS rendering', () => {
    it('uses the original stylesheet with no microphone in the input row', () => {
        const source = '.sully-chat-input-wrap{display:block}.sully-chat-inputbar textarea+button{position:absolute}';
        expect(resolveChatInputCss(source, false)).toBe(source);
        expect(resolveChatInputCss(source, true)).not.toBe(source);
    });

    it('repairs block layout only when a microphone is present', () => {
        const source = '.sully-chat-input-wrap{display:block!important;color:red}';
        const result = resolveChatInputCss(source);
        const root = parse(result);
        expect(root.nodes).toHaveLength(2);
        expect(root.nodes[1].toString()).toContain('.sully-chat-input-wrap:has(.sully-chat-voice-button)');
        expect(root.nodes[1].toString()).toMatch(/display:\s*flex\s*!important/);
        expect(root.nodes[1].toString()).not.toContain('color');
        expect(result).toContain('display:block!important');
        expect(source).toBe('.sully-chat-input-wrap{display:block!important;color:red}');
    });

    it.each(['contents', 'grid', 'flex'])('preserves %s layout', display => {
        const result = resolveChatInputCss(`.sully-chat-input-wrap{display:${display}!important}`);
        expect(parse(result).nodes).toHaveLength(1);
        expect(result).toContain(`display:${display}!important`);
    });

    it('keeps old adjacent-button placement on emoji, excluding the new microphone', () => {
        const result = resolveChatInputCss('.sully-chat-inputbar textarea + button{opacity:0;grid-area:mic}');
        expect(result).toContain('textarea ~ button:where(.sully-chat-emoji-button)');
        expect(result).toContain(':not(:where(.sully-chat-voice-button, .sully-chat-voice-button *))');
    });

    it('protects microphone descendants without invalidating pseudo-elements or selector lists', () => {
        const result = resolveChatInputCss('.sully-chat-input-wrap > button:not(.send) *, .sully-chat-composer button::before{opacity:0}');
        expect(result).toContain('*)');
        expect(result).toContain('*))::before');
        expect(parse(result).nodes).toHaveLength(1);
    });

    it('honors explicit microphone styles and direct-child selectors', () => {
        const source = '.sully-chat-input-wrap > .sully-chat-voice-button{color:blue}.sully-chat-inputbar button[aria-label="语音输入"]{order:2}';
        expect(resolveChatInputCss(source)).toBe(source);
    });

    it('lets the microphone inherit the author palette from generic input rules', () => {
        const source = '.sully-chat-inputbar svg{color:pink;stroke:currentColor}';
        expect(resolveChatInputCss(source)).toBe(source);
        expect(resolveChatInputCss('.sully-chat-inputbar button{color:transparent}')).toContain(':not(:where(');
    });

    it('retains media conditions, keyframes and embedded assets', () => {
        const source = '@font-face{font-family:custom;src:url(data:font/woff2;base64,YWJj)}@keyframes blink{from{opacity:0}to{opacity:1}}@media(max-width:400px){.sully-chat-input-wrap{display:inline-block!important}}';
        const result = resolveChatInputCss(source);
        expect(result).toContain('@font-face{font-family:custom;src:url(data:font/woff2;base64,YWJj)}');
        expect(result).toContain('@keyframes blink{from{opacity:0}to{opacity:1}}');
        const media = parse(result).nodes[2] as import('postcss').AtRule;
        expect(media.nodes).toHaveLength(2);
        expect(media.params).toBe('(max-width:400px)');
    });

    it('is idempotent and leaves unrelated or invalid CSS alone', () => {
        const once = resolveChatInputCss('.sully-chat-input-wrap{display:block}');
        expect(resolveChatInputCss(once)).toBe(once);
        expect(resolveChatInputCss('.message{color:red}')).toBe('.message{color:red}');
        expect(resolveChatInputCss('.sully-chat-input-wrap{')).toBe('.sully-chat-input-wrap{');
    });
});
