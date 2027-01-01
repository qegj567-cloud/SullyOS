// @vitest-environment jsdom
// 一次确认几位角色的几处界面：多选的角色选择器、列出每一位的调模型胶囊、逐笔列出的写入确认框。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../context/OSContext', () => ({ useOS: () => ({ characters: ['林一', '小满', '阿澈'].map((name, i) => ({ id: `c${i + 1}`, name })) }) }));

import CustomAppModelPill from '../../components/customApps/CustomAppModelPill';
import CustomAppPromptLayer from '../../components/customApps/CustomAppPromptLayer';
import { createCustomAppPromptUi } from './prompts';

const app = { id: 'test.many', name: '圣诞树', icon: '' };
let root: Root;
let host: HTMLDivElement;
let ui: ReturnType<typeof createCustomAppPromptUi>;
const find = (text: string) => [...host.querySelectorAll('button')].find((item) => item.textContent!.replace(/\s+/g, ' ').includes(text))!;
const click = async (...texts: string[]) => { for (const text of texts) await act(async () => { find(text).click(); }); };

beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  ui = createCustomAppPromptUi(app, vi.fn());
  await act(async () => { root.render(React.createElement(React.Fragment, null, React.createElement(CustomAppPromptLayer, { appId: app.id, unreviewed: true }), React.createElement(CustomAppModelPill))); });
});
afterEach(async () => {
  await act(async () => { ui.dispose(); root.unmount(); });
  host.remove();
});

it('多选：勾了才能选，按勾的先后给；顺带授权默认不勾，勾了一起带上', async () => {
  let result: unknown;
  await act(async () => { void ui.pickCharacters({ bundle: ['calendar.read'], offer: ['chat.read', 'memory.recall'] }).then((value) => { result = value; }); });
  expect(host.textContent).toContain('连同纪念日，将提供给此应用');
  expect(host.textContent).toContain('未经审核');
  expect([...host.querySelectorAll('[role="checkbox"]')].map((item) => item.getAttribute('aria-checked'))).toEqual(Array(5).fill('false'));
  expect(find('选择').disabled).toBe(true);
  await click('阿澈', '小满');
  await click('林一');
  await click('林一');
  await click('同时允许读取记忆');
  expect(find('小满').getAttribute('aria-checked')).toBe('true');
  await click('选择 2 位');
  expect(result).toEqual({ ids: ['c3', 'c2'], extra: ['memory.recall'] });
});

it('取消给 null；下一次打开从头勾，不留上一次的', async () => {
  const results: unknown[] = [];
  const ask = () => act(async () => { void ui.pickCharacters({ bundle: [], offer: ['chat.read'] }).then((value) => { results.push(value); }); });
  await ask();
  await click('林一', '同时允许读取最近的聊天');
  await click('取消');
  await ask();
  expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(0);
  await click('小满');
  await click('选择 1 位');
  expect(results).toEqual([null, { ids: ['c2'], extra: [] }]);
});

it('没有可以顺带授权的项：不画那一块，也不标未经审核', async () => {
  await act(async () => { void ui.pickCharacters({ bundle: [], offer: [] }); });
  expect(host.textContent).not.toContain('同时允许');
  expect(host.textContent).not.toContain('未经审核');
});

it('一批的胶囊列出每一位和总次数', async () => {
  let result: unknown;
  await act(async () => { void ui.confirmModel({ purpose: { id: 'note', label: '写一条留言', trigger: 'user' }, batch: ['c1', 'c2', 'c3'] }).then((value) => { result = value; }); });
  expect(host.textContent!.replace(/\s+/g, ' ')).toContain('以「林一」「小满」「阿澈」的身份各调用一次，共 3 次');
  expect(find('同意本次')).toBeUndefined();
  await click('同意 3 次');
  expect(result).toBe('once');
});

it('一次写几笔：逐笔列出写给谁和原文，一次放行；只有一笔时不编号', async () => {
  const purpose = { id: 'note', label: '记入记忆', target: 'memory.daily' as const, trigger: 'user' as const };
  let result: unknown;
  await act(async () => { void ui.confirmWrite({ purpose, items: [{ characterId: 'c1', text: '甲的那句' }, { characterId: 'c2', text: '<b>乙</b>' }], canSkip: false }).then((value) => { result = value; }); });
  expect(host.textContent).toContain('共 2 笔');
  const rows = [...host.querySelectorAll('pre')];
  expect(rows.map((row) => row.textContent)).toEqual(['甲的那句', '<b>乙</b>']);
  expect(rows.map((row) => row.parentElement!.querySelector('p')!.textContent)).toEqual([expect.stringMatching(/^1\. .*林一/), expect.stringMatching(/^2\. .*小满/)]);
  await click('允许 2 笔');
  expect(result).toBe('allow');
  await act(async () => { void ui.confirmWrite({ purpose, items: [{ characterId: 'c1', text: '一句' }], canSkip: false }); });
  expect(host.textContent).not.toMatch(/共 1 笔|1\. /);
  expect(find('允许').textContent).toBe('允许');
});
