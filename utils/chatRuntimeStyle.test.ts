// @vitest-environment jsdom
// 预编译工具类必须排在页面样式之前：叠在聊天上的界面写普通的 short: / sm: 类和组件 CSS 就能生效。
// 美化 CSS 与提示条兼容样式的先后见 chatNoticeCompat.test.ts。
import { act } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import ChatRuntimeStyle from '../components/chat/ChatRuntimeStyle';

let host: HTMLElement, root: Root;
const mount = () => { host = document.body.appendChild(document.createElement('div')); root = createRoot(host); act(() => root.render(createElement(ChatRuntimeStyle))); };
const utilitySheets = () => [...document.querySelectorAll('style')].filter(style => /\.p-5\s*\{/.test(style.textContent!));

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => { document.head.innerHTML = '<style id="page"></style>'; mount(); });
afterEach(() => { act(() => root.unmount()); document.head.innerHTML = ''; document.body.innerHTML = ''; });

it('工具类只在 head 最前面有一份，页面样式和组件 CSS 都排在它后面', () => {
    expect(utilitySheets()).toEqual([document.head.firstElementChild]);
    expect(document.head.firstElementChild!.nextElementSibling!.id).toBe('page');
});

it('重新打开聊天不重复装', () => {
    const first = document.head.firstElementChild;
    act(() => root.unmount());
    mount();
    expect(utilitySheets()).toEqual([first]);
});

it('写在聊天里、排在页面样式之后的几段不含工具类本身的规则', () => {
    const utilities = new Set([...readFileSync('components/chat/chatRuntime.generated.css', 'utf8').matchAll(/(?:^|[},])\.((?:\\.|[\w-])+)(?=[{,])/g)].map(match => match[1]));
    expect(utilities.has('p-5')).toBe(true);
    const late = host.querySelector('style')!.textContent!.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...late.matchAll(/([^{}]+)\{/g)].flatMap(match => match[1].split(/,(?![^(]*\))/)).map(selector => selector.trim());
    expect(selectors.length).toBeGreaterThan(10);
    expect(selectors.filter(selector => utilities.has(selector.replace(/^\./, '')))).toEqual([]);
});
