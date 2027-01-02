// @vitest-environment jsdom
// 回归守卫：v3.25 的启动公告和更新说明在各构建里只写这份构建有的内容；公告不和圣诞两条互相挤掉。
import type React from 'react';
import type { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { openApp } = vi.hoisted(() => ({ openApp: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ openApp, closeApp: () => {}, addToast: () => {} }) }));
vi.mock('../components/SullyHelpDesk', () => ({ SullyHelpDesk: () => null }));

const TESTFLIGHT = { VITE_NATIVE_TARGET: 'ios' };
const STORE = { VITE_NATIVE_TARGET: 'ios', VITE_IOS_STORE: '1' };
const KEY = 'sullyos_update_20261227_v325_seen';
let host: HTMLElement, root: Root;
let React2: typeof React, act2: typeof act;
/** 按构建变量重新载入，返回这份构建的公告队列和使用帮助。 */
const load = async (env: Record<string, string> = {}) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    vi.resetModules();
    React2 = (await import('react')).default; act2 = (await import('react')).act;
    root = (await import('react-dom/client')).createRoot(host);
    return { ...await import('../components/UpdateNotificationEvent'), ...await import('./updateNoticeQueue'), FAQ: await import('../apps/FAQApp'), back: (await import('./localBackHandlers')).handleLocalBack };
};
const button = (label: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.includes(label))!;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers({ now: new Date(2026, 11, 27, 9), toFake: ['Date'] });
    localStorage.clear(); openApp.mockClear();
    localStorage.setItem('sullyos_update_20270102_widget_face_seen', '1'); // 组件大小公告另有测试（utils/widgetFace.test.ts）
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    host = document.createElement('div'); document.body.append(host);
});
afterEach(async () => { await act2(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetModules(); });

const SHARED = ['手机横屏', '更多内容可由云端生成', '聊天美化'];
it.each([
    ['网页版与安卓', {}, ['应用市场', ...SHARED], true, '去应用市场', 'app_market'],
    ['TestFlight', TESTFLIGHT, ['应用市场', ...SHARED], false, '去应用市场', 'app_market'],
    ['App Store', STORE, SHARED, false, '去主动消息设置', 'settings'],
] as const)('%s：公告和更新说明同一份内容', async (_name, env, titles, canSubmit, visit, target) => {
    const app = await load(env);
    await act2(async () => root.render(React2.createElement(app.UpdateNotificationController, { onClose: () => {} })));
    expect([...host.querySelectorAll('h3')].map(item => item.textContent)).toEqual(titles);
    const notice = host.textContent!;
    expect(notice.includes('提交自己制作的 App')).toBe(canSubmit);
    if (env === STORE) expect(notice).not.toMatch(/应用市场|自定义 App/);
    await act2(async () => button(visit).click());
    expect(openApp).toHaveBeenCalledWith(target);
    expect(localStorage.getItem(KEY)).toBe('1');

    const entry = app.FAQ.VISIBLE_CHANGELOG_ENTRIES[0];
    expect(entry).toMatchObject({ date: '2026-12-27', subtitle: titles.join(' · ') });
    sessionStorage.setItem(app.FAQ_TARGET_SECTION_KEY, entry.id);
    await act2(async () => root.render(React2.createElement(app.FAQ.default)));
    expect([...host.querySelectorAll('article h2')].map(item => item.textContent)).toEqual(titles);
    for (const text of host.querySelectorAll('article section p')) expect(notice).toContain(text.textContent);
});

it('圣诞两条先弹、各占一轮，之后轮到版本公告；关掉后不再弹', async () => {
    vi.setSystemTime(new Date(2026, 11, 24, 20));
    const app = await load();
    const shown: string[] = [];
    for (let launch = 0; launch < 3; launch += 1) {
        const onClose = vi.fn();
        await act2(async () => root.render(React2.createElement(app.UpdateNotificationController, { key: launch, onClose })));
        shown.push(host.querySelector('dialog')!.textContent!.includes('v3.25') ? 'v3.25' : '圣诞');
        await act2(async () => { app.back(); });
    }
    expect(shown).toEqual(['圣诞', '圣诞', 'v3.25']);
    expect(app.isNoticePending(KEY)).toBe(false);
});

it('新装设备首次确认时记为看过，不弹', async () => {
    const app = await load();
    app.markUpdateNotificationsSeen();
    expect(localStorage.getItem(KEY)).toBe('1');
    expect(app.UPDATE_QUEUE_KEYS).toContain(KEY);
});
