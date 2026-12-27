// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { Message, StoryMemorySettings, StoryTheaterEntry } from '../types';
import StoryWorldPanel from '../components/date/story/StoryWorldPanel';
import { worldEdits } from './storyWorld';
import { saveStoryWorld } from './storyWorldStorage';
import StoryMemoryOptions from '../components/date/story/StoryMemoryOptions';
import StoryReviewPanel from '../components/date/story/StoryReviewPanel';
import { saveStoryArchiveReview } from './storyArchiveReview';

vi.mock('@phosphor-icons/react', () => ({ ArrowLeft: () => null, Plus: () => null, Trash: () => null, CaretDown: () => null, MagnifyingGlass: () => null, X: () => null }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ memoryPalaceConfig: {}, addToast: vi.fn() }) }));
vi.mock('../hooks/useLocalBackHandler', () => ({ useLocalBackHandler: vi.fn() }));
vi.mock('../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({}) }));
vi.mock('./storyArchiveReview', () => ({ saveStoryArchiveReview: vi.fn() }));
vi.mock('./storyTheater', () => ({ makeStoryTheaterId: () => 'split', storyTheaterThreadId: (id: string) => 'story-theater:' + id }));
vi.mock('./storyWorldStorage', () => ({ saveStoryWorld: vi.fn() }));
vi.mock('./db', () => ({ DB: {} }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

it('世界状态新增后聚焦，保存时定位被搜索隐藏的重名和空白条目，失败后保留草稿', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const entry = { id: 'draft', title: '雨夜' } as StoryTheaterEntry;
    const onSaved = vi.fn();
    const validate: typeof saveStoryWorld = async (story, _history, facts) => {
        worldEdits([], facts);
        return story;
    };
    vi.mocked(saveStoryWorld).mockImplementationOnce(validate).mockImplementationOnce(validate)
        .mockRejectedValueOnce(new Error('保存冲突')).mockImplementationOnce(validate);
    const field = (label: string) => host.querySelector<HTMLInputElement>('[aria-label="' + label + '"]')!;
    const fill = (label: string, value: string) => act(() => {
        const el = field(label);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = async () => act(async () => host.querySelector<HTMLButtonElement>('header button:last-child')!.click());
    try {
        act(() => root.render(React.createElement(StoryWorldPanel, { entry, history: [], onClose: vi.fn(), onSaved })));
        expect(host.textContent).toContain('还没有现状');
        act(() => field('添加人物关系').click());
        expect(document.activeElement).toBe(field('人物关系对象 1'));
        fill('人物关系对象 1', '甲→乙');
        fill('人物关系现状 1', '信任');
        act(() => field('添加人物关系').click());
        fill('人物关系对象 2', '甲 -> 乙');
        fill('人物关系现状 2', '警惕');
        fill('查找世界状态', '信任');
        expect(field('人物关系对象 2')).toBeNull();
        await save();
        expect(field('查找世界状态').value).toBe('');
        expect(document.activeElement).toBe(field('人物关系对象 2'));
        expect(field('人物关系对象 2').getAttribute('aria-invalid')).toBe('true');
        expect(host.querySelector('[role=alert]')?.textContent).toContain('重名');
        expect(field('人物关系现状 2').value).toBe('警惕');
        fill('人物关系对象 2', '乙→甲');
        act(() => field('添加场景变化').click());
        expect(document.activeElement).toBe(field('场景变化现状 1'));
        fill('查找世界状态', '信任');
        await save();
        expect(document.activeElement).toBe(field('场景变化现状 1'));
        expect(host.querySelector('[role=alert]')?.textContent).toContain('补全');
        fill('场景变化现状 1', '渡口');
        await save();
        expect(onSaved).not.toHaveBeenCalled();
        expect(host.querySelector('[role=alert]')?.textContent).toBe('保存冲突');
        expect(field('人物关系对象 2').value).toBe('乙→甲');
        expect(field('场景变化现状 1').value).toBe('渡口');
        await save();
        expect(onSaved).toHaveBeenCalledWith(entry);
    } finally {
        act(() => root.unmount());
        host.remove();
        vi.mocked(saveStoryWorld).mockReset();
    }
});

it('核对面板追溯来源、添加物品、锁定关系并保存', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const entry = { id: 'novel', title: '渡口' } as StoryTheaterEntry;
    const history = [{ id: 1, charId: 'story-theater:novel', role: 'assistant', content: '甲终于信任了乙。',
        metadata: { source: 'story_theater', theaterWorldIncomplete: true,
            theaterWorld: [{ topic: 'relations', key: '甲→乙', value: '信任' }] } }] as Message[];
    vi.mocked(saveStoryWorld).mockResolvedValueOnce(entry);
    const onSaved = vi.fn();
    const fill = (label: string, value: string) => {
        const el = host.querySelector('[aria-label="' + label + '"]')!;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    try {
        act(() => root.render(React.createElement(StoryWorldPanel, { entry, history, onClose: vi.fn(), onSaved })));
        expect(host.textContent).toContain('核对并保存');
        const source = host.querySelector<HTMLDetailsElement>('details details')!;
        act(() => { source.open = true; source.dispatchEvent(new Event('toggle')); });
        expect(host.textContent).toContain('甲终于信任了乙');
        act(() => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
        act(() => host.querySelector<HTMLButtonElement>('[aria-label="添加物品去向"]')!.click());
        act(() => fill('物品去向对象 1', '信物'));
        act(() => fill('物品去向现状 1', '甲持有'));
        act(() => fill('查找世界状态', '信物'));
        expect(host.querySelector('[aria-label="人物关系对象 1"]')).toBeNull();
        await act(async () => host.querySelector<HTMLButtonElement>('header button:last-child')!.click());
        expect(saveStoryWorld).toHaveBeenCalledWith(entry, history, [
            { topic: 'relations', key: '甲→乙', value: '信任', fixed: true },
            { topic: 'items', key: '信物', value: '甲持有' },
        ]);
        expect(onSaved).toHaveBeenCalledWith(entry);
    } finally { act(() => root.unmount()); }
});

it('剧情设置中记录和召回单独勾选，待校对时只锁记录，全部不召回时禁用篇幅', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    function Editor({ pending }: { pending: boolean }) {
        const [value, setValue] = useState<StoryMemorySettings>();
        return React.createElement(StoryMemoryOptions, { pending, value, onChange: setValue });
    }
    const field = (label: string) => host.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!;
    try {
        act(() => root.render(React.createElement(Editor, { pending: false })));
        act(() => host.querySelector('summary')!.click());
        expect(field('记录主线').disabled).toBe(true);
        expect(field('动态世界状态').checked).toBe(true);
        expect(field('每轮带上前情目录').checked).toBe(true);
        act(() => field('动态世界状态').click());
        expect(field('每轮带上前情目录').checked).toBe(true);
        act(() => field('每轮带上前情目录').click());
        expect(field('动态世界状态').checked).toBe(false);
        expect(field('每轮带上前情目录').checked).toBe(false);
        act(() => field('记录人物关系').click());
        expect(field('记录人物关系').checked).toBe(false);
        expect(field('召回人物关系').checked).toBe(true);
        expect(host.textContent).toContain('只召回，停止自动记录新变化');
        act(() => field('召回知情范围').click());
        expect(host.textContent).toContain('只记录，续写时不主动带入');
        act(() => field('召回知情范围').click());
        const brief = host.querySelector<HTMLButtonElement>('button')!;
        act(() => brief.click());
        expect(brief.getAttribute('aria-pressed')).toBe('true');
        act(() => root.render(React.createElement(Editor, { pending: true })));
        expect(field('记录场景变化').disabled).toBe(true);
        for (const checkbox of host.querySelectorAll<HTMLInputElement>('input[aria-label^="召回"]')) {
            act(() => checkbox.click());
        }
        expect(host.querySelector('summary')!.textContent).toContain('不召回');
        expect(brief.matches(':disabled')).toBe(true);
        act(() => field('召回场景变化').click());
        expect(brief.matches(':disabled')).toBe(false);
        expect(field('记录人物关系').checked).toBe(false);
    } finally {
        act(() => root.unmount());
        host.remove();
    }
});

it('校对时拆分沿用分类，单独改其中一条仍保留原文和剧情日期', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const entry = { id: 'novel', title: '渡口', pendingArchiveReview: {
        id: 'draft', revision: 0, messageCount: 2, strategy: 'summary',
        items: [{ id: 'one', storyDate: '元年', content: '【场景变化】入城。交还玉佩。' }],
    } } as StoryTheaterEntry;
    try {
        act(() => root.render(React.createElement(StoryReviewPanel, { entry, draft: entry.pendingArchiveReview!, onClose: vi.fn() })));
        const text = host.querySelector('textarea')!;
        expect(text.value).toBe('入城。交还玉佩。');
        text.setSelectionRange(3, 3);
        act(() => Array.from(host.querySelectorAll('button')).find(button => button.textContent === '从光标拆开')!.click());
        const choices = host.querySelectorAll('select');
        expect([...choices].map(select => select.value)).toEqual(['scene', 'scene']);
        act(() => {
            choices[1].value = 'items';
            choices[1].dispatchEvent(new Event('change', { bubbles: true }));
        });
        await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="保存草稿并返回"]')!.click());
        expect(saveStoryArchiveReview).toHaveBeenCalledWith('novel', 'draft', 0, [
            { id: 'one', storyDate: '元年', content: '【场景变化】入城。' },
            { id: 'split', storyDate: '元年', content: '【物品去向】交还玉佩。' },
        ]);
    } finally { act(() => root.unmount()); }
});
