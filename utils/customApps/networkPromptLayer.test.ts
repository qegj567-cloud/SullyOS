// @vitest-environment jsdom
// 联网的三种弹窗：写了什么、点了回什么。App 给的字只当文字显示，填的密钥答完就不留在框里。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../context/OSContext', () => ({ useOS: () => ({ characters: [], addToast: () => undefined }) }));

import CustomAppPromptLayer, { NETWORK_ALLOW_DELAY_MS } from '../../components/customApps/CustomAppPromptLayer';
import { handleLocalBack } from '../localBackHandlers';
import { createCustomAppPromptUi } from './prompts';

let root: Root;
let host: HTMLDivElement;
let ui: ReturnType<typeof createCustomAppPromptUi>;
const app = { id: 'test.net', name: '小明的天气', icon: '' };
const button = (text: string) => [...host.querySelectorAll('button')].find((item) => item.textContent === text) as HTMLButtonElement;
const click = (element: HTMLElement) => act(() => { element.click(); });
/** 「允许」出现半秒后才能点：连点时落在它上面的那一下不算数。 */
const allow = () => {
  click(button('允许'));
  expect(button('允许').disabled).toBe(true);
  act(() => { vi.advanceTimersByTime(NETWORK_ALLOW_DELAY_MS); });
  click(button('允许'));
};
/** act 里不能直接返回还没答的 promise，包一层。 */
const open = async <T>(run: () => Promise<T>) => {
  const box: { answer?: Promise<T> } = {};
  await act(async () => { box.answer = run(); });
  return box as { answer: Promise<T> };
};
const type = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  ui = createCustomAppPromptUi(app, () => undefined);
  act(() => { root.render(React.createElement(CustomAppPromptLayer, { appId: app.id, unreviewed: false })); });
});
afterEach(() => {
  act(() => { ui.dispose(); root.unmount(); });
  host.remove();
  vi.useRealTimers();
});

it('密钥：写明说明和发往哪里，空着不能点确定，确定交回填的值，再弹时框是空的', async () => {
  const secret = { id: 'key', label: '天气服务的 Key', host: 'api.example.com' };
  const first = await open(() => ui.askNetworkSecret(secret));
  expect(host.textContent).toContain('天气服务的 Key');
  expect(host.textContent).toContain('仅发送至 api.example.com');
  expect(host.textContent).toContain('由糯米机保管，此应用无法读取');
  expect(button('确定').disabled).toBe(true);
  expect(host.querySelector('input')!.type).toBe('password');
  type(host.querySelector('input')!, 'SECRETMARK');
  click(button('确定'));
  await expect(first.answer).resolves.toBe('SECRETMARK');
  const second = await open(() => ui.askNetworkSecret(secret));
  expect(host.querySelector('input')!.value).toBe('');
  click(button('取消'));
  await expect(second.answer).resolves.toBeNull();
});

it('目标主机：说明数据去向，允许和拒绝；返回键等于拒绝', async () => {
  const text = '此应用会将数据发送至 api.example.com。数据送达后的处理由对方决定，糯米机无法控制。请确认你信任此应用的作者，并留意发送内容中不含敏感信息。';
  for (const [label, expected] of [['允许', 'allow'], ['拒绝', 'deny']] as const) {
    const prompt = await open(() => ui.confirmNetworkHost('api.example.com'));
    expect(host.textContent).toContain('小明的天气');
    expect(host.textContent).toContain('请求连接 api.example.com');
    expect(host.textContent).toContain(text);
    if (label === '允许') allow();
    else click(button(label));
    await expect(prompt.answer).resolves.toBe(expected);
  }
  const prompt = await open(() => ui.confirmNetworkHost('api.example.com'));
  act(() => { handleLocalBack(); });
  await expect(prompt.answer).resolves.toBe('deny');
});

it('带填值的请求：整条当纯文字显示，勾了才是这次打开期间都同意，换一条回到不勾', async () => {
  const request = { label: '发一条', preview: { method: 'POST' as const, url: 'https://api.example.com/a?k=••••', headers: [['Authorization', 'Bearer ••••']] as [string, string][], body: '{\n  "t": "<img src=x>"\n}' } };
  const first = await open(() => ui.confirmNetworkRequest(request));
  expect(host.querySelector('pre')!.textContent).toBe('POST https://api.example.com/a?k=••••\nAuthorization: Bearer ••••\n\n{\n  "t": "<img src=x>"\n}');
  expect(host.querySelector('pre img')).toBeNull();
  const box = host.querySelector<HTMLElement>('[role="checkbox"], input[type="checkbox"]')!;
  click(box);
  allow();
  await expect(first.answer).resolves.toBe('session');
  const second = await open(() => ui.confirmNetworkRequest(request));
  allow();
  await expect(second.answer).resolves.toBe('once');
  const third = await open(() => ui.confirmNetworkRequest(request));
  click(button('拒绝'));
  await expect(third.answer).resolves.toBe('deny');
});
