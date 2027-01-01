// 自己的反馈看到了哪里：编号比较、各种推进，以及它不进备份。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canMigrateLocalKey } from '../independentUserRemap';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';

const load = async (stored?: unknown) => {
  vi.resetModules();
  const seen = await import('./seen');
  if (stored !== undefined) localStorage.setItem(seen.FEEDBACK_SEEN_KEY, typeof stored === 'string' ? stored : JSON.stringify(stored));
  return seen;
};
beforeEach(() => localStorage.clear());
/** 某个时刻发的帖子的编号。 */
const idAt = (time: number) => String(BigInt(time - 1_420_070_400_000) << BigInt(22));

it('未读记录、同意过须知、看过规则都是设备状态：各用户空间共用、不进备份、不随迁入独立用户', async () => {
  const { FEEDBACK_SEEN_KEY, FEEDBACK_INTRO_KEY, FEEDBACK_RULES_KEY } = await load();
  for (const key of [FEEDBACK_SEEN_KEY, FEEDBACK_INTRO_KEY, FEEDBACK_RULES_KEY]) {
    expect(isSharedSpaceKey(key)).toBe(true);
    expect(privateLocalExcluded(key)).toBe(true);
    expect(canMigrateLocalKey(key)).toBe(false);
  }
});

it('屏蔽名单各用户空间共用；它是用户亲手定的，照常进备份。内容坏了按没有屏蔽处理', async () => {
  vi.resetModules();
  const { FEEDBACK_BLOCKED_KEY, blockUser, isBlocked, readBlockedUsers, unblockUser } = await import('./blocked');
  expect([isSharedSpaceKey(FEEDBACK_BLOCKED_KEY), privateLocalExcluded(FEEDBACK_BLOCKED_KEY)]).toEqual([true, false]);
  blockUser('6', '小明');
  expect(JSON.parse(localStorage.getItem(FEEDBACK_BLOCKED_KEY)!)).toEqual({ 6: '小明' });
  expect([isBlocked(readBlockedUsers(), '6'), isBlocked(readBlockedUsers(), ''), isBlocked(readBlockedUsers(), 'toString')]).toEqual([true, false, false]);
  unblockUser('6');
  expect(readBlockedUsers()).toEqual({});
  vi.resetModules();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  localStorage.setItem(FEEDBACK_BLOCKED_KEY, '{坏');
  expect((await import('./blocked')).readBlockedUsers()).toEqual({});
});

it('编号按数值比大小：转成 Number 分不出来的、位数不同的都对', async () => {
  const { compareIds } = await load();
  expect(Number('1455000000000000001')).toBe(Number('1455000000000000002')); // 为什么不能转 Number
  expect(compareIds('1455000000000000001', '1455000000000000002')).toBeLessThan(0);
  expect(compareIds('999999999999999999', '1455000000000000001')).toBeLessThan(0);
  expect(compareIds('20', '3')).toBeGreaterThan(0);
  expect(compareIds('7', '7')).toBe(0);
});

it('坏掉的记录当没有；个别坏的帖子只丢那一条', async () => {
  const silent = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect((await load('{')).readFeedbackSeen()).toEqual({ owner: '', checkedAt: 0, posts: {} });
  expect((await load({ checkedAt: 5, posts: { 10: { seen: '11', unread: 2 }, 12: { seen: 13 }, x: { seen: '1' }, 14: null } })).readFeedbackSeen()).toEqual({ owner: '', checkedAt: 5, posts: { 10: { seen: '11', unread: 2 } } });
  silent.mockRestore();
});

