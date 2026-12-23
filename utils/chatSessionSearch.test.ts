// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ChatInputArea from '../components/chat/ChatInputArea';
import ForwardTargetModal from '../components/chat/ForwardTargetModal';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

const characters = Array.from({ length: 11 }, (_, i) => ({
    id: `c${i}`, name: `角色${i}`, avatar: '', description: i === 7 ? '图书馆同桌' : '点击编辑设定...', groupId: i === 7 ? 'b' : 'a',
})) as any[];
const groups = [{ id: 'a', name: '甲组', createdAt: 1 }, { id: 'b', name: '乙组', createdAt: 2 }] as any[];

let host: HTMLDivElement;
let root: Root;
const field = () => document.querySelector<HTMLInputElement>('input[aria-label="搜索会话"]');
const type = (value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
});
const click = (label: string) => act(() => [...document.querySelectorAll('button')].find(b => b.textContent!.startsWith(label))!.click());

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it('切换会话超过十个才出现搜索，按名字和备注找，收起面板后清空', () => {
    const render = (showPanel: 'chars' | 'none', list = characters) => act(() => root.render(React.createElement(ChatInputArea, {
        input: '', setInput: vi.fn(), isTyping: false, selectionMode: false, showPanel, setShowPanel: vi.fn(), onSend: vi.fn(),
        onDeleteSelected: vi.fn(), selectedCount: 0, emojis: [], onPanelAction: vi.fn(), onImageSelect: vi.fn(),
        isSummarizing: false, onReroll: vi.fn(), canReroll: false, characters: list,
    })));
    const names = () => [...host.querySelectorAll('.sully-chat-switch-name')].map(el => el.textContent);
    render('chars', characters.slice(0, 10));
    expect(field()).toBeNull();
    render('chars');
    type('图书馆');
    expect(names()).toEqual(['角色7']);
    type('点击编辑');
    expect(names()).toEqual([]);
    expect(host.textContent).toContain('未找到匹配的会话');
    render('none');
    render('chars');
    expect(field()!.value).toBe('');
    expect(names()).toHaveLength(11);
});

it('转发在所选分组内搜索，空结果可以回到全部，关闭后清空', () => {
    const render = (isOpen: boolean) => act(() => root.render(React.createElement(ForwardTargetModal, {
        isOpen, onClose: vi.fn(), candidates: characters, characterGroups: groups, selectedCount: 1, onPick: vi.fn(),
    })));
    render(true);
    click('甲组');
    type('角色7');
    expect(document.body.textContent).toContain('未找到匹配的会话');
    click('显示全部');
    expect(document.body.textContent).not.toContain('未找到匹配的会话');
    expect(document.body.textContent).toContain('图书馆同桌');
    render(false);
    render(true);
    expect(field()!.value).toBe('');
});
