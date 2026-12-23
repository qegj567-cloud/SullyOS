// 点通知去哪：只有见面回复的完成通知回到见面，别的功能和普通消息照旧进私聊；写进去的去处要能读回来。
import { expect, it } from 'vitest';
import { buildCloudGenResult } from './amsgCloudGenJob';
import { dateReplyTargetOf, parseDateReplyTarget } from './dateReplyTarget';

const result = (purpose: 'date' | 'dream') => buildCloudGenResult({ ok: false, jobId: 'j', purpose, charId: 'c1', error: { code: 'x', message: 'x' } });

it('见面回复的完成通知带得回角色，其他推送不受影响', () => {
  expect(parseDateReplyTarget(dateReplyTargetOf(result('date'))!)).toBe('c1');
  expect(dateReplyTargetOf(result('dream'))).toBeNull();
  expect(dateReplyTargetOf({ charId: 'c1' })).toBeNull();
  expect(dateReplyTargetOf(null)).toBeNull();
  expect(parseDateReplyTarget('c1')).toBeNull();
  expect(parseDateReplyTarget('app:life_record:med')).toBeNull();
});
