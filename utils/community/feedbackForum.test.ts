// @vitest-environment jsdom
// 问题反馈页里容易丢内容、发重、写错地方的几条路。接口用假后端，按地址回。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settleTurns } from '../testSettle';

const os = vi.hoisted(() => ({ addToast: vi.fn(), closeApp: vi.fn(), requestConfirm: vi.fn(async (_options: { title: string }) => true), token: 'T'.repeat(43), apiConfig: { model: '[示例]gpt_5' } }));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));
vi.mock('../../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({ requestConfirm: os.requestConfirm, confirmDialog: null }) }));
vi.mock('../activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ relayToken: os.token }) } }));
const track = vi.hoisted(() => vi.fn());
vi.mock('../analytics', () => ({ trackEvent: track }));

import FeedbackForum, { type FeedbackIntent } from '../../components/community/FeedbackForum';
import { handleLocalBack } from '../localBackHandlers';
import { blockUser, readBlockedUsers, unblockUser } from './blocked';
import { claimFeedbackSeen, clearFeedbackSeen, FEEDBACK_INTRO_KEY, FEEDBACK_RULES_KEY, readFeedbackSeen, syncOwnFeedback, applyFeedbackCheck } from './seen';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView ??= () => {};
globalThis.CSS ??= { escape: (value: string) => value } as any;

const post = (id: string, extra = {}) => ({ id, title: `帖子 ${id}`, tags: ['需要分拣'], replies: 1, createdAt: 1, lastActivityAt: 2, lastMessageId: `${id}9`, locked: false, pinned: false, url: 'https://discord.com/channels/1/2', ...extra });
const message = (id: string, extra = {}) => ({ id, author: { name: '小明', avatar: null, bot: false }, op: false, mine: false, viaApp: false, content: `楼层 ${id}`, createdAt: 1, editedAt: null, reply: null, attachments: [], mentions: {}, editable: false, deletable: false, ...extra });
const overview = { v: 1, user: { name: '小明', avatar: null }, canPost: true, canReply: true, canAttach: true, tags: ['需要分拣', '已修复'], forum: { name: '反馈', url: 'https://discord.com/x' }, today: { used: 0, limit: 5 }, limits: { title: 100, content: 1800, images: 4, imageBytes: 5e6, logBytes: 1e6 } };

/** 此刻发出的帖子的编号。 */
const NEW_ID = String(BigInt(Date.now() - 1_420_070_400_000) << BigInt(22));

type Handler = (url: URL, body: any) => unknown;
let routes: Record<string, Handler>;
let calls: { action: string; url: URL; body: any }[];
const fail = (status: number, error: string, text = '后端说明') => new Response(JSON.stringify({ error, message: text }), { status });
const sent = (action: string) => calls.filter((call) => call.action === action);

let root: ReturnType<typeof createRoot>;
const text = () => document.body.textContent!;
const settle = (ms = 0) => act(async () => { await settleTurns(ms); });
/** 当前看得到的最上面那一页里找按钮：下面各页只是藏起来，同名的按钮也还在。 */
const visible = (element: Element) => !element.closest('.hidden');
const button = (label: string) => [...document.querySelectorAll('button')].filter(visible).reverse().find((item) => item.getAttribute('aria-label') === label || item.textContent === label || (item.textContent!.startsWith(label) && label.length > 3))!;
const click = async (label: string) => { await act(async () => button(label).click()); await settle(); };
const type = (label: string, value: string) => act(async () => {
  const field = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type=file]), textarea')].filter(visible).find((item) => item.getAttribute('aria-label') === label || item.closest('label')?.textContent?.startsWith(label))!;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});
const back = async () => { await act(async () => { handleLocalBack(); }); await settle(); };
const show = async (intent: FeedbackIntent | null = null, active = true) => { await act(async () => root.render(React.createElement(FeedbackForum, { active, intent }))); await settle(20); };
const fill = async () => { await type('标题', '无法保存'); await type('操作步骤', '点击保存'); await type('预期结果', '成功'); await type('实际结果', '没反应'); await click('必然'); };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  clearFeedbackSeen();
  claimFeedbackSeen('T'.repeat(43));
  localStorage.setItem(FEEDBACK_INTRO_KEY, '1');
  localStorage.setItem(FEEDBACK_RULES_KEY, '1');
  os.token = 'T'.repeat(43);
  os.requestConfirm.mockImplementation(async () => true);
  calls = [];
  routes = {
    overview: () => overview,
    posts: () => ({ posts: [post('10'), post('20')], next: null }),
    mine: () => ({ posts: [post('10')] }),
    similar: () => ({ posts: [post('30')] }),
    post: (url) => ({ post: post(url.searchParams.get('id')!), messages: [message(`${url.searchParams.get('id')}0`, { op: true }), message(`${url.searchParams.get('id')}9`)], next: null }),
    create: () => ({ post: post(NEW_ID) }),
    reply: () => ({ message: message('109', { content: '我的回复', mine: true, editable: true, deletable: true }) }),
  };
  vi.stubGlobal('fetch', vi.fn(async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    const action = url.pathname.split('/').pop()!;
    const body = init.body instanceof FormData ? JSON.parse(String(init.body.get('payload'))) : init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ action, url, body });
    const result = await (routes[action] ?? (() => fail(404, 'not_found')))(url, body);
    return result instanceof Response ? result : new Response(JSON.stringify(result));
  }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

describe('使用前须知', () => {
  beforeEach(() => localStorage.removeItem(FEEDBACK_INTRO_KEY));

  it('有令牌的人也先看；同意前一个请求都不发，离开再回来仍显示', async () => {
    await show();
    expect(text()).toContain('使用前须知');
    await show(null, false);
    await show(null, true);
    act(() => root.render(null));
    await show();
    expect(text()).toContain('使用前须知');
    // 从横幅直达也一样；返回键交给外面，直接离开
    await show({ postId: '10' });
    expect(text()).toContain('使用前须知');
    let handled = true;
    await act(async () => { handled = handleLocalBack(); });
    expect(handled).toBe(false);
    expect(calls).toEqual([]);
    expect(track).not.toHaveBeenCalled();
  });

  it('同意后进入，以后不再出现；规则那页照旧另外显示', async () => {
    localStorage.removeItem(FEEDBACK_RULES_KEY);
    await show();
    await click('同意并继续');
    expect(text()).toContain('帖子 10');
    expect(track).toHaveBeenCalledWith('打开问题反馈', { 入口: '标签', 身份: '中转令牌' });
    act(() => root.render(null));
    await show();
    expect(text()).not.toContain('使用前须知');
    await click('新建反馈');
    expect(text()).toContain('社区反馈规则');
  });

  it('能看隐私政策，返回键先关它', async () => {
    await show();
    await click('查看隐私政策');
    expect(document.body.textContent).toContain('隐私政策');
    const before = document.body.children.length;
    await back();
    expect(document.body.children.length).toBe(before - 1);
    expect(text()).toContain('使用前须知');
    expect(calls).toEqual([]);
  });
});

describe('进来时', () => {
  it('没有身份：请用户确认，不去碰社区接口', async () => {
    os.token = '';
    routes.config = () => ({ v: 1, discordLogin: true });
    await show();
    expect(text()).toContain('使用 Discord 登录');
    expect(text()).toContain('连续 30 天未使用时需重新登录');
    expect(calls.map((call) => call.action)).toEqual(['config']);
    expect(track).toHaveBeenCalledWith('打开问题反馈', { 入口: '标签', 身份: '未确认' });
  });

  it('不在社区、未开放、断网：照实说明；前者能换账号', async () => {
    routes.overview = () => fail(403, 'not_member', '请先加入官方 Discord 社区');
    await show();
    expect(text()).toContain('请先加入官方 Discord 社区');
    expect(button('更换账号')).toBeTruthy();
    routes.overview = () => fail(503, 'not_open', '问题反馈暂未开放');
    await click('重试');
    expect(text()).toContain('问题反馈暂未开放');
    expect(button('更换账号')).toBeUndefined();
    routes.overview = () => { throw new TypeError('Failed to fetch'); };
    await click('重试');
    expect(text()).toContain('网络连接失败');
  });

  it('仅可查看：不能新建，也不能回复', async () => {
    routes.overview = () => ({ ...overview, canPost: false, canReply: false });
    await show();
    expect(button('新建反馈')).toBeUndefined();
    expect(text()).toContain('当前身份仅可查看，暂不能发布反馈。');
    await click('帖子 10');
    expect(text()).toContain('当前身份仅可查看，暂不能回复。');
    expect(document.querySelector('textarea[aria-label="回复"]')).toBeNull();
  });
});

describe('新建反馈', () => {
  it('首次发布前先看规则，看过不再出', async () => {
    localStorage.removeItem(FEEDBACK_RULES_KEY);
    await show();
    await click('新建反馈');
    expect(text()).toContain('社区反馈规则');
    await click('已阅读，继续');
    expect(button('发布到 Discord')).toBeTruthy();
    await back();
    await click('新建反馈');
    expect(button('发布到 Discord')).toBeTruthy();
  });

  it('缺必填项不发；填好连点只发一次，发成后进到那个帖子并开始跟踪', async () => {
    await show();
    await click('新建反馈');
    await type('标题', '无法保存');
    await click('发布到 Discord');
    expect(text()).toContain('请填写：操作步骤、预期结果、实际结果、能否复现');
    expect(sent('create')).toHaveLength(0);
    await fill();
    let finish!: (value: unknown) => void;
    routes.create = () => new Promise((resolve) => { finish = resolve; });
    const publish = button('发布到 Discord');
    await act(async () => { publish.click(); publish.click(); });
    await settle();
    expect(sent('create')).toHaveLength(1);
    expect(sent('create')[0].body).toMatchObject({ title: '无法保存', content: expect.stringContaining('## 操作步骤\n点击保存') });
    expect(sent('create')[0].body.content).toMatch(/## 环境信息\n- 应用版本：[^]+\n- 对话模型：`\[示例\]gpt_5`$/);
    routes.post = () => ({ post: post(NEW_ID, { lastMessageId: NEW_ID }), messages: [message(NEW_ID)], next: null });
    await act(async () => finish({ post: post(NEW_ID, { lastMessageId: NEW_ID }) }));
    await settle(20);
    expect(text()).toContain(`楼层 ${NEW_ID}`);
    expect(readFeedbackSeen().posts[NEW_ID]).toEqual({ seen: NEW_ID, unread: 0 });
    expect(track).toHaveBeenCalledWith('发布问题反馈', { 结果: '成功' });
  });

  it('环境信息一直带着，模型名可以关掉', async () => {
    routes.create = () => ({ post: post(NEW_ID) });
    await show();
    await click('新建反馈');
    await fill();
    expect(text()).toContain('对话模型：[示例]gpt_5');
    await click('附带对话模型名称');
    expect(text()).not.toContain('对话模型：');
    await click('发布到 Discord');
    expect(sent('create')[0].body.content).toMatch(/## 环境信息\n- 应用版本：.+\n- 设备：.+\n- 窗口：.+\n- 运行方式：网页版$/);
  });

  it('「我也有相同问题」：不填也能发，发完算关注，只能点一次；删掉后可以再点', async () => {
    let list = [message('50')];
    routes.post = () => ({ post: post('50'), messages: list, next: null });
    routes.reply = (_url, body) => { const own = message(NEW_ID, { mine: true, same: true, editable: true, deletable: true, content: body.content }); list = [...list, own]; return { message: own }; };
    await show({ postId: '50' });
    await click('我也有相同问题');
    await click('发布到 Discord');
    await settle(20);
    expect(sent('reply')[0].body).toMatchObject({ post: '50', same: true, content: expect.stringMatching(/^## 我也有相同问题\n## 环境信息\n- 应用版本：/) });
    expect(readFeedbackSeen().posts['50']).toEqual({ seen: NEW_ID, unread: 0 });
    expect(track).toHaveBeenCalledWith('提交相同问题', { 结果: '成功' });
    expect(text()).toContain('已反馈相同问题');
    routes.delete = () => { list = list.slice(0, 1); return { ok: true }; };
    await click('删除');
    expect(readFeedbackSeen().posts['50']).toBeUndefined();
    expect(text()).not.toContain('已反馈相同问题');
  });

  it('自己的、锁定的帖子和只能查看的身份没有「我也有相同问题」', async () => {
    routes.post = () => ({ post: post('50'), messages: [message('50', { mine: true })], next: null });
    await show({ postId: '50' });
    expect(text()).toContain('楼层 50');
    expect(button('我也有相同问题')).toBeUndefined();
    routes.post = () => ({ post: post('50', { locked: true }), messages: [message('50')], next: null });
    await click('刷新');
    await settle(20);
    expect(button('我也有相同问题')).toBeUndefined();
  });

  it('不确定发没发出去：不自动重发，能去「我的反馈」看，回来内容还在；重试沿用编号，改了内容才换', async () => {
    routes.create = () => fail(504, 'unconfirmed', '未能确认发布结果');
    await show();
    await click('新建反馈');
    await fill();
    await click('发布到 Discord');
    expect(sent('create')).toHaveLength(1);
    expect(text()).toContain('内容可能已发布');
    await click('查看');
    expect(sent('mine')).toHaveLength(1);
    await back();
    await click('重试');
    await type('实际结果', '没有反应');
    await click('发布到 Discord');
    const ids = sent('create').map((call) => call.body.requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
    expect(track).toHaveBeenCalledWith('发布问题反馈', { 结果: '失败', 原因: '结果未知' });
  });

  it('看相似反馈后回来，填的还在；没发布就离开：先问，再记一次', async () => {
    await show();
    await click('新建反馈');
    await type('标题', '无法保存');
    await type('操作步骤', '写到一半');
    await settle(800);
    expect(sent('similar')[0].url.searchParams.get('title')).toBe('无法保存');
    await click('帖子 30');
    expect(text()).toContain('楼层 300');
    await back();
    expect([...document.querySelectorAll('textarea')].some((item) => item.value === '写到一半')).toBe(true);
    os.requestConfirm.mockImplementation(async () => false);
    await back();
    expect(button('发布到 Discord')).toBeTruthy();
    os.requestConfirm.mockImplementation(async () => true);
    await back();
    expect(button('新建反馈')).toBeTruthy();
    expect(os.requestConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: '放弃填写的内容？' }));
    expect(track).toHaveBeenCalledWith('查看相似反馈后未发布');
  });

  it('什么都没改就返回：不问', async () => {
    await show();
    await click('新建反馈');
    await back();
    expect(os.requestConfirm).not.toHaveBeenCalled();
    expect(button('新建反馈')).toBeTruthy();
  });

  it('发布途中离开：结果用提示条说，也照样跟踪，不写进别的页面', async () => {
    let finish!: (value: unknown) => void;
    routes.create = () => new Promise((resolve) => { finish = resolve; });
    await show();
    await click('新建反馈');
    await fill();
    await click('发布到 Discord');
    await back();
    expect(os.requestConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: '离开此页面？' }));
    await click('帖子 20');
    await act(async () => finish({ post: post(NEW_ID) }));
    await settle(20);
    expect(text()).toContain('楼层 200');
    expect(text()).not.toContain(`楼层 ${NEW_ID}0`);
    expect(os.addToast).toHaveBeenCalledWith('反馈已发布', 'success');
    expect(readFeedbackSeen().posts[NEW_ID]).toBeTruthy();
  });

  it('填到一半登录失效：换成身份确认页，确认完内容还在', async () => {
    routes.create = () => fail(401, 'invalid_token', '令牌已失效');
    routes.config = () => ({ v: 1, discordLogin: false });
    await show();
    await click('新建反馈');
    await fill();
    await click('发布到 Discord');
    expect(text()).toContain('令牌已失效');
    expect(document.querySelector('[aria-label="中转令牌"]')).toBeTruthy();
    expect([...document.querySelectorAll('textarea')].some((item) => item.value === '没反应')).toBe(true);
  });
});

describe('帖子和回复', () => {
  it('回复：发成后接在末尾，同样的话再发一次用新编号；切到别的标签再回来草稿还在', async () => {
    await show();
    await click('帖子 10');
    await type('回复', '我的回复');
    await show(null, false);
    await show(null, true);
    expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="回复"]')!.value).toBe('我的回复');
    await click('发送回复');
    expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="回复"]')!.value).toBe('');
    expect(sent('reply')[0].body).toMatchObject({ post: '10', content: '我的回复' });
    await type('回复', '我的回复');
    await click('发送回复');
    expect(sent('reply')[1].body.requestId).not.toBe(sent('reply')[0].body.requestId);
  });

  /** 让下一次读帖子停住，返回放行的函数；放行时给的是停住那一刻的旧内容。 */
  const holdNextRead = (stale: unknown) => {
    let release!: () => void;
    const fresh = routes.post;
    routes.post = () => { routes.post = fresh; return new Promise((resolve) => { release = () => resolve(stale); }); };
    return () => act(async () => { release(); await settleTurns(20); });
  };

  it('刷新途中发出回复、删掉回复、改了内容：旧的那次结果不盖回来', async () => {
    let server = [message('100'), message('105', { content: '要删的', deletable: true }), message('107', { content: '原文', editable: true })];
    const page = () => ({ post: post('10'), messages: [...server], next: null });
    routes.post = page;
    routes.reply = () => { server = [...server, message('109', { content: '刚发的' })]; return { message: server[server.length - 1] }; };
    routes.delete = () => { server = server.filter((item) => item.id !== '105'); return { ok: true }; };
    routes.edit = () => { const edited = message('107', { content: '改过的', editable: true }); server = server.map((item) => (item.id === '107' ? edited : item)); return { message: edited }; };
    await show();
    await click('帖子 10');

    await type('回复', '刚发的');
    let release = holdNextRead(page());
    await click('刷新');
    await click('发送回复');
    await release();
    expect(text()).toContain('刚发的');

    release = holdNextRead(page());
    await click('刷新');
    await click('删除');
    await release();
    expect(text()).not.toContain('要删的');

    release = holdNextRead(page());
    await click('刷新');
    await click('修改');
    await type('内容', '改过的');
    await click('保存');
    await release();
    expect(text()).toContain('改过的');
    expect(text()).not.toContain('原文');
  });

  it('自己的帖子已经被删：打开后不再跟踪，红点消掉', async () => {
    syncOwnFeedback([{ id: '10', lastMessageId: '100' }]);
    applyFeedbackCheck([{ id: '10', title: '', count: 1, lastMessageId: '109' }], 1);
    routes.post = () => fail(404, 'not_found', '帖子不存在');
    await show({ postId: '10' });
    expect(text()).toContain('帖子不存在');
    expect(readFeedbackSeen().posts).toEqual({});
  });

  it('锁定的帖子没有回复框', async () => {
    routes.post = () => ({ post: post('10', { locked: true }), messages: [message('100')], next: null });
    await show();
    await click('帖子 10');
    expect(text()).toContain('此帖已锁定，无法回复。');
  });

  it('带着未读进来：把后面几页都读完才算看过；没读到末尾时未读还在', async () => {
    syncOwnFeedback([{ id: '10', lastMessageId: '100' }]);
    applyFeedbackCheck([{ id: '10', title: '', count: 1, lastMessageId: '109' }], 1);
    routes.post = (url) => (url.searchParams.get('after')
      ? { post: post('10'), messages: [message('109')], next: null }
      : { post: post('10'), messages: [message('100')], next: '100' });
    await show({ postId: '10' });
    expect(sent('post').map((call) => call.url.searchParams.get('after'))).toEqual([null, '100']);
    expect(readFeedbackSeen().posts[10]).toEqual({ seen: '109', unread: 0 });
    // 普通打开只读第一页，不推进
    applyFeedbackCheck([{ id: '20', title: '', count: 0, lastMessageId: '200' }], 1);
    applyFeedbackCheck([{ id: '20', title: '', count: 0, lastMessageId: '201' }], 1);
    routes.post = () => ({ post: post('20'), messages: [message('205')], next: '205' });
    await back();
    await click('帖子 20');
    expect(readFeedbackSeen().posts[20].seen).toBe('201');
    expect(button('加载更多回复')).toBeTruthy();
  });

  it('删除先确认；在 Discord 里已经删掉的也当删好了', async () => {
    routes.post = () => ({ post: post('10'), messages: [message('100'), message('105', { content: '要删的', editable: true, deletable: true })], next: null });
    routes.delete = () => fail(404, 'not_found');
    await show();
    await click('帖子 10');
    os.requestConfirm.mockImplementation(async () => false);
    await click('删除');
    expect(sent('delete')).toHaveLength(0);
    os.requestConfirm.mockImplementation(async () => true);
    await click('删除');
    expect(sent('delete')[0].body).toEqual({ post: '10', message: '105' });
    expect(text()).not.toContain('要删的');
  });

  it('修改自己的内容：保存后就地换掉', async () => {
    routes.post = () => ({ post: post('10'), messages: [message('100', { content: '原文', editable: true })], next: null });
    routes.edit = (_url, body) => ({ message: message('100', { content: body.content, editable: true, editedAt: 5 }) });
    await show();
    await click('帖子 10');
    await click('修改');
    await type('内容', '改过的');
    await click('保存');
    expect(text()).toContain('改过的');
    expect(text()).toContain('已编辑');
    expect(text()).not.toContain('原文');
  });
});

describe('返回键只管看得见的', () => {
  it('从横幅直达、却停在失败页：交给外面处理，不先收掉藏着的帖子', async () => {
    routes.overview = () => fail(403, 'not_member', '请先加入');
    await show({ postId: '10' });
    expect(text()).toContain('请先加入');
    let handled = true;
    await act(async () => { handled = handleLocalBack(); });
    expect(handled).toBe(false);
  });

  it('身份页后面藏着填到一半的反馈：先问，同意了直接关掉', async () => {
    routes.create = () => fail(401, 'invalid_token', '令牌已失效');
    routes.config = () => ({ v: 1, discordLogin: false });
    await show();
    await click('新建反馈');
    await fill();
    await click('发布到 Discord');
    os.requestConfirm.mockImplementation(async () => false);
    await back();
    expect(os.closeApp).not.toHaveBeenCalled();
    os.requestConfirm.mockImplementation(async () => true);
    await back();
    expect(os.closeApp).toHaveBeenCalledOnce();
  });
});

it('搜索改了词：先发的请求后到，不盖掉新的结果', async () => {
  await show();
  let slow!: (value: unknown) => void;
  routes.posts = (url) => (url.searchParams.get('q') === '旧词' ? new Promise((resolve) => { slow = resolve; }) : { posts: [post('77')], next: null });
  await type('搜索反馈', '旧词');
  await settle(400);
  await type('搜索反馈', '新词');
  await settle(400);
  await act(async () => slow({ posts: [post('66')], next: null }));
  await settle();
  expect(text()).toContain('帖子 77');
  expect(text()).not.toContain('帖子 66');
});

it('横幅带到「我的反馈」：正在填的先问，不丢', async () => {
  await show();
  await click('新建反馈');
  await type('标题', '写到一半');
  os.requestConfirm.mockImplementation(async () => false);
  await show({});
  expect(button('发布到 Discord')).toBeTruthy();
  os.requestConfirm.mockImplementation(async () => true);
  await show({});
  expect(sent('mine')).toHaveLength(1);
  expect(button('新建反馈')).toBeTruthy();
});

describe('举报和屏蔽', () => {
  const THEM = '6';
  beforeEach(() => {
    Object.keys(readBlockedUsers()).forEach(unblockUser);
    routes.posts = () => ({ posts: [post('10', { userId: THEM }), post('20', { userId: '7' }), post('30', { userId: '' })], next: null });
    routes.post = () => ({
      post: post('10', { userId: '7' }),
      messages: [
        message('100', { userId: '7', op: true }), message('101', { userId: THEM, content: '难听的话' }), message('102', { userId: '5', mine: true, content: '我说的' }),
        message('103', { userId: '8', author: { name: '初审', avatar: null, bot: true }, reply: { id: '101', userId: THEM, name: '小红', excerpt: '难听的话' } }),
      ],
      next: null,
    });
  });
  const more = (id: string) => document.querySelector<HTMLButtonElement>(`[data-message="${id}"] button[aria-label^="举报或屏蔽"]`);
  const links = () => [...document.querySelectorAll<HTMLAnchorElement>('[role=dialog] a')].map((item) => item.getAttribute('href'));

  it('别人的每一条都能举报：去 Discord 里的那条消息，或发邮件；自己的没有，机器人只能举报', async () => {
    await show({ postId: '10' });
    expect(more('102')).toBeNull();
    await act(async () => more('103')!.click());
    expect(button('屏蔽此用户')).toBeUndefined();
    await back();
    expect(document.querySelector('[role=dialog]')).toBeNull();
    await act(async () => more('101')!.click());
    const [discord, mail] = links();
    expect(discord).toBe('https://discord.com/channels/1/2/101');
    expect(decodeURIComponent(mail!)).toMatch(/^mailto:legal@yukine\.cc\?.*消息链接：https:\/\/discord\.com\/channels\/1\/2\/101/s);
  });

  it('屏蔽后此人的回复、被引用的话和帖子都不显示，能在「我的反馈」里恢复', async () => {
    await show();
    expect(text()).toContain('帖子 10');
    await click('帖子 20');
    await act(async () => more('101')!.click());
    await click('屏蔽此用户');
    expect(readBlockedUsers()).toEqual({ [THEM]: '小明' });
    expect(text()).not.toContain('难听的话');
    expect(text()).toContain('此内容来自已屏蔽的用户');
    expect(text()).toContain('我说的');
    await back();
    expect(text()).not.toContain('帖子 10');
    expect(text()).toContain('帖子 20');
    expect(text()).toContain('帖子 30'); // 没查到楼主的照常列出
    await click('我的反馈');
    await click('管理');
    await click('取消屏蔽 小明');
    expect(readBlockedUsers()).toEqual({});
    expect(track.mock.calls.filter(([name]) => name === '屏蔽社区用户').map(([, data]) => data.操作)).toEqual(['屏蔽', '取消']);
  });

  it('打开已屏蔽用户的帖子，标题和首楼都不显示', async () => {
    blockUser('7', '小红');
    await show({ postId: '10' });
    expect([...document.querySelectorAll('h2')].map((item) => item.textContent)).toContain('已屏蔽用户的反馈');
    expect(document.querySelector('[data-message="101"]')!.textContent).toContain('难听的话'); // 没屏蔽的人照常
    expect(text()).not.toContain('楼层 100');
  });

  it('名单存不下时说明没有成功，不显示成已屏蔽', async () => {
    await show({ postId: '10' });
    await act(async () => more('101')!.click());
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
    await click('屏蔽此用户');
    expect(text()).toContain('保存失败');
    expect(text()).toContain('难听的话');
  });
});
