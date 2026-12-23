// @vitest-environment jsdom
// 浏览器：先后打开两个页面时，晚到的结果不能显示到新网址下；刷新失败保留原来的页面。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import BrowserApp from '../apps/BrowserApp';

const toast = vi.hoisted(() => vi.fn());
vi.mock('../context/OSContext', () => ({ useOS: () => ({ closeApp: vi.fn(), addToast: toast, apiConfig: { apiKey: 'k', baseUrl: 'https://llm.test/v1', model: 'm' } }) }));

let root: Root;
let host: HTMLDivElement;
let calls: Array<(response: Response) => void>;
const page = (text: string) => Response.json({ choices: [{ message: { content: text } }] });
const flush = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); });
const answer = async (index: number, response: Response) => { calls[index](response); await flush(); };
const click = async (label: string) => {
    await act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label)!.click());
};
const visit = async (url: string) => {
    const input = host.querySelector('input')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, url);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
};
const button = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    calls = [];
    // 不理会中断信号，模拟已经在路上的回复
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(resolve => calls.push(resolve)));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root.render(React.createElement(BrowserApp)));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); toast.mockClear(); });

it('先开的页面后返回，不会盖掉后开的页面，也不提前结束载入', async () => {
    await click('Google');
    await visit('b.example.com');
    expect(calls).toHaveLength(2);
    await answer(0, page('甲站内容'));
    expect(host.textContent).not.toContain('甲站内容');
    expect(button('停止载入')).not.toBeNull();
    await answer(1, page('乙站内容'));
    expect(host.textContent).toContain('乙站内容');
    expect(button('停止载入')).toBeNull();
});

it('刷新失败保留原来的页面并提示；刷新成功才换掉', async () => {
    await click('Google');
    await answer(0, page('第一版'));
    await act(async () => button('刷新')!.click());
    expect(host.textContent).toContain('第一版');
    await answer(1, new Response('busy', { status: 504 }));
    expect(host.textContent).toContain('第一版');
    expect(host.querySelector('[role=alert]')).not.toBeNull();
    expect(toast).not.toHaveBeenCalled();
    await act(async () => button('刷新')!.click());
    await answer(2, page('第二版'));
    expect(host.textContent).toContain('第二版');
    expect(host.textContent).not.toContain('第一版');
});

it('停止载入后不再显示结果，页面上可重新打开', async () => {
    await click('Google');
    await act(async () => button('停止载入')!.click());
    await answer(0, page('迟到的内容'));
    expect(host.textContent).not.toContain('迟到的内容');
    expect(host.querySelector('[role=alert]')).toBeNull();
    await click('重新打开此页面');
    await answer(1, page('新内容'));
    expect(host.textContent).toContain('新内容');
});
