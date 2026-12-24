// @vitest-environment jsdom
import { applyApiSecret, editApiText, readApiSecret } from '../test/helpers/apiField';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActiveMsg2GlobalConfig, RealtimeConfig } from '../types';

const client = vi.hoisted(() => ({
  getGlobalConfig: vi.fn(),
  getPushStatus: vi.fn(),
  getCapabilities: vi.fn().mockResolvedValue(null),
  probeWorkerVersion: vi.fn().mockResolvedValue({ state: 'unknown', deployed: null, expected: 'test', autoUpdate: null }),
  probeInstantChatSupport: vi.fn().mockResolvedValue(false),
  probeCloudGenSupportDetailed: vi.fn(async (_purpose: string) => 'supported'),
  getCronTriggerState: vi.fn().mockResolvedValue(null),
  reconcilePushSubscription: vi.fn().mockResolvedValue(undefined),
  connect: vi.fn(),
}));
vi.mock('./activeMsgClient', () => ({
  ActiveMsgClient: client,
  readAmsgFailKind: () => 'network',
  fetchWorkerDiagnostics: vi.fn().mockResolvedValue({ reachable: false, reason: '测试未连接' }),
  fetchWorkerTickReport: vi.fn().mockResolvedValue({ ok: false, reason: '测试未连接' }),
}));
// Opening the form must not contact a deployment service or save fake test credentials.
const provision = vi.hoisted(() => ({ deploy: vi.fn(), discover: vi.fn(), replacement: vi.fn() }));
vi.mock('./cfProvision', () => ({ AMSG_SCRIPT_NAME: 'sullyos-amsg', provisionAmsgBackend: provision.deploy, discoverAmsgBackends: provision.discover, createAmsgReplacementPlan: provision.replacement }));
const stateSync = vi.hoisted(() => ({ wipe: vi.fn() }));
vi.mock('./amsgStateSync', () => ({ isWorkerUrlCleared: () => false, wipeAmsgCloudData: stateSync.wipe }));
vi.mock('./activeMsgStore', async () => ({
  ActiveMsgStore: { saveGlobalConfig: vi.fn().mockResolvedValue(undefined), saveReplacementPlan: vi.fn().mockResolvedValue(undefined), getReplacementHint: vi.fn().mockResolvedValue(null) },
  isInstantChatSwitchedOn: (await vi.importActual<typeof import('./activeMsgStore')>('./activeMsgStore')).isInstantChatSwitchedOn,
  maskActiveMsgUserId: (value: string) => value,
}));
vi.mock('./analytics', async (importOriginal) => ({ ...await importOriginal<typeof import('./analytics')>(), trackEvent: vi.fn() }));
// 默认按网页版跑；iOS 包的用例单独打开。
const ios = vi.hoisted(() => ({ on: false }));
vi.mock('./iosPackage', () => ({ get IS_IOS_PACKAGE() { return ios.on; }, get IS_PACKAGED_APP() { return ios.on; }, packageHas: () => !ios.on }));
const deployment = vi.hoisted(() => ({ source: 'official' as 'official' | 'unofficial' | 'unknown' }));
vi.mock('./deploymentSource', async (importOriginal) => ({
  ...await importOriginal<typeof import('./deploymentSource')>(),
  detectDeploymentSource: async () => deployment.source,
}));

import ActiveMsgGlobalSettingsModal from '../components/settings/ActiveMsgGlobalSettingsModal';
import { fetchWorkerDiagnostics } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';

