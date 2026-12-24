// 点通知之后打开哪里：各平台带回来的都是同一格，见面回到见面、哔哔到列表或那条动态、查手机到那个应用、人格模拟到演出页、
// 梦境到剧场、日程到聊天里的日程面板，没有去处的进私聊；
// 角色在别的用户空间时带着原样的去处切过去，角色不在时什么也不打开。
import { beforeEach, expect, it, vi } from 'vitest';

const route = vi.hoisted(() => vi.fn());
vi.mock('./userSpaceNavigation', () => ({ routeCharacterNotification: route }));

import { AppID } from '../types';
import { appShortcutLaunch } from './appShortcutLaunch';
import { consumeFriendInbox } from './friendFeedInbox';
import { noticeTarget } from './noticeTarget';
import { openNotice } from './openNotice';
import { roomLaunch } from './roomLaunch';

const open = { app: vi.fn(), date: vi.fn(), chat: vi.fn() };
vi.stubGlobal('window', new EventTarget());
beforeEach(() => {
  vi.clearAllMocks();
  route.mockResolvedValue('current');
  consumeFriendInbox();
  roomLaunch.consume();
  appShortcutLaunch.consume(AppID.Chat);
});

it('见面、私聊', async () => {
  await openNotice(noticeTarget({ kind: 'date', charId: 'c1' }), open);
  expect(open.date).toHaveBeenCalledWith('c1');
  await openNotice('c1', open);
  expect(open.chat).toHaveBeenCalledWith('c1');
  expect(open.app).not.toHaveBeenCalled();
  expect(appShortcutLaunch.consume(AppID.Chat)).toBeNull(); // 普通私聊通知不带面板
});

it('梦境：小屋里那个角色的梦境剧场', async () => {
  await openNotice(noticeTarget({ kind: 'dream', charId: 'c1' }), open);
  expect(roomLaunch.consume()).toEqual({ tab: 'room', charId: 'c1', openDream: true, stayInRoom: true });
  expect(open.app.mock.calls).toEqual([[AppID.Room]]);
  expect(open.chat).not.toHaveBeenCalled();
});

it('日程：切到那个角色的私聊，之前已经记下要开日程面板', async () => {
  let asked: unknown;
  open.chat.mockImplementationOnce(() => { asked = appShortcutLaunch.consume(AppID.Chat); });
  await openNotice(noticeTarget({ kind: 'schedule', charId: 'c1' }), open);
  expect(open.chat).toHaveBeenCalledWith('c1');
  expect(asked).toEqual({ appId: AppID.Chat, characterId: 'c1', entryId: 'schedule' });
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

it.each([['call', 'call'], ['order', 'taobao'], ['delivery', 'waimai'], ['app-1', 'app-1'], ['persona', 'persona']])('查手机：%s 的进 %s 那一页', async (type, page) => {
  await openNotice(noticeTarget({ kind: 'check-phone', charId: 'c1', type }), open);
  expect(appShortcutLaunch.consume(AppID.CheckPhone)).toEqual({ appId: AppID.CheckPhone, characterId: 'c1', entryId: page });
  expect(open.app).toHaveBeenCalledWith(AppID.CheckPhone);
});

it.each(['switching', 'missing'])('%s：按角色编号找空间，去处原样带过去，这一页不打开任何东西', async (result) => {
  route.mockResolvedValue(result);
  for (const target of [
    { kind: 'friend-feed', charId: 'c:1', postId: 'p1' }, { kind: 'check-phone', charId: 'c:1', type: 'persona' },
    { kind: 'dream', charId: 'c:1' }, { kind: 'schedule', charId: 'c:1' },
  ] as const) {
    const raw = noticeTarget(target);
    expect(await openNotice(raw, open)).toBe(result);
    expect(route).toHaveBeenLastCalledWith('c:1', raw);
  }
  expect(consumeFriendInbox()).toBeUndefined();
  expect(roomLaunch.consume()).toBeNull();
  for (const app of [AppID.Chat, AppID.CheckPhone]) expect(appShortcutLaunch.consume(app)).toBeNull();
  for (const fn of Object.values(open)) expect(fn).not.toHaveBeenCalled();
});
