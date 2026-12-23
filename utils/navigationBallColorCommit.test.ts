// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ save: vi.fn(() => true), track: vi.fn() }));
vi.mock('./navigationBallAppearance', async importOriginal => ({
  ...(await importOriginal<typeof import('./navigationBallAppearance')>()),
  readNavigationBallAppearance: () => ({}),
  saveNavigationBallAppearance: mocks.save,
  useNavigationBallAppearance: () => ({}),
}));
vi.mock('./navigationSettingsAnalytics', () => ({ trackBallAppearance: mocks.track }));
vi.mock('../components/os/ImageCropDialog', () => ({ default: ({ onClose }: { onClose: () => void }) => React.createElement('button', { id: 'cancel-crop', onClick: onClose }) }));

import NavigationBallAppearanceSettings, { COLOR_COMMIT_DELAY_MS } from '../components/settings/NavigationBallAppearanceSettings';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;

beforeEach(async () => {
  vi.useFakeTimers();
  mocks.save.mockClear();
  mocks.track.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(React.createElement(NavigationBallAppearanceSettings)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

// Safari 拖动取色时每选中一个颜色都会发 change
async function dragThrough(colors: string[]) {
  const picker = host.querySelector<HTMLInputElement>('input[aria-label="悬浮球底色"]')!;
  for (const color of colors) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(picker, color);
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
}

it('拖动取色连发 change 时，停手后只保存最后一个颜色一次', async () => {
  await dragThrough(['#111111', '#222222', '#333333', '#444444']);
  await act(async () => vi.advanceTimersByTime(COLOR_COMMIT_DELAY_MS - 1));
  expect(mocks.save).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTime(1));
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.save).toHaveBeenCalledWith({ color: '#444444' });
  expect(mocks.track.mock.calls).toEqual([['改色', '开始'], ['改色', '成功']]);
});

it('还没停手就离开页面，也会把选中的颜色存下来', async () => {
  await dragThrough(['#123456']);
  act(() => root.unmount());
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.save).toHaveBeenCalledWith({ color: '#123456' });
  root = createRoot(host);
});

it('选了图又在裁剪页退出，记一次取消，不改样式', async () => {
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.png', { type: 'image/png' })], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await act(async () => host.querySelector<HTMLElement>('#cancel-crop')!.click());
  expect(host.querySelector('#cancel-crop')).toBeNull();
  expect(mocks.track.mock.calls).toEqual([['传图', '取消']]);
  expect(mocks.save).not.toHaveBeenCalled();
});
