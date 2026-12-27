// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CustomAppScreenshots from '../../components/customApps/CustomAppScreenshots';
import { handleLocalBack, registerLocalBackHandler } from '../localBackHandlers';
import { customAppCatalogScreenshotUrl } from './catalog';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const shots = ['a', 'b', 'c'].map((char) => char.repeat(64));
const row = () => [...document.querySelectorAll<HTMLButtonElement>('#host button')];
const viewed = () => document.querySelector<HTMLImageElement>('dialog [data-current] img');

let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  const host = document.createElement('div');
  host.id = 'host';
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(React.createElement(CustomAppScreenshots, { appName: '日记', screenshots: shots })));
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.restoreAllMocks(); });

it('点哪张看哪张；加载失败的不显示，也不占看图的序号', async () => {
  await act(async () => row()[0].querySelector('img')!.dispatchEvent(new Event('error')));
  expect(row()).toHaveLength(2);
  await act(async () => row()[0].click());
  expect(viewed()!.src).toBe(customAppCatalogScreenshotUrl(shots[1]));
  expect(viewed()!.getAttribute('referrerpolicy')).toBe('no-referrer');
  expect(document.querySelector('dialog')!.textContent).toContain('1 / 2');
});

it('看图时按返回只关看图，不退出详情页', async () => {
  const leaveDetail = vi.fn(() => true);
  const unregister = registerLocalBackHandler(leaveDetail, 20);
  await act(async () => row()[2].click());
  await act(async () => { handleLocalBack(); });
  expect(document.querySelector('dialog')).toBeNull();
  expect(leaveDetail).not.toHaveBeenCalled();
  handleLocalBack();
  expect(leaveDetail).toHaveBeenCalledOnce();
  unregister();
});
