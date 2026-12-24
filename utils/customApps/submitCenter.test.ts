// @vitest-environment jsdom
// 「我的送审」页里容易丢内容、误报结果的几条路（docs/custom-apps.md「在应用里送审」）。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const os = vi.hoisted(() => ({ addToast: vi.fn(), requestConfirm: vi.fn(async () => true) }));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./installed', async (load) => ({ ...await load<typeof import('./installed')>(), useInstalledCustomApps: () => ({ apps: [], loaded: true }) }));
vi.mock('../../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({ requestConfirm: os.requestConfirm, confirmDialog: null }) }));
vi.mock('./submit', async (load) => ({
  ...await load<typeof import('./submit')>(),
  fetchCustomAppSubmitConfig: async () => ({ discordLogin: false }),
  resolveCustomAppSubmitIdentity: async () => ({ kind: 'token', credential: 'T'.repeat(43), name: '' }),
  fetchCustomAppSubmitOverview: vi.fn(), deleteCustomApp: vi.fn(), submitCustomAppDescription: vi.fn(), setCustomAppListed: vi.fn(), runCustomAppUploadJob: vi.fn(),
}));

import CustomAppSubmitCenter from '../../components/customApps/CustomAppSubmitCenter';
import { handleLocalBack } from '../localBackHandlers';
import { CustomAppSubmitError, deleteCustomApp, fetchCustomAppSubmitOverview, runCustomAppUploadJob, setCustomAppListed, submitCustomAppDescription } from './submit';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const app = {
  appId: 'a.b', name: '小日记', version: '1.0', fingerprint: 'a'.repeat(64), revoked: false, revokeReason: '', description: '旧简介',
  contentFlags: [], screenshots: [], publicListing: false, listed: false, autoPublish: false, postUrl: '', canPublish: false,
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
  for (let i = 0; i < 100 && !text().includes('更换'); i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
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
  for (let i = 0; i < 50 && !text().includes('小日记'); i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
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
    vi.mocked(submitCustomAppDescription).mockReturnValue(new Promise((_resolve, reject) => { fail = reject; }));
    await openApp();
    await click('修改');
    await type('简介', '新简介');
    await click('提交审核');
    await back();
    expect(document.querySelector('textarea')).toBeNull();
    const loaded = load.mock.calls.length;
    await act(async () => fail(new CustomAppSubmitError('timeout', '服务长时间未响应')));
    expect(os.addToast).toHaveBeenCalledWith('未能确认提交结果，请查看送审记录', 'error');
    expect(load.mock.calls.length).toBe(loaded + 1);
  });

  it('删除没回来就关掉送审页：失败有提示，也通知外面刷新', async () => {
    let fail!: (error: unknown) => void;
    vi.mocked(deleteCustomApp).mockReturnValue(new Promise((_resolve, reject) => { fail = reject; }));
    const onLateChange = vi.fn();
    await openApp(onLateChange);
    await click('删除 App');
    act(() => root.render(null));
    await act(async () => fail(new CustomAppSubmitError('review_unavailable', '审核服务暂时无法连接')));
    expect(os.addToast).toHaveBeenCalledWith('「小日记」操作未完成：审核服务暂时无法连接', 'error');
    expect(onLateChange).toHaveBeenCalledOnce();
  });

  it('标识由其他作者先登记：不标「展示中」，写明原因；被撤销的照旧说等新版本', async () => {
    load.mockResolvedValue({ ...overview, apps: [{ ...app, publicListing: true, listed: false }] } as any);
    await openApp();
    expect(text()).toContain('此标识已由其他作者先登记');
    await back();
    expect(text()).not.toContain('展示中');
    act(() => root.render(null));
    vi.mocked(setCustomAppListed).mockResolvedValue(false);
    for (const [revoked, toast] of [[false, '已开启，此标识已由其他作者先登记，不会展示'], [true, '已开启，新版本审核通过后展示']] as const) {
      load.mockResolvedValue({ ...overview, apps: [{ ...app, revoked }] } as any);
      await openApp();
      expect(text()).not.toContain('其他作者先登记');
      await click('在应用市场展示');
      expect(os.addToast).toHaveBeenCalledWith(toast, 'success');
      act(() => root.render(null));
    }
    load.mockResolvedValue({ ...overview, apps: [{ ...app, publicListing: true, listed: true }] } as any);
    await act(async () => root.render(React.createElement(CustomAppSubmitCenter, { from: 'market', onClose: vi.fn() })));
    for (let i = 0; i < 50 && !text().includes('小日记'); i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(text()).toContain('展示中');
  });

  it('重试时后端说已过审或内容变了：各有说法和下一步', async () => {
    const pkg = { manifest: { id: 'a.b', name: '小日记', version: '1.0', author: '小明', description: '', api: 1, permissions: [], requiredPermissions: [], modelPurposes: [] }, code: 'sully.ready();', icon: '' };
    await act(async () => root.render(React.createElement(CustomAppSubmitCenter, { from: 'maker', onClose: vi.fn(), initialPackage: pkg } as any)));
    await settle();
    vi.mocked(runCustomAppUploadJob).mockRejectedValueOnce(new CustomAppSubmitError('upload_changed', '后端的说法'));
    await click('提交审核');
    expect(document.querySelector('[role=alert]')?.textContent).toBe('提交的内容与上次不一致，请重新上传');
    vi.mocked(runCustomAppUploadJob).mockRejectedValueOnce(new CustomAppSubmitError('already_reviewed', '此包已过审\n安装链接：…', { fingerprint: 'a'.repeat(64) }));
    await click('重新上传');
    expect(document.querySelector('[role=alert]')?.textContent).toBe('此版本已通过审核，无需重新送审');
    expect(text()).toContain('复制安装链接');
    await type('更新内容', '写了一句');
    vi.mocked(runCustomAppUploadJob).mockRejectedValueOnce(new CustomAppSubmitError('already_reviewed', '', { fingerprint: 'a'.repeat(64) }));
    await click('提交审核');
    os.requestConfirm.mockClear();
    await back();
    expect(os.requestConfirm).not.toHaveBeenCalled(); // 已经过审，没有要保留的内容
  });

  it('管理操作后刷新失败，在这一页就能看到', async () => {
    await openApp();
    vi.mocked(setCustomAppListed).mockResolvedValue(true);
    load.mockRejectedValue(new CustomAppSubmitError('network', '网络连接失败'));
    await click('在应用市场展示');
    expect(os.addToast).toHaveBeenCalledWith('已在应用市场展示', 'success');
    expect(document.querySelector('[role=alert]')?.textContent).toContain('网络连接失败');
  });
});