const initialConfig: ActiveMsg2GlobalConfig = { userId: 'test-user', workerUrl: '' };
const subscribedPush = {
  supported: true,
  permission: 'granted',
  hasSubscription: true,
  vapidConfigured: false,
  transport: 'web-push',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();

async function render(open = true, workspaceSection?: 'features' | 'overview', extra: Record<string, unknown> = {}) {
  await act(async () => {
    root.render(React.createElement(ActiveMsgGlobalSettingsModal, {
      isOpen: open,
      onClose,
      addToast: vi.fn(),
      realtimeConfig: {} as RealtimeConfig,
      workspaceSection,
      ...extra,
    }));
  });
}

async function click(label: string) {
  const button = Array.from(host.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input[type="radio"]')).find((item) => item.textContent === label || item.getAttribute('aria-label') === label);
  expect(button, `Missing button: ${label}`).toBeTruthy();
  await act(async () => { button!.click(); });
}

/** 按开头匹配点按钮：列表行的按钮后面还跟着一行说明。 */
async function clickStart(label: string, scope: ParentNode = host) {
  const button = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent?.startsWith(label));
  expect(button, `Missing button: ${label}`).toBeTruthy();
  await act(async () => { button!.click(); });
}

/** 首次部署：答完前两问、翻过建 Token 的教程，停在粘 Token 那一屏。 */
async function walkToTokenStep() {
  await click('否'); await click('下一步');
  await click('有'); await click('下一步');
  await click('下一步');
}

/** 引导当前这一屏的进度行和标题。 */
function stepInfo() {
  const progress = [...host.querySelectorAll('p')].find(item => /^第 \d+ 步，共 \d+ 步/.test(item.textContent || ''));
  return { progress: progress?.textContent, title: progress?.parentElement?.querySelector('h4')?.textContent };
}

/** 子页左上角的返回和标题。 */
const subpageTitle = () => host.querySelector('.amsg-subpage-head h4')?.textContent;
const subpageBack = async () => {
  const back = host.querySelector<HTMLButtonElement>('.amsg-subpage-head button[aria-label="返回"]');
  expect(back, 'Missing subpage back').toBeTruthy();
  await act(async () => { back!.click(); });
};

/** 没连上后端时面板先摆引导；要看表单的用例从介绍页直接跳到全部设置。 */
const skipGuide = () => click('跳过引导，直接查看全部设置');

/** 点开面板里收着的一块（标题行的按钮后面还跟着状态和「展开」，所以按开头匹配）。 */
async function expand(title: string) {
  const button = Array.from(host.querySelectorAll('button[aria-expanded="false"]'))
    .find((item) => item.textContent?.startsWith(title)) as HTMLButtonElement | undefined;
  expect(button, `Missing section: ${title}`).toBeTruthy();
  await act(async () => { button!.click(); });
}

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  ios.on = false;
  vi.useFakeTimers();
  client.getGlobalConfig.mockReset().mockResolvedValue(initialConfig);
  client.getPushStatus.mockReset().mockResolvedValue(subscribedPush);
  vi.mocked(fetchWorkerDiagnostics).mockReset().mockResolvedValue({ reachable: false, reason: '测试未连接' });
  onClose.mockClear();
  client.reconcilePushSubscription.mockClear();
  client.connect.mockReset().mockResolvedValue({ warnings: [] });
  provision.deploy.mockReset(); provision.discover.mockReset();
  provision.replacement.mockReset();
  vi.mocked(ActiveMsgStore.saveGlobalConfig).mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('主动消息 2.0 配置入口', () => {
  it('已连接时清空地址准备换域名，「后台连接」里仍是地址编辑框，不跳回首次连接入口', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    await render(true, 'features');
    const input = host.querySelector<HTMLInputElement>('input[placeholder^="https://amsg."]')!;
    expect(input).toBeTruthy();
    await act(async () => {
      input.focus(); // 输入框只认用户聚焦时的改动（防自动填充）
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelector('input[placeholder^="https://amsg."]')).not.toBeNull();
    expect([...host.querySelectorAll('button')].some(button => button.textContent?.startsWith('首次使用'))).toBe(false);
  });
  // 回归守卫：未连接时想直接填地址，曾经只能去一个整页置灰的分区；连接请求网差时也取消不了。
  it('未连接时「手动部署」就地给出可用的地址表单，连接中可以取消', async () => {
    // 填过地址、还没验证成功：跟刚把地址粘进去时同一个状态。
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://amsg.fixture.workers.dev' });
    await render(true, 'features');
    const tabs = [...host.querySelectorAll('[role="tab"]')].map(tab => tab.getAttribute('aria-label'));
    expect(tabs).toEqual(['后台连接', '换机与迁移', '数据管理', '高级设置']);
    // 填地址收在「曾使用过或正在使用」底下，首屏只问用没用过。
    expect([...host.querySelectorAll('.amsg-start-options > button strong')].map(item => item.firstChild?.textContent)).toEqual(['首次使用：一键部署', '曾使用过或正在使用']);
    await clickStart('曾使用过或正在使用');
    await clickStart('手动部署，有地址和共享密钥');
    const input = host.querySelector<HTMLInputElement>('input[placeholder^="https://amsg."]')!;
    expect(input).toBeTruthy();
    expect(input.closest('[inert], fieldset[disabled]')).toBeNull();
    let seenSignal: AbortSignal | undefined;
    client.connect.mockImplementation(({ signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      seenSignal = signal;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    await click('连接并启用');
    await click('取消连接');
    expect(seenSignal?.aborted).toBe(true);
    expect(host.textContent).toContain('连接并启用');
  });
  it('未连上时没有重配入口，接不回的重新部署在「曾使用过或正在使用」的查找里', async () => {
    await render(true, 'features');
    expect([...host.querySelectorAll('button')].some(button => button.textContent?.startsWith('重新运行设置向导'))).toBe(false);
    await clickStart('曾使用过或正在使用');
    await clickStart('记得或能重置 Cloudflare Token');
    expect(host.querySelector('.amsg-discovery-page [data-api-secret]')).not.toBeNull();
    expect(provision.discover).not.toHaveBeenCalled();
  });
  // 回归守卫：「曾使用过或正在使用」先问手上有什么，每行一个子页，返回回到这张选择页。
  it('「选择恢复方式」四行各开一个子页，返回回到选择页，再返回回到首屏', async () => {
    await render(true, 'features', { onRestoreBackup: vi.fn() });
    await clickStart('曾使用过或正在使用');
    expect(subpageTitle()).toBe('选择恢复方式');
    const rows = () => [...host.querySelectorAll('.amsg-existing-options > button > span:first-child')].map(item => item.firstChild?.textContent);
    expect(rows()).toEqual(['原设备仍可使用', '有带后台连接的备份', '记得或能重置 Cloudflare Token', '手动部署，有地址和共享密钥']);
    const pages: Array<[row: string, title: string, opened: () => boolean]> = [
      ['原设备仍可使用', '原设备仍可使用', () => Boolean(host.querySelector('textarea[aria-label="粘贴连接码"]')) && !host.querySelector('details')],
      ['有带后台连接的备份', '有带后台连接的备份', () => [...host.querySelectorAll('button')].some(item => item.textContent === '从备份恢复') && !host.querySelector('textarea')],
      // 只有 Token 接不回原身份，这一页直接是重新部署的查找，不放连接码和备份。
      ['记得或能重置 Cloudflare Token', '用 Cloudflare Token 重新部署', () => Boolean(host.querySelector('.amsg-discovery-page [data-api-secret]')) && !host.querySelector('textarea') && host.textContent!.includes('Roll')],
      ['手动部署，有地址和共享密钥', '手动部署', () => Boolean(host.querySelector('input[placeholder^="https://amsg."]')) && [...host.querySelectorAll('details summary')].some(item => item.textContent === '手动部署教程')],
    ];
    const { handleLocalBack } = await import('./localBackHandlers');
    for (const [row, title, opened] of pages) {
      await clickStart(row);
      expect(subpageTitle()).toBe(title);
      expect(opened()).toBe(true);
      await subpageBack();
      expect(subpageTitle()).toBe('选择恢复方式');
      await clickStart(row);
      await act(async () => { expect(handleLocalBack()).toBe(true); });
      expect(subpageTitle()).toBe('选择恢复方式');
    }
    await subpageBack();
    expect(host.querySelector('.amsg-start-options')).not.toBeNull();
    expect(provision.discover).not.toHaveBeenCalled();
    expect(ActiveMsgStore.saveGlobalConfig).not.toHaveBeenCalled();
  });
  // 回归守卫：配置向导自带返回，一下回到「两条路」，不靠页面左上角那颗整个功能的退出键逐步退。
  it('配置向导标题旁的返回直接退出向导，回到两条路', async () => {
    await render(true, 'features');
    await clickStart('首次使用');
    await click('是');
    await click('下一步');
    expect(host.textContent).toContain('第 2 步，共 7 步');
    await subpageBack();
    expect(host.querySelector('.amsg-start-options')).not.toBeNull();
    expect(host.textContent).not.toContain('配置向导');
  });
  // 回归守卫：首次部署每屏只让用户做一件事，进度条按小步连同后面三步一起数。
  it('首次部署按小步走：先问网络和账号，答了才放行，建 Token 教程后才粘 Token', async () => {
    await render(true, 'features');
    await clickStart('首次使用');
    const next = () => [...host.querySelectorAll('button')].find(item => item.textContent === '下一步' || item.textContent === '部署后继续')!;
    const relayBox = () => [...host.querySelectorAll('[role="switch"]')].find(item => item.closest('label')?.textContent?.includes('大陆连接优化'));
    expect(stepInfo()).toEqual({ progress: '第 1 步，共 7 步 · 网络环境', title: '你的网络环境是否通常处于大陆，或连接 Cloudflare 海外服务不稳定？' });
    expect(next().disabled).toBe(true);
    expect(relayBox()).toBeUndefined();
    await click('是');
    expect(relayBox()).toBeTruthy();
    // 选「是」不强制打开中转。
    expect(relayBox()!.getAttribute('aria-checked')).toBe('false');
    expect(next().disabled).toBe(false);
    await click('否');
    expect(relayBox()).toBeUndefined();
    await click('下一步');
    expect(stepInfo()).toEqual({ progress: '第 2 步，共 7 步 · Cloudflare 账号', title: '是否已有 Cloudflare 账号？' });
    expect(next().disabled).toBe(true);
    await click('没有');
    expect(host.querySelector('a[href="https://dash.cloudflare.com/sign-up"]')).not.toBeNull();
    expect(next().disabled).toBe(false);
    await click('下一步');
    // 建 Token 的三件事在同一屏：打开页面、勾三项权限、复制。
    expect(stepInfo()).toEqual({ progress: '第 3 步，共 7 步 · 创建 Token', title: '创建 Cloudflare Token' });
    expect(host.querySelector('a[href="https://dash.cloudflare.com/profile/api-tokens"]')).not.toBeNull();
    expect(host.textContent).toContain('Workers Scripts');
    expect(host.textContent).toContain('Continue to summary');
    expect(host.textContent).toContain('图文教程');
    expect(host.querySelector('.amsg-deploy-form')).toBeNull();
    await click('下一步');
    expect(stepInfo()).toEqual({ progress: '第 4 步，共 7 步 · 开始部署', title: '粘贴 Token，开始部署' });
    // 首屏已经分开了两条路，部署这一屏不再放接回入口。
    expect(host.textContent).not.toContain('曾使用过或正在使用');
    expect(host.querySelector('.amsg-deploy-form [data-api-secret]')).not.toBeNull();
    expect(host.textContent).toContain('经项目的网络代理转发一次');
    // 手动部署不在这条路上。
    expect(host.textContent).not.toContain('我要手动配置');
    expect(host.textContent).not.toContain('环境变量清单');
    expect(next().textContent).toBe('部署后继续');
    expect(next().disabled).toBe(true);
    expect(provision.deploy).not.toHaveBeenCalled();
  });
  it('首次部署的上一步和系统返回一次只退一小步，退出第一小步回到首屏', async () => {
    await render(true, 'features');
    await clickStart('首次使用');
    await walkToTokenStep();
    expect(stepInfo().progress).toBe('第 4 步，共 7 步 · 开始部署');
    await click('上一步');
    expect(stepInfo().progress).toBe('第 3 步，共 7 步 · 创建 Token');
    const { handleLocalBack } = await import('./localBackHandlers');
    await act(async () => { expect(handleLocalBack()).toBe(true); });
    expect(stepInfo().progress).toBe('第 2 步，共 7 步 · Cloudflare 账号');
    // 答过的保留，回头再走不用重答。
    expect(host.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe('有');
    await act(async () => { expect(handleLocalBack()).toBe(true); });
    expect(stepInfo().progress).toBe('第 1 步，共 7 步 · 网络环境');
    await click('上一步');
    expect(host.querySelector('.amsg-start-options')).not.toBeNull();
    expect(stepInfo().progress).toBeUndefined();
  });
  // 回归守卫：会改动云端的操作集中在「数据管理」一处，按破坏性从轻到重排。
  it('数据管理按破坏性列出操作，重新部署从这里进、返回回到这里，不改配置', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    await render(true, 'features', { onOpenPushStatus: vi.fn(), onOpenCloudData: vi.fn() });
    await click('数据管理');
    const list = host.querySelector('[aria-label="数据与重置"]')!;
    expect([...list.querySelectorAll('button > span:first-child')].map(item => item.firstChild?.textContent)).toEqual(['重置推送订阅', '按项清理云端数据', '清空云端数据', '重新部署后台']);
    await clickStart('重新部署后台', list);
    expect(host.querySelector('textarea[aria-label="粘贴连接码"]')).toBeNull();
    expect(host.querySelector('.amsg-discovery-page [data-api-secret]')).not.toBeNull();
    const { handleLocalBack } = await import('./localBackHandlers');
    await act(async () => { expect(handleLocalBack()).toBe(true); });
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('aria-label')).toBe('数据管理');
    expect(ActiveMsgStore.saveGlobalConfig).not.toHaveBeenCalled();
    expect(client.connect).not.toHaveBeenCalled();
    expect(provision.deploy).not.toHaveBeenCalled();
    expect(provision.discover).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
  it('清空云端数据确认后才清，保留连接并按本机订阅情况重新登记推送', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    stateSync.wipe.mockReset().mockResolvedValue({ tasks: { total: 2, failed: 0, listed: true }, stateDeleted: 3, toolConfigRestored: true, llmCredentialsDeleted: 1, push: 'reregistered' });
    await render(true, 'features');
    await click('数据管理');
    await clickStart('清空云端数据', host.querySelector('[aria-label="数据与重置"]')!);
    expect(stateSync.wipe).not.toHaveBeenCalled();
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === '清空');
    expect(confirm).toBeTruthy();
    await act(async () => { confirm!.click(); });
    expect(stateSync.wipe).toHaveBeenCalledWith(expect.anything(), { pushRegistered: true });
    expect(ActiveMsgStore.saveGlobalConfig).not.toHaveBeenCalled();
  });
  it('重新配置必须验证当前连接，旧成功标记和失败尝试都不能放行', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    await render(true, 'features'); await clickStart('重新运行设置向导');
    // 重走向导直接验证连接，不出现首次部署的问答和教程小步。
    expect(stepInfo()).toEqual({ progress: '第 1 步，共 4 步 · 部署后端', title: '确认后台连接' });
    expect(host.textContent).not.toContain('你的网络环境是否通常处于大陆');
    const continueButton = () => [...host.querySelectorAll('button')].find(button => ['验证后继续', '下一步'].includes(button.textContent || ''))!;
    expect(continueButton().disabled).toBe(true);
    expect(ActiveMsgStore.saveGlobalConfig).not.toHaveBeenCalled();
    client.connect.mockRejectedValueOnce(new Error('密钥不匹配'));
    await click('重新连接并验证'); expect(continueButton().disabled).toBe(true);
    await click('重新连接并验证'); expect(continueButton().disabled).toBe(false);
    await click('下一步'); expect(host.textContent).toContain('让消息送达手机');
    await click('上一步');
    const address = host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]')!;
    editApiText(address, 'https://changed.invalid');
    expect(continueButton().disabled).toBe(true);
    expect(provision.deploy).not.toHaveBeenCalled();
  });
  it('已连接时重新部署失败仍显示重试和禁用的下一步，不误用旧连接放行', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    const backend = { account: { id: 'chosen-account', name: '指定账号' }, scriptName: 'sullyos-amsg', urls: ['https://worker.invalid'] };
    provision.discover.mockResolvedValue({ backends: [backend], warnings: [] });
    provision.replacement.mockResolvedValue({ accountId: 'chosen-account', scriptName: 'sullyos-amsg', databaseName: 'fixture-new-db', secrets: {} });
    provision.deploy.mockResolvedValue({ ok: false, code: 'CF_ERROR', message: '模拟部署失败' });
    await render(true, 'features'); await click('数据管理'); await clickStart('重新部署后台');
    const token = host.querySelector<HTMLInputElement>('button[aria-label="粘贴 Cloudflare API Token"]')!;
    applyApiSecret(token, 'fixture-cf-token');
    await click('查找已有后台'); await click('重新部署，不接续旧数据');
    expect(provision.deploy).not.toHaveBeenCalled();
    await click('确认重新部署');
    expect(host.textContent).toContain('模拟部署失败');
    expect(host.querySelector('.amsg-deploy-form')).not.toBeNull();
    // 重新部署直接停在部署这一屏，Token 已知，不再走问答和教程小步。
    expect(stepInfo().progress).toBe('第 1 步，共 4 步 · 部署后端');
    expect(host.textContent).not.toContain('你的网络环境是否通常处于大陆');
    expect(host.textContent).not.toContain('创建 Cloudflare Token');
    expect([...host.querySelectorAll('button')].find(button => button.textContent === '验证后继续')?.disabled).toBe(true);
    expect(ActiveMsgStore.saveGlobalConfig).not.toHaveBeenCalled();
    await click('开始部署'); expect(provision.deploy).toHaveBeenCalledTimes(2);
    expect(provision.replacement).toHaveBeenCalledOnce();
  });
  it('确认重新部署后沿用 Token 和指定后台，失败重试复用同一部署计划', async () => {
    const backend = { account: { id: 'chosen-account', name: '指定账号' }, scriptName: 'sullyos-amsg', urls: [] };
    const plan = { accountId: backend.account.id, scriptName: backend.scriptName, databaseName: 'fixture-new-db', secrets: {} };
    provision.deploy.mockResolvedValueOnce({ ok: false, code: 'SCRIPT_EXISTS', message: '已有部署' }).mockResolvedValue({ ok: false, code: 'CF_ERROR', message: '模拟上传失败，请重试' });
    provision.discover.mockResolvedValue({ backends: [backend], warnings: [] }); provision.replacement.mockResolvedValue(plan);
    await render(true, 'features');
    await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.includes('首次使用'))!.click());
    await walkToTokenStep();
    const token = host.querySelector<HTMLInputElement>('.amsg-deploy-form [data-api-secret]')!;
    applyApiSecret(token, 'fixture-cf-token');
    await click('开始部署');
    // 查到后台后只剩重新部署：只凭 Token 拿不回原来的密钥。
    expect([...host.querySelectorAll('button')].some(button => ['用连接码恢复连接', '从备份恢复'].includes(button.textContent || ''))).toBe(false);
    await click('重新部署，不接续旧数据');
    expect(provision.deploy).toHaveBeenCalledOnce(); expect(provision.replacement).not.toHaveBeenCalled();
    await click('确认重新部署');
    expect(provision.replacement).toHaveBeenCalledWith(backend);
    expect(provision.deploy).toHaveBeenLastCalledWith(expect.objectContaining({ token: 'fixture-cf-token', accountId: 'chosen-account', scriptName: 'sullyos-amsg', replacement: plan, resetExistingDatabase: false }));
    expect(host.textContent).toContain('模拟上传失败');
    await click('开始部署');
    expect(provision.deploy).toHaveBeenCalledTimes(3); expect(provision.replacement).toHaveBeenCalledOnce();
    expect(provision.deploy.mock.calls[2][0].replacement).toBe(plan);
    expect(ActiveMsgStore.saveGlobalConfig).not.toHaveBeenCalled();
  });
  it('已有部署自动带上 Token 进入查找，不保存连接或重新部署', async () => {
    const lookup = deferred<{ backends: never[]; warnings: string[] }>();
    provision.deploy.mockResolvedValue({ ok: false, code: 'SCRIPT_EXISTS', message: '已有部署' });
    provision.discover.mockReturnValue(lookup.promise);
    await render(true, 'features');
    const start = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('首次使用'))!;
    await act(async () => start.click());
    await walkToTokenStep();
    const token = host.querySelector<HTMLInputElement>('.amsg-deploy-form [data-api-secret]')!;
    applyApiSecret(token, '  fixture-cf-token  ');
    await click('开始部署');
    expect(provision.deploy).toHaveBeenCalledOnce();
    expect(provision.discover).toHaveBeenCalledOnce();
    expect(provision.discover).toHaveBeenCalledWith('fixture-cf-token', 'sullyos-amsg');
    expect(host.querySelector('.amsg-deploy-form')).toBeNull();
    // 直接落在 Token 子页，返回回到「选择恢复方式」。
    expect(subpageTitle()).toBe('用 Cloudflare Token 重新部署');
    const discovery = host.querySelector<HTMLElement>('.amsg-discovery-page')!;
    expect(discovery.querySelector<HTMLButtonElement>('[data-api-secret]')!.disabled).toBe(true);
    expect(discovery.textContent).toContain('正在查找');
    await act(async () => lookup.resolve({ backends: [], warnings: [] }));
    expect(discovery.textContent).toContain('未找到可确认的后台');
    expect(readApiSecret(discovery.querySelector<HTMLInputElement>('[data-api-secret]')!)).toBe('fixture-cf-token');
    expect(ActiveMsgStore.saveGlobalConfig).not.toHaveBeenCalled();
    expect(client.reconcilePushSubscription).not.toHaveBeenCalled();
    await subpageBack();
    expect(subpageTitle()).toBe('选择恢复方式');
  });

  it('普通部署错误留在原页，不因报错文案提到已有后台而自动查找', async () => {
    provision.deploy.mockResolvedValue({ ok: false, code: 'CF_ERROR', message: '无法确认账号里是否已有后台，请稍后重试。' });
    await render(true, 'features');
    const start = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('首次使用'))!;
    await act(async () => start.click());
    await walkToTokenStep();
    const token = host.querySelector<HTMLInputElement>('.amsg-deploy-form [data-api-secret]')!;
    applyApiSecret(token, 'fixture-cf-token');
    await click('开始部署');
    expect(provision.discover).not.toHaveBeenCalled();
    expect(host.querySelector('.amsg-deploy-form')).not.toBeNull();
    expect(readApiSecret(token)).toBe('fixture-cf-token');
    expect(host.textContent).toContain('无法确认账号里是否已有后台');
  });

  it('APK 通道已连接但系统权限关闭时，摘要提示待允许通知', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    client.getPushStatus.mockResolvedValue({ ...subscribedPush, transport: 'unified-push', permission: 'denied' });
    await render();
    expect(host.textContent).toContain('已连接 · 待允许通知');
    await click('通知设置');
    expect(host.textContent).toContain('ntfy（UnifiedPush）');
  });

  it('APK 将 ntfy 显示为第三方并禁用系统推送，打开或点分类不改现有通道', async () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' });
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1, pushMode: 'web-push' });
    client.getPushStatus.mockResolvedValue({ ...subscribedPush, transport: 'unified-push' });
    await render(); await click('通知设置');
    const system = host.querySelector<HTMLInputElement>('input[aria-label="系统推送"]')!;
    expect(system.disabled).toBe(true);
    expect(system.checked).toBe(false);
    expect(host.querySelectorAll('input[type="radio"]:checked')).toHaveLength(1);
    expect(host.textContent).toContain('当前为 App 版本');
    expect(host.querySelector<HTMLSelectElement>('select')?.value).toBe('ntfy');
    await click('第三方推送 App');
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(client.reconcilePushSubscription).not.toHaveBeenCalled();
    for (const [saved] of vi.mocked(ActiveMsgStore.saveGlobalConfig).mock.calls) expect(saved.pushMode).not.toBe('third-party');
    expect(host.querySelector<HTMLSelectElement>('select')?.value).toBe('ntfy');
  });

  it('APK 已选 Bark 时仍保留它，明确切回 ntfy 才复用原 UnifiedPush 路径', async () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' });
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1, pushMode: 'third-party', thirdPartyPush: { provider: 'bark', token: 'fixture-bark-key' } });
    client.getPushStatus.mockResolvedValue({ ...subscribedPush, transport: 'third-party', thirdPartyProvider: 'bark' });
    await render(); await click('通知设置');
    const selector = host.querySelector<HTMLSelectElement>('select')!;
    expect(selector.value).toBe('bark');
    expect(client.reconcilePushSubscription).not.toHaveBeenCalled();
    await act(async () => { selector.value = 'ntfy'; selector.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(ActiveMsgStore.saveGlobalConfig).toHaveBeenLastCalledWith(expect.objectContaining({ pushMode: 'web-push', thirdPartyPush: { provider: 'bark', token: 'fixture-bark-key' } }));
    expect(client.reconcilePushSubscription).toHaveBeenCalledOnce();
    expect(selector.value).toBe('ntfy');
    await act(async () => { selector.value = 'wxpusher'; selector.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(ActiveMsgStore.saveGlobalConfig).toHaveBeenLastCalledWith(expect.objectContaining({ pushMode: 'third-party', thirdPartyPush: expect.objectContaining({ provider: 'wxpusher' }) }));
  });

  it('iOS 包默认系统推送并能开启，第三方推送 App 作备选（Bark 在前、说明正文不加密），不提 ntfy 和其他平台', async () => {
    ios.on = true;
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'ios' });
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1, pushMode: 'web-push' });
    client.getPushStatus.mockResolvedValue({ supported: true, permission: 'default', hasSubscription: false, vapidConfigured: true, transport: 'apns', localEndpoint: null });
    await render(); await click('通知设置');
    const system = host.querySelector<HTMLInputElement>('input[aria-label="系统推送"]')!;
    expect(system.disabled).toBe(false);
    expect(system.checked).toBe(true);
    expect(host.textContent).toContain('通过苹果推送接收通知，显示角色头像（推荐）');
    expect([...host.querySelectorAll('button')].map(item => item.textContent)).toContain('开启通知与推送');
    expect(host.querySelector('select')).toBeNull();
    expect(host.textContent).not.toMatch(/ntfy|安卓|Android|PWA|鸿蒙/);

    await click('第三方推送 App');
    expect(ActiveMsgStore.saveGlobalConfig).toHaveBeenLastCalledWith(expect.objectContaining({ pushMode: 'third-party', thirdPartyPush: { provider: 'bark', token: '' } }));
    const providers = [...host.querySelectorAll('button')].map(item => item.textContent).filter(text => /Bark|WxPusher|MeoW/.test(text || ''));
    expect(providers[0]).toContain('Bark');
    expect(host.textContent).toContain('消息正文不加密');
    expect(host.textContent).not.toMatch(/ntfy|安卓|Android|PWA|鸿蒙/);
  });

  it('iOS 包已存的第三方推送配置打开时原样保留，系统推送没开时通知分区标出待允许', async () => {
    ios.on = true;
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'ios' });
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1, pushMode: 'third-party', thirdPartyPush: { provider: 'bark', token: 'fixture-bark-key' } });
    client.getPushStatus.mockResolvedValue({ ...subscribedPush, transport: 'third-party', thirdPartyProvider: 'bark' });
    await render(); await click('通知设置');
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(host.querySelector<HTMLInputElement>('input[aria-label="第三方推送 App"]')!.checked).toBe(true);
    expect(vi.mocked(ActiveMsgStore.saveGlobalConfig).mock.calls.some(([saved]) => 'pushMode' in saved || 'thirdPartyPush' in saved)).toBe(false);
    expect(client.reconcilePushSubscription).not.toHaveBeenCalled();

    await click('系统推送');
    expect(ActiveMsgStore.saveGlobalConfig).toHaveBeenLastCalledWith(expect.objectContaining({ pushMode: 'web-push', thirdPartyPush: { provider: 'bark', token: 'fixture-bark-key' } }));
    expect(client.reconcilePushSubscription).toHaveBeenCalledOnce();
  });

  it('iOS 系统推送令牌在、权限被关时摘要提示待允许通知', async () => {
    ios.on = true;
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    client.getPushStatus.mockResolvedValue({ ...subscribedPush, transport: 'apns', permission: 'denied' });
    await render();
    expect(host.textContent).toContain('已连接 · 待允许通知');
  });

  it('本地配置还没返回时先显示可关闭的加载面板', async () => {
    client.getGlobalConfig.mockReturnValue(new Promise(() => {}));
    await render();
    expect(host.textContent).toContain('主动消息 2.0');
    expect(host.textContent).toContain('正在读取本地配置');
    expect(host.querySelector('input')).toBeNull();
    await click('返回');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('推送检查一直没返回也能编辑配置', async () => {
    client.getPushStatus.mockReturnValue(new Promise(() => {}));
    await render();
    await skipGuide();
    expect(host.querySelector('input[placeholder="https://amsg.你的账号.workers.dev"]')).not.toBeNull();
    expect(host.textContent).toContain('检查中');
  });

  it('推送尚未查明时不把已连接的设备说成没有推送权限', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    client.getPushStatus.mockReturnValue(new Promise(() => {}));
    vi.mocked(fetchWorkerDiagnostics).mockResolvedValue({
      reachable: true,
      report: {
        config: { ok: true, missing: [], message: '配置齐全', warnings: [] },
        storage: {
          reachable: true, schemaReady: true, missingTables: [], missingColumns: [],
          pushSubscriptionRegistered: true,
          pushDelivery: { probed: true, gone: null, registeredAtMs: 1 },
          pendingTasks: 0, overdueTasks: 0, oldestOverdueMinutes: null,
        },
        tick: 'healthy',
        server: { version: '2.6.0-next.36', featureCount: 27 },
        vapidPublicKey: 'test-public-key',
      },
    });
    await render();
    await click('云端生成');
    expect(host.textContent).not.toContain('先开启通知与推送：');
    expect(host.textContent).not.toContain('异常');
    expect(host.textContent).toContain('正在检查推送状态');
  });

  it('共享密钥默认收着，点开才有输入框和「随机」', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, serverToken: 'deployed-token' });
    await render();
    await skipGuide();
    expect(host.querySelector('input[placeholder="https://amsg.你的账号.workers.dev"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="仅在 Worker 配置了 AMSG_SERVER_TOKEN 时需要填写"]')).toBeNull();
    expect(Array.from(host.querySelectorAll('button')).some((item) => item.textContent === '随机')).toBe(false);
    expect(host.textContent).toContain('共享密钥 · 已填写');
    await expand('共享密钥');
    expect(readApiSecret(host.querySelector<HTMLInputElement>('button[aria-label="仅在 Worker 配置了 AMSG_SERVER_TOKEN 时需要填写"]')!)).toBe('deployed-token');
    expect(Array.from(host.querySelectorAll('button')).some((item) => item.textContent === '随机')).toBe(true);
  });

  // 中转看得到明文，打开前必须读完数据边界；倒数没完、点了取消都不能存盘
  it('打开中转要先读完 5 秒提醒，确认后才存盘；关掉直接生效', async () => {
    const save = vi.mocked(ActiveMsgStore.saveGlobalConfig);
    save.mockClear();
    await render();
    await skipGuide();
    const relayBox = () => Array.from(host.querySelectorAll<HTMLButtonElement>('[role="switch"]'))
      .find((item) => item.closest('label')?.textContent?.includes('大陆连接优化'));
    const relayChecked = () => relayBox()?.getAttribute('aria-checked') === 'true';
    const confirmButton = () => Array.from(host.querySelectorAll('button'))
      .find((item) => item.textContent?.startsWith('我已了解，打开'));
    const tick = async (seconds: number) => {
      for (let i = 0; i < seconds; i += 1) await act(async () => { vi.advanceTimersByTime(1000); });
    };

    expect(relayChecked()).toBe(false);
    await act(async () => { relayBox()!.click(); });
    expect(host.textContent).toContain('维护者自费搭建');
    await click('暂不打开');
    expect(host.textContent).not.toContain('维护者自费搭建');
    expect(relayChecked()).toBe(false);

    await act(async () => { relayBox()!.click(); });
    // 滥用后果必须写在打开前那道提醒里
    expect(host.textContent).toContain('移出社区');
    expect(confirmButton()?.disabled).toBe(true);
    await tick(4);
    expect(confirmButton()?.disabled).toBe(true);
    expect(relayChecked()).toBe(false);
    await tick(1);
    expect(confirmButton()?.disabled).toBe(false);
    // 打开面板时本来就会存一次别的字段，这里只看有没有提前写入中转开关
    expect(save.mock.calls.some(([updates]) => 'useRelay' in updates)).toBe(false);

    await act(async () => { confirmButton()!.click(); });
    expect(save).toHaveBeenCalledWith({ useRelay: true, relayConsentVersion: 1 });
    expect(relayChecked()).toBe(true);

    await act(async () => { relayBox()!.click(); });
    expect(save).toHaveBeenLastCalledWith({ useRelay: false });
    expect(relayChecked()).toBe(false);
    expect(host.textContent).not.toContain('维护者自费搭建');

    // 读过一次就记下来，再打开不重复弹
    await act(async () => { relayBox()!.click(); });
    expect(host.textContent).not.toContain('维护者自费搭建');
    expect(save).toHaveBeenLastCalledWith({ useRelay: true });
  });

  it('非官方版本中转开关不能点，并说明原因', async () => {
    const { checkRelayDeployment } = await import('./amsgRelay');
    deployment.source = 'unofficial';
    await checkRelayDeployment();
    try {
      await render();
      await skipGuide();
      const box = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="switch"]'))
        .find((item) => item.closest('label')?.textContent?.includes('大陆连接优化'));
      expect(box?.disabled).toBe(true);
      expect(host.textContent).toContain('非官方版本不能使用官方中转');
    } finally {
      deployment.source = 'official';
      await checkRelayDeployment();
    }
  });

  it('开了中转才出现令牌栏：没填时提示仍是直连，填了存盘并查近 30 天用量', async () => {
    const save = vi.mocked(ActiveMsgStore.saveGlobalConfig);
    save.mockClear();
    const usage = { up: 1024 * 1024 * 1.2, down: 1024 * 1024 * 3.4, requests: 128 };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ today: usage, last7: usage, last30: usage, issuedDay: '2026-11-01' })));
    vi.stubGlobal('fetch', fetchMock);
    const tokenInput = () => host.querySelector<HTMLInputElement>('button[aria-label="在 Discord 群中发送 /中转令牌 领取"]');
    try {
      client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://amsg.example.workers.dev' });
      await render();
      await skipGuide();
      expect(tokenInput()).toBeNull();
      await render(false);

      client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://amsg.example.workers.dev', useRelay: true });
      await render();
      await skipGuide();
      expect(tokenInput()).not.toBeNull();
      expect(host.textContent).toContain('填写令牌后才会使用中转，当前仍为直连');

      const token = 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
      applyApiSecret(tokenInput()!, ` ${token} `);
      expect(save).toHaveBeenCalledWith({ relayToken: token });
      expect(host.textContent).not.toContain('填写令牌后才会使用中转');
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(fetchMock).toHaveBeenCalledWith(`https://amsg-relay.friedsully.com/t/${token}/_usage`);
      expect(host.textContent).toContain('近 30 天：上传 1.2 MB · 下载 3.4 MB · 128 次请求');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('推送检查失败后保留配置，并能单独重试', async () => {
    client.getPushStatus.mockRejectedValueOnce(new Error('Push service failed'));
    await render();
    await skipGuide();
    expect(host.textContent).toContain('推送状态读取失败');
    expect(host.querySelector('input')).not.toBeNull();
    await click('重试推送检查');
    expect(host.textContent).not.toContain('推送状态读取失败');
    expect(host.textContent).toContain('已开启');
  });

  it('打开页面时的探测可以跟别处合用，用户点重试时真去问', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 });
    client.probeWorkerVersion.mockClear(); client.probeInstantChatSupport.mockClear(); client.getCronTriggerState.mockClear();
    client.getPushStatus.mockRejectedValueOnce(new Error('Push service failed'));
    await render();
    expect(client.probeWorkerVersion).toHaveBeenLastCalledWith({ share: true });
    expect(client.getCronTriggerState).toHaveBeenLastCalledWith({ share: true });
    expect(client.probeInstantChatSupport).not.toHaveBeenCalled();
    await click('重试推送检查');
    expect(client.probeInstantChatSupport).toHaveBeenLastCalledWith({ share: false });
  });

  it('推送检查超时后可重试，迟到的旧结果不覆盖新状态', async () => {
    const pending = deferred<typeof subscribedPush>();
    client.getPushStatus.mockReturnValueOnce(pending.promise);
    await render();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    await skipGuide();
    expect(host.textContent).toContain('推送状态检查超时');
    await click('重试推送检查');
    await act(async () => { pending.resolve({ ...subscribedPush, hasSubscription: false }); });
    expect(host.textContent).toContain('已开启');
    expect(host.textContent).not.toContain('推送状态检查超时');
  });

  it('本地配置读取失败时显示重试，不把空配置当成存档', async () => {
    client.getGlobalConfig.mockRejectedValueOnce(new Error('IndexedDB unavailable'));
    await render();
    expect(host.textContent).toContain('本地配置读取失败');
    expect(host.querySelector('input')).toBeNull();
    await click('重试读取配置');
    await skipGuide();
    expect(host.querySelector('input')).not.toBeNull();
    expect(host.textContent).not.toContain('本地配置读取失败');
  });

  it('本地配置读取超时后可重试，迟到的旧配置不会替换新配置', async () => {
    const pending = deferred<ActiveMsg2GlobalConfig>();
    client.getGlobalConfig.mockReturnValueOnce(pending.promise);
    await render();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(host.textContent).toContain('本地配置读取超时');
    await click('重试读取配置');
    await skipGuide();
    await act(async () => { pending.resolve({ userId: 'old', workerUrl: 'https://old.invalid' }); });
    const input = host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]');
    expect(input?.value).toBe('');
  });

  it('关闭再打开时不会接收上次打开的迟到配置', async () => {
    const pending = deferred<ActiveMsg2GlobalConfig>();
    client.getGlobalConfig.mockReturnValueOnce(pending.promise);
    await render();
    await render(false);
    await render();
    await skipGuide();
    await act(async () => { pending.resolve({ userId: 'old', workerUrl: 'https://old.invalid' }); });
    const input = host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]');
    expect(input?.value).toBe('');
  });

  it('关闭再打开时不会接收上次打开的迟到推送状态', async () => {
    const pending = deferred<typeof subscribedPush>();
    client.getPushStatus.mockReturnValueOnce(pending.promise);
    await render();
    await render(false);
    await render();
    await skipGuide();
    await act(async () => { pending.resolve({ ...subscribedPush, hasSubscription: false }); });
    expect(host.textContent).toContain('已开启');
  });

  it('重试推送检查不会重新载入并替换当前表单', async () => {
    client.getPushStatus.mockRejectedValueOnce(new Error('Push service failed'));
    await render();
    await skipGuide();
    client.getGlobalConfig.mockResolvedValue({ userId: 'other', workerUrl: 'https://other.invalid' });
    await click('重试推送检查');
    const input = host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]');
    expect(input?.value).toBe('');
    expect(host.textContent).toContain('已开启');
  });
});

