// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import SupportReport from '../components/settings/receipts/SupportReport';
import { trackEvent } from './analytics';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it('opens the matching page without exposing the payment fields, memo or directory position to analytics', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const submit = () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const page = (n: number) => ({ version: 'test', total: 168, page: n, names: Array.from({ length: 12 }, (_, i) => '测试署名' + (n * 12 + i)) });
    const lookup = vi.fn()
        .mockResolvedValueOnce(Response.json(page(0)))
        .mockResolvedValueOnce(Response.json({ matched: false }))
        .mockResolvedValueOnce(Response.json({ matched: true, index: 28, memo: '<private memo>', directory: page(2) }));
    vi.stubGlobal('fetch', lookup);
    Element.prototype.scrollIntoView = vi.fn();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    try {
        await act(async () => root.render(React.createElement(SupportReport, { onClose: vi.fn() })));
        expect(lookup.mock.calls[0][0]).toMatch(/names\?page=0$/);
        const help = host.querySelector<HTMLButtonElement>('.feeding-missing')!;
        act(() => help.click());
        expect(help.getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelector('aside:not([hidden])')?.textContent).toContain('私信给 DC（Discord）管理员');
        expect(host.querySelector('aside:not([hidden])')?.textContent).toContain('北京时间 11 月 30 日 23:59');
        expect(lookup).toHaveBeenCalledTimes(1);
        act(() => host.querySelector<HTMLButtonElement>('.feeding-help button')!.click());
        expect(host.querySelector('input[type=datetime-local]')).toBeNull();
        expect(host.textContent).toContain('原始留言前两个字');
        act(() => host.querySelector<HTMLButtonElement>('.feeding-method')!.click());
        const amount = host.querySelector<HTMLInputElement>('input[inputmode=decimal]')!;
        const time = host.querySelector<HTMLButtonElement>('.bill-trigger')!;
        expect(host.querySelector('input[type=datetime-local]')).toBeNull();
        function input(el: HTMLInputElement, value: string) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }
        act(() => input(amount, '6.25'));
        act(() => time.click());
        const key = (el: Element, key: string) => act(() => {
            el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        });
        key(host.querySelector('.bill-wheel')!, 'Escape');
        expect(host.querySelector('.bill-clock')).toBeNull();
        expect(time.textContent).toContain('选择');
        expect(amount.value).toBe('6.25');
        act(() => time.click());
        host.querySelectorAll('.bill-wheel').forEach(wheel => key(wheel, 'End'));
        act(() => host.querySelector<HTMLButtonElement>('.bill-clock-actions .feeding-primary')!.click());
        expect(time.textContent).toContain('23:59');
        act(() => time.click());
        const wheels = host.querySelectorAll('.bill-wheel');
        expect(wheels[2].getAttribute('aria-valuenow')).toBe('59');
        key(wheels[2], 'Home');
        act(() => host.querySelector<HTMLButtonElement>('.bill-clock-actions button')!.click());
        expect(time.textContent).toContain('23:59');
        expect(lookup).toHaveBeenCalledTimes(1);
        await act(async () => { submit(); });
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('没有找到');
        expect(amount.value).toBe('6.25');
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('12 月的感谢名单');
        expect(JSON.parse(lookup.mock.calls[1][1].body)).toEqual({ cents: 625, minute: '2026-11-30T23:59', zone: 'Asia/Shanghai' });
        act(() => host.querySelector<HTMLButtonElement>('.feeding-missing')!.click());
        act(() => host.querySelector<HTMLButtonElement>('.feeding-help button')!.click());
        expect(host.querySelector('input[inputmode=decimal]')).toHaveProperty('value', '6.25');
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(lookup).toHaveBeenCalledTimes(2);
        expect(host.textContent).toContain('二选一');
        act(() => host.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click());
        const [memoStart, signedName] = Array.from(host.querySelectorAll<HTMLInputElement>('input:not([type=radio])'));
        act(() => { input(memoStart, '给猫加餐'); input(signedName, '完整的测试署名'); });
        vi.useFakeTimers();
        await act(async () => { submit(); });
        expect(host.querySelector('.feeding-hit strong')?.textContent).toBe('测试署名28');
        expect(host.querySelector('nav span')?.textContent).toBe('3 / 14');
        act(() => { vi.advanceTimersByTime(601); });
        expect(host.querySelector('dialog')?.textContent).toContain('<private memo>');
        expect(lookup.mock.calls[2][0]).toMatch(/\/api\/support\/202611\/lookup$/);
        expect(lookup.mock.calls[2][1]).toMatchObject({ method: 'POST', cache: 'no-store', credentials: 'omit' });
        expect(JSON.parse(lookup.mock.calls[2][1].body)).toEqual({ prefix: '给猫', signature: '完整的测试署名' });
        expect(vi.mocked(trackEvent).mock.calls).toEqual([
            ['查看投喂补录说明'],
            ['打开投喂小票查询'], ['查询投喂小票', { 结果: '失败', 原因: '未匹配' }],
            ['查看投喂补录说明'], ['查询投喂小票', { 结果: '命中' }],
        ]);
    } finally {
        act(() => root.unmount()); host.remove();
    }
});
