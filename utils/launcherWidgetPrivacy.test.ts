// @vitest-environment jsdom
/**
 * 桌面组件的私人数据只能出现在文本节点里，不能出现在主页面元素的属性里。
 * 组件样式 CSS 和别的自定义 CSS 都插在主页面上，属性选择器（[aria-label*="…"]、iframe[srcdoc*="…"]）
 * 配外链背景图就能把属性值逐字探测出去；文本节点没有选择器能读。
 * 这里给每个信息组件和模板组件喂一组带「毒药串」的数据，渲染后逐个属性检查。
 */
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LauncherCustomWidget } from '../types';

const POISON = {
    message: '毒药消息POISONMSG',
    activity: '毒药活动POISONACT',
    location: '毒药地点POISONLOC',
    nextActivity: '毒药下一项POISONNEXT',
    mood: '毒药心情POISONMOOD',
    anniversary: '毒药纪念日POISONANNI',
    unread: 4321,
    days: 9876,
    expense: 13579.24,
    income: 24680.13,
    balance: 11100.89,
} as const;
/** 任何属性值里都不许出现的片段：自由文本、金额、天数、未读数。 */
const FORBIDDEN_IN_ATTRIBUTES = ['POISON', String(POISON.unread), String(POISON.days), String(POISON.expense), String(POISON.income), String(POISON.balance)];

const state = vi.hoisted(() => ({ templateData: {} as Record<string, string>, theme: {} as Record<string, unknown> }));

vi.mock('../context/OSContext', () => ({
    isPaperWallpaper: () => false,
    useOS: () => ({
        theme: state.theme, characters: [], activeCharacterId: null, unreadMessages: {}, lastMsgTimestamp: 0, isDataLoaded: true,
        virtualTime: { hours: 9, minutes: 0, day: 'Mon' }, userProfile: { name: '小明' },
        openApp: () => {}, setActiveCharacterId: () => {}, updateTheme: async () => {}, addToast: () => {},
    }),
}));

vi.mock('../components/launcher/widgetData', () => ({
    useWidgetCharacter: () => ({ id: 'c1', name: '小明', avatar: '', description: '' }),
    useOpenCharacterChat: () => () => {},
    useWidgetUnread: () => POISON.unread,
    useLastChatMessage: (charId: string | undefined) => (charId ? { text: POISON.message, timestamp: Date.now() } : undefined),
    useCharSchedule: () => ({
        status: 'ready',
        current: { startTime: '09:00', activity: POISON.activity, location: POISON.location, emoji: '🌿' },
        next: { startTime: '12:00', activity: POISON.nextActivity },
    }),
    useCharMood: () => ({ label: POISON.mood, emoji: '☀️' }),
    useMonthLedger: () => ({ currency: '¥', expense: POISON.expense, income: POISON.income, balance: POISON.balance }),
    useWidgetAnniversary: () => ({ anniversary: { id: 'a1', title: POISON.anniversary, date: '2026-12-25', charId: 'c1' }, date:'2026-12-25', label:'还有 '+POISON.days+' 天',days: POISON.days, state: 'future' }),
    useWidgetTemplateData: () => state.templateData,
}));

/** 把标记解析成 DOM，收集所有属性值和所有文本。 */
function inspect(markup: string): { attributes: string[]; text: string } {
    const root = document.createElement('div');
    root.innerHTML = markup;
    const attributes = [...root.querySelectorAll('*')].flatMap(element => [...element.attributes].map(attr => `${element.tagName.toLowerCase()} ${attr.name}="${attr.value}"`));
    return { attributes, text: root.textContent || '' };
}

const sizeOf = (text: string) => {
    const [w, h] = text.split('x').map(Number);
    return { w, h };
};

describe('信息组件：私人数据只在文本节点里', () => {
    it.each([
        ['chatShortcut', '../components/launcher/widgets/ChatShortcutWidget', ['1x1', '2x1'], [`${POISON.unread} 条未读`]],
        ['chatPreview', '../components/launcher/widgets/ChatPreviewWidget', ['2x2', '4x2'], [POISON.message]],
        ['charStatus', '../components/launcher/widgets/CharStatusWidget', ['2x2', '4x1'], [POISON.activity, POISON.mood]],
        ['bankMonth', '../components/launcher/widgets/BankMonthWidget', ['2x2', '2x1'], [String(POISON.expense), String(POISON.balance)]],
        ['anniversary', '../components/launcher/widgets/AnniversaryWidget', ['2x2', '2x1'], [POISON.anniversary, String(POISON.days)]],
    ] as const)('%s', async (kind, path, sizes, shown) => {
        const Widget = (await import(path)).default as React.FC<Record<string, unknown>>;
        for (const size of sizes) {
            const markup = renderToStaticMarkup(React.createElement(Widget, { id: `widget:${kind}#a1b2c`, size: sizeOf(size), config: {}, editing: false, staticPreview: false }));
            const { attributes, text } = inspect(markup);
            // 数据确实渲染出来了（否则这条测试什么也没测到）
            if (size !== '1x1') for (const value of shown) expect(text, `${kind} ${size}`).toContain(value);
            for (const attribute of attributes) {
                for (const forbidden of FORBIDDEN_IN_ATTRIBUTES) expect(attribute, `${kind} ${size}`).not.toContain(forbidden);
            }
        }
    });
});

