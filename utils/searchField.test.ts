// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SearchField from '../components/os/SearchField';

let root: Root;
let host: HTMLDivElement;
let clearFromOutside: () => void;
const reported = vi.fn();

function Harness() {
  const [value, setValue] = useState('');
  clearFromOutside = () => setValue('');
  return React.createElement(SearchField, { 'aria-label': '搜索角色', value, onChange: (next: string) => { reported(next); setValue(next); } });
}

const input = () => host.querySelector('input')!;
const type = (value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value);
  input().dispatchEvent(new Event('input', { bubbles: true }));
});
const compose = (name: 'compositionstart' | 'compositionend') => act(() => { input().dispatchEvent(new CompositionEvent(name, { bubbles: true })); });

beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  reported.mockClear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(React.createElement(Harness)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('组字期间只更新框里的文字，组字结束报一次', () => {
  vi.useFakeTimers();
  compose('compositionstart');
  type('sheng');
  type('sheng ri');
  expect(input().value).toBe('sheng ri');
  expect(reported).not.toHaveBeenCalled();
  type('生日');
  compose('compositionend');
  act(() => { vi.runAllTimers(); });
  expect(reported.mock.calls).toEqual([['生日']]);
  expect(input().value).toBe('生日');
});

it('没选字就去点结果，等这次点击落定再上报，列表不会先换掉', () => {
  vi.useFakeTimers();
  const row = document.body.appendChild(document.createElement('button'));
  const point = (name: string) => act(() => { row.dispatchEvent(new MouseEvent(name, { bubbles: true })); });
  compose('compositionstart');
  type('xiao li');
  // 鼠标：按着的时候输入框就失焦、组字结束了
  point('pointerdown');
  compose('compositionend');
  act(() => { vi.runAllTimers(); });
  expect(reported).not.toHaveBeenCalled();
  expect(input().value).toBe('xiao li');
  point('pointerup');
  point('click');
  expect(reported).not.toHaveBeenCalled();
  act(() => { vi.runAllTimers(); });
  expect(reported.mock.calls).toEqual([['xiao li']]);
  // 触屏：抬手之后才失焦，同一个任务里接着派发 click
  compose('compositionstart');
  type('xiao liang');
  point('pointerdown');
  point('pointerup');
  compose('compositionend');
  point('click');
  expect(reported).toHaveBeenCalledTimes(1);
  act(() => { vi.runAllTimers(); });
  expect(reported).toHaveBeenLastCalledWith('xiao liang');
  row.remove();
});

it('点外面收键盘；在框里拖选文字、到外面才松手不算点外面', () => {
  act(() => root.render(React.createElement(SearchField, { 'aria-label': '搜索', value: '', onChange: reported, dismissOutside: true })));
  const send = (type: string, on: Element) => act(() => { on.dispatchEvent(new MouseEvent(type, { bubbles: true })); });
  input().focus();
  send('pointerdown', input());
  send('click', document.body);
  expect(document.activeElement).toBe(input());
  send('pointerdown', document.body);
  expect(document.activeElement).toBe(input());
  send('click', document.body);
  expect(document.activeElement).not.toBe(input());
});

it('拒收自动填充时，组字刚结束就失焦也不丢字', () => {
  vi.useFakeTimers();
  act(() => root.render(React.createElement(SearchField, { 'aria-label': '搜索', value: '', onChange: reported, rejectAutofill: true })));
  type('someone@example.test');
  expect(reported).not.toHaveBeenCalled();
  input().focus();
  compose('compositionstart');
  type('gpt');
  compose('compositionend');
  act(() => input().blur());
  act(() => { vi.runAllTimers(); });
  expect(reported.mock.calls).toEqual([['gpt']]);
});

it('安卓键盘打英文一直处于组字状态，停顿后按当前文字筛选', () => {
  vi.useFakeTimers();
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 15)');
  compose('compositionstart');
  type('gp');
  type('gpt');
  expect(reported).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(800); });
  compose('compositionend');
  expect(reported.mock.calls).toEqual([['gpt']]);
});

it('清空键清掉文字并把焦点留在框里，空的时候不显示', () => {
  expect(host.querySelector('button')).toBeNull();
  type('abc');
  act(() => host.querySelector('button')!.click());
  expect(input().value).toBe('');
  expect(document.activeElement).toBe(input());
  expect(host.querySelector('button')).toBeNull();
});

it('外面清空时，组字中的文字跟着清掉', () => {
  type('abc');
  compose('compositionstart');
  type('abcd');
  act(() => clearFromOutside());
  expect(input().value).toBe('');
});

it('回车收起键盘，确认候选词的回车不算', () => {
  const press = (init: KeyboardEventInit) => act(() => { input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init })); });
  input().focus();
  press({ isComposing: true });
  press({ keyCode: 229 });
  expect(document.activeElement).toBe(input());
  press({});
  expect(document.activeElement).not.toBe(input());
});
