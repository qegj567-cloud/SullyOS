// @vitest-environment jsdom
// 「上次的授权」画在两处：应用管理的详情页、启动前问必需权限的弹窗。写了什么、什么时候不画、点了回什么。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { os, trackEvent, createHost } = vi.hoisted(() => ({
  os: {
    characters: [{ id: 'c1', name: '林一' }], groups: [{ id: 'g1', name: '夜谈群' }], addToast: vi.fn(), theme: {}, updateTheme: vi.fn(), openCustomApp: vi.fn(),
    closeApp: vi.fn(), openApp: vi.fn(), consumeAppManagerFocus: vi.fn(), appManagerFocusId: 'test.held',
  },
  trackEvent: vi.fn(),
  createHost: vi.fn((_options: any) => ({})),
}));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));
vi.mock('../analytics', async (original) => ({ ...(await original<object>()), trackEvent }));
vi.mock('./hostApi', async (original) => ({ ...(await original<object>()), createCustomAppHost: createHost }));
vi.mock('./hostBridge', async (original) => ({ ...(await original<object>()), startCustomAppSession: () => ({ dispose: () => undefined }) }));
vi.mock('../../components/launcher/widgetData', async (original) => ({ ...(await original<object>()), ...({ useOpenCharacterChat: () => () => undefined }) }));

import AppManagerApp from '../../apps/AppManagerApp';
import CustomAppHeldGrants, { HELD_GRANTS_REFUSED_TEXT } from '../../components/customApps/CustomAppHeldGrants';
import CustomAppPromptLayer from '../../components/customApps/CustomAppPromptLayer';
import CustomAppSandbox from '../../components/customApps/CustomAppSandbox';
import { DB } from '../db';
import { RESTORE_HELD_GRANTS } from './hostApi';
import { loadInstalledCustomApps, setCustomAppDisabled, uninstallCustomApp } from './installed';
import { createCustomAppPromptUi } from './prompts';
import { CUSTOM_APP_REVIEW_LIST_KEY } from './reviewList';
import type { InstalledCustomApp } from './types';

const [OLD, NOW, ALICE, MALLORY] = ['1', '2', 'a', 'b'].map((letter) => letter.repeat(64));
const app = { id: 'test.held', name: '圣诞树', icon: '' };
const installed: InstalledCustomApp = {
  id: app.id, code: '', icon: '', source: 'reviewed', fingerprint: NOW, installedAt: 1, updatedAt: 1, disabled: false,
  manifest: {
    id: app.id, name: app.name, version: '2.0.0', author: '小明', description: '', api: 4, permissions: ['characters', 'user.profile', 'chat.read', 'model', 'speech', 'write', 'network'],
    modelPurposes: [{ id: 'talk', label: '聊两句', trigger: 'user' }, { id: 'read', label: '朗读留言', trigger: 'user', kind: 'speech' }],
    writePurposes: [{ id: 'say', label: '发消息', target: 'chat.text', as: 'character', trigger: 'user' }],
  },
  heldGrants: {
    from: [OLD],
    grants: {
      characters: ['c1', 'gone'], chatRead: ['c1'], userProfile: true, modelNoAsk: true, writeNoAsk: ['say|c1'], mediaNoAsk: ['read|c1'],
      networkHosts: ['api.example.com'], shortcutCharacters: ['c1'], shortcutGroups: ['g1'],
    },
  },
};
const owners = (value: Record<string, string>) => localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify({ v: 1, reviewed: [NOW], restricted: {}, revoked: {}, owners: value }));