const TEMPLATE: LauncherCustomWidget = {
    id: 'poison', name: '毒药模板', sizes: ['2x2'],
    html: '<div class="m">{{chat.lastMessage}}</div><b>{{bank.balance}}</b>',
    css: '.m{color:red}',
};

describe('模板组件：真实桌面上带数据的文档不进主页面', () => {
    const created: Blob[] = [];
    const revoked: string[] = [];
    let counter = 0;
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    const stubUrls = () => {
        created.length = 0;
        revoked.length = 0;
        URL.createObjectURL = (blob: Blob) => { created.push(blob); counter += 1; return `blob:test/${counter}`; };
        URL.revokeObjectURL = (url: string) => { revoked.push(url); };
    };
    afterEach(() => {
        URL.createObjectURL = original.create;
        URL.revokeObjectURL = original.revoke;
    });

    const setTemplateData = (message: string) => {
        state.templateData = { 'chat.lastMessage': message, 'bank.balance': String(POISON.balance) };
        state.theme = { launcherCustomWidgets: [TEMPLATE] };
    };
    const props = (staticPreview: boolean) => ({ id: 'widget:custom:poison#a1b2c', size: { w: 2, h: 2 }, config: {}, editing: false, staticPreview });

    it('静态标记里完全没有数据，iframe 带 inert', async () => {
        setTemplateData(POISON.message);
        const TemplateWidget = (await import('../components/launcher/widgets/TemplateWidget')).default;
        const markup = renderToStaticMarkup(React.createElement(TemplateWidget, props(false)));
        for (const forbidden of FORBIDDEN_IN_ATTRIBUTES) expect(markup).not.toContain(forbidden);
        expect(markup).not.toContain('srcDoc');
        expect(markup).toMatch(/<iframe[^>]* inert=""/);
    });

    it('挂载后文档放进 blob 地址；内容没变不换地址，变了换新的并回收旧的，卸载时回收', async () => {
        stubUrls();
        setTemplateData(POISON.message);
        const TemplateWidget = (await import('../components/launcher/widgets/TemplateWidget')).default;
        const container = document.createElement('div');
        const root = createRoot(container);
        await act(async () => { root.render(React.createElement(React.StrictMode, null, React.createElement(TemplateWidget, props(false)))); });

        const iframe = container.querySelector('iframe')!;
        const firstUrl = iframe.getAttribute('src');
        expect(firstUrl).toMatch(/^blob:test\//);
        expect(iframe.hasAttribute('srcdoc')).toBe(false);
        expect(iframe.hasAttribute('inert')).toBe(true);
        for (const forbidden of FORBIDDEN_IN_ATTRIBUTES) expect(container.innerHTML).not.toContain(forbidden);
        // 严格模式下 effect 跑两遍：建出来的地址除了正在用的那个都已回收
        expect(created.length - revoked.length).toBe(1);
        const doc = await created[created.length - 1].text();
        expect(doc).toContain(POISON.message);
        expect(doc).toContain('Content-Security-Policy');

        // 数据对象换了、内容没变：地址不变，iframe 不重载
        const createdBefore = created.length;
        setTemplateData(POISON.message);
        await act(async () => { root.render(React.createElement(React.StrictMode, null, React.createElement(TemplateWidget, props(false)))); });
        expect(container.querySelector('iframe')!.getAttribute('src')).toBe(firstUrl);
        expect(created.length).toBe(createdBefore);

        // 内容变了：换新地址，旧的回收
        setTemplateData(`${POISON.message}新`);
        await act(async () => { root.render(React.createElement(React.StrictMode, null, React.createElement(TemplateWidget, props(false)))); });
        const secondUrl = container.querySelector('iframe')!.getAttribute('src');
        expect(secondUrl).not.toBe(firstUrl);
        expect(revoked).toContain(firstUrl);

        await act(async () => { root.unmount(); });
        expect(revoked).toContain(secondUrl);
        expect(created.length).toBe(revoked.length);
    });

    it('静态预览（示例数据）仍用 srcdoc，能同步渲染', async () => {
        setTemplateData('示例消息');
        const TemplateWidget = (await import('../components/launcher/widgets/TemplateWidget')).default;
        const markup = renderToStaticMarkup(React.createElement(TemplateWidget, props(true)));
        expect(markup).toContain('srcDoc=');
        expect(markup).toContain('示例消息');
    });
});
