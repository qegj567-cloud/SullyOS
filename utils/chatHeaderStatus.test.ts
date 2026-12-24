// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatHeaderShell from '../components/chat/ChatHeaderShell';

let container: HTMLDivElement, root: Root;
type Props = React.ComponentProps<typeof ChatHeaderShell>;
const render = (patch: Partial<Props>) => act(() => root.render(React.createElement(ChatHeaderShell, {
    activeCharacter: { id: 'qa', name: '测试角色', avatar: '' },
    selectionMode: false, selectedCount: 0, onCancelSelection() {},
    isTyping: false, isSummarizing: false, lastTokenUsage: null,
    onClose() {}, onTriggerAI() {}, onShowCharsPanel() {}, ...patch,
})));
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div'); document.body.append(container);
    root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const styles: NonNullable<Props['headerStyle']>[] = ['default', 'minimal', 'gradient', 'wechat', 'telegram', 'discord', 'pixel'];
const aligns: NonNullable<Props['headerAlign']>[] = ['left', 'center'];
const statuses: NonNullable<Props['statusStyle']>[] = ['subtle', 'pill', 'dot'];
describe('chat header online appearance', () => {
    it.each(styles.flatMap(headerStyle => aligns.flatMap(headerAlign => statuses.map(statusStyle => ({ headerStyle, headerAlign, statusStyle })))))
   ('$headerStyle / $headerAlign respects $statusStyle', options => {
        render({ ...options, headerDensity: 'compact' });
        const status = container.querySelector('.sully-chat-status')!;
        expect(status).not.toBeNull();
        expect(status.textContent).toBe('在线');
        expect(status.querySelector('.bg-emerald-400') !== null).toBe(options.statusStyle === 'dot');
        expect(status.querySelector('.rounded-full.font-semibold') !== null).toBe(options.statusStyle === 'pill');
    });
    it.each(aligns)('keeps group status text and custom CSS hook with %s alignment', headerAlign => {
        render({ headerAlign, headerStyle: 'telegram', statusStyle: 'dot', statusText: '3 成员' });
        expect(container.querySelector('.sully-chat-status')?.textContent).toBe('3 成员');
        expect(container.textContent).not.toContain('在线');
    });
    it('token 数带单位显示成「1200 tok」', () => {
        render({ headerAlign: 'left', lastTokenUsage: 1200 });
        expect(container.querySelector('.sully-chat-token')?.textContent).toBe('1200 tok');
    });
    it.each(aligns)('情绪胶囊上下的空白也能点中胶囊、只触发一次，再远仍是切换会话（%s）', headerAlign => {
        const onShowCharsPanel = vi.fn();
        render({ headerAlign, onShowCharsPanel, activeCharacter: { id: 'qa', name: '测试角色', avatar: '', activeBuffs: [{ id: 'b1', name: 'warm', label: '安心', intensity: 2 }] } as Props['activeCharacter'] });
        const chip = container.querySelector<HTMLElement>('.sully-chat-buffs button')!;
        chip.getBoundingClientRect = () => ({ left: 100, right: 140, top: 67, bottom: 83 }) as DOMRect;
        const clicks = vi.fn(); chip.addEventListener('click', clicks);
        const tap = (target: Element, clientY: number) => act(() => { target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 120, clientY })); });
        tap(container.querySelector('.sully-chat-status')!, 64);
        expect([clicks.mock.calls.length, onShowCharsPanel.mock.calls.length]).toEqual([1, 0]);
        expect(container.querySelector('[data-chat-dialog="buff-detail"]')).not.toBeNull();
        tap(container.querySelector('.sully-chat-header')!, 93); // 顶栏下方的内边距
        tap(chip, 75);
        expect([clicks.mock.calls.length, onShowCharsPanel.mock.calls.length]).toEqual([3, 0]);
        tap(container.querySelector('.sully-chat-name')!, 40);
        expect([clicks.mock.calls.length, onShowCharsPanel.mock.calls.length]).toEqual([3, 1]);
    });
});
