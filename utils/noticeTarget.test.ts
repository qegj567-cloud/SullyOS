// 完成通知的去处：写进去的能原样读回来（编号里有冒号也一样），角色编号和生活记录提醒的目标不会被认成去处。
import { expect, it } from 'vitest';
import { lifeReminderTarget } from './lifeReminderCore';
import { noticeTarget, parseNoticeTarget, type NoticeTarget } from './noticeTarget';

it.each<NoticeTarget>([
  { kind: 'date', charId: 'c1' },
  { kind: 'dream', charId: 'char:1' },
  { kind: 'schedule', charId: 'char:1' },
  { kind: 'friend-feed', charId: 'c1' },
  { kind: 'friend-feed', charId: 'char:1', postId: 'weibo:12:34%3A/条' },
  { kind: 'check-phone', charId: 'app:date:x', type: 'app-1700000000' },
])('写进去再读回来不变 %j', (target) => {
  expect(parseNoticeTarget(noticeTarget(target))).toEqual(target);
});

it.each(['c1', '', 'char:1', 'app', 'app:date', 'app:date:', 'app:dream', 'app:schedule:', 'app:check-phone:c1', 'app:date:%', 'app:friend-feed:c1:p:extra', 'app:unknown:c1',
  lifeReminderTarget('med')])('不是去处的返回 null：%j', (raw) => {
  expect(parseNoticeTarget(raw)).toBeNull();
});
