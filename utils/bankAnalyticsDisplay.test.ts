// @vitest-environment jsdom
// 存钱罐账本：同一笔钱在大数字、分类、预算里写法一致；删除键手机上摸得到。
import React, {act} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import BankAnalytics from '../components/bank/BankAnalytics';
import {getLocalDateKey} from './localDate';
import type {BankTransaction} from '../types';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const today = getLocalDateKey();
const txs: BankTransaction[] = [
    {id: 'a', amount: 30, note: '午饭', category: 'food', dateStr: today, timestamp: Date.now()},
    {id: 'b', amount: 23.5, note: '晚饭', category: 'food', dateStr: today, timestamp: Date.now()},
];

it('keeps cents in category total and budget remaining instead of rounding to whole yuan', async () => {
    await act(async () => root.render(React.createElement(BankAnalytics, {transactions: txs, goals: [], currency: '¥', onDeleteTx: () => {}, dailyBudget: 100})));
    const text = host.textContent || '';
    expect(text).toContain('¥53.5');
    expect(text).not.toContain('¥54');
    expect(text).toContain('+¥46.5');
    expect(text).not.toContain('¥47');
});

it('shows an always-visible delete button for each ledger row', async () => {
    const deleted: string[] = [];
    await act(async () => root.render(React.createElement(BankAnalytics, {transactions: txs, goals: [], currency: '¥', onDeleteTx: (id: string) => deleted.push(id)})));
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button[aria-label="删除此记录"]')];
    expect(buttons).toHaveLength(2);
    for (const b of buttons) expect(b.className).not.toContain('opacity-0');
    await act(async () => buttons[0].click());
    expect(deleted).toEqual(['a']);
});

it('分析失败写明原因并可重试；点评只显示在对应的时间段，离开再回来仍在', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const answer = (summary: string) => new Response(JSON.stringify({choices: [{message: {content: JSON.stringify({categories: {}, summary})}}]}));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('{"error":{"message":"bad key"}}', {status: 401})).mockResolvedValueOnce(answer('今天吃得不错')));
    const click = (text: string) => act(async () => { [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === text)!.click(); });
    const render = () => act(async () => root.render(React.createElement(BankAnalytics, {transactions: txs, goals: [], currency: '¥', onDeleteTx: () => {}, apiConfig: {baseUrl: 'https://test.invalid', apiKey: 'k', model: 'm'}})));
    await render();
    await click('生成总结');
    await vi.waitFor(() => expect(host.querySelector('[role=alert]')).not.toBeNull());
    expect(host.querySelector('[role=alert]')!.textContent).not.toContain('bad key');
    await click('重试');
    await vi.waitFor(() => expect(host.textContent).toContain('今天吃得不错'));
    await click('全部');
    expect(host.textContent).not.toContain('今天吃得不错');
    await act(async () => root.unmount()); root = createRoot(host);
    await render();
    expect(host.textContent).toContain('今天吃得不错');
    vi.unstubAllGlobals(); log.mockRestore();
});
