// @vitest-environment jsdom
// 回归守卫：主动消息 2.0 页的子页都有自己的返回，顶栏返回键只当整个功能的出口，
// 不能再被子页的局部返回截走；系统返回（Esc）仍然逐级退。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SettingsDetailPage from '../components/settings/SettingsDetailPage';
import { registerLocalBackHandler } from './localBackHandlers';

let host: HTMLDivElement;
let root: Root;
let unregister: () => void;
const subpageBack = vi.fn(() => true);
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  subpageBack.mockClear();
  unregister = registerLocalBackHandler(subpageBack, 35);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { unregister(); await act(async () => root.unmount()); host.remove(); });

const renderPage = (onClose: () => void, headerBackExits: boolean) =>
  act(async () => root.render(React.createElement(SettingsDetailPage, { isOpen: true, title: '主动消息 2.0', onClose, headerBackExits, children: 'content' })));

it('headerBackExits 时顶栏返回直接退出整页，不经过子页的局部返回', async () => {
  const onClose = vi.fn();
  await renderPage(onClose, true);
  await act(async () => host.querySelector<HTMLButtonElement>('.amsg-back')!.click());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(subpageBack).not.toHaveBeenCalled();
});

it('Esc 仍先交给子页的局部返回', async () => {
  const onClose = vi.fn();
  await renderPage(onClose, true);
  await act(async () => { host.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(subpageBack).toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it('不开 headerBackExits 的页面，顶栏返回照旧先退子页', async () => {
  const onClose = vi.fn();
  await renderPage(onClose, false);
  await act(async () => host.querySelector<HTMLButtonElement>('.amsg-back')!.click());
  expect(subpageBack).toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});