describe('主动消息 2.0 引导与面板', () => {
  const connected: ActiveMsg2GlobalConfig = { ...initialConfig, workerUrl: 'https://worker.invalid', initializedAt: 1 };
  const button = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input[type="radio"]'))
    .find((item) => item.textContent === label || item.getAttribute('aria-label') === label);

  it('没连接后端的人先看到介绍，点开始才出现配置，没装好不放行到下一步', async () => {
    await render();
    expect(host.textContent).toContain('App 关着，TA 也能来找你');
    expect(host.querySelector('input')).toBeNull();
    await click('开始配置');
    expect(host.textContent).toContain('第 1 步，共 7 步');
    expect(host.querySelector('button[aria-label="粘贴 Cloudflare API Token"]')).toBeNull();
    await walkToTokenStep();
    expect(host.querySelector('button[aria-label="粘贴 Cloudflare API Token"]')).not.toBeNull();
    // 地址和密钥那几栏属于手动部署，没选这条路时不摆出来。
    expect(host.querySelector('input[placeholder="https://amsg.你的账号.workers.dev"]')).toBeNull();
    expect(button('部署后继续')?.disabled).toBe(true);
  });

  it('已经连上的人进入六个横向分区，切换只展示当前分区', async () => {
    client.getGlobalConfig.mockResolvedValue(connected);
    // 默认的探测结果是「端点不存在」，那会被当成 Worker 过旧、把后端那块弹开；这里要的是一台没毛病的。
    client.getCapabilities.mockRejectedValueOnce(new Error('offline'));
    await render();
    expect(host.textContent).not.toContain('App 关着，TA 也能来找你');
    expect(host.textContent).toContain('已连接');
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(6);
    expect(host.querySelector('input[placeholder="https://amsg.你的账号.workers.dev"]')).not.toBeNull();
    await click('数据去向');
    expect(host.querySelector('input')).toBeNull();
    expect(host.textContent).toContain('数据存储位置');
    await click('后端连接');
    expect(host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]')?.value).toBe(connected.workerUrl);
  });

  it('推送没开时标记通知分区，但不会打断当前编辑', async () => {
    client.getGlobalConfig.mockResolvedValue(connected);
    client.getPushStatus.mockResolvedValue({ ...subscribedPush, hasSubscription: false });
    await render();
    expect(button('通知设置')?.querySelector('.amsg-tab-attention')).not.toBeNull();
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('后端连接');
    await click('通知设置');
    expect(button('开启通知与推送')).toBeTruthy();
  });

  it.each(['web-push', 'unified-push'])('%s 使用对应平台入口，不自动迁移已有配置', async (transport) => {
    const save = vi.mocked(ActiveMsgStore.saveGlobalConfig);
    save.mockClear();
    client.getGlobalConfig.mockResolvedValue({ ...connected, pushMode: 'web-push' });
    client.getPushStatus.mockResolvedValue({
      ...subscribedPush, transport, hasSubscription: false,
      needsDistributor: transport === 'unified-push',
      detail: '测试用传输状态',
    });
    await render();
    await click('通知设置');
    const native = transport === 'unified-push';
    expect(button('系统推送')?.disabled).toBe(native);
    expect(button('第三方推送 App')).toBeTruthy();
    expect(button(native ? '连接 ntfy 并开启通知' : '开启通知与推送')).toBeTruthy();
    expect(host.textContent).toContain('测试用传输状态');
    expect(Boolean(host.querySelector('a[href="https://docs.ntfy.sh/subscribe/phone/"]'))).toBe(native);
    expect(save.mock.calls.some(([updates]) => 'pushMode' in updates || 'thirdPartyPush' in updates)).toBe(false);

    await click('第三方推送 App');
    if (native) {
      expect(save.mock.calls.some(([updates]) => 'pushMode' in updates)).toBe(false);
      const selector = host.querySelector<HTMLSelectElement>('select')!;
      await act(async () => { selector.value = 'wxpusher'; selector.dispatchEvent(new Event('change', { bubbles: true })); });
    }
    expect(host.textContent).toContain('WxPusher（推荐）');
    expect(host.textContent).toContain('Bark（支持角色头像）');
    expect(host.textContent).toContain('MeoW（纯血鸿蒙备用）');
    expect(button('保存并登记推送')).toBeTruthy();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      pushMode: 'third-party', thirdPartyPush: { provider: 'wxpusher', token: '' },
    }));
  });

  it('打开已有第三方配置不覆盖服务商或凭据', async () => {
    const save = vi.mocked(ActiveMsgStore.saveGlobalConfig);
    save.mockClear();
    client.getGlobalConfig.mockResolvedValue({
      ...connected, pushMode: 'third-party', thirdPartyPush: { provider: 'bark', token: 'fixture-key' },
    });
    client.getPushStatus.mockResolvedValue({ ...subscribedPush, transport: 'third-party', hasSubscription: false });
    await render();
    await click('通知设置');
    expect(readApiSecret(host.querySelector<HTMLInputElement>('button[aria-label*="AbCdEfGh"]')!)).toBe('fixture-key');
    expect(save.mock.calls.some(([updates]) => 'pushMode' in updates || 'thirdPartyPush' in updates)).toBe(false);
  });

  it('网页查看 ntfy 自动连接说明不覆盖现有凭据或登记新订阅', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...connected, pushMode: 'third-party', thirdPartyPush: { provider: 'bark', token: 'keep-existing-key' } });
    client.getPushStatus.mockResolvedValue({ ...subscribedPush, transport: 'third-party' });
    await render(); await click('通知设置');
    vi.mocked(ActiveMsgStore.saveGlobalConfig).mockClear();
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="ntfy（APK 自动连接）"]')!.click());
    expect(host.textContent).toContain('网页无法调用 App 的自动连接');
    expect(button('保存并登记推送')).toBeUndefined();
    expect(ActiveMsgStore.saveGlobalConfig).not.toHaveBeenCalled();
    expect(client.reconcilePushSubscription).not.toHaveBeenCalled();
  });

  it('引导说清云端生成不是秒回，最后单独一步讲角色设置，走完回到面板', async () => {
    client.getGlobalConfig.mockResolvedValue(connected);
    await render();
    await click('重新查看功能介绍');
    await click('开始配置');
    expect(host.textContent).toContain('后端已连接');
    await click('下一步');
    await click('下一步');
    expect(host.textContent).toContain('云端生成并非即时回复');
    expect(host.textContent).toContain('关闭 App 也不受影响');
    await click('下一步');
    expect(host.textContent).toContain('第 4 步，共 4 步');
    expect(host.textContent).toContain('为每个角色单独开启');
    expect(host.querySelector('input')).toBeNull();
    await click('完成');
    expect(host.textContent).toContain('重新查看功能介绍');
  });

  it('总开关暂停时打开面板不向 Worker 发任何探测请求，且保留已有连接配置', async () => {
    client.getCapabilities.mockClear();
    client.probeWorkerVersion.mockClear();
    client.probeInstantChatSupport.mockClear();
    client.getCronTriggerState.mockClear();
    client.getGlobalConfig.mockResolvedValue({
      ...connected,
      enabled: false,
      serverToken: 'saved-token',
    });
    await render();
    expect(host.textContent).toContain('主动消息 2.0 总开关 · 已暂停');
    expect(host.textContent).toContain('后端已暂停');
    expect(client.getCapabilities).not.toHaveBeenCalled();
    expect(client.probeWorkerVersion).not.toHaveBeenCalled();
    expect(client.probeInstantChatSupport).not.toHaveBeenCalled();
    expect(client.getCronTriggerState).not.toHaveBeenCalled();
    expect(fetchWorkerDiagnostics).not.toHaveBeenCalled();
    // 暂停保留连接字段，切换分区不触发网络探测。
    expect(host.querySelector<HTMLInputElement>('input[placeholder="https://amsg.你的账号.workers.dev"]')?.value)
      .toBe('https://worker.invalid');
    // 展开云端生成：暂停态只报总开关暂停，绝不误报「更新 Worker」或「Worker 过旧」。
    await click('云端生成');
    expect(host.textContent).toContain('总开关已暂停，当前聊天在本机生成');
    expect(host.textContent).not.toContain('点击上方的「更新 Worker」');
  });

  // 回归守卫：saveGlobalConfig 只做浅合并，改一个功能的开关时必须把整份 cloudGen 写回，
  // 只写 { cloudGen: { dream } } 会把日程、人格模拟已经关掉的开关冲回默认值。
  it('云端生成按功能的开关：改一项时整份 cloudGen 写回，别的功能原样保留', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...connected, cloudGen: { schedule: { enabled: false }, 'persona-sim': { notify: false } } });
    await render();
    await click('云端生成');
    expect(button('私聊云端生成')?.getAttribute('aria-checked')).toBe('true');
    expect(button('日程云端生成')?.getAttribute('aria-checked')).toBe('false');
    // 功能关着时「完成时通知」置灰，原值保留。
    expect((button('日程完成时通知') as HTMLButtonElement).disabled).toBe(true);
    expect(button('梦境完成时通知')?.getAttribute('aria-checked')).toBe('true');
    vi.mocked(ActiveMsgStore.saveGlobalConfig).mockClear();
    await click('梦境完成时通知');
    expect(ActiveMsgStore.saveGlobalConfig).toHaveBeenCalledWith({
      cloudGen: { schedule: { enabled: false }, 'persona-sim': { notify: false }, dream: { notify: false } },
    });
    expect(button('梦境完成时通知')?.getAttribute('aria-checked')).toBe('false');
    await click('日程云端生成');
    expect(ActiveMsgStore.saveGlobalConfig).toHaveBeenLastCalledWith({
      cloudGen: { schedule: { enabled: true }, 'persona-sim': { notify: false }, dream: { notify: false } },
    });
  });

  it('记忆整理合成一行，默认开，没有完成时通知；关掉即落盘', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...connected, cloudGen: { date: { enabled: false } } });
    await render(true, 'overview');
    expect(button('记忆整理云端生成')?.getAttribute('aria-checked')).toBe('true');
    expect(button('记忆整理完成时通知')).toBeFalsy();
    expect(host.textContent).toContain('包含记忆提取、事件盒整合、认知消化和门牌整理，关闭后在本机进行。');
    vi.mocked(ActiveMsgStore.saveGlobalConfig).mockClear();
    await click('记忆整理云端生成');
    expect(ActiveMsgStore.saveGlobalConfig).toHaveBeenCalledWith({ cloudGen: { date: { enabled: false }, memory: { enabled: false } } });
    expect(button('记忆整理云端生成')?.getAttribute('aria-checked')).toBe('false');
  });

  it('Worker 不认识记忆整理里的一项：能力表标红；关掉这一行就不再要求', async () => {
    vi.mocked(fetchWorkerDiagnostics).mockResolvedValue({
      reachable: true,
      report: {
        config: { ok: true, missing: [], message: '配置齐全', warnings: [] },
        storage: { reachable: true, schemaReady: true, missingTables: [], missingColumns: [], pushSubscriptionRegistered: true },
        tick: 'healthy',
        server: { version: '2.6.0-next.36', featureCount: 27 },
      },
    } as never);
    client.getCapabilities.mockRejectedValueOnce(new Error('没问到，不判过旧'));
    client.probeCloudGenSupportDetailed.mockImplementation(async (purpose) => purpose === 'memory-digest' ? 'unsupported' : 'supported');
    client.getGlobalConfig.mockResolvedValue({ ...connected, instantChatEnabled: false }); // 私聊那行另有自己的版本提示
    await render(true, 'overview');
    await vi.waitFor(() => expect(host.textContent).toContain('后台版本暂不支持，需要更新'));
    await click('记忆整理云端生成');
    expect(host.textContent).not.toContain('后台版本暂不支持，需要更新');
    client.probeCloudGenSupportDetailed.mockImplementation(async () => 'supported');
  });

  it('选过「本功能不再提醒」的功能下面才有「恢复云端生成提醒」，点了只恢复那一项', async () => {
    localStorage.setItem('amsg2_cloud_gen_hint_off_v1', JSON.stringify(['dream', 'schedule']));
    client.getGlobalConfig.mockResolvedValue(connected);
    await render();
    await click('云端生成');
    const restoreButtons = () => Array.from(host.querySelectorAll('button')).filter((item) => item.textContent === '恢复云端生成提醒');
    expect(restoreButtons()).toHaveLength(2);
    await act(async () => { restoreButtons()[1].click(); });
    expect(JSON.parse(localStorage.getItem('amsg2_cloud_gen_hint_off_v1') || '[]')).toEqual(['schedule']);
    expect(restoreButtons()).toHaveLength(1);
    localStorage.clear();
  });

  it('功能总览的云端生成卡片：私聊开关就是即时对话开关，能力表多一行云端生成', async () => {
    client.getGlobalConfig.mockResolvedValue({ ...connected, instantChatEnabled: false });
    await render(true, 'overview');
    expect(host.querySelector('[aria-label="即时对话总开关"]')).toBeNull();
    expect(button('私聊云端生成')?.getAttribute('aria-checked')).toBe('false');
    expect(button('人格模拟云端生成')?.getAttribute('aria-checked')).toBe('true');
    expect(button('见面云端生成')?.getAttribute('aria-checked')).toBe('true');
    expect(button('见面完成时通知')?.getAttribute('aria-checked')).toBe('true');
    expect(host.textContent).toContain('云端生成（日程 / 人格模拟 / 梦境 / 见面 / 哔哔 / 查手机 / 记忆整理）');
    expect(host.textContent).not.toContain('即时对话总开关');
  });
});
