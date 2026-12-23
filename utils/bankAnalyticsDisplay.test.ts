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
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button[aria-label="删除此记录"]')];
    expect(buttons).toHaveLength(2);
    for (const b of buttons) expect(b.className).not.toContain('opacity-0');
    await act(async () => buttons[0].click());
    expect(deleted).toEqual(['a']);
});

it('搜索只筛明细，合计不变；所选范围没有结果时可以切到全部', async () => {
    const many: BankTransaction[] = Array.from({length: 60}, (_, i) => ({id: `t${i}`, amount: 1, note: i ? `午饭${i}` : '旧相机', category: 'food', dateStr: i ? today : '2020-01-01', timestamp: Date.now()}));
    await act(async () => root.render(React.createElement(BankAnalytics, {transactions: many, goals: [], currency: '¥', onDeleteTx: () => {}})));
    const rows = () => host.querySelectorAll('button[aria-label="删除此记录"]').length;
    const click = async (label: string) => act(async () => { [...host.querySelectorAll('button')].find(b => b.textContent === label)!.click(); });
    expect(rows()).toBe(50);
    await click('加载更多');
    expect(rows()).toBe(59);

    const input = host.querySelector<HTMLInputElement>('input[aria-label="搜索收支明细"]')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '相机');
        input.dispatchEvent(new Event('input', {bubbles: true}));
    });
    expect(rows()).toBe(0);
    expect(host.textContent).toContain('未找到匹配的记录');
    expect(host.textContent).toContain('共 59 笔');
    await click('显示全部');
    expect(rows()).toBe(1);
    expect(host.textContent).toContain('共 60 笔');
});
