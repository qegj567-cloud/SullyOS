// @vitest-environment jsdom
// 权限清单里的快捷方式，和应用管理里「供角色使用」一块：列哪几组开关、文字按纯文字显示、状态的可见对象与清除。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { setGrants, readStatus, clearStatus } = vi.hoisted(() => ({ setGrants: vi.fn(), readStatus: vi.fn(), clearStatus: vi.fn() }));
vi.mock('../../context/OSContext', () => ({
  useOS: () => ({ characters: [{ id: 'c1', name: '角色甲' }, { id: 'c2', name: '角色乙' }], groups: [{ id: 'g1', name: '群一' }], addToast: vi.fn() }),
}));
vi.mock('./installed', async (original) => ({ ...(await original<object>()), setCustomAppGrants: setGrants }));
vi.mock('./shortcuts', async (original) => ({ ...(await original<object>()), readCustomAppStatus: readStatus, clearCustomAppStatus: clearStatus }));

import CustomAppGrants from '../../components/customApps/CustomAppGrants';
import CustomAppPermissions from '../../components/customApps/CustomAppPermissions';
import type { CustomAppSummary } from './installed';
import type { CustomAppShortcut } from './types';

let root: Root;
let host: HTMLDivElement;
const render = (element: React.ReactElement) => act(async () => { root.render(element); });
const click = (element: Element) => act(async () => { (element as HTMLElement).click(); });
const switches = () => [...host.querySelectorAll('[role="switch"]')].map((item) => `${item.getAttribute('aria-label')}=${item.getAttribute('aria-checked')}`);
const button = (text: string) => [...host.querySelectorAll('button')].find((item) => item.textContent === text)!;

const shortcut: CustomAppShortcut = {
  id: 'log', label: '<b>记录心情</b>', description: '<img src=x onerror=alert(1)>', scenes: ['chat.private', 'group.groupChat'], params: [{ name: 'mood', label: '<i>心情</i>' }],
};
const showApp = (patch: Partial<CustomAppSummary>) => render(React.createElement(CustomAppGrants, {
  app: {
    id: 'test.mood', name: '小明的心情', source: 'reviewed', permissions: ['characters', 'status'], modelPurposes: [], writePurposes: [], secrets: [], shortcuts: [shortcut], modelLimits: {},
    grants: { characters: ['c1', 'gone'], shortcutCharacters: ['c1'] }, ...patch,
  } as CustomAppSummary,
  run: async (action) => { await action(); return true; },
  requestConfirm: async () => { throw new Error('开关和清除都不弹确认'); },
}));

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  readStatus.mockResolvedValue({ characters: {} });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
});

it('权限清单列出快捷方式的名称、说明、场合和参数，全部按纯文字显示；没申请权限也列', async () => {
  await render(React.createElement(CustomAppPermissions, { permissions: [], modelPurposes: [], shortcuts: [{ ...shortcut, scenes: ['group.groupChat'] }] }));
  for (const text of ['向角色提供快捷方式', '<b>记录心情</b>', '群聊', '<img src=x onerror=alert(1)>', '参数：<i>心情</i>']) expect(host.textContent).toContain(text);
  expect(host.textContent).not.toContain('仅使用自身的存储');
  expect(host.querySelector('b, i, img')).toBeNull();
});

it('私聊只列挑过、还在的角色，群聊列全部的群；开关写进授权', async () => {
  await showApp({});
  expect(switches()).toEqual(['私聊 角色甲=true', '群聊 群一=false']);
  await click(host.querySelector('[aria-label="群聊 群一"]')!);
  expect(setGrants).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'test.mood' }), { characters: ['c1', 'gone'], shortcutCharacters: ['c1'], shortcutGroups: ['g1'] });
  await click(host.querySelector('[aria-label="私聊 角色甲"]')!);
  expect(setGrants).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'test.mood' }), { characters: ['c1', 'gone'], shortcutCharacters: [] });
});

it('不支持的场合不列；只申请了状态的两组都列；什么都没登记的没有这一块', async () => {
  const groupOnly = { ...shortcut, scenes: ['group.groupChat' as const] };
  await showApp({ permissions: ['characters'], shortcuts: [groupOnly] });
  expect(switches()).toEqual(['群聊 群一=false']);
  await showApp({ permissions: ['characters'], shortcuts: [{ ...shortcut, scenes: ['chat.private'] }] });
  expect(switches()).toEqual(['私聊 角色甲=true']);
  await showApp({ shortcuts: [] });
  expect(switches()).toEqual(['私聊 角色甲=true', '群聊 群一=false']);
  // 没申请选择角色的挑不到角色，不列一组永远空着的私聊
  await showApp({ permissions: ['status'], shortcuts: [], grants: {} });
  expect(switches()).toEqual(['群聊 群一=false']);
  await showApp({ permissions: ['characters'], shortcuts: [] });
  expect(host.textContent).not.toContain('供角色使用');
});

it('状态原样列出、写明给谁看，逐段清除后重新读；未过审的标明不展示', async () => {
  readStatus.mockResolvedValue({ all: '<b>今天已打卡</b>', characters: { c1: '只给你', old: '旧的' } });
  await showApp({});
  for (const text of ['<b>今天已打卡</b>', '全部', '只给你', '旧的', '已删除的角色']) expect(host.textContent).toContain(text);
  expect(host.querySelector('b')).toBeNull();
  expect(host.textContent).not.toContain('不向角色展示');
  await click(button('清除'));
  expect(clearStatus).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'test.mood' }), undefined);
  expect(readStatus).toHaveBeenCalledTimes(2);
  await click([...host.querySelectorAll('button')].filter((item) => item.textContent === '清除')[1]);
  expect(clearStatus).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'test.mood' }), 'c1');

  await showApp({ source: 'file' });
  expect(host.textContent!.match(/不向角色展示/g)).toHaveLength(3);
});

it('状态读不出来：显示可以重试，原因记进日志', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = new Error('blocked');
  readStatus.mockRejectedValueOnce(error);
  await showApp({});
  expect(host.textContent).toContain('读取失败');
  expect(warn).toHaveBeenCalledWith(expect.any(String), error);
  await click(button('重试'));
  expect(host.textContent).toContain('暂无状态');
  warn.mockRestore();
});
