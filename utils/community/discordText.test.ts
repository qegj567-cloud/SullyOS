// @vitest-environment jsdom
// Discord 正文是别人写的：排版照 Discord 的规矩，恶意内容只当文字，长串构造不会卡死。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import DiscordText from '../../components/community/DiscordText';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (text: string, mentions?: Record<string, string>) => { act(() => root.render(React.createElement(DiscordText, { text, mentions }))); return host; };
const tags = (selector: string) => [...host.querySelectorAll(selector)].map((element) => element.textContent);

it('行内排版', () => {
  render('**粗** *斜* _也斜_ __下划线__ ~~删~~ `代码 **不解析**` ***又粗又斜*** snake_case_name');
  expect(tags('strong')).toEqual(['粗', '又粗又斜']);
  expect(tags('em')).toEqual(['斜', '也斜', '又粗又斜']);
  expect(tags('u')).toEqual(['下划线']);
  expect(tags('del')).toEqual(['删']);
  expect(tags('code')).toEqual(['代码 **不解析**']);
  expect(host.textContent).toContain('snake_case_name');
});

it('块级排版：标题、小字、列表、引用、代码块', () => {
  render('# 标题\n-# 小字\n- 一\n  - 二\n3. 三\n> 引用 **粗**\n正文\n```js\nconst a = "**";\n```\n之后\n>>> 剩下\n都是引用');
  expect(host.querySelector('[role=heading]')?.textContent).toBe('标题');
  expect(tags('blockquote')).toEqual(['引用 粗', '剩下\n都是引用']);
  expect(tags('pre')).toEqual(['const a = "**";']);
  expect(host.textContent).toContain('•一');
  expect(host.textContent).toContain('3.三');
  expect(host.textContent).not.toContain('-#');
});

it('提及、表情和时间', () => {
  render('<@123> <@!999> <@&1> <#2> <:smile:3> <a:wave:4> <t:0:D> </help:5>', { 123: '小明', __proto__: 'x' } as any);
  expect(host.textContent).toBe('@小明 @用户 @身份组 #频道 :smile: :wave: 1970年1月1日 /help');
});

it('剧透点开才显示内容', () => {
  render('答案是 ||**凶手**||');
  expect(host.textContent).not.toContain('凶手');
  act(() => host.querySelector('button')!.click());
  expect(tags('strong')).toEqual(['凶手']);
});

it('链接只认 http 和 https，新窗口打开、不带来源；换了文字的写出域名', () => {
  render('https://example.com/a?b=1。 <https://example.com/b> [点这里](https://evil.example/x) [js](javascript:alert(1)) [数据](data:text/html,x) javascript:alert(2)');
  const links = [...host.querySelectorAll('a')];
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['https://example.com/a?b=1', 'https://example.com/b', 'https://evil.example/x']);
  for (const link of links) expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer']);
  expect(host.textContent).toContain('点这里（evil.example）');
  expect(host.textContent).toContain('[js](javascript:alert(1))');
});

it('链接的文字里写着另一个网址：只套一层，写明实际去哪', () => {
  render('[https://discord.com/help](https://evil.example/x) [**粗** www.discord.com](https://evil.example/y) [https://www.example.com](https://example.com/z) [<https://discord.com>](https://evil.example/w)');
  const links = [...host.querySelectorAll('a')];
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['https://evil.example/x', 'https://evil.example/y', 'https://example.com/z', 'https://evil.example/w']);
  expect(host.querySelector('a a')).toBeNull();
  expect(tags('a strong')).toEqual(['粗']);
  expect(host.textContent!.match(/（实际前往 evil\.example）/g)).toHaveLength(3);
  render('https://discord.com@evil.example/login');
  expect(host.textContent).toContain('（实际前往 evil.example）');
  render('https://discord.com/a <https://discord.com/b>');
  expect(host.textContent).not.toContain('（');
});

it('HTML 只当文字显示', () => {
  render('<img src=x onerror=alert(1)> <script>alert(1)</script>');
  expect(host.querySelector('img, script')).toBeNull();
  expect(host.textContent).toContain('<img src=x onerror=alert(1)>');
});

it('没闭合的标记按原样显示', () => {
  for (const text of ['**没闭合', '||没闭合', '`没闭合', '```\n没闭合', '[文字](https://', '<@12', '~~', '****']) {
    render(text);
    expect(host.textContent!.replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
  }
  render('\\*转义过\\*');
  expect(host.textContent).toBe('*转义过*');
});

it('特意构造的长串很快画完；超出上限的部分按纯文本显示，不丢字', () => {
  for (const unit of ['*', '**', '`', '_', '||', '~~', '[', '[a](', '*a**b', '<@', '> ', '```', 'https://a.a', '**a*b_c~~', '\\']) {
    const started = performance.now();
    render(unit.repeat(5000 / unit.length));
    expect(performance.now() - started, unit).toBeLessThan(1500);
  }
  render(`${'字'.repeat(9000)}尾`);
  expect(host.textContent).toBe(`${'字'.repeat(9000)}尾`);
});