describe('推进', () => {
  it('换设备后第一次打开「我的反馈」：已有回复按看过处理；再打开时保留未读，名单以后端为准', async () => {
    const seen = await load();
    seen.syncOwnFeedback([]);
    expect(localStorage.length).toBe(0); // 没有反馈的人不留记录，以后也不发检查
    seen.syncOwnFeedback([{ id: '20', lastMessageId: '25' }, { id: '10', lastMessageId: '11' }]);
    expect(seen.readFeedbackSeen().posts).toEqual({ 20: { seen: '25', unread: 0 }, 10: { seen: '11', unread: 0 } });
    seen.applyFeedbackCheck([{ id: '20', title: '', count: 2, lastMessageId: '30' }], 1);
    seen.syncOwnFeedback([{ id: '20', lastMessageId: '30' }]);
    expect(seen.readFeedbackSeen().posts).toEqual({ 20: { seen: '25', unread: 2 } });
    // 刚发的还没进名单：留着，不然收不到它的新回复
    const justPosted = idAt(Date.now() - 60_000);
    seen.trackOwnFeedback(justPosted, justPosted);
    seen.syncOwnFeedback([{ id: '20', lastMessageId: '30' }]);
    expect(Object.keys(seen.readFeedbackSeen().posts).sort()).toEqual([justPosted, '20'].sort());
  });

  it('刚在很旧的帖子里点过「我也有相同问题」：还没进名单时留着，超过 25 个时也不因为帖子旧被去掉', async () => {
    const seen = await load();
    const [old, reply] = [idAt(Date.now() - 400 * 86_400_000), idAt(Date.now() - 60_000)];
    seen.trackOwnFeedback(old, reply);
    seen.syncOwnFeedback([]);
    expect(seen.readFeedbackSeen().posts).toEqual({ [old]: { seen: reply, unread: 0 } });
    for (let i = 1; i <= 30; i++) { const id = idAt(Date.now() - i * 86_400_000); seen.trackOwnFeedback(id, id); }
    expect(Object.keys(seen.readFeedbackSeen().posts)).toContain(old);
  });

  it('最新（或唯一）的反馈被删掉：打开「我的反馈」后记录和红点都没了', async () => {
    const gone = idAt(Date.now() - 11 * 60_000);
    const seen = await load({ checkedAt: 0, posts: { [gone]: { seen: gone, unread: 2 }, 20: { seen: '21', unread: 0 } } });
    seen.syncOwnFeedback([{ id: '20', lastMessageId: '21' }]);
    expect(Object.keys(seen.readFeedbackSeen().posts)).toEqual(['20']);
    seen.syncOwnFeedback([]);
    expect(seen.readFeedbackSeen().posts).toEqual({});
  });

  it('检查没返回的：记着未读的清掉未读（回复或帖子已删）；本来没未读的照常跟踪，下次还能收到提示', async () => {
    const seen = await load({ checkedAt: 0, posts: { 10: { seen: '11', unread: 2 }, 20: { seen: '21', unread: 0 } } });
    expect(seen.applyFeedbackCheck([], 1)).toEqual([]);
    expect(seen.readFeedbackSeen().posts).toEqual({ 10: { seen: '11', unread: 0 }, 20: { seen: '21', unread: 0 } });
    expect(seen.applyFeedbackCheck([{ id: '20', title: '', count: 1, lastMessageId: '25' }], 2)).toHaveLength(1);
  });

  it('换了凭证：上一个人的记录清空；同一张凭证照旧；记录里没有凭证', async () => {
    const seen = await load();
    seen.claimFeedbackSeen('aps_first');
    seen.trackOwnFeedback('10', '11');
    expect(localStorage.getItem(seen.FEEDBACK_SEEN_KEY)).not.toContain('first');
    const again = await load();
    again.claimFeedbackSeen('aps_first');
    expect(Object.keys(again.readFeedbackSeen().posts)).toEqual(['10']);
    again.claimFeedbackSeen('aps_second');
    expect(again.readFeedbackSeen().posts).toEqual({});
    expect(localStorage.getItem(again.FEEDBACK_SEEN_KEY)).toBeNull();
  });

  it('检查结果：别人的回复记未读、不动「看到哪」；只有自己发的直接推进；没记过的帖子补进来', async () => {
    const seen = await load({ checkedAt: 0, posts: { 10: { seen: '11', unread: 0 }, 20: { seen: '21', unread: 0 } } });
    const replies = { id: '10', title: '标题', count: 2, lastMessageId: '15' };
    const fresh = seen.applyFeedbackCheck([replies, { id: '20', title: '', count: 0, lastMessageId: '29' }, { id: '30', title: '', count: 0, lastMessageId: '31' }], 99);
    expect(fresh).toEqual([replies]);
    expect(seen.readFeedbackSeen()).toEqual({ owner: '', checkedAt: 99, posts: { 10: { seen: '11', unread: 2 }, 20: { seen: '29', unread: 0 }, 30: { seen: '31', unread: 0 } } });
    // 下次启动还是这两条：不再提示；多了一条才提示
    expect(seen.applyFeedbackCheck([replies], 100)).toEqual([]);
    expect(seen.applyFeedbackCheck([{ ...replies, count: 3, lastMessageId: '16' }], 101)).toHaveLength(1);
  });

  it('检查的请求还在路上时已经读到更新的：不再记成未读', async () => {
    const seen = await load({ checkedAt: 0, posts: { 10: { seen: '11', unread: 0 } } });
    seen.markFeedbackSeen('10', '15');
    expect(seen.applyFeedbackCheck([{ id: '10', title: '', count: 2, lastMessageId: '15' }], 1)).toEqual([]);
    expect(seen.readFeedbackSeen().posts[10]).toEqual({ seen: '15', unread: 0 });
  });

  it('读到最新一页就清掉未读，编号不倒退；别人的帖子不记', async () => {
    const seen = await load({ checkedAt: 0, posts: { 10: { seen: '11', unread: 2 } } });
    seen.markFeedbackSeen('10', '9'); // 最后几条在 Discord 里被删了
    expect(seen.readFeedbackSeen().posts).toEqual({ 10: { seen: '11', unread: 0 } });
    seen.markFeedbackSeen('77', '78');
    expect(Object.keys(seen.readFeedbackSeen().posts)).toEqual(['10']);
  });

  it('最多留 25 个，去掉旧的', async () => {
    const seen = await load();
    for (let i = 1; i <= 30; i++) seen.trackOwnFeedback(String(i), String(i));
    const ids = Object.keys(seen.readFeedbackSeen().posts).map(Number);
    expect([ids.length, Math.min(...ids), Math.max(...ids)]).toEqual([25, 6, 30]);
  });
});
