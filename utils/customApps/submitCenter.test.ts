// @vitest-environment jsdom
// 「我的送审」页里容易丢内容、误报结果的几条路（docs/custom-apps.md「在应用里送审」）。
import { settleTurns } from '../testSettle';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const os = vi.hoisted(() => ({ addToast: vi.fn(), requestConfirm: vi.fn(async () => true) }));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./installed', async (load) => ({ ...await load<typeof import('./installed')>(), useInstalledCustomApps: () => ({ apps: [], loaded: true }) }));
vi.mock('../../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({ requestConfirm: os.requestConfirm, confirmDialog: null }) }));
vi.mock('../community/account', async (load) => ({
  ...await load<typeof import('../community/account')>(),
  fetchCommunityConfig: async () => ({ discordLogin: false }),
  resolveCommunityIdentity: async () => ({ kind: 'token', credential: 'T'.repeat(43), name: '' }),
}));
vi.mock('./submit', async (load) => ({
  ...await load<typeof import('./submit')>(),
  fetchCustomAppSubmitOverview: vi.fn(), deleteCustomApp: vi.fn(), publishCustomApp: vi.fn(), setCustomAppListed: vi.fn(), runCustomAppSubmitJob: vi.fn(),
}));

import CustomAppSubmitCenter from '../../components/customApps/CustomAppSubmitCenter';
import { handleLocalBack } from '../localBackHandlers';
import { CommunityError } from '../community/account';
import { deleteCustomApp, fetchCustomAppSubmitOverview, publishCustomApp, runCustomAppSubmitJob, setCustomAppListed } from './submit';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom 换掉了全局的 Uint8Array，TextEncoder 却仍返回 Node 的那种，JSZip 打包时认不出；浏览器里两者是同一个
const encode = TextEncoder.prototype.encode;
TextEncoder.prototype.encode = function (text) { return new Uint8Array(encode.call(this, text)); };
const app = {
  appId: 'a.b', name: '小日记', version: '1.0', fingerprint: 'a'.repeat(64), revoked: false, revokeReason: '', description: '旧简介',
  contentFlags: [], screenshots: [], publicListing: false, listed: false, unlistedReason: 'off', autoPublish: false, postUrl: '', canPublish: false,
};
const overview = { today: { used: 0, limit: 6 }, limits: { packageBytes: 1e6, screenshots: 4, screenshotBytes: 1e6, notes: 500, description: 300 }, apps: [app], submissions: [] };
const load = vi.mocked(fetchCustomAppSubmitOverview);

let root: ReturnType<typeof createRoot>;
const text = () => document.body.textContent!;
const click = (label: string) => act(async () => {
  [...document.querySelectorAll('button')].find((item) => item.getAttribute('aria-label') === label || item.textContent!.startsWith(label))!.click();
});
/** 等带进来的包打好、读完。 */
const settle = async () => {
  for (let i = 0; i < 100 && !text().includes('更换'); i++) await act(async () => { await settleTurns(10); });
  expect(text()).toContain('更换');
};
const back = () => act(async () => { handleLocalBack(); });
const type = (label: string, value: string) => act(async () => {
  const field = document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});
/** 打开送审页，进到那个 App 的管理页。 */
const openApp = async (onLateChange?: () => void) => {
  await act(async () => root.render(React.createElement(CustomAppSubmitCenter, { from: 'market', onClose: vi.fn(), onLateChange })));
  for (let i = 0; i < 50 && !text().includes('小日记'); i++) await act(async () => { await settleTurns(10); });
  // 被撤销的没有图标，名字前面多一个首字
  await act(async () => { [...document.querySelectorAll('button')].find((item) => item.textContent!.includes('小日记v'))!.click(); });
  expect(text()).toContain('App 管理');
};

beforeEach(() => {
  vi.clearAllMocks();
  load.mockResolvedValue(overview as any);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; });

describe('我的送审', () => {
  it('删除还没回来就去填别的：删完不把正在填的内容清掉', async () => {
    let finish!: (clean: boolean) => void;
    vi.mocked(deleteCustomApp).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await openApp();
    await click('删除 App');
    await click('送审新版本');
    await type('更新内容', '写到一半');
    await act(async () => finish(true));
    expect(document.querySelector('textarea')?.value).toBe('写到一半');
  });

  it('从「App 制作」带着包进来、什么都没填：返回不问；填过再返回才问', async () => {
    const pkg = { manifest: { id: 'a.b', name: '小日记', version: '1.0', author: '小明', description: '', api: 1, permissions: [], requiredPermissions: [], modelPurposes: [] }, code: 'sully.ready();', icon: '' };
    await act(async () => root.render(React.createElement(CustomAppSubmitCenter, { from: 'maker', onClose: vi.fn(), initialPackage: pkg } as any)));
    await settle();
    await back();
    expect(os.requestConfirm).not.toHaveBeenCalled();
    expect(document.querySelector('textarea')).toBeNull();
    act(() => root.render(null));
    await act(async () => root.render(React.createElement(CustomAppSubmitCenter, { from: 'maker', onClose: vi.fn(), initialPackage: pkg } as any)));
    await settle();
    await type('更新内容', '写了一句');
    await back();
    expect(os.requestConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: '放弃填写的内容？' }));
  });

  it('改简介提交中离开：结果用提示条说；没等到回音的不说成没送成', async () => {
    let fail!: (error: unknown) => void;
    vi.mocked(runCustomAppSubmitJob).mockImplementation((_credential, _job, _signal, onProgress) => {
      onProgress({ phase: 'committing' });
      return new Promise((_resolve, reject) => { fail = reject; });
    });
    await openApp();
    await click('修改');
    await type('简介', '新简介');
    await click('提交审核');
    await back();
    expect(document.querySelector('textarea')).toBeNull();
    const loaded = load.mock.calls.length;
    await act(async () => fail(new CommunityError('timeout', '服务长时间未响应')));
    expect(vi.mocked(runCustomAppSubmitJob).mock.calls[0][1]).toMatchObject({ kind: 'description', appId: 'a.b', text: '新简介' });
    expect(os.addToast).toHaveBeenCalledWith('送审出错，请查看送审记录：服务长时间未响应', 'error');
    expect(load.mock.calls.length).toBe(loaded + 1);
  });

  it('删除没回来就关掉送审页：失败有提示，也通知外面刷新', async () => {
    let fail!: (error: unknown) => void;
    vi.mocked(deleteCustomApp).mockReturnValue(new Promise((_resolve, reject) => { fail = reject; }));
    const onLateChange = vi.fn();
    await openApp(onLateChange);
    await click('删除 App');
    act(() => root.render(null));
    await act(async () => fail(new CommunityError('review_unavailable', '审核服务暂时无法连接')));
    expect(os.addToast).toHaveBeenCalledWith('「小日记」操作未完成：审核服务暂时无法连接', 'error');
    expect(onLateChange).toHaveBeenCalledOnce();
  });

  it('标识由其他作者先登记：不标「展示中」，写明原因；被撤销的照旧说等新版本', async () => {
    load.mockResolvedValue({ ...overview, apps: [{ ...app, publicListing: true, listed: false, unlistedReason: 'taken' }] } as any);
    await openApp();
    expect(text()).toContain('此标识已由其他作者先登记');
    await back();
    expect(text()).not.toContain('展示中');
    act(() => root.render(null));
    for (const [revoked, unlistedReason, toast] of [[false, 'taken', '已开启，此标识已由其他作者先登记，不会展示'], [true, 'revoked', '已开启，新版本审核通过后展示'], [false, null, '已在应用市场展示']] as const) {
      vi.mocked(setCustomAppListed).mockResolvedValue({ listed: !unlistedReason, unlistedReason });
      load.mockResolvedValue({ ...overview, apps: [{ ...app, revoked }] } as any);
      await openApp();
      expect(text()).not.toContain('其他作者先登记');
      await click('在应用市场展示');
      expect(os.addToast).toHaveBeenCalledWith(toast, 'success');
      act(() => root.render(null));
    }
    load.mockResolvedValue({ ...overview, apps: [{ ...app, publicListing: true, listed: true, unlistedReason: null }] } as any);
    await act(async () => root.render(React.createElement(CustomAppSubmitCenter, { from: 'market', onClose: vi.fn() })));
    for (let i = 0; i < 50 && !text().includes('小日记'); i++) await act(async () => { await settleTurns(10); });
    expect(text()).toContain('展示中');
  });

  it('重试时后端说已过审或内容变了：照后端的说法显示，各有下一步', async () => {
    const pkg = { manifest: { id: 'a.b', name: '小日记', version: '1.0', author: '小明', description: '', api: 1, permissions: [], requiredPermissions: [], modelPurposes: [] }, code: 'sully.ready();', icon: '' };
    await act(async () => root.render(React.createElement(CustomAppSubmitCenter, { from: 'maker', onClose: vi.fn(), initialPackage: pkg } as any)));
    await settle();
    vi.mocked(runCustomAppSubmitJob).mockRejectedValueOnce(new CommunityError('upload_changed', '提交的内容与上次不一致，请重新上传'));
    await click('提交审核');
    expect(document.querySelector('[role=alert]')?.textContent).toBe('提交的内容与上次不一致，请重新上传');
    vi.mocked(runCustomAppSubmitJob).mockRejectedValueOnce(new CommunityError('already_reviewed', '此版本已通过审核，无需重新送审', { body: { fingerprint: 'a'.repeat(64) } }));
    await click('重新上传');
    expect(document.querySelector('[role=alert]')?.textContent).toBe('此版本已通过审核，无需重新送审');
    // 没有剪贴板时复制失败要留下原因
    await click('复制安装链接');
    expect(text()).toContain('复制失败');
    expect(console.warn).toHaveBeenCalledWith('[customApps] 复制安装链接失败', expect.any(Error));
  });

  it('没等到回音之后可以接着改：不锁表单；内容没变就重试用原来那份', async () => {
    await openApp();
    await click('修改');
    await type('简介', '新简介');
    vi.mocked(runCustomAppSubmitJob).mockRejectedValue(new CommunityError('timeout', '服务长时间未响应'));
    await click('提交审核');
    await click('重试');
    const jobs = () => vi.mocked(runCustomAppSubmitJob).mock.calls.map((call) => call[1]);
    expect(jobs()[1]).toBe(jobs()[0]);
    await type('简介', '又改了');
    await click('提交审核');
    expect(jobs()[2]).toMatchObject({ text: '又改了' });
  });

  it('改简介：和进来时一样就不问，改过才问；退回后重新送审带进来的文字也算进来时的', async () => {
    load.mockResolvedValue({ ...overview, submissions: [{ id: '1', kind: 'description', appId: 'a.b', name: '小日记', version: '', fingerprint: '', status: 'rejected', note: '请改', text: '被退回的简介', createdAt: 1, installable: false }] } as any);
    await act(async () => root.render(React.createElement(CustomAppSubmitCenter, { from: 'market', onClose: vi.fn() })));
    for (let i = 0; i < 50 && !text().includes('重新送审'); i++) await act(async () => { await settleTurns(10); });
    await click('重新送审');
    expect(document.querySelector('textarea')?.value).toBe('被退回的简介');
    await back();
    expect(os.requestConfirm).not.toHaveBeenCalled();
    await click('修改');
    await type('简介', '旧简介 ');
    await back();
    expect(os.requestConfirm).not.toHaveBeenCalled(); // 只多了首尾空白
    await click('修改');
    await type('简介', '改过');
    await back();
    expect(os.requestConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: '放弃填写的内容？' }));
  });

  it('安装链接看那一版自己的状态：旧版被撤销只藏旧版的', async () => {
    const row = (id: string, version: string, installable: boolean) => ({ id, kind: 'package', appId: 'a.b', name: '小日记', version, fingerprint: id.repeat(64), status: 'approved', note: '', text: '', createdAt: 1, installable });
    load.mockResolvedValue({ ...overview, apps: [{ ...app, revoked: true, unlistedReason: 'revoked' }], submissions: [row('c', '1.1', false), row('d', '1.0', true)] } as any);
    await act(async () => root.render(React.createElement(CustomAppSubmitCenter, { from: 'market', onClose: vi.fn() })));
    for (let i = 0; i < 50 && !text().includes('v1.1'); i++) await act(async () => { await settleTurns(10); });
    expect([...document.querySelectorAll('button')].filter((item) => item.textContent === '复制安装链接')).toHaveLength(1);
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    await click('复制安装链接');
    vi.unstubAllGlobals();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('d'.repeat(64)));
  });

  it('发布到论坛：没登记上的照实说、按钮留着；发成了连附注一起说', async () => {
    load.mockResolvedValue({ ...overview, apps: [{ ...app, canPublish: true }] } as any);
    await openApp();
    vi.mocked(publishCustomApp).mockRejectedValueOnce(new CommunityError('publish_unrecorded', '帖子已发布，但登记失败。'));
    await click('发布到论坛');
    expect(document.querySelector('[role=alert]')?.textContent).toBe('帖子已发布，但登记失败。');
    vi.mocked(publishCustomApp).mockResolvedValueOnce('旧帖未更新。');
    await click('发布到论坛');
    expect(os.addToast).toHaveBeenCalledWith('已发布到论坛。旧帖未更新。', 'success');
  });

  it('管理操作后刷新失败，在这一页就能看到', async () => {
    await openApp();
    vi.mocked(setCustomAppListed).mockResolvedValue({ listed: true, unlistedReason: null });
    load.mockRejectedValue(new CommunityError('network', '网络连接失败'));
    await click('在应用市场展示');
    expect(os.addToast).toHaveBeenCalledWith('已在应用市场展示', 'success');
    expect(document.querySelector('[role=alert]')?.textContent).toContain('网络连接失败');
  });
});
