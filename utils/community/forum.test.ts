// 问题反馈的接口层：凭证会不会漏、失效后清不清、断网重试会不会发出两条。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const packageHas = vi.hoisted(() => vi.fn((_feature: string) => true));
vi.mock('../iosPackage', () => ({ IS_IOS_PACKAGE: false, IS_PACKAGED_APP: false, packageHas }));
const deployment = vi.hoisted(() => ({ source: 'official' }));
vi.mock('../amsgRelay', async (orig) => ({ ...(await orig<object>()), getRelayDeploymentSource: async () => deployment.source }));
vi.mock('../activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({}) } }));

import { COMMUNITY_SESSION_KEY, CommunityError, logoutCommunity, readCommunitySession } from './account';
import { canUseFeedback, checkFeedbackReplies, createFeedback, createRequestIds, fetchFeedbackImage, fetchFeedbackOverview, fetchFeedbackPost, fetchFeedbackPosts, maybeSent, replyFeedback } from './forum';
import { readFeedbackSeen, trackOwnFeedback } from './seen';

const CREDENTIAL = `aps_${'a1B2'.repeat(10)}xyz`;
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const answer = (...answers: (() => Response | Promise<Response>)[]) => {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return (answers.length > 1 ? answers.shift()! : answers[0])(); }));
  return calls;
};
const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
const signal = () => new AbortController().signal;
const post = { id: '1455000000000000001', title: '无法保存', tags: ['需要分拣'], replies: 2, createdAt: 1, lastActivityAt: 2, lastMessageId: '1455000000000000009', locked: false, pinned: false, url: 'https://discord.com/channels/1/2' };

