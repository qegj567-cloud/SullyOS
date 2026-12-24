/**
 * 云端生成的完成通知点开后要去的地方。叶子模块，页面、Service Worker 和主动消息 Worker 都能引；真正去打开的在 openNotice.ts。
 *
 * 各平台点通知时只带得回「角色编号」那一格（和生活记录的提醒一样，见 lifeReminderCore.ts），所以去处编成一个字符串占用那一格：
 * `app:<哪里>:<角色编号>[:<那里的哪一处>]`，没有去处的通知照旧是角色编号、进私聊。交任务时由各功能的入口给出，Worker 不理解、原样带回。
 * 去处里总带着角色编号：切到角色所在的用户空间、判断云端数据归谁，都要从中读回。
 */
export type NoticeTarget =
  | { kind: 'date'; charId: string }
  /** 小屋里那个角色的梦境剧场。 */
  | { kind: 'dream'; charId: string }
  /** 那个角色的私聊，日程面板打开着。 */
  | { kind: 'schedule'; charId: string }
  /** 哔哔。带 postId 进那条动态，不带进动态列表。 */
  | { kind: 'friend-feed'; charId: string; postId?: string }
  /** 查手机。type 是刷新的那个手机应用，虚构应用是它的编号，人格模拟是 persona。 */
  | { kind: 'check-phone'; charId: string; type: string };

export const noticeTarget = (target: NoticeTarget): string => {
  const place = target.kind === 'friend-feed' ? target.postId : target.kind === 'check-phone' ? target.type : undefined;
  // 编号里可能有冒号，逐段转义
  return ['app', target.kind, target.charId, ...(place ? [place] : [])].map(encodeURIComponent).join(':');
};

/** 读不出去处返回 null：那一格就是角色编号，或者是生活记录提醒的目标。 */
export function parseNoticeTarget(raw: string): NoticeTarget | null {
  const [prefix, kind, ...rest] = raw.split(':');
  if (prefix !== 'app' || rest.length > 2 || !rest[0]) return null;
  let charId: string, place: string | undefined;
  try {
    [charId, place] = rest.map(decodeURIComponent);
  } catch {
    return null; // 转义不完整，不是这里编出来的
  }
  if (kind === 'date' || kind === 'dream' || kind === 'schedule') return { kind, charId };
  if (kind === 'friend-feed') return { kind, charId, ...(place ? { postId: place } : {}) };
  return kind === 'check-phone' && place ? { kind, charId, type: place } : null;
}
