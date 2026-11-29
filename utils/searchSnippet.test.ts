// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSnippetHtml } from './searchSnippet';

const HOSTILE_SNIPPET =
    'It&#x27;s <strong>bold <b>nested</b></strong> &amp; plain'
    + '<img src=x onerror="window.__pwned = 1">'
    + '<script>window.__pwned = 2</script>'
    + '<a href="javascript:window.__pwned = 3">link</a>'
    + '<style>body{display:none}</style>'
    + ' <b onclick="window.__pwned = 4">tail</b>';

describe('parseSnippetHtml', () => {
    it('原样写进 DOM 会带上内联事件和 javascript: 链接', () => {
        const host = document.createElement('div');
        host.innerHTML = HOSTILE_SNIPPET;
        expect(host.querySelector('img[onerror]')).not.toBeNull();
        expect(host.querySelector('a[href^="javascript:"]')).not.toBeNull();
        expect(host.querySelector('[onclick]')).not.toBeNull();
    });

    it('只留下文字和加粗标记', () => {
        expect(parseSnippetHtml(HOSTILE_SNIPPET)).toEqual([
            { text: "It's ", bold: false },
            { text: 'bold nested', bold: true },
            { text: ' & plainlink ', bold: false },
            { text: 'tail', bold: true },
        ]);
    });

    it('片段里只有 text 和 bold 两个字段，没有标签、属性或脚本内容', () => {
        const segments = parseSnippetHtml(HOSTILE_SNIPPET);
        for (const segment of segments) {
            expect(Object.keys(segment).sort()).toEqual(['bold', 'text']);
            expect(typeof segment.text).toBe('string');
            expect(typeof segment.bold).toBe('boolean');
        }
        const allText = segments.map(segment => segment.text).join('');
        expect(allText).not.toMatch(/[<>]|onerror|onclick|javascript:|__pwned|display:none/);
        expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    });

    it('实体转义过的标签解码一次后按文字处理', () => {
        expect(parseSnippetHtml('a &lt;img src=x onerror=alert(1)&gt; b')).toEqual([
            { text: 'a <img src=x onerror=alert(1)> b', bold: false },
        ]);
    });

    it('空摘要返回空数组', () => {
        expect(parseSnippetHtml('')).toEqual([]);
        expect(parseSnippetHtml(undefined)).toEqual([]);
        expect(parseSnippetHtml(null)).toEqual([]);
    });

    it('浏览器 App 不直接注入 HTML', () => {
        const source = readFileSync('apps/BrowserApp.tsx', 'utf8');
        expect(source.includes('dangerouslySetInnerHTML')).toBe(false);
        expect(source.includes('parseSnippetHtml(item.description)')).toBe(true);
    });
});
