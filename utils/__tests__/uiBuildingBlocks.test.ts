// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Modal from '../../components/os/Modal';
import ConfirmDialog from '../../components/os/ConfirmDialog';
import BeautyConfirmDialog from '../../components/share/BeautyConfirmDialog';
import Switch from '../../components/os/Switch';
import Checkbox from '../../components/os/Checkbox';
import { ApiSecretInput } from '../../components/settings/ApiInput';
import { MODAL_OPEN_ATTR } from '../modalOpenMarker';

let host: HTMLDivElement;
let root: Root;
const h = React.createElement;
const marked = () => document.documentElement.hasAttribute(MODAL_OPEN_ATTR);
const render = (node: React.ReactNode) => act(async () => root.render(node));

beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

describe('弹窗打开标记', () => {
    it('Modal 和 ConfirmDialog 叠开时，全部关掉才摘标记', async () => {
        const tree = (modal: boolean, confirm: boolean) => h(React.Fragment, null,
            h(Modal, { isOpen: modal, title: '设置', onClose: () => {}, children: '内容' }),
            h(ConfirmDialog, { isOpen: confirm, title: '删除？', message: '不可恢复', onConfirm: () => {}, onCancel: () => {} }));
        await render(tree(true, true));
        expect(marked()).toBe(true);
        await render(tree(true, false));
        expect(marked()).toBe(true);
        await render(tree(false, false));
        expect(marked()).toBe(false);
    });

    it('BeautyConfirmDialog 挂着就算打开，卸载后摘掉', async () => {
        await render(h(BeautyConfirmDialog, { title: '删除？', danger: true, onConfirm: async () => {}, onClose: () => {}, children: '说明' }));
        expect(marked()).toBe(true);
        await render(null);
        expect(marked()).toBe(false);
    });
});

describe('BeautyConfirmDialog 与 ConfirmDialog 同一张卡片', () => {
    it('危险确认带红色警示图标和同款红色确认键', async () => {
        await render(h(BeautyConfirmDialog, { title: '删除这套预设？', confirm: '删除', danger: true, onConfirm: async () => {}, onClose: () => {}, children: h('p', null, '说明') }));
        const dialog = document.body.querySelector('dialog.beauty-confirm-dialog')!;
        expect(dialog.querySelector('.bg-red-50 svg')).not.toBeNull();
        const confirm = Array.from(dialog.querySelectorAll('button')).find(b => b.textContent === '删除')!;
        expect(confirm.className).toContain('bg-red-600');
        expect(confirm.className).not.toMatch(/shadow-/);
    });

    it('普通确认的图标和确认键跟随主题色', async () => {
        await render(h(BeautyConfirmDialog, { title: '保存', confirm: '保存', onConfirm: async () => {}, onClose: () => {}, children: '说明' }));
        const dialog = document.body.querySelector('dialog.beauty-confirm-dialog')!;
        expect(dialog.querySelector('.bg-primary-light.text-primary-text svg')).not.toBeNull();
        const confirm = Array.from(dialog.querySelectorAll('button')).find(b => b.textContent === '保存')!;
        expect(confirm.className).toContain('bg-primary-fill');
        expect(confirm.className).toContain('text-on-primary');
        expect(confirm.className).not.toContain('indigo');
    });

    it('确认失败时留在弹窗里显示原因', async () => {
        const onClose = vi.fn();
        await render(h(BeautyConfirmDialog, { title: '保存', onConfirm: async () => { throw new Error('请填写名称'); }, onClose, children: '说明' }));
        const confirm = Array.from(document.body.querySelectorAll('dialog button')).find(b => b.textContent === '确认') as HTMLButtonElement;
        await act(async () => confirm.click());
        expect(document.body.querySelector('[role="alert"]')?.textContent).toBe('请填写名称');
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe('ApiSecretInput 占位', () => {
    it('没填时按占位文字画，填了之后显示圆点', async () => {
        await render(h(ApiSecretInput, { value: '', onApply: () => {}, placeholder: '填 Key', className: 'font-mono' }));
        const button = host.querySelector('[data-api-secret]')!;
        expect(button.querySelector('.api-secret-placeholder')?.textContent).toBe('填 Key');
        await render(h(ApiSecretInput, { value: 'sk-1', onApply: () => {}, placeholder: '填 Key' }));
        expect(host.querySelector('.api-secret-placeholder')).toBeNull();
        expect(host.querySelector('[data-api-secret]')!.textContent).toBe('••••••••');
    });
});

describe('Switch / Checkbox', () => {
    it('Switch 点一下回传相反值', async () => {
        const onChange = vi.fn();
        await render(h(Switch, { checked: false, onChange, 'aria-label': '开关' }));
        const button = host.querySelector('[role="switch"]') as HTMLButtonElement;
        expect(button.getAttribute('aria-checked')).toBe('false');
        await act(async () => button.click());
        expect(onChange.mock.calls[0][0]).toBe(true);
    });

    it('Checkbox 不传 onChange 时只画方块，不渲染可点按钮', async () => {
        await render(h(Checkbox, { checked: true }));
        expect(host.querySelector('button')).toBeNull();
        const onChange = vi.fn();
        await render(h(Checkbox, { checked: true, onChange, label: '全选' }));
        const box = host.querySelector('[role="checkbox"]') as HTMLButtonElement;
        expect(box.getAttribute('aria-checked')).toBe('true');
        await act(async () => box.click());
        expect(onChange.mock.calls[0][0]).toBe(false);
    });
});
