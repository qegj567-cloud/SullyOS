// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SettingsSelect from '../components/settings/SettingsSelect';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const WINDOW_H = 800;
/** 菜单的定位范围（原生弹窗、弹着键盘的 body）左上角在窗口里的位置，以及触发按钮的位置 */
let origin = { left: 0, top: 0 };
let trigger = { left: 40, top: 700, width: 240, height: 44 };
let host: HTMLElement, root: ReturnType<typeof createRoot>;
const box = (value: { left: number; top: number; width: number; height: number }) =>
    ({ ...value, right: value.left + value.width, bottom: value.top + value.height }) as DOMRect;

beforeEach(async () => {
    vi.stubGlobal('innerHeight', WINDOW_H); vi.stubGlobal('innerWidth', 390);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return this.getAttribute('role') === 'listbox' ? box({ ...origin, width: 240, height: 200 }) : box(trigger);
    });
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root.render(React.createElement(SettingsSelect, {
        label: '分组', value: 'a', options: ['a', 'b', 'c', 'd', 'e'].map(value => ({ value, label: value })), onChange: vi.fn(),
    })));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const open = async () => { await act(async () => host.querySelector('button')!.click()); return menu()!; };
const menu = () => host.querySelector<HTMLElement>('[role="listbox"]');

it('开启形象搜索时只选中筛选结果，重新打开还原全表', async () => {
    const onChange = vi.fn();
    await act(async () => root.render(React.createElement(SettingsSelect, {
        label:'形象', value:'home', options:[{value:'home',label:'家园形象'},{value:'room',label:'小小窝'}],
        searchPlaceholder:'搜索形象',onChange,
    })));
    await open();
    const input = host.querySelector<HTMLInputElement>('input[type=search]')!;
    const search = (text:string) => act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,text);
        input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await search('不存在');
    expect(host.querySelector('[role=status]')?.textContent).toBe('未找到匹配项');
    await search('小 窝');
    expect(menu()?.querySelectorAll('[role=option]')).toHaveLength(1);
    await act(async () => menu()!.querySelector<HTMLElement>('[role=option]')!.click());
    expect(onChange).toHaveBeenCalledWith('room');
    await open();
    expect(menu()?.querySelectorAll('[role=option]')).toHaveLength(2);
});

it('下方放不下时向上展开，贴着按钮上沿，不受窗口高度影响', async () => {
    origin = { left: 0, top: 0 }; trigger = { left: 40, top: 700, width: 240, height: 44 };
    const { style } = await open();
    expect([style.left, style.top, style.transform]).toEqual(['40px', '694px', 'translateY(-100%)']);
});

it('定位范围不从窗口左上角开始时，扣掉它的起点', async () => {
    origin = { left: 15, top: 60 }; trigger = { left: 40, top: 100, width: 240, height: 44 };
    const { style } = await open();
    expect([style.left, style.top, style.transform]).toEqual(['25px', '90px', '']);
});

it('键盘收起引起的滚动和窗口变高不关菜单，按新位置重摆；按到菜单外面才关闭', async () => {
    origin = { left: 0, top: 0 }; trigger = { left: 40, top: 100, width: 240, height: 44 };
    const list = await open();
    expect(list.style.top).toBe('150px');
    trigger = { ...trigger, top: 200 };
    await act(async () => { host.dispatchEvent(new Event('scroll')); window.dispatchEvent(new Event('resize')); });
    expect(menu()?.style.top).toBe('250px');
    await act(async () => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    expect(menu()).toBeNull();
});
