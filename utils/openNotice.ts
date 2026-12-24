/** 点了通知之后打开哪里。去处的写法见 noticeTarget.ts；顶部小条的「… · 进入」也走这里，两边落在同一处。 */
import { AppID } from '../types';
import { appShortcutLaunch } from './appShortcutLaunch';
import { requestFriendInbox } from './friendFeedInbox';
import { parseNoticeTarget, type NoticeTarget } from './noticeTarget';
import { roomLaunch } from './roomLaunch';
import { routeCharacterNotification } from './userSpaceNavigation';

type OpenApp = (appId: AppID) => void;

/** 查手机里这两个应用的页面名与数据类型不同，其余相同。 */
const PHONE_PAGE_OF_TYPE: Record<string, string> = { order: 'taobao', delivery: 'waimai' };

/** 应用被停用或上锁时照样切过去，由外壳换成停用提示页或遮罩页（components/PhoneShell.tsx）。 */
export function openNoticeTarget(target: Exclude<NoticeTarget, { kind: 'date' | 'schedule' }>, openApp: OpenApp): void {
  if (target.kind === 'friend-feed') {
    requestFriendInbox(target.postId ? { postId: target.postId } : { list: true });
    openApp(AppID.FriendFeed);
    return;
  }
  if (target.kind === 'dream') {
    // 剧场自己决定演什么：有还没看的就播，看过了停在入口页
    roomLaunch.request({ tab: 'room', charId: target.charId, openDream: true, stayInRoom: true });
    openApp(AppID.Room);
    return;
  }
  appShortcutLaunch.request({ appId: AppID.CheckPhone, characterId: target.charId, entryId: PHONE_PAGE_OF_TYPE[target.type] ?? target.type });
  openApp(AppID.CheckPhone);
}

/**
 * 处理一次通知点按。raw 是通知带回来的那一格：去处，或者角色编号。
 * 角色在别的用户空间时先切过去、重载页面，之后带着原样的 raw 再进来一次。
 */
export async function openNotice(raw: string, open: { app: OpenApp; date: (charId: string) => void; chat: (charId: string) => void }): ReturnType<typeof routeCharacterNotification> {
  const target = parseNoticeTarget(raw);
  const result = await routeCharacterNotification(target?.charId ?? raw, raw);
  if (result !== 'current') return result;
  if (!target) open.chat(raw);
  else if (target.kind === 'date') open.date(target.charId);
  else if (target.kind === 'schedule') {
    // 聊天已经开着时，记下面板和切换角色要在同一次更新里生效，中间不能有 await
    appShortcutLaunch.request({ appId: AppID.Chat, characterId: target.charId, entryId: 'schedule' });
    open.chat(target.charId);
  }
  else openNoticeTarget(target, open.app);
  return result;
}
