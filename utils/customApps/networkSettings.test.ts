// @vitest-environment jsdom
// 应用管理里联网的几处：权限清单、收回主机、填改删密钥、联网代理的保存门槛和一键部署的几条分支。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { addToast, deploy, probe, setGrants, setSecret } = vi.hoisted(() => ({ addToast: vi.fn(), deploy: vi.fn(), probe: vi.fn(async () => 'ok'), setGrants: vi.fn(), setSecret: vi.fn() }));
vi.mock('../../context/OSContext', () => ({ useOS: () => ({ characters: [], addToast }) }));
vi.mock('./proxyDeploy', () => ({ deployNetworkProxy: deploy }));
vi.mock('./networkSend', () => ({ probeCustomAppProxy: probe }));
vi.mock('./installed', async (original) => ({ ...(await original<object>()), setCustomAppGrants: setGrants, setCustomAppSecret: setSecret }));

import CustomAppGrants from '../../components/customApps/CustomAppGrants';
import CustomAppNetworkProxy from '../../components/customApps/CustomAppNetworkProxy';
import CustomAppPermissions from '../../components/customApps/CustomAppPermissions';
import type { CustomAppSummary } from './installed';
import { readCustomAppProxySettings, saveCustomAppProxySettings } from './networkProxy';

let root: Root;
let host: HTMLDivElement;
const button = (text: string) => [...document.querySelectorAll('button')].find((item) => item.textContent === text) as HTMLButtonElement;
const labelled = (label: string) => host.querySelector(`[aria-label="${label}"]`) as HTMLElement;
const click = (element: HTMLElement) => act(async () => { element.click(); });
const type = (input: HTMLInputElement, value: string) => act(async () => {
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const blur = (input: HTMLElement) => act(async () => { input.blur(); });
/** 密钥框点开是单独的编辑弹窗，填好点「应用」。 */
const applySecret = async (label: string, value: string) => {
  await click(labelled(label));
  await type(document.querySelector('dialog input') as HTMLInputElement, value);
  await click(button('应用'));
};
const render = (element: React.ReactElement) => act(async () => { root.render(element); });

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.open = false; };
  vi.clearAllMocks();
  localStorage.clear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
});

const secret = { id: 'key', label: '天气服务的 Key', host: 'api.example.com' };

it('权限清单逐条列出请求的方法和地址模板、每把密钥发往哪里', async () => {
  await render(React.createElement(CustomAppPermissions, {
    permissions: ['network'], modelPurposes: [],
    requests: [{ id: 'today', label: '<b>查天气</b>', method: 'GET', url: 'https://api.example.com/v1?city={city}' }],
    secrets: [secret],
  }));
  for (const text of ['<b>查天气</b>', 'GET https://api.example.com/v1?city={city}', '天气服务的 Key', '发送至 api.example.com']) expect(host.textContent).toContain(text);
});

it('详情页：收回主机；密钥能填能改，框里不带旧值；删除要先确认', async () => {
  const requestConfirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const app = {
    id: 'test.net', name: '小明的天气', permissions: ['network'], modelPurposes: [], writePurposes: [], shortcuts: [], modelLimits: {},
    grants: { networkHosts: ['api.example.com', 'b.example.com'] },
    secrets: [{ ...secret, filled: true }, { id: 'two', label: '第二把', host: 'b.example.com', filled: false }],
  } as unknown as CustomAppSummary;
  const run = async (action: () => Promise<void>) => { await action(); return true; };
  await render(React.createElement(CustomAppGrants, { app, run, requestConfirm }));
  await click(button('收回'));
  expect(setGrants).toHaveBeenCalledWith(expect.objectContaining({ id: 'test.net' }), { networkHosts: ['b.example.com'] });

  await click(button('修改'));
  const input = host.querySelector('input') as HTMLInputElement;
  expect(input.value).toBe('');
  expect(host.textContent).toContain('仅发送至 api.example.com');
  expect(button('保存').disabled).toBe(true);
  await type(input, 'NEWKEY');
  await click(button('保存'));
  expect(setSecret).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'test.net' }), 'key', 'NEWKEY');
  expect(host.querySelector('input')).toBeNull();

  setSecret.mockClear();
  await click(button('删除'));
  expect(setSecret).not.toHaveBeenCalled();
  await click(button('删除'));
  expect(setSecret).toHaveBeenCalledWith(expect.objectContaining({ id: 'test.net' }), 'key', '');
});

