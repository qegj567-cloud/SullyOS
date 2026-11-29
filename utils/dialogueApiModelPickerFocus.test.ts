// @vitest-environment jsdom
// 回归守卫：点开「模型」选择弹窗时，焦点不能落进手动输入框（手机上会直接弹输入法，弹窗被挤成一行）。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import DialogueApiFields from '../components/settings/DialogueApiFields';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const proto = HTMLDialogElement.prototype as any;
const original = { showModal: proto.showModal, close: proto.close };
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  // jsdom 没有实现 showModal，这里按 HTML 规范的 dialog focusing steps 模拟：
  // 弹窗自身带 autofocus 属性就聚焦弹窗，否则聚焦第一个可聚焦的后代。
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
    if (this.hasAttribute('autofocus')) { this.focus(); return; }
    this.querySelector<HTMLElement>('input, button, select, textarea, [tabindex]:not([tabindex="-1"])')?.focus();
  };
  proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  proto.showModal = original.showModal;
  proto.close = original.close;
});

it('打开模型选择弹窗后焦点停在弹窗本身，不进手动输入框', () => {
  act(() => root.render(React.createElement(DialogueApiFields, {
    value: { baseUrl: 'https://example.com/v1', apiKey: 'k', model: 'model-a' } as any,
    onChange: () => {},
    fetchModels: async () => true,
    isLoadingModels: false,
    models: ['model-a', 'model-b'],
    onSelectModel: () => {},
  })));
  const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="模型"]')!;
  act(() => trigger.click());
  const dialog = host.querySelector('dialog')!;
  expect(dialog.hasAttribute('open')).toBe(true);
  expect(document.activeElement).toBe(dialog);
  expect(document.activeElement?.tagName).not.toBe('INPUT');
  // 卡片挂在铺满可视区的弹窗里，见下方布局守卫。
  expect(dialog.querySelector(':scope > .api-model-sheet')).not.toBeNull();
});

// 回归守卫：iOS 26 PWA 上居中、靠内容撑高的弹窗会被算成只剩一行。
// 弹窗必须铺满可视区，卡片按外层限高并带最小高度。
it('模型选择弹窗铺满可视区，卡片带最小高度', () => {
  const css = readFileSync(resolve(process.cwd(), 'components/settings/dialogueApiFields.css'), 'utf8');
  const rule = (selector: string) => css.match(new RegExp(`${selector.replace(/[.[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  const dialogRule = rule('.api-model-dialog');
  expect(dialogRule).toMatch(/inset:\s*0/);
  expect(dialogRule).toMatch(/width:\s*100%/);
  expect(dialogRule).toMatch(/height:\s*var\(--visual-viewport-height/);
  expect(dialogRule).toMatch(/background:\s*transparent/);
  expect(rule('.api-model-dialog[open]')).toMatch(/display:\s*flex/);
  const sheetRule = rule('.api-model-sheet');
  expect(sheetRule).toMatch(/max-height:\s*100%/);
  expect(sheetRule).toMatch(/min-height:/);
  expect(sheetRule).toMatch(/overflow-y:\s*auto/);
});
