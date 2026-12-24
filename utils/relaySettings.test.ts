// @vitest-environment jsdom
// 回归守卫：升级前只为 2.0 开过中转的人，打开其他功能前必须再看一次提醒；读过一次后不再弹。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ config: {} as Record<string, any> }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: {
  getGlobalConfig: async () => store.config,
  saveGlobalConfig: async (patch: object) => (store.config = { ...store.config, ...patch }),
} }));
const deployment = vi.hoisted(() => ({ source: 'official' }));
vi.mock('./deploymentSource', async (importOriginal) => ({
  ...await importOriginal<typeof import('./deploymentSource')>(), detectDeploymentSource: async () => deployment.source,
}));
const track = vi.hoisted(() => vi.fn());
vi.mock('./analytics', async (importOriginal) => ({ ...await importOriginal<typeof import('./analytics')>(), trackEvent: track }));
const ios = vi.hoisted(() => ({ on: false }));
vi.mock('./iosPackage', () => ({ get IS_IOS_PACKAGE() { return ios.on; }, get IS_PACKAGED_APP() { return ios.on; }, packageHas: () => !ios.on }));

import RelaySettingsSection from '../components/settings/RelaySettings';
import { checkRelayDeployment, RELAY_CONSENT_VERSION } from './amsgRelay';
import { relaySeesText } from './relayFeatures';

let host: HTMLElement; let root: Root;
const render = async () => { await act(async () => { root.render(React.createElement(RelaySettingsSection)); }); };
const toggle = (label: string) => host.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${label}"]`);
const flip = (label: string) => act(async () => { toggle(label)!.click(); });
const button = (text: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.startsWith(text));
const confirm = async () => {
  for (let i = 0; i < 5; i += 1) await act(async () => { vi.advanceTimersByTime(1000); });
  await act(async () => { button('我已了解，打开')!.click(); });
};

beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ last30: { up: 1024, down: 2048, requests: 3 }, proxy: { last30: { up: 4096, down: 8192, requests: 7 } } }))));
  store.config = { userId: '', workerUrl: '' }; ios.on = false; deployment.source = 'official'; track.mockClear();
  await checkRelayDeployment();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('新用户全部默认关；第一次打开任意一项弹一次提醒，之后开别的不再弹', async () => {
  await render();
  expect([...host.querySelectorAll('[role="switch"]')].map(item => item.getAttribute('aria-checked'))).toEqual(Array(5).fill('false'));
  await flip('小红书');
  expect(host.textContent).toContain('技术上可以看到经过的全部内容');
  expect(host.textContent).toContain('点单的 token 和订单；小红书、网易云的登录 Cookie；搜索词、链接');
  expect(button('我已了解，打开')!.disabled).toBe(true);
  expect(store.config.relayFeatures).toBeUndefined();
  await act(async () => { button('暂不打开')!.click(); });
  expect(store.config.relayConsentVersion).toBeUndefined();
  expect(toggle('小红书')!.getAttribute('aria-checked')).toBe('false');

  await flip('小红书'); await confirm();
  expect(store.config).toMatchObject({ relayFeatures: { xhs: true }, relayConsentVersion: 1 });
  expect(store.config.useRelay).toBeUndefined();
  await flip('网易云音乐');
  expect(host.textContent).not.toContain('技术上可以看到经过的全部内容');
  expect(store.config.relayFeatures).toEqual({ xhs: true, music: true });
  await flip('小红书');
  expect(store.config.relayFeatures).toEqual({ xhs: false, music: true });
});

it('已经为 2.0 开着中转的人只有 2.0 那项是开的，再开别的要先看提醒；令牌沿用，两笔用量都显示', async () => {
  store.config = { userId: 'u', workerUrl: 'https://a.example.workers.dev', useRelay: true, relayToken: 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE' };
  await render();
  expect([...host.querySelectorAll('[role="switch"][aria-checked="true"]')].map(item => item.getAttribute('aria-label'))).toEqual(['主动消息 2.0']);
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(host.textContent).toContain('3 次请求');
  expect(host.textContent).toContain('其他功能：上传 4.0 KB · 下载 8.0 KB · 7 次请求');
  await flip('瑞幸、麦当劳点单');
  expect(store.config.relayFeatures).toBeUndefined();
  await confirm();
  expect(store.config).toMatchObject({ useRelay: true, relayFeatures: { ordering: true }, relayConsentVersion: 1 });
  expect(JSON.stringify(track.mock.calls)).not.toContain('abcdefghij');
});

it('非官方版本不能开；iOS 包不列它没有的小红书和网易云', async () => {
  deployment.source = 'unofficial'; await checkRelayDeployment(); ios.on = true;
  await render();
  expect(toggle('小红书')).toBeNull(); expect(toggle('网易云音乐')).toBeNull();
  expect(toggle('搜索与笔记')!.disabled).toBe(true);
  expect(host.textContent).toContain('非官方版本不能使用官方中转');
});

it('iOS 包的提醒正文不提小红书和网易云，确认后记的版本不变', async () => {
  ios.on = true;
  await render();
  await flip('瑞幸、麦当劳点单');
  expect(host.textContent).toContain('点单的 token 和订单；搜索词、链接');
  expect(host.textContent).not.toMatch(/小红书|网易云|Cookie/);
  await confirm();
  expect(store.config).toMatchObject({ relayFeatures: { ordering: true }, relayConsentVersion: 1 });
});

// 读过提醒的人不会再看一遍：中转能看到的范围变大时，这句和 RELAY_CONSENT_VERSION 一起改
it('提醒里能看到的范围和提醒版本绑在一起', () => {
  expect([relaySeesText(), RELAY_CONSENT_VERSION]).toEqual(['主动消息 2.0 的聊天、提示词、API Key 和后端密钥；点单的 token 和订单；小红书、网易云的登录 Cookie；搜索词、链接，以及 Notion、飞书的密钥和笔记', 1]);
});
