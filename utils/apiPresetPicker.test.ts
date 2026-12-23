// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import ApiPresetPicker from '../components/settings/ApiPresetPicker';

it('opens with all presets, enables typing on request, and resets after selection', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const config = { baseUrl: 'https://example.test/v1', model: 'demo', apiKey: '' };
  const presets = [
    { id: 'a', name: '写作', group: '日常', config },
    { id: 'b', name: '翻译', group: '工作', config },
  ];
  const click = (selector: string) => act(() => host.querySelector<HTMLElement>(selector)!.click());
  const names = () => Array.from(host.querySelectorAll('.api-preset-row'), row => row.textContent);
  try {
    act(() => root.render(createElement(ApiPresetPicker, {
      presets,
      children: (preset, close) => createElement('button', { onClick: close }, preset.name),
    })));
    click('.api-preset-trigger');
    expect(names().sort()).toEqual(['写作', '翻译']);
    expect(host.querySelector('dialog input')).toBeNull();

    click('button[aria-label="分组"]');
    const group = Array.from(host.querySelectorAll<HTMLElement>('[role="option"]')).find(el => el.textContent === '工作')!;
    act(() => group.click());
    expect(names()).toEqual(['翻译']);

    click('.api-preset-search button');
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(document.activeElement).toBe(input);
    expect(input.autocomplete).toBe('off');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '写');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(names()).toEqual(['写作']);
    // 没有焦点时冒出来的文字是浏览器自动填充，不拿来筛选
    act(() => {
      input.blur();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'someone@example.test');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(names()).toEqual(['写作']);
    click('[aria-label="清空搜索"]');
    expect(names().sort()).toEqual(['写作', '翻译']);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, config.baseUrl);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(names()).toEqual([]);
    click('button[aria-label="分组"]');
    act(() => Array.from(host.querySelectorAll<HTMLElement>('[role="option"]')).find(el => el.textContent === '工作')!.click());
    expect(names()).toEqual(['翻译']);
    expect(host.querySelector('dialog input')).toBeNull();
    click('.api-preset-row button');
    expect(host.querySelector('dialog')).toBeNull();
    click('.api-preset-trigger');
    expect(host.querySelector('dialog input')).toBeNull();
    expect(names().sort()).toEqual(['写作', '翻译']);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
