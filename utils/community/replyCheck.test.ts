// 启动检查只在该发的时候发：没有记录、没有身份、来源不对、演示模式、刚查过，都不碰网络。
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ feature: true, source: 'official', token: '' }));
vi.mock('../iosPackage', () => ({ IS_IOS_PACKAGE: false, IS_PACKAGED_APP: false, packageHas: () => env.feature }));
vi.mock('../amsgRelay', async (orig) => ({ ...(await orig<object>()), getRelayDeploymentSource: async () => env.source }));
vi.mock('../activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ relayToken: env.token }) } }));

const KEY = 'sullyos_notice_feedback_seen_v1';
const requests = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ posts: [{ id: '10', title: '标题', userId: '7', replies: { 8: 1, 9: 2 }, lastMessageId: '15' }] })));
const ownerFor = async (credential: string) => { const seen = await import('./seen'); seen.claimFeedbackSeen(credential); return seen.readFeedbackSeen().owner; };
const run = async (stored: object | null, demo = false) => {
  if (stored) localStorage.setItem(KEY, JSON.stringify({ owner: await ownerFor('T'.repeat(43)), ...stored }));
  vi.resetModules();
  const { checkFeedbackOnStartup } = await import('./replyCheck');
  return checkFeedbackOnStartup(demo);
};
const posts = { 10: { seen: '11', unread: 0 } };

const AGREED = 'sullyos_notice_feedback_intro_v1';
beforeEach(() => { localStorage.clear(); localStorage.setItem(AGREED, '1'); requests.mockClear(); Object.assign(env, { feature: true, source: 'official', token: 'T'.repeat(43) }); vi.stubGlobal('fetch', requests); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('已屏蔽用户的回复不算新回复，他们的帖子也不提醒；名单不发出去', async () => {
  const count = async (blocked: Record<string, string>) => {
    vi.resetModules();
    localStorage.setItem('sullyos_notice_feedback_blocked_v1', JSON.stringify(blocked));
    return (await run({ checkedAt: 0, posts })).map((reply) => reply.count);
  };
  expect(await count({ 9: '小明' })).toEqual([1]);
  expect(await count({ 8: '', 9: '' })).toEqual([]);
  expect(await count({ 7: '小明' })).toEqual([]);
  expect(JSON.stringify(requests.mock.calls)).not.toContain('小明');
});

it('有记录、有身份、隔够了时间：发一次，带上每个帖子看到的编号', async () => {
  expect(await run({ checkedAt: Date.now() - 31 * 60_000, posts })).toEqual([{ id: '10', title: '标题', count: 3, lastMessageId: '15' }]);
  expect(requests).toHaveBeenCalledOnce();
  const [url, init] = requests.mock.calls[0];
  expect(url).toMatch(/\/_community\/check$/);
  expect(JSON.parse(String(init.body))).toEqual({ seen: { 10: '11' } });
  // 刚查过，马上重开不再查
  expect(await run(null)).toEqual([]);
  expect(requests).toHaveBeenCalledOnce();
});

it.each([
  ['没有记录', () => {}, null, false],
  ['记录是空的', () => {}, { checkedAt: 0, posts: {} }, false],
  ['隔了不到 30 分钟', () => {}, { checkedAt: Date.now() - 29 * 60_000, posts }, false],
  ['演示模式', () => {}, { checkedAt: 0, posts }, true],
  ['iOS 安装包', () => { env.feature = false; }, { checkedAt: 0, posts }, false],
  ['自部署来源', () => { env.source = 'unofficial'; }, { checkedAt: 0, posts }, false],
  ['上次记录是另一个账号的', () => { env.token = 'U'.repeat(43); }, { checkedAt: 0, posts }, false],
  ['没同意过使用前须知', () => { localStorage.removeItem(AGREED); }, { checkedAt: 0, posts }, false],
  ['没有身份', () => { env.token = ''; }, { checkedAt: 0, posts }, false],
])('%s：一个请求都不发', async (_name, setup, stored, demo) => {
  setup();
  expect(await run(stored, demo)).toEqual([]);
  expect(requests).not.toHaveBeenCalled();
});

it('系统时间往回调过：照常查', async () => {
  await run({ checkedAt: Date.now() + 86_400_000, posts });
  expect(requests).toHaveBeenCalledOnce();
});

it('失败只记警告，检查时间不推进，下次启动再查', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  requests.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  expect(await run({ checkedAt: 0, posts })).toEqual([]);
  expect(warn).toHaveBeenCalledOnce();
  expect(error).not.toHaveBeenCalled();
  expect(await run(null)).toHaveLength(1);
});
