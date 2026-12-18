// @vitest-environment jsdom
import { openApiSecret, editApiText, applyApiSecret } from '../test/helpers/apiField';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ApiPreset } from '../types';
import ApiPresetEditorModal from '../components/settings/ApiPresetEditorModal';
import { writeCachedModelsForEndpoint } from './apiSlots';
const os = vi.hoisted(() => ({ apiConfig: { baseUrl: 'https://demo.test/v1', apiKey: 'demo', model: 'one' }, apiPresets: [] as ApiPreset[], characters: [], addApiPreset: vi.fn(), updateApiPreset: vi.fn(), addToast: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
const trackPreset = vi.hoisted(() => vi.fn());
vi.mock('./apiSlotAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('./apiSlotAnalytics')>()), trackApiPresetAction: trackPreset }));
vi.mock('./apiSlotSync', () => ({ collectPresetUsageSummary: async () => ({ totalCount: 0, currentSpaceLabels: [], otherSpacesCount: 0 }) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
beforeEach(async () => {
 vi.useFakeTimers(); trackPreset.mockClear(); os.updateApiPreset.mockClear(); os.addApiPreset.mockClear(); os.apiPresets = []; localStorage.clear();
 writeCachedModelsForEndpoint(os.apiConfig, ['one', 'two']);
 host=document.createElement('div'); document.body.append(host);root=createRoot(host);
 await act(async()=>root.render(React.createElement(ApiPresetEditorModal,{isOpen:true,mode:'edit',preset:{id:'demo',name:'示例',config:os.apiConfig},onClose:()=>{}})));
});
afterEach(()=>{act(()=>root.unmount());host.remove();vi.useRealTimers();});
async function openModels() {
 await act(async () => (host.querySelector('button[aria-label="模型"]') as HTMLButtonElement).click());
 return host.querySelector('dialog[aria-label="选择模型"][open]') as HTMLDialogElement;
}
async function typeInto(input: HTMLInputElement, value: string) {
 editApiText(input, value);
}
it('后台回填密钥后，切离内联表单也不能把它写回预设', async () => {
 await act(async () => root.render(React.createElement(ApiPresetEditorModal, {
  inline: true, isOpen: true, mode: 'edit', preset: { id: 'demo', name: '示例', config: os.apiConfig }, onClose: () => {},
 })));
 const target = host.querySelector<HTMLInputElement>('input[type="password"]');
 expect(target).toBeNull();
 const editor = openApiSecret(host.querySelector('[data-api-secret]')!);
 editApiText(editor.querySelector('input')!, 'autofilled-fixture');
 expect(os.updateApiPreset).not.toHaveBeenCalled();
 await act(async () => root.render(null));
 expect(os.updateApiPreset).not.toHaveBeenCalled();
});
it('筛选仅更新列表，点选后保存模型，成功反馈短暂显示',async()=>{
 const dialog = await openModels();
 await typeInto(dialog.querySelector('input[aria-label="搜索模型"]')!, 'TW');
 expect(dialog.querySelector('button[title="one"]')).toBeNull();
 expect(os.updateApiPreset).not.toHaveBeenCalled();
 await act(async () => (dialog.querySelector('button[title="two"]') as HTMLButtonElement).click());
 expect(host.contains(dialog)).toBe(false);
 expect(os.updateApiPreset).toHaveBeenCalledWith('demo','示例',expect.objectContaining({model:'two'}),'');
 expect(host.textContent).toContain('修改成功！');
 expect(host.textContent).not.toContain('存为新预设');
 await act(async()=>vi.advanceTimersByTime(1500));
 expect(host.textContent).not.toContain('修改成功！');
});
it('一次编辑里多次自动保存，「修改同步」只计一次', async () => {
 for (const model of ['two', 'one']) {
  const dialog = await openModels();
  await act(async () => (dialog.querySelector(`button[title="${model}"]`) as HTMLButtonElement).click());
 }
 expect(os.updateApiPreset).toHaveBeenCalledTimes(2);
 expect(trackPreset).toHaveBeenCalledTimes(1);
 expect(trackPreset).toHaveBeenCalledWith({ source: '业务面板', action: '修改同步' });
});
it('无效草稿不保存，也不显示修改成功',async()=>{
 const input=host.querySelector('input[aria-label="预设名称"]') as HTMLInputElement;
 await act(async()=>{input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'');input.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>{input.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));vi.advanceTimersByTime(650);});
 expect(os.updateApiPreset).not.toHaveBeenCalled();expect(host.textContent).not.toContain('修改成功！');
});

it('新建时沿用预设只填新草稿，创建后保存新条目，不修改来源', async () => {
 const source = { id: 'source', name: '来源', group: '常用', config: { ...os.apiConfig, model: 'source-model', temperature: 0.4 } };
 os.apiPresets = [source];
 await act(async () => root.render(React.createElement(ApiPresetEditorModal, { isOpen: true, mode: 'create', onClose: () => {} })));
 await act(async () => (host.querySelector('.api-preset-trigger') as HTMLButtonElement).click());
 await act(async () => (host.querySelector('.api-preset-row button') as HTMLButtonElement).click());
 expect((host.querySelector('[aria-label="预设名称"]') as HTMLInputElement).value).toBe('来源 副本');
 expect(host.querySelector('button[aria-label="模型"]')?.textContent).toBe('source-model');
 expect(os.updateApiPreset).not.toHaveBeenCalled(); expect(os.addApiPreset).not.toHaveBeenCalled();
 await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent?.trim() === '创建并选用')!.click());
 expect(os.addApiPreset).toHaveBeenCalledWith('来源 副本', expect.objectContaining(source.config), '常用');
 expect(os.addApiPreset.mock.calls[0][1].presetId).toBeUndefined();
 expect(source.config.model).toBe('source-model');
});

it('内联识图测试沿用专用测试器，不改成聊天测试', async () => {
 const runner = vi.fn(async () => '识图连接成功');
 await act(async () => root.render(React.createElement(ApiPresetEditorModal, { inline: true, isOpen: true, mode: 'edit', preset: { id: 'demo', name: '示例', config: os.apiConfig }, testSlotName: '独立识图', customTestRunner: runner, onClose: () => {} })));
 await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent?.trim() === '测试连接')!.click());
 expect(runner).toHaveBeenCalledWith(expect.objectContaining(os.apiConfig));
 expect(host.querySelector('[data-api-test-tone="success"]')?.textContent).toContain('识图连接成功');
});
it('切换离开内联表单时提交合法草稿，清除延时任务', async () => {
 await act(async () => root.render(React.createElement(ApiPresetEditorModal, { inline: true, isOpen: true, mode: 'edit', preset: { id: 'demo', name: '示例', config: os.apiConfig }, onClose: () => {} })));
 const input = host.querySelector('[data-api-field="base-url"] input') as HTMLInputElement;
 await act(async () => { input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'https://changed.test/v1'); input.dispatchEvent(new Event('input',{bubbles:true})); });
 await act(async () => root.render(null));
 expect(os.updateApiPreset).toHaveBeenCalledTimes(1);
 expect(os.updateApiPreset).toHaveBeenCalledWith('demo','示例',expect.objectContaining({baseUrl:'https://changed.test/v1'}),'');
 await act(async () => vi.advanceTimersByTime(650));
 expect(os.updateApiPreset).toHaveBeenCalledTimes(1);
});

