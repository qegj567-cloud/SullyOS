// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Message } from '../types';

const loadPage = vi.hoisted(() => vi.fn());
const track = vi.hoisted(() => vi.fn());
vi.mock('./memoryPalace/rangeMessagePage', () => ({ loadRangeMessagePage: loadPage, formatRangeTimestamp: () => '2026/06/22 09:30' }));
vi.mock('./analytics', () => ({ trackEvent: track }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ addToast: vi.fn() }) }));

import ChatHistorySearch from '../components/chat/ChatHistorySearch';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const row = (id: number, content: string) => ({ id, charId: 'a', role: 'assistant', type: 'text', content, timestamp: 1 } as Message);
let host: HTMLDivElement, root: Root;
const onJump = vi.fn(async () => true);
const render = (hidden = false, groupId?: string) => act(() => root.render(React.createElement(ChatHistorySearch, {
    scene: groupId ? '群聊' : '私聊', charId: 'a', groupId, userName: '小明', nameOf: () => '阿澄', accept: () => true, hidden, onClose: () => {}, onJump,
})));
const type = async (value: string) => {
    const input = host.querySelector('input')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(260); });
};
const button = (text: string) => [...host.querySelectorAll('button')].find(node => node.textContent!.includes(text))!;
const click = (node: HTMLElement) => act(async () => { node.click(); });

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); loadPage.mockReset(); track.mockClear(); onJump.mockClear(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

it('点结果跳到原消息，藏起再回来时关键词和已加载的结果都在', async () => {
    loadPage.mockResolvedValueOnce({ messages: [row(1, '生日快乐'), row(2, '过生日')], hasMore: true })
        .mockResolvedValueOnce({ messages: [row(0, '去年生日')], hasMore: false });
    render();
    await type('生日');
    await click(button('加载更多'));
    expect(loadPage.mock.calls[1][1]).toMatchObject({ query: '生日', beforeId: 1 });
    expect([...host.querySelectorAll('li')].map(li => li.querySelector('mark')!.textContent)).toEqual(['生日', '生日', '生日']);
    expect(host.textContent).toContain('#2');
    await click(button('生日快乐'));
    expect(onJump).toHaveBeenCalledWith(1);
    render(true);
    expect(host.querySelector('section')!.style.visibility).toBe('hidden');
    render(false);
    expect(host.querySelector('input')!.value).toBe('生日');
    expect(host.querySelectorAll('li')).toHaveLength(3);
    expect(loadPage).toHaveBeenCalledTimes(2);
    expect(track.mock.calls).toEqual([['打开查找聊天记录', { 场景: '私聊', 匹配: '精准' }], ['从查找结果跳到原消息', { 场景: '私聊' }]]);
});

it('换了关键词，先前那次读取的结果不再显示', async () => {
    let finishOld!: (page: unknown) => void;
    loadPage.mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; })).mockResolvedValueOnce({ messages: [], hasMore: false });
    render(false, 'group');
    await type('旧词');
    await type('新词');
    expect(loadPage.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => { finishOld({ messages: [row(1, '旧词')], hasMore: false }); });
    expect(host.querySelectorAll('li')).toHaveLength(0);
    expect(host.textContent).toContain('未找到匹配的消息');
});

it('读取失败能重试，原因进日志；群聊结果不显示楼层', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failure = new Error('库被占用');
    loadPage.mockRejectedValueOnce(failure).mockResolvedValueOnce({ messages: [row(7, '去看海')], hasMore: false });
    render(false, 'group');
    await type('看海');
    expect(host.querySelector('[role=alert]')!.textContent).toContain('读取聊天记录失败');
    expect(warn.mock.calls[0]).toContain(failure);
    await click(button('重试'));
    expect(host.querySelectorAll('li')).toHaveLength(1);
    expect(host.textContent).not.toContain('#7');
    warn.mockRestore();
});

it('模糊匹配默认关，打开后立即重查，下次打开保持', async () => {
    loadPage.mockResolvedValue({ messages: [row(3, '今天生意不错，改日再聊')], hasMore: false });
    render();
    await type('生日');
    expect(loadPage.mock.calls[0][1].fuzzy).toBe(false);
    const toggle = () => host.querySelector<HTMLButtonElement>('[role=switch]')!;
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    await click(toggle());
    await act(async () => { await vi.advanceTimersByTimeAsync(260); });
    expect(loadPage.mock.calls.at(-1)![1]).toMatchObject({ query: '生日', fuzzy: true });
    expect([...host.querySelectorAll('mark')].map(node => node.textContent)).toEqual(['生', '日']);
    act(() => root.unmount());
    root = createRoot(host);
    render();
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(track.mock.calls.at(-1)).toEqual(['打开查找聊天记录', { 场景: '私聊', 匹配: '模糊' }]);
});
