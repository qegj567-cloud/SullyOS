// @vitest-environment jsdom
// 新回复横幅：启动弹窗没走完、有弹窗盖着时不出，看得见了才开始计时；点开直达帖子。没有记录的人不去查。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const os = vi.hoisted(() => ({ openApp: vi.fn(), apiConfig: { baseUrl: '' } }));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));
vi.mock('../analytics', () => ({ trackEvent: vi.fn() }));
const check = vi.hoisted(() => vi.fn());
vi.mock('./replyCheck', () => ({ checkFeedbackOnStartup: check }));

import TopNotice from '../../components/os/TopNotice';
import FeedbackReplyNotice from '../../components/community/FeedbackReplyNotice';
import { AppID } from '../../types';
import { appShortcutLaunch } from '../appShortcutLaunch';
import { markModalOpen } from '../modalOpenMarker';
import { clearFeedbackSeen, trackOwnFeedback } from './seen';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
const render = (ready: boolean) => act(async () => root.render(React.createElement(FeedbackReplyNotice, { ready })));
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const notice = () => document.querySelector('.top-notice');
const reply = (id: string) => ({ id, title: '无法保存', count: 2, lastMessageId: `${id}9` });

beforeEach(async () => {
  await import('./replyCheck'); // 先载好，假计时器下动态导入不用等磁盘
  vi.useFakeTimers();
  localStorage.clear();
  clearFeedbackSeen();
  check.mockReset().mockResolvedValue([reply('10')]);
  os.openApp.mockClear();
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.useRealTimers(); });

it('没有记录：不查', async () => {
  await render(true);
  await pass(60_000);
  expect(check).not.toHaveBeenCalled();
});

it('启动弹窗没走完不查；查到后有弹窗盖着先等，看得见再出，几秒后自己收起', async () => {
  trackOwnFeedback('10', '11');
  await render(false);
  await pass(60_000);
  expect(check).not.toHaveBeenCalled();
  const close = markModalOpen();
  await render(true);
  await pass(20_000);
  expect(check).toHaveBeenCalledOnce();
  expect(notice()).toBeNull();
  close();
  await pass(1_100);
  expect(notice()?.textContent).toContain('「无法保存」有 2 条新回复');
  await pass(9_000);
  expect(notice()).toBeNull();
});

it('点开直达那个帖子；多个合成一条，去「我的反馈」', async () => {
  trackOwnFeedback('10', '11');
  await render(true);
  await pass(6_000);
  await act(async () => document.querySelector<HTMLButtonElement>('.top-notice-open')!.click());
  expect(os.openApp).toHaveBeenCalledWith(AppID.FAQ);
  expect(appShortcutLaunch.consume(AppID.FAQ)).toEqual({ appId: AppID.FAQ, entryId: 'feedback', resourceId: '10' });
  expect(notice()).toBeNull();

  act(() => root.unmount());
  root = createRoot(document.body.firstElementChild!);
  check.mockResolvedValue([reply('10'), reply('20'), reply('30')]);
  await render(true);
  await pass(6_000);
  expect(notice()?.textContent).toContain('3 条反馈有新回复');
  await act(async () => document.querySelector<HTMLButtonElement>('.top-notice-open')!.click());
  expect(appShortcutLaunch.consume(AppID.FAQ)).toEqual({ appId: AppID.FAQ, entryId: 'feedback' });
});

it('同时来了两条：一次只出一条，后到的等前一条收起，看得见才开始计时', async () => {
  const closed: string[] = [];
  const Two = () => {
    const [open, setOpen] = React.useState(['先来的', '后到的']);
    return React.createElement(React.Fragment, null, open.map((title) => React.createElement(TopNotice, {
      key: title, title, icon: null, message: '', label: title, onOpen: () => {}, onClose: () => { closed.push(title); setOpen((list) => list.filter((item) => item !== title)); },
    })));
  };
  const titles = () => [...document.querySelectorAll('.top-notice strong')].map((item) => item.textContent);
  await act(async () => root.render(React.createElement(Two)));
  expect(titles()).toEqual(['先来的']);
  await pass(7_900);
  expect(titles()).toEqual(['先来的']);
  await pass(200);
  expect(titles()).toEqual(['后到的']);
  await pass(7_500);
  expect(titles()).toEqual(['后到的']);
  await pass(600);
  expect(titles()).toEqual([]);
  expect(closed).toEqual(['先来的', '后到的']);
});
