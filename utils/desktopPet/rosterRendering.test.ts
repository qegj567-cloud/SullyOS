// @vitest-environment jsdom
import {act, createElement, Profiler} from 'react';
import {createRoot} from 'react-dom/client';
import {expect, it, vi} from 'vitest';
import {PetRosterPickerModal} from '../../components/desktopPet/PetRosterPickerModal';
import type {CharacterProfile} from '../../types';
import {emptyPets} from './petRecord';

vi.mock('@phosphor-icons/react', () => ({MagnifyingGlass: () => null, Sparkle: () => null, X: () => null}));
vi.mock('../../components/desktopPet/PetFigure', () => ({default: () => null}));

it('千人名册关闭时不筛选，滚动只在跨行时更新窗口，不重算分组，搜索保持焦点', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const commits = vi.fn();
    let groupReads = 0, lookReads = 0;
    const characters: CharacterProfile[] = Array.from({length: 1000}, (_, i) => ({
        id: String(i), name: '伙伴' + i, description: '', avatar: '', systemPrompt: '', memories: [],
        get groupId() { groupReads++; return String(i % 10); },
        get chibiStudio() { lookReads++; return undefined; },
    }));
    const groups = Array.from({length: 10}, (_, i) => ({id: String(i), name: '分组' + i}));
    const render = (open: boolean) => act(() => root.render(createElement(Profiler, {id: 'roster', onRender: commits},
        createElement(PetRosterPickerModal, {
            open, characters, groups, state: emptyPets(), targetSlot: null,
            onClose: vi.fn(), onToggleChar: vi.fn(), onPickForSlot: vi.fn(),
        }))));
    try {
        render(false);
        expect.soft(lookReads).toBe(0);
        render(true);
        const list = host.querySelector<HTMLElement>('.pet-virtual-list')!;
        const scroll = (top: number) => act(() => {
            list.scrollTop = top;
            list.dispatchEvent(new Event('scroll'));
        });
        groupReads = 0;
        commits.mockClear();
        for (let top = 1; top <= 60; top++) scroll(top);
        expect.soft(commits.mock.calls.length).toBe(0);
        scroll(7200);
        expect(list.textContent).toContain('伙伴100');
        expect(list.querySelectorAll('.pet-row').length).toBeLessThan(25);
        expect.soft(groupReads).toBe(0);

        const search = host.querySelector('input')!;
        search.focus();
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '伙伴999');
            search.dispatchEvent(new Event('input', {bubbles: true}));
        });
        expect(document.activeElement === search).toBe(true);
        expect(list.scrollTop).toBe(0);
        expect(list.textContent).toContain('伙伴999');
        render(false);
        render(true);
        expect(host.querySelector('input')?.value).toBe('伙伴999');
    } finally {
        act(() => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});