it.each([
 ['名称', 'input[aria-label="预设名称"]', '新名称'],
 ['分组', 'input[aria-label="预设分组"]', '新分组'],
 ['地址', '[data-api-field="base-url"] input', 'https://updated.test/v1/'],
])('%s 输入和长停顿不保存，失焦仅保存一次', async (_, selector, value) => {
 const input = host.querySelector(selector) as HTMLInputElement;
 await act(async () => {
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
 });
 await act(async () => vi.advanceTimersByTime(5000));
 expect(os.updateApiPreset).not.toHaveBeenCalled();
 expect(host.textContent).not.toContain('修改成功！');
 expect(document.activeElement).toBe(input);
 await act(async () => input.blur());
 expect(os.updateApiPreset).toHaveBeenCalledTimes(1);
 expect(host.textContent).toContain('修改成功！');
 await act(async () => { input.focus(); input.blur(); vi.advanceTimersByTime(5000); });
 expect(os.updateApiPreset).toHaveBeenCalledTimes(1);
});
it('手动模型草稿可取消，只有确定时提交', async () => {
 let dialog = await openModels();
 await typeInto(dialog.querySelector('input[aria-label="手动输入模型名称"]')!, 'discard-me');
 await act(async () => Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === '关闭')!.click());
 dialog = await openModels();
 const input = dialog.querySelector<HTMLInputElement>('input[aria-label="手动输入模型名称"]')!;
 expect(input.value).toBe('one');
 await typeInto(input, 'typed-model');
 await act(async () => vi.advanceTimersByTime(5000));
 expect(os.updateApiPreset).not.toHaveBeenCalled();
 await act(async () => Array.from(dialog.querySelectorAll('button')).find(button => button.textContent?.trim() === '确定')!.click());
 expect(os.updateApiPreset).toHaveBeenCalledTimes(1);
 expect(os.updateApiPreset).toHaveBeenCalledWith('demo','示例',expect.objectContaining({model:'typed-model'}),'');
});

it('测试返回 401 和取消回填都保留原 Key，明确应用才修改预设', async () => {
 const network = vi.fn(async () => new Response('invalid token', { status: 401 }));
 vi.stubGlobal('fetch', network);
 try {
  const trigger = host.querySelector<HTMLElement>('[data-api-secret]')!;
  const editor = openApiSecret(trigger);
  editApiText(editor.querySelector('input')!, 'autofilled-fixture');
  await act(async () => [...editor.querySelectorAll('button')].find(b => b.textContent === '取消')!.click());
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === '测试连接')!.click());
  expect(host.textContent).toContain('401');
  expect(os.updateApiPreset).not.toHaveBeenCalled();
  applyApiSecret(trigger, 'replacement-demo');
  expect(os.updateApiPreset).toHaveBeenCalledTimes(1);
  expect(os.updateApiPreset).toHaveBeenCalledWith('demo','示例',expect.objectContaining({apiKey:'replacement-demo'}),'');
 } finally { vi.unstubAllGlobals(); }
});