let root: Root;
let host: HTMLDivElement;
const render = (element: React.ReactElement) => act(async () => { root.render(element); });
const button = (text: string) => [...host.querySelectorAll('button')].find((item) => item.textContent === text);
const click = (text: string) => act(async () => { button(text)!.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
const WARNING = '无法确认此版本与更新前的版本出自同一作者';

beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await loadInstalledCustomApps();
  await DB.saveCustomApp(installed);
  // 借一次改设置让列表跟上刚放进库里的这一行
  await setCustomAppDisabled(app.id, false);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); await uninstallCustomApp(app.id); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const card = () => React.createElement(CustomAppHeldGrants, { appId: app.id }, React.createElement('button', null, '沿用'));

it('逐项写明沿用会恢复什么：角色、资料、各种不再询问、主机和供角色使用的开关', async () => {
  await render(card());
  expect([...host.querySelectorAll('li')].map((item) => [...item.querySelectorAll('p')].map((line) => line.textContent))).toEqual([
    ['你的名字和人设'],
    ['林一', '另可读取最近聊天'],
    ['已删除的角色'],
    ['发消息', '写入不再询问 · 林一'],
    ['朗读留言', '语音合成不再提醒 · 林一'],
    ['api.example.com', '允许连接'],
    ['调用模型', '不再询问，直接消耗你的 API 额度'],
    ['林一', '供角色使用 · 私聊'],
    ['夜谈群', '供角色使用 · 群聊'],
  ]);
  expect(button('沿用')).toBeTruthy();
});

it('作者确认不了才写那一句；确认是另一位作者的，连按钮整块不画', async () => {
  await render(card());
  expect(host.textContent).toContain(WARNING);
  owners({ [OLD]: ALICE, [NOW]: ALICE });
  await render(card());
  expect(host.textContent).toContain('上次的授权');
  expect(host.textContent).not.toContain(WARNING);
  owners({ [OLD]: ALICE, [NOW]: MALLORY });
  await render(card());
  expect(host.innerHTML).toBe('');
});

it('启动前的弹窗：能沿用时才有这一块，点了回沿用；原来的允许、挑角色照常', async () => {
  const ui = createCustomAppPromptUi(app, () => undefined);
  await render(React.createElement(CustomAppPromptLayer, { appId: app.id, unreviewed: false }));
  /** act 里不能直接返回还没答的 promise，包一层。 */
  const open = async <T,>(run: () => Promise<T>) => { const box: { answer?: Promise<T> } = {}; await act(async () => { box.answer = run(); }); return box as { answer: Promise<T> }; };

  const grant = await open(() => ui.confirmGrant({ permission: 'user.profile' }, true, true));
  expect(host.textContent).toContain('上次的授权');
  await click('沿用上次的授权');
  await expect(grant.answer).resolves.toBe(RESTORE_HELD_GRANTS);

  const pick = await open(() => ui.pickCharacter({ bundle: ['chat.read'], required: true, restorable: true }));
  await click('沿用上次的授权');
  await expect(pick.answer).resolves.toBe(RESTORE_HELD_GRANTS);

  const plain = await open(() => ui.confirmGrant({ permission: 'user.profile' }, true));
  expect(button('沿用上次的授权')).toBeUndefined();
  await click('允许');
  await expect(plain.answer).resolves.toBe(true);
  await act(async () => { ui.dispose(); });
});

const heldEvents = () => trackEvent.mock.calls.filter(([name]) => name === '自定义 App 上次的授权').map(([, data]) => data);

it('应用管理：沿用恢复并记一次，不沿用删掉并记一次', async () => {
  await render(React.createElement(AppManagerApp));
  await click('沿用');
  expect((await DB.getCustomApp(app.id))!).toMatchObject({ grants: installed.heldGrants!.grants });
  expect(host.textContent).not.toContain('上次的授权');
  expect(heldEvents()).toEqual([{ 答复: '沿用', 位置: '应用管理' }]);
  await act(async () => { root.unmount(); });

  await DB.saveCustomApp(installed);
  await setCustomAppDisabled(app.id, false);
  root = createRoot(host);
  await render(React.createElement(AppManagerApp));
  await click('不沿用');
  const row = (await DB.getCustomApp(app.id))!;
  expect([row.grants, row.heldGrants]).toEqual([undefined, undefined]);
  expect(heldEvents().at(-1)).toEqual({ 答复: '不沿用', 位置: '应用管理' });
});

it('应用管理：点沿用时名单刚变成另一位作者，说明原因、不记沿用、那一块收起', async () => {
  await render(React.createElement(AppManagerApp));
  owners({ [OLD]: ALICE, [NOW]: MALLORY });
  await click('沿用');
  expect(os.addToast).toHaveBeenCalledWith(HELD_GRANTS_REFUSED_TEXT, 'info');
  expect(heldEvents()).toEqual([]);
  expect((await DB.getCustomApp(app.id))!.grants).toBeUndefined();
  expect(host.textContent).not.toContain('上次的授权');
});

it('运行页：列表里和要运行的是同一个包才用列表里的授权；启动前沿用被拒时同样说明原因', async () => {
  const start = async (row: InstalledCustomApp) => {
    createHost.mockClear();
    await render(React.createElement(CustomAppSandbox, {
      key: String(Math.random()), app: row, launch: { source: 'launcher' }, onStopped: () => undefined, onLog: () => undefined, onRequiredDenied: () => undefined, onMenu: () => undefined, onMenuAnchor: () => undefined,
    }));
    await act(async () => { host.querySelector('iframe')!.dispatchEvent(new Event('load')); });
    return createHost.mock.calls[0][0];
  };
  // 库里已经是别处换上的另一个包，这一页的列表还没跟上
  const replaced = await start({ ...installed, fingerprint: 'f'.repeat(64), grants: { userProfile: true }, heldGrants: undefined });
  expect(replaced.grants).toEqual({ userProfile: true });
  expect(replaced.restoreHeldGrants).toBeUndefined();

  const same = await start({ ...installed, grants: { userProfile: true } });
  expect(same.grants).toEqual({});
  owners({ [OLD]: ALICE, [NOW]: MALLORY });
  await expect(same.restoreHeldGrants()).resolves.toBeNull();
  expect(os.addToast).toHaveBeenCalledWith(HELD_GRANTS_REFUSED_TEXT, 'info');
  expect(heldEvents()).toEqual([]);
});
