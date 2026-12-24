// 点通知之后打开哪里：各平台带回来的都是同一格，见面回到见面、哔哔到列表或那条动态、查手机到那个应用，没有去处的进私聊；
// 角色在别的用户空间时带着原样的去处切过去，角色不在时什么也不打开。
import { beforeEach, expect, it, vi } from 'vitest';

const route = vi.hoisted(() => vi.fn());
vi.mock('./userSpaceNavigation', () => ({ routeCharacterNotification: route }));

import { AppID } from '../types';
import { appShortcutLaunch } from './appShortcutLaunch';
import { consumeFriendInbox } from './friendFeedInbox';
import { noticeTarget } from './noticeTarget';
import { openNotice } from './openNotice';

const open = { app: vi.fn(), date: vi.fn(), chat: vi.fn() };
vi.stubGlobal('window', new EventTarget());
beforeEach(() => {
  vi.clearAllMocks();
  route.mockResolvedValue('current');
  consumeFriendInbox();
});

it('见面、私聊', async () => {
  await openNotice(noticeTarget({ kind: 'date', charId: 'c1' }), open);
  expect(open.date).toHaveBeenCalledWith('c1');
  await openNotice('c1', open);
  expect(open.chat).toHaveBeenCalledWith('c1');
  expect(open.app).not.toHaveBeenCalled();
});

it('哔哔：带动态编号的进那条动态，不带的进动态列表', async () => {
  await openNotice(noticeTarget({ kind: 'friend-feed', charId: 'c1', postId: 'p:1' }), open);
  expect(consumeFriendInbox()).toEqual({ postId: 'p:1' });
  await openNotice(noticeTarget({ kind: 'friend-feed', charId: 'c1' }), open);
  expect(consumeFriendInbox()).toEqual({ list: true });
  expect(open.app.mock.calls).toEqual([[AppID.FriendFeed], [AppID.FriendFeed]]);
  expect(open.chat).not.toHaveBeenCalled();
});

it.each([['call', 'call'], ['order', 'taobao'], ['delivery', 'waimai'], ['app-1', 'app-1']])('查手机：刷新 %s 的进 %s 那一页', async (type, page) => {
  await openNotice(noticeTarget({ kind: 'check-phone', charId: 'c1', type }), open);
  expect(appShortcutLaunch.consume(AppID.CheckPhone)).toEqual({ appId: AppID.CheckPhone, characterId: 'c1', entryId: page });
  expect(open.app).toHaveBeenCalledWith(AppID.CheckPhone);
});

it.each(['switching', 'missing'])('%s：按角色编号找空间，去处原样带过去，这一页不打开任何东西', async (result) => {
  route.mockResolvedValue(result);
  const raw = noticeTarget({ kind: 'friend-feed', charId: 'c:1', postId: 'p1' });
  expect(await openNotice(raw, open)).toBe(result);
  expect(route).toHaveBeenCalledWith('c:1', raw);
  expect(consumeFriendInbox()).toBeUndefined();
  for (const fn of Object.values(open)) expect(fn).not.toHaveBeenCalled();
});
