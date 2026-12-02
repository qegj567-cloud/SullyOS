// @vitest-environment jsdom
// 存钱罐账本：同一笔钱在大数字、分类、预算里写法一致；删除键手机上摸得到。
import React, {act} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, expect, it} from 'vitest';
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
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button[aria-label="删除这笔记录"]')];
    expect(buttons).toHaveLength(2);
    for (const b of buttons) expect(b.className).not.toContain('opacity-0');
    await act(async () => buttons[0].click());
    expect(deleted).toEqual(['a']);
});
