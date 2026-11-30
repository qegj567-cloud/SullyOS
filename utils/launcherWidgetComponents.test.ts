// @vitest-environment jsdom
/**
 * 桌面组件库几个组件的交互行为：自制模板管理面板（确认期间主题变了、读文件和保存失败分开报、有问题的模板标出来）、
 * 校验不过的模板组件在整理模式下的占位、月历和装饰图不随无关的 context 变化重画。
 * useOS 换成一个由测试控制的 React context，能在确认框等待期间换一份主题。
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LauncherCustomWidget } from '../types';
import { SAMPLE_CUSTOM_WIDGET } from './launcherWidgetTemplate';

const hoisted = vi.hoisted(() => ({
    confirmResolve: null as null | ((value: boolean) => void),
    track: [] as Array<[string, unknown]>,
    calendarRenders: 0,
    tokenImgRenders: 0,
}));

vi.mock('../context/OSContext', async () => {
    const ReactModule = await import('react');
    const OSTestContext = ReactModule.createContext<Record<string, unknown> | null>(null);
    return { OSTestContext, useOS: () => ReactModule.useContext(OSTestContext), isPaperWallpaper: () => false };
});
vi.mock('../hooks/useConfirmDialog', () => ({
    useConfirmDialog: () => ({
        requestConfirm: () => new Promise<boolean>(resolve => { hoisted.confirmResolve = resolve; }),
        confirmDialog: null,
    }),
}));
vi.mock('../utils/analytics', () => ({ trackEvent: (name: string, props?: unknown) => { hoisted.track.push([name, props]); } }));
vi.mock('../components/schedule/TimeContractCalendar', () => ({
    default: () => { hoisted.calendarRenders += 1; return null; },
}));
vi.mock('../components/os/TokenImg', () => ({
    default: () => { hoisted.tokenImgRenders += 1; return null; },
}));

const { OSTestContext } = await import('../context/OSContext') as unknown as { OSTestContext: React.Context<Record<string, unknown> | null> };

const TEMPLATE_A: LauncherCustomWidget = { ...SAMPLE_CUSTOM_WIDGET, id: 'tpl-a', name: '模板甲' };
const TEMPLATE_B: LauncherCustomWidget = { ...SAMPLE_CUSTOM_WIDGET, id: 'tpl-b', name: '模板乙' };

let container: HTMLDivElement;
let root: Root;
let updateTheme: ReturnType<typeof vi.fn>;

beforeEach(() => {
    hoisted.confirmResolve = null;
    hoisted.track.length = 0;
    hoisted.calendarRenders = 0;
    hoisted.tokenImgRenders = 0;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    updateTheme = vi.fn(async () => {});
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const osValue = (theme: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    theme, updateTheme, addToast: () => {}, openApp: () => {}, characters: [], activeCharacterId: null, isDataLoaded: false,
    virtualTime: { hours: 9, minutes: 0 }, ...extra,
});
const render = async (value: Record<string, unknown>, element: React.ReactElement) => {
    await act(async () => { root.render(React.createElement(OSTestContext.Provider, { value }, element)); });
};
const buttonByText = (text: string) => [...container.querySelectorAll('button')].find(button => button.textContent === text)!;
const typeInto = (textarea: HTMLTextAreaElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(textarea, value);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('自制模板管理面板', () => {
    it('替换同名模板：确认之后按最新的主题算补丁，确认期间别处加的模板不会被盖掉', async () => {
        const { CustomWidgetManager } = await import('../components/launcher/CustomWidgetManager');
        const manager = React.createElement(CustomWidgetManager);
        await render(osValue({ launcherCustomWidgets: [TEMPLATE_A] }), manager);
        await act(async () => { typeInto(container.querySelector('textarea[aria-label="模板 JSON"]')!, JSON.stringify({ ...TEMPLATE_A, name: '模板甲新版' })); });
        await act(async () => { buttonByText('导入模板').click(); });
        expect(hoisted.confirmResolve).toBeTypeOf('function');
        // 确认框开着的时候，别处往主题里加了一个模板
        await render(osValue({ launcherCustomWidgets: [TEMPLATE_A, TEMPLATE_B] }), manager);
        await act(async () => { hoisted.confirmResolve!(true); });
        expect(updateTheme).toHaveBeenCalledTimes(1);
        const patch = updateTheme.mock.calls[0][0] as { launcherCustomWidgets: LauncherCustomWidget[] };
        expect(patch.launcherCustomWidgets.map(item => `${item.id}:${item.name}`)).toEqual(['tpl-a:模板甲新版', 'tpl-b:模板乙']);
    });

    it('删除模板：确认之后按最新的主题算补丁，确认期间照片组件刚写进去的图不会被盖回去', async () => {
        const { CustomWidgetManager } = await import('../components/launcher/CustomWidgetManager');
        const manager = React.createElement(CustomWidgetManager);
        const instances = { 'widget:custom:tpl-a#k3x9a': {} };
        await render(osValue({ launcherCustomWidgets: [TEMPLATE_A], launcherWidgetInstances: instances }), manager);
        await act(async () => { buttonByText('删除').click(); });
        await render(osValue({
            launcherCustomWidgets: [TEMPLATE_A],
            launcherWidgetInstances: { ...instances, 'widget:photo#p1q2r': { config: { image: 'blobref:new' } } },
        }), manager);
        await act(async () => { hoisted.confirmResolve!(true); });
        const patch = updateTheme.mock.calls[0][0] as { launcherWidgetInstances: Record<string, unknown>; launcherCustomWidgets: unknown[] };
        expect(patch.launcherWidgetInstances).toEqual({ 'widget:photo#p1q2r': { config: { image: 'blobref:new' } } });
        expect(patch.launcherCustomWidgets).toEqual([]);
    });

    it('选文件导入：读文件失败和保存失败分开报', async () => {
        const { CustomWidgetManager } = await import('../components/launcher/CustomWidgetManager');
        const manager = React.createElement(CustomWidgetManager);
        updateTheme.mockRejectedValueOnce(new Error('quota'));
        await render(osValue({ launcherCustomWidgets: [] }), manager);
        const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
        const pick = async (file: File) => {
            Object.defineProperty(input, 'files', { value: [file], configurable: true });
            await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
        };

        await pick(new File([JSON.stringify(TEMPLATE_B)], 'b.json', { type: 'application/json' }));
        expect(container.querySelector('[role="alert"]')!.textContent).toContain('没能保存');
        expect(hoisted.track).toContainEqual(['导入桌面组件模板', { 结果: '失败', 原因: '保存失败' }]);

        const unreadable = new File(['x'], 'bad.json');
        Object.defineProperty(unreadable, 'text', { value: () => Promise.reject(new Error('io')) });
        await pick(unreadable);
        expect(container.querySelector('[role="alert"]')!.textContent).toContain('读不了这个文件');
        expect(hoisted.track).toContainEqual(['导入桌面组件模板', { 结果: '失败', 原因: '读不了文件' }]);
    });

    it('内容校验不过的模板在列表里标出「有问题」和报错的第一句', async () => {
        const { CustomWidgetManager } = await import('../components/launcher/CustomWidgetManager');
        const broken = { ...TEMPLATE_B, html: '<script>alert(1)</script>' };
        await render(osValue({ launcherCustomWidgets: [TEMPLATE_A, broken] }), React.createElement(CustomWidgetManager));
        const items = [...container.querySelectorAll('li')];
        expect(items[0].textContent).not.toContain('有问题');
        expect(items[1].textContent).toContain('有问题');
        expect(items[1].textContent).toContain('html 里不能有 <script> 标签。');
        expect(items[1].textContent).not.toContain('请删掉这个标签');
    });
});

describe('校验不过的模板组件', () => {
    it('整理模式下画虚线占位，平时什么都不画', async () => {
        vi.doMock('../components/launcher/widgetData', () => ({
            useWidgetCharacter: () => null,
            useOpenCharacterChat: () => () => {},
            useWidgetTemplateData: () => ({}),
        }));
        const TemplateWidget = (await import('../components/launcher/widgets/TemplateWidget')).default;
        const theme = { launcherCustomWidgets: [{ ...TEMPLATE_A, html: '<script>x</script>' }] };
        const props = { id: 'widget:custom:tpl-a#k3x9a', size: { w: 2, h: 2 }, config: {}, staticPreview: false };
        await render(osValue(theme), React.createElement(TemplateWidget, { ...props, editing: true }));
        const placeholder = container.querySelector('.launcher-widget-placeholder');
        expect(placeholder?.textContent).toBe('这个模板有问题，无法显示');
        await render(osValue(theme), React.createElement(TemplateWidget, { ...props, editing: false }));
        expect(container.innerHTML).toBe('');
        vi.doUnmock('../components/launcher/widgetData');
    });
});

describe('月历和装饰图只在用到的值变了时重画', () => {
    it('每分钟的时间变化、新消息不会让月历重排', async () => {
        const { CalendarWidget } = await import('../components/launcher/builtin/CalendarWidget');
        const theme = { scheduleAppTheme: undefined };
        const characters: unknown[] = [];
        const element = React.createElement(CalendarWidget, { id: 'widget:calendar', size: { w: 4, h: 6 }, config: {}, editing: false, staticPreview: false });
        await render(osValue(theme, { characters }), element);
        const first = hoisted.calendarRenders;
        expect(first).toBeGreaterThan(0);
        await render(osValue(theme, { characters, virtualTime: { hours: 9, minutes: 1 }, lastMsgTimestamp: 5, openApp: () => {} }), element);
        expect(hoisted.calendarRenders).toBe(first);
    });

    it('装饰图不随无关的 context 变化重画', async () => {
        const { decorImageWidget } = await import('../components/launcher/builtin/ImageWidgets');
        const Decor = decorImageWidget('tl', true);
        const theme = { launcherWidgets: { tl: 'blobref:decor' } };
        const element = React.createElement(Decor, { id: 'widget:imageTL', size: { w: 2, h: 2 }, config: {}, editing: false, staticPreview: false });
        await render(osValue(theme), element);
        const first = hoisted.tokenImgRenders;
        expect(first).toBeGreaterThan(0);
        await render(osValue(theme, { virtualTime: { hours: 9, minutes: 1 }, lastMsgTimestamp: 5 }), element);
        expect(hoisted.tokenImgRenders).toBe(first);
        // 图换了照样重画
        await render(osValue({ launcherWidgets: { tl: 'blobref:other' } }), element);
        expect(hoisted.tokenImgRenders).toBeGreaterThan(first);
    });
});

describe('portal 里的鼠标事件不驱动桌面翻页', () => {
    it('isEventFromPortal 按 DOM 判断：portal 里的事件为真，翻页容器里的为假', async () => {
        const { createPortal } = await import('react-dom');
        const { isEventFromPortal } = await import('../components/launcher/builtin/overlayHost');
        const overlay = document.createElement('div');
        document.body.appendChild(overlay);
        const seen: boolean[] = [];
        await act(async () => {
            root.render(React.createElement('div', { onMouseDown: (event: React.MouseEvent) => seen.push(isEventFromPortal(event)) },
                React.createElement('span', { id: 'inside' }),
                createPortal(React.createElement('span', { id: 'portaled' }), overlay)));
        });
        document.getElementById('inside')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        document.getElementById('portaled')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        expect(seen).toEqual([false, true]);
        overlay.remove();
    });

    it('翻页容器的按下、拖动、点击处理开头都先排除 portal 里的事件', async () => {
        const { readFileSync } = await import('node:fs');
        const path = await import('node:path');
        const source = readFileSync(path.resolve(process.cwd(), 'apps/Launcher.tsx'), 'utf8');
        for (const name of ['handleMouseDown', 'handleMouseMove', 'handleClickCapture']) {
            expect(source, name).toMatch(new RegExp(`const ${name} = \\(e: React\\.MouseEvent\\) => \\{\\s*if \\(isEventFromPortal\\(e\\)\\) return;`));
        }
        expect(source).toMatch(/onMouseDown=\{handleMouseDown\}\s*onMouseMove=\{handleMouseMove\}\s*onMouseUp=\{handleMouseUp\}\s*onMouseLeave=\{handleMouseLeave\}\s*onClickCapture=\{handleClickCapture\}/);
    });
});