it('联网代理：填了一半不写进设置，两项都填好才写，都清空就删掉', async () => {
  await render(React.createElement(CustomAppNetworkProxy));
  const url = labelled('代理 URL') as HTMLInputElement;
  await type(url, 'https://proxy.example.com/');
  await blur(url);
  expect(host.textContent).toContain('请填写代理密钥');
  expect(readCustomAppProxySettings()).toEqual({ url: '', key: '' });
  probe.mockResolvedValueOnce('old');
  await applySecret('代理密钥', 'PROXYKEY');
  expect(readCustomAppProxySettings()).toEqual({ url: 'https://proxy.example.com', key: 'PROXYKEY' });
  // 存下之后问一下代理：以前手动部署的旧版会跟随跳转，要告诉用户
  expect(probe).toHaveBeenCalledWith({ url: 'https://proxy.example.com', key: 'PROXYKEY' });
  expect(host.textContent).toContain('代理版本过旧，请重新部署');

  await type(url, 'proxy');
  await blur(url);
  expect(host.textContent).toContain('代理 URL 格式有误');
  expect(readCustomAppProxySettings().url).toBe('https://proxy.example.com');
  await type(url, '');
  await blur(url);
  await applySecret('代理密钥', '');
  expect(readCustomAppProxySettings()).toEqual({ url: '', key: '' });
});

it('一键部署：选账号、起子域名、成功后写进设置并清掉 Token；已有代理时先问一次', async () => {
  saveCustomAppProxySettings({ url: 'https://old.example.com', key: 'OLD' });
  deploy
    .mockResolvedValueOnce({ ok: false, code: 'ACCOUNT_AMBIGUOUS', message: '选一个', accounts: [{ id: 'a1', name: '账号一' }, { id: 'a2', name: '账号二' }] })
    .mockResolvedValueOnce({ ok: false, code: 'SUBDOMAIN_MISSING', message: '还没有子域名' })
    .mockResolvedValueOnce({ ok: false, code: 'SUBDOMAIN_TAKEN', message: '换一个再试' })
    .mockImplementationOnce(async (input: { onUploaded?: (deployed: { url: string; key: string }) => void }) => {
      input.onUploaded?.({ url: 'https://new.example.com', key: 'NEW' });
      return { ok: true, url: 'https://new.example.com', key: 'NEW' };
    });
  await render(React.createElement(CustomAppNetworkProxy));
  await applySecret('Cloudflare API Token', 'CFTOKEN');
  await click(button('开始部署'));
  expect(deploy).not.toHaveBeenCalled();
  await click(button('部署'));
  expect(button('开始部署').disabled).toBe(true);
  await click(button('账号二'));
  expect(host.textContent).toContain('还没有子域名');
  await type(labelled('workers.dev 子域名') as HTMLInputElement, 'xiaoming');
  await click(button('开始部署'));
  expect(host.textContent).toContain('换一个再试');
  await click(button('开始部署'));
  expect(deploy).toHaveBeenCalledTimes(4);
  expect(deploy.mock.calls.at(-1)![0]).toMatchObject({ token: 'CFTOKEN', accountId: 'a2', desiredSubdomain: 'xiaoming' });
  expect(readCustomAppProxySettings()).toEqual({ url: 'https://new.example.com', key: 'NEW' });
  expect(button('开始部署').disabled).toBe(true);
  expect(JSON.stringify(localStorage)).not.toContain('CFTOKEN');
});

it('一键部署：显示进度，取消后回到可以重新部署，不写设置、不报错', async () => {
  deploy.mockImplementation(({ onProgress, signal }) => new Promise((_, reject) => {
    onProgress({ step: 'upload', message: '上传代理…' });
    signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
  }));
  await render(React.createElement(CustomAppNetworkProxy));
  await applySecret('Cloudflare API Token', 'CFTOKEN');
  await click(button('开始部署'));
  expect(button('上传代理…').disabled).toBe(true);
  await click(button('取消'));
  expect(button('开始部署').disabled).toBe(false);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(readCustomAppProxySettings()).toEqual({ url: '', key: '' });
});

it('一键部署：脚本上传后才失败的，新地址和新密钥照样存下来', async () => {
  saveCustomAppProxySettings({ url: 'https://old.example.com', key: 'OLD' });
  deploy.mockImplementationOnce(async (input: { onUploaded?: (deployed: { url: string; key: string }) => void }) => {
    input.onUploaded?.({ url: 'https://new.example.com', key: 'NEW' });
    return { ok: false, code: 'NETWORK', message: '还访问不到' };
  });
  await render(React.createElement(CustomAppNetworkProxy));
  await applySecret('Cloudflare API Token', 'CFTOKEN');
  await click(button('开始部署'));
  await click(button('部署'));
  expect(host.textContent).toContain('还访问不到');
  expect(readCustomAppProxySettings()).toEqual({ url: 'https://new.example.com', key: 'NEW' });
});