beforeEach(() => {
  localStorage.clear(); warn.mockClear(); logged.mockClear(); deployment.source = 'official'; packageHas.mockImplementation(() => true);
  localStorage.setItem(COMMUNITY_SESSION_KEY, JSON.stringify({ credential: CREDENTIAL, name: '小明' }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('能不能用', () => {
  it('只有官方来源、并且带这项功能的构建', async () => {
    expect(await canUseFeedback()).toBe(true);
    for (const source of ['unofficial', 'unknown']) { deployment.source = source; expect(await canUseFeedback()).toBe(false); }
    deployment.source = 'official';
    packageHas.mockImplementation((feature) => feature !== 'communityFeedback');
    expect(await canUseFeedback()).toBe(false);
  });
});

describe('凭证', () => {
  it('失效就删掉本机那枚；别的报错不动它；日志里没有凭证和地址', async () => {
    answer(() => reply(403, { error: 'not_member', message: '未加入社区' }));
    await expect(fetchFeedbackOverview(CREDENTIAL)).rejects.toMatchObject({ code: 'not_member', message: '未加入社区' });
    expect(readCommunitySession()).not.toBeNull();
    answer(() => reply(401, { error: 'invalid_session', message: '登录已失效' }));
    await expect(fetchFeedbackOverview(CREDENTIAL)).rejects.toMatchObject({ code: 'invalid_session' });
    expect(readCommunitySession()).toBeNull();
    answer(() => { throw new TypeError('Failed to fetch'); });
    await expect(fetchFeedbackPosts(CREDENTIAL, { q: '我的隐私词', tag: '' }, signal())).rejects.toMatchObject({ code: 'network' });
    const text = [...warn.mock.calls, ...logged.mock.calls].flat().map(String).join(' ');
    expect(text).not.toMatch(/aps_|我的隐私词|https:/);
    expect(text).toContain('_community/posts');
  });

  it('退出登录时未读记录一并清掉，换个账号不会收到上一个人的提示', async () => {
    answer(() => reply(200, { ok: true }));
    trackOwnFeedback('1', '2');
    await logoutCommunity(CREDENTIAL);
    expect(readFeedbackSeen().posts).toEqual({});
  });

  it('后台检查失败只记警告，不进「查看报错」', async () => {
    answer(() => { throw new TypeError('Failed to fetch'); });
    await expect(checkFeedbackReplies(CREDENTIAL, { 1: '2' })).rejects.toMatchObject({ code: 'network' });
    expect(logged).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('读取', () => {
  it('空的参数不带；认不出的条目跳过，链接只收 https，编号保持字符串', async () => {
    const calls = answer(() => reply(200, { posts: [post, { ...post, id: '1455000000000000002', url: 'javascript:alert(1)' }, { title: '没有编号' }, 3], next: 30 }));
    const page = await fetchFeedbackPosts(CREDENTIAL, { q: '', tag: '需要分拣', offset: undefined }, signal());
    expect(new URL(calls[0].url).search).toBe(`?${new URLSearchParams({ tag: '需要分拣' })}`);
    expect(page.next).toBe(30);
    expect(page.posts.map((item) => [item.id, item.url])).toEqual([['1455000000000000001', post.url], ['1455000000000000002', '']]);
  });

  it('楼层缺字段时用默认值；形状不对按读不懂处理', async () => {
    answer(() => reply(200, { post, messages: [{ id: '5', author: null, content: '你好', attachments: [{ id: '7', name: 'a.png', image: true }, {}], mentions: { 1: '小明', 2: 3 } }], next: null }));
    const { messages, next } = await fetchFeedbackPost(CREDENTIAL, post.id, '', signal());
    expect(next).toBeNull();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ author: { name: '未知用户', avatar: null, bot: false }, mentions: { 1: '小明' }, editable: false, reply: null });
    expect(messages[0].attachments).toHaveLength(1);
    answer(() => reply(200, { post: {}, messages: [] }));
    await expect(fetchFeedbackPost(CREDENTIAL, post.id, '', signal())).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('图片取成 blob；失败时照样读得出代号', async () => {
    answer(() => new Response(new Blob(['x'], { type: 'image/png' })));
    expect(await fetchFeedbackImage(CREDENTIAL, '_community/avatar?key=1')).toBeInstanceOf(Blob);
    answer(() => reply(429, { error: 'quota_exceeded', message: '今日流量已用完' }));
    await expect(fetchFeedbackImage(CREDENTIAL, '_community/avatar?key=1')).rejects.toMatchObject({ code: 'quota_exceeded' });
  });
});

describe('发送', () => {
  it('提交编号：内容不变沿用，改了文字、换了图片都换一个', () => {
    const idFor = createRequestIds();
    const image = new Blob(['1']);
    const first = idFor(['标题', '正文', undefined, image]);
    expect(first).toMatch(/^[\w-]{16,64}$/);
    expect(idFor(['标题', '正文', undefined, image])).toBe(first);
    const changed = idFor(['标题', '正文改了', undefined, image]);
    expect(changed).not.toBe(first);
    expect(idFor(['标题', '正文改了', undefined, new Blob(['1'])])).not.toBe(changed);
    expect(idFor(['标题', '正文改了', undefined])).not.toBe(changed);
  });

  it('图片和日志作为文件随表单提交', async () => {
    const calls = answer(() => reply(200, { post }));
    await createFeedback(CREDENTIAL, { requestId: 'r'.repeat(32), title: '标题', content: '正文' }, [new Blob(['1'], { type: 'image/jpeg' }), new Blob(['2'], { type: 'image/png' })], new Blob(['{}']));
    const form = calls[0].init.body as FormData;
    expect(JSON.parse(String(form.get('payload')))).toEqual({ requestId: 'r'.repeat(32), title: '标题', content: '正文' });
    expect(form.getAll('image').map((file) => (file as File).name)).toEqual(['image-1.jpg', 'image-2.png']);
    expect((form.get('log') as File).name).toBe('sully-logs.json');
  });

  const busy = () => reply(409, { error: 'busy', message: '正在处理' });
  const send = () => replyFeedback(CREDENTIAL, { requestId: 'same', post: '1', content: '好的' }, [new Blob(['图'], { type: 'image/png' })]);

  it('上一次还在处理：只按编号问结果，不再传一遍表单；中间一次没问到接着问', async () => {
    vi.useFakeTimers();
    const calls = answer(busy, () => reply(200, { status: 'pending' }), () => { throw new TypeError('Failed to fetch'); }, () => reply(200, { status: 'done', result: { message: { id: '9', content: '好的' } } }));
    const done = send();
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await done).id).toBe('9');
    expect(calls.map((call) => [call.url.split('/').pop(), call.init.body instanceof FormData])).toEqual([['reply', true], ...Array(3).fill(['result?requestId=same', false])]);
  });

  it('后端说不清、或一直没有结果：按结果未知', async () => {
    vi.useFakeTimers();
    answer(busy, () => reply(200, { status: 'unknown' }));
    const unknown = send().catch((caught) => caught);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(maybeSent(await unknown)).toBe(true);
    const calls = answer(busy, () => reply(200, { status: 'pending' }));
    const endless = send().catch((caught) => caught);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await endless).toMatchObject({ code: 'unconfirmed' });
    expect(calls.length).toBeLessThan(40);
  });

  it('不确定发没发出去的不自动重发', async () => {
    const calls = answer(() => reply(504, { error: 'unconfirmed', message: '结果未知' }));
    await expect(replyFeedback(CREDENTIAL, { requestId: 'x', post: '1', content: '好的' }, [])).rejects.toMatchObject({ code: 'unconfirmed' });
    expect(calls).toHaveLength(1);
  });

  it('哪些算可能已经发出去', () => {
    vi.stubGlobal('navigator', { onLine: true });
    expect(['unconfirmed', 'timeout', 'bad_response', 'network'].map((code) => maybeSent(new CommunityError(code, '')))).toEqual([true, true, true, true]);
    expect(['discord_unavailable', 'locked', 'invalid_session'].some((code) => maybeSent(new CommunityError(code, '')))).toBe(false);
    vi.stubGlobal('navigator', { onLine: false });
    expect(maybeSent(new CommunityError('network', ''))).toBe(false);
  });
});
