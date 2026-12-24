// @vitest-environment jsdom
/** 「选择元素」各出发点：离开编辑器、切到别的 App、回到原编辑器且草稿原样（docs/beauty-element-picker.md）。 */
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ElementPickerSlot from '../components/os/ElementPickerSlot';
import SystemStyleEditor from '../components/appearance/SystemStyleEditor';
import DecorationDraftEditor from '../components/chat/DecorationDraftEditor';
import Appearance from '../apps/Appearance';
import JournalAppearanceButton from '../components/journal/JournalAppearanceEditor';
import { WidgetGallery } from '../components/launcher/WidgetGallery';
import ScheduleAppearanceButton, { ScheduleAppearanceHost } from '../components/schedule/ScheduleAppearanceButton';
import { AppID } from '../types';
import { trackEvent } from './analytics';
import { requestBeautyLibrary } from './beautyNavigation';
import { makeWorkshopPreset } from './decorationWorkshop';
import { ElementPickOrigin, endElementPick, usePickReopen } from './elementPickSession';
import { rememberRevertedStyle, rejectSystemStyle, resetSystemStyleStateForTest, SYSTEM_STYLE_STATE_KEY } from './systemStyleState';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../components/share/BeautyPresetPreview', () => ({ default: () => null }));
vi.mock('../components/appearance/BeautyWardrobe', () => ({ default: () => null }));
let state: Record<string, any>;
const listeners = new Set<() => void>();
const set = (patch: object) => { state = { ...state, ...patch }; listeners.forEach(listener => listener()); };
vi.mock('../context/OSContext', () => ({
    DEFAULT_WALLPAPER: '', DEFAULT_PAPER_APPEARANCE: {}, NOSTALGIA_APPEARANCE: {},
    useOS: () => React.useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state),
}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
class FakePointerEvent extends MouseEvent { pointerId = 1; isPrimary = true; }

let root: Root;
const addToast = vi.fn();
beforeEach(() => {
    vi.stubGlobal('PointerEvent', FakePointerEvent); vi.clearAllMocks(); localStorage.clear(); resetSystemStyleStateForTest();
    state = {
        activeApp: AppID.Launcher, theme: {}, characters: [{ id: 'c1' }], groups: [], customIcons: {}, customThemes: [], addToast,
        openApp: (activeApp: string) => set({ activeApp }), closeApp: () => set({ activeApp: AppID.Launcher }), setActiveCharacterId: vi.fn(),
        updateTheme: vi.fn(async (patch: object) => set({ theme: { ...state.theme, ...patch } })),
    };
    root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(async () => { await act(async () => { endElementPick(); root.unmount(); }); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const settle = () => act(async () => { await settleTurns(40); });
const render = async (node: React.ReactNode) => { await act(async () => root.render(React.createElement(React.StrictMode, null, node, React.createElement(Targets), React.createElement(ElementPickerSlot)))); await settle(); };
const press = async (scope: ParentNode, label: string) => {
    const button = [...scope.querySelectorAll('button')].filter(item => item.textContent === label || item.getAttribute('aria-label') === label).pop();
    expect(button, label).toBeTruthy(); await act(async () => button!.click()); await settle();
};
const picker = () => document.querySelector('[role=dialog][aria-label="选择元素"]')!.shadowRoot!;
const start = async () => { await press(document, '选择元素'); await vi.waitFor(() => expect(document.querySelector('[aria-label="选择元素"][role=dialog]')?.shadowRoot?.textContent).toContain('浏览')); };
const type = (area: HTMLTextAreaElement, text: string) => act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, text); area.dispatchEvent(new Event('input', { bubbles: true })); });
const area = () => document.querySelector<HTMLTextAreaElement>('.css-code-editor textarea');
const use = async (id: string) => {
    await press(picker(), '选择');
    await act(async () => { for (const kind of ['pointerdown', 'pointerup']) document.getElementById(id)!.dispatchEvent(new FakePointerEvent(kind, { bubbles: true, composed: true, cancelable: true })); });
    await press(picker(), '使用');
};
const Targets = () => React.createElement('div', null, ...[['dock', 'sully-dock'], ['widget', 'sully-widget-card'], ['schedule', 'sully-schedule-time'], ['journal', 'sully-journal-paper'], ['profile', 'chat-profile-name']]
    .map(([id, className]) => React.createElement('div', { key: id, id, className })));
/** 切到另一个 App 再回来，出发时的界面必然卸载过一次。 */
const wander = async () => { await act(async () => set({ activeApp: AppID.Settings })); await settle(); };
const editors = () => vi.mocked(trackEvent).mock.calls.filter(([name]) => name === '开始选择美化元素').map(([, props]) => (props as any).编辑器);

it('系统样式：回到外观里的编辑页，草稿原样，规则接在末尾', async () => {
    const Appearance = () => {
        const [open, setOpen] = React.useState(false);
        const round = usePickReopen(AppID.Appearance, () => true, () => setOpen(true));
        return open ? React.createElement(ElementPickOrigin.Provider, { key: round, value: { appId: AppID.Appearance, close: state.closeApp, onError: addToast } }, React.createElement(SystemStyleEditor, { onBack: () => setOpen(false) }))
            : React.createElement('button', { onClick: () => setOpen(true) }, '系统样式入口');
    };
    const Shell = () => React.useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state).activeApp === AppID.Appearance ? React.createElement(Appearance) : null;
    set({ activeApp: AppID.Appearance, theme: { systemCustomCss: '.sully-dock{color:red}' } });
    await render(React.createElement(Shell));
    await press(document, '系统样式入口');
    await type(area()!, '.sully-statusbar{color:blue}');
    await start();
    expect(state.activeApp).toBe(AppID.Launcher); expect(area()).toBeNull();
    await use('dock');
    expect(state.activeApp).toBe(AppID.Appearance);
    expect(area()!.value).toBe('.sully-statusbar{color:blue}\n\n.sully-dock {\n  \n}');
    expect(editors()).toEqual(['系统样式']);
    // 保存：主题里存原文，同时留下可以退回的一份
    await press(document, '保存');
    expect(state.theme.systemCustomCss).toBe(area()!.value);
    expect(JSON.parse(localStorage.getItem(SYSTEM_STYLE_STATE_KEY)!).pending.previous).toBe('.sully-dock{color:red}');
    expect(vi.mocked(trackEvent).mock.calls.pop()).toEqual(['保存系统样式', { 结果: '保存' }]);
    // 不合格的内容存不进去，并给出原因
    await type(area()!, 'html{color:red}');
    expect(document.querySelector('[role=alert]')!.textContent).toContain('选择器须以系统界面名称开头');
    expect([...document.querySelectorAll('button')].find(button => button.textContent === '保存')!.disabled).toBe(true);
});
describe('系统样式编辑页', () => {
    const stored = () => JSON.parse(localStorage.getItem(SYSTEM_STYLE_STATE_KEY) ?? 'null');
    const open = async (systemCustomCss?: string) => {
        set({ theme: { systemCustomCss } });
        const Page = () => React.createElement(SystemStyleEditor, { onBack: () => {}, key: 'page' });
        await render(React.createElement(Page));
    };
    it('保存失败时放回上一次的待确认记录，并留下原因', async () => {
        await open('.sully-dock{color:red}');
        await type(area()!, '.sully-dock{color:blue}'); await press(document, '保存');
        const before = stored(); expect(before.pending.applied).toBe('.sully-dock{color:blue}');
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        state.updateTheme.mockRejectedValueOnce(new Error('写入失败'));
        await type(area()!, '.sully-dock{color:green}'); await press(document, '保存');
        expect(error).toHaveBeenCalledWith('[systemStyle] 保存系统样式失败', expect.any(Error));
        expect(addToast).toHaveBeenLastCalledWith('系统样式保存失败，请重试', 'error');
        expect(stored()).toEqual(before);
        error.mockRestore();
    });
    it('改回已确认的内容、清空文本后保存没有确认条，另给提示', async () => {
        await open('.sully-dock{color:red}');
        await type(area()!, '.sully-dock{color:blue}'); await press(document, '保存');
        expect(addToast).not.toHaveBeenCalled();
        await type(area()!, '.sully-dock{color:red}'); await press(document, '保存');
        expect(addToast).toHaveBeenLastCalledWith('系统样式已保存', 'success');
        await type(area()!, ''); await press(document, '保存');
        expect(addToast).toHaveBeenLastCalledWith('系统样式已清空', 'success');
    });
    it('还原过的内容可以载回草稿，不自动保存；有未保存的修改时先确认', async () => {
        rememberRevertedStyle('.sully-dock{color:blue}');
        await open('.sully-dock{color:red}');
        await press(document, '载入还原前的内容');
        expect(area()!.value).toBe('.sully-dock{color:blue}'); expect(state.updateTheme).not.toHaveBeenCalled();
        expect(document.body.textContent).not.toContain('载入还原前的内容');
        await type(area()!, '.sully-dock{color:pink}');
        await press(document, '载入还原前的内容'); expect(area()!.value).toBe('.sully-dock{color:pink}');
        await press(document, '载入'); expect(area()!.value).toBe('.sully-dock{color:blue}');
    });
    it('外观里的入口如实显示有没有生效；主题里不是文本时按没有处理', async () => {
        const entry = () => [...document.querySelectorAll('button')].find(button => button.textContent?.startsWith('系统样式'))!.textContent;
        set({ activeApp: AppID.Appearance, appearancePresets: [], theme: { systemCustomCss: 'html{}' } });
        await render(React.createElement(Appearance));
        expect(entry()).toBe('系统样式已启用');
        await act(async () => rejectSystemStyle('html{}', 'invalid'));
        expect(entry()).toBe('系统样式未生效');
        await act(async () => set({ theme: { systemCustomCss: 42 } }));
        expect(entry()).toBe('系统样式');
    });
});
it('日程卡：从哪个 App 打开就回到哪个 App，配色草稿也在；切走 App 时面板收起', async () => {
    const Shell = () => React.createElement(React.Fragment, null, React.createElement(ScheduleAppearanceButton), React.createElement(ScheduleAppearanceHost));
    set({ activeApp: AppID.Room });
    await render(React.createElement(Shell));
    await press(document, '日程卡片设置');
    await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent?.startsWith('奶油信笺'))!.click());
    await type(area()!, '.sully-schedule-root{}');
    await start(); expect(area()).toBeNull(); expect(state.activeApp).toBe(AppID.Room);
    await wander(); await use('schedule');
    expect(state.activeApp).toBe(AppID.Room);
    expect(area()!.value).toBe('.sully-schedule-root{}\n\n.sully-schedule-time {\n  \n}');
    await press(document, '保存并同步');
    expect(state.theme.scheduleCardAppearance).toMatchObject({ preset: 'cream', customCss: expect.stringContaining('.sully-schedule-time') });
    await press(document, '日程卡片设置'); expect(area()).not.toBeNull();
    await wander(); expect(area()).toBeNull();
    await act(async () => set({ activeApp: AppID.Room })); await settle(); expect(area()).toBeNull();
});
it('交换日记：离开应用再回来，主题和 CSS 草稿原样；取消不插入', async () => {
    const Journal = () => React.createElement(JournalAppearanceButton, { onStartPreview: () => {}, onCancelPreview: () => {} });
    const Shell = () => React.useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state).activeApp === AppID.Journal ? React.createElement(Journal) : null;
    set({ activeApp: AppID.Journal });
    await render(React.createElement(Shell));
    await press(document, '打开交换日记样式设置');
    await type(area()!, '.sully-journal-tab{}');
    await start(); await wander(); await press(picker(), '取消');
    expect(state.activeApp).toBe(AppID.Journal); expect(area()!.value).toBe('.sully-journal-tab{}');
    await start(); await wander(); await use('journal');
    expect(area()!.value).toBe('.sully-journal-tab{}\n\n.sully-journal-paper {\n  \n}');
    expect(editors()).toEqual(['交换日记', '交换日记']);
});
it('桌面组件样式：重新打开组件库并停在「组件样式」', async () => {
    const Desktop = () => {
        const [open, setOpen] = React.useState(false);
        const round = usePickReopen(AppID.Launcher, () => true, () => setOpen(true), 'widgets');
        return React.createElement(React.Fragment, null, React.createElement('button', { onClick: () => setOpen(true) }, '组件库'),
            React.createElement(ElementPickOrigin.Provider, { key: round, value: { appId: AppID.Launcher, place: 'widgets', close: () => setOpen(false), onError: addToast } },
                React.createElement(WidgetGallery, { open, kinds: {}, orientation: 'portrait', onAdd: () => {}, onClose: () => setOpen(false) })));
    };
    const Shell = () => React.createElement(React.Fragment, null, React.useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state).activeApp === AppID.Launcher ? React.createElement(Desktop) : null, React.createElement(ScheduleAppearanceHost));
    await render(React.createElement(Shell));
    await press(document, '组件库');
    await press(document, '组件样式');
    await type(area()!, '.sully-widget{}');
    await start(); await wander(); await use('widget');
    expect(area()!.value).toBe('.sully-widget{}\n\n.sully-widget-card {\n  \n}');
    // 同在桌面上的日程卡面板不会跟着打开
    expect(document.body.textContent).not.toContain('日程卡片美化');
});
it('角色名片：从装扮页的名片制作器出发', async () => {
    const Chat = () => {
        const [open, setOpen] = React.useState(true);
        const round = usePickReopen(AppID.Chat, origin => origin.characterId === 'c1', () => setOpen(true));
        return open ? React.createElement(ElementPickOrigin.Provider, { key: round, value: { appId: AppID.Chat, characterId: 'c1', close: () => setOpen(false), onError: addToast } },
            React.createElement(DecorationDraftEditor, { preset: makeWorkshopPreset('profile'), origin: { kind: 'self' }, theme: {} as any, sources: [], maker: 'profile', onOpenWorkshop: () => {}, onClose: () => {}, onSaved: () => {} })) : null;
    };
    await render(React.createElement(Chat));
    await type(area()!, '.chat-profile-sheet{}');
    await start(); await use('profile');
    expect(area()!.value).toBe('.chat-profile-sheet{}\n\n.chat-profile-name {\n  \n}');
    expect(editors()).toEqual(['角色名片']);
});
it.each([['schedule', '日程表', 'cream', '.sully-schedule-time', '日程卡'], ['journal', '交换日记', 'sakura', '.sully-journal-paper', '交换日记']] as const)('外观装扮：回到「%s」原来的制作器，名称、配色和 CSS 草稿原样', async (category, label, preset, selector, editor) => {
    const Shell = () => React.useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state).activeApp === AppID.Appearance ? React.createElement(Appearance) : null;
    set({ activeApp: AppID.Appearance, appearancePresets: [] });
    requestBeautyLibrary(category);
    await render(React.createElement(Shell));
    await press(document, `${label}制作器 ＋`);
    const maker = () => document.querySelector(`[role=dialog][aria-label="${label}制作器"]`)!;
    const change = (field: Element, value: string) => act(async () => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
        field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    });
    await change(maker().querySelector('.decoration-name input')!, '草稿名称');
    await change(maker().querySelector('.decoration-composer-section select')!, preset);
    await type(area()!, `${selector}{}`);
    await start();
    expect(state.activeApp).toBe(AppID.Launcher); expect(area()).toBeNull();
    await wander(); await use(category);
    expect(state.activeApp).toBe(AppID.Appearance);
    expect(maker().querySelector<HTMLInputElement>('.decoration-name input')!.value).toBe('草稿名称');
    expect(maker().querySelector<HTMLSelectElement>('.decoration-composer-section select')!.value).toBe(preset);
    expect(area()!.value).toBe(`${selector}{}\n\n${selector} {\n  \n}`);
    expect(editors()).toEqual([editor]);
    // 关掉制作器后留在外观装扮的原分类
    await press(maker(), '‹ 返回');
    expect(area()).toBeNull();
    expect([...document.querySelectorAll('button')].some(button => button.textContent === `${label}制作器 ＋`)).toBe(true);
});
