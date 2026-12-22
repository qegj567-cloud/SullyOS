// @vitest-environment jsdom
/** 系统样式：待确认记录跨刷新、守护样式、不合格时不注入、确认条的还原与保留、桌面自检、备份归属（docs/system-style.md）。 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SystemStyleSlot from '../components/os/SystemStyleSlot';
import { AppID } from '../types';
import { trackEvent } from './analytics';
import { openSpaceDB } from './db';
import { openBackupZip } from './backupZipReader';
import { importLegacyAsIndependentUser } from './legacyIndependentUserImport';
import { isDesktopBrokenBy, isDesktopUnusable, probeDesktop } from './systemStyleCheck';
import { keepSystemStyle, markSystemStylePending, resetSystemStyleStateForTest, SYSTEM_STYLE_STATE_KEY } from './systemStyleState';
import { exportUserSpaces, importUserSpaces, privateLocalExcluded } from './userSpaceBackup';
import { commitSpaceRows } from './userSpaceData';
import { isSharedSpaceKey, readSpaceLocal, saveUserSpaces } from './userSpaces';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
const os = { theme: {} as { systemCustomCss?: string }, activeApp: 'launcher' as string, isLocked: false, addToast: vi.fn(), updateTheme: vi.fn() };
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const render = async () => {
    await act(async () => root.render(React.createElement(SystemStyleSlot)));
    await act(async () => { await vi.dynamicImportSettled(); await new Promise(resolve => setTimeout(resolve, 40)); });
};
const mount = async () => { root = createRoot(document.body.appendChild(document.createElement('div'))); await render(); };
/** 相当于刷新页面：卸载界面、丢掉内存里的状态，存储不动。 */
const refresh = async () => { await act(async () => root.unmount()); resetSystemStyleStateForTest(); await mount(); };
const styles = () => [...document.body.querySelectorAll('style')].map(style => style.textContent ?? '');
const bar = () => document.querySelector('[role=region][aria-label="系统样式"]')?.shadowRoot ?? null;
const press = async (label: string) => {
    await act(async () => [...bar()!.querySelectorAll('button')].find(button => button.textContent === label)!.click());
    await render();
};
const save = (css: string | undefined) => { markSystemStylePending(os.theme.systemCustomCss, css); os.theme = { systemCustomCss: css }; };

beforeEach(async () => {
    localStorage.clear(); resetSystemStyleStateForTest(); vi.clearAllMocks();
    os.theme = {}; os.activeApp = AppID.Chat; os.isLocked = false;
    os.updateTheme.mockImplementation(async (patch: object) => { os.theme = { ...os.theme, ...patch }; });
    await mount();
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('注入', () => {
    it('没有系统样式时什么都不注入，守护样式也没有', () => { expect(styles()).toEqual([]); expect(bar()).toBeNull(); });
    it('注入重新拼出来的文本，后面跟着守护样式', async () => {
        os.theme = { systemCustomCss: '/* 备注 */ .sully-dock{color:red}' }; await render();
        const [css, guard] = styles();
        expect(css).toContain('.sully-dock'); expect(css).not.toContain('备注');
        for (const name of ['.sully-lockscreen', '.sully-confirm', '.sully-confirm-action', '.sully-confirm-cancel', '.sully-statusbar-error']) expect(guard).toContain(name);
        expect(guard).toContain('@layer sully-system-guard{');
        // 没有待确认的改动就没有确认条
        expect(bar()).toBeNull();
    });
    it('来自预设或备份的不合格样式整段不注入，留下原因', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        os.theme = { systemCustomCss: '.sully-dock{color:red} html{display:none}' }; await render();
        expect(styles()).toEqual([]);
        expect(warn).toHaveBeenCalledWith('[systemStyle] 系统样式未通过校验，未应用', expect.stringContaining('系统界面名称'));
    });
    it('主界面和锁屏都挂了系统样式，锁屏那一处在可点解锁的那层外面', async () => {
        const source = (await import('node:fs')).readFileSync('components/PhoneShell.tsx', 'utf8');
        expect(source.match(/<SystemStyleSlot \/>/g)).toHaveLength(2);
        const lock = source.slice(source.indexOf('if (isLocked) {\n    const lockBg'));
        expect(lock.indexOf('<SystemStyleSlot />')).toBeLessThan(lock.indexOf('className="sully-lockscreen '));
    });
});

describe('确认条', () => {
    it('保存后出现，刷新后仍在，「还原」退回保存前的样式', async () => {
        os.theme = { systemCustomCss: '.sully-dock{color:red}' }; await render();
        save('.sully-dock{color:blue}'); await render();
        expect(bar()!.textContent).toContain('系统样式已应用');
        await refresh();
        expect(bar()!.textContent).toContain('系统样式已应用');
        await press('还原');
        expect(os.updateTheme).toHaveBeenCalledWith({ systemCustomCss: '.sully-dock{color:red}' });
        expect(bar()).toBeNull();
        expect(vi.mocked(trackEvent).mock.calls).toEqual([['还原系统样式', { 桌面异常: '否' }]]);
        await refresh();
        expect(bar()).toBeNull();
    });
    it('「保留」之后不再出现，样式不变', async () => {
        save('.sully-dock{color:blue}'); await render();
        await press('保留');
        expect(bar()).toBeNull(); expect(os.updateTheme).not.toHaveBeenCalled(); expect(trackEvent).not.toHaveBeenCalled();
        await refresh();
        expect(bar()).toBeNull(); expect(styles()[0]).toContain('blue');
        expect(localStorage.getItem(SYSTEM_STYLE_STATE_KEY)).toBeNull();
    });
    it('连着保存两次都没确认，还原退回最后一次确认过的', async () => {
        os.theme = { systemCustomCss: '.sully-dock{color:red}' };
        save('.sully-dock{color:blue}'); save('.sully-dock{color:green}'); await render();
        await press('还原');
        expect(os.theme.systemCustomCss).toBe('.sully-dock{color:red}');
    });
    it('第一次写时还原等于清除；清空、改回原样、样式被别处换掉都不再提示', async () => {
        save('.sully-dock{color:blue}'); await render(); await press('还原');
        expect(os.updateTheme).toHaveBeenCalledWith({ systemCustomCss: undefined });
        save('.sully-dock{color:blue}'); save(undefined);
        expect(localStorage.getItem(SYSTEM_STYLE_STATE_KEY)).toBeNull();
        save('.sully-dock{color:blue}'); os.theme = { systemCustomCss: '.sully-dock{color:pink}' }; await render();
        expect(bar()).toBeNull();
    });
    it('锁屏时也有；本机记录损坏时忽略并留下原因', async () => {
        os.isLocked = true; save('.sully-dock{color:blue}'); await render();
        expect(bar()).not.toBeNull();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        localStorage.setItem(SYSTEM_STYLE_STATE_KEY, '{'); await refresh();
        expect(bar()).toBeNull(); expect(warn).toHaveBeenCalledWith('[systemStyle] 本机状态无法解析，已忽略', expect.anything());
    });
});

describe('桌面自检', () => {
    it('看不见、没有大小、全部点不到桌面内容算无法使用；有一处点得到就算可用', () => {
        const usable = { shown: true, width: 390, height: 800, hits: [false, true, false] };
        expect(isDesktopUnusable(usable)).toBe(false);
        for (const patch of [{ shown: false }, { width: 0 }, { height: 10 }, { hits: [false, false] }, { hits: [] }]) expect(isDesktopUnusable({ ...usable, ...patch })).toBe(true);
    });
    it.each(['launcher-desktop', 'homely-desktop', 'sully-launcher-companion', 'sully-launcher-mobilegame', 'sully-launcher-tamagotchi'])('%s：找到最里面的根，外层被藏掉也认得出', name => {
        const special = name !== 'launcher-desktop';
        document.body.innerHTML = `<div data-sully-foreground-app="launcher">${special ? '<div class="special-home-pages"><div class="special-home-front">' : ''}<div class="${name}"><b>图标</b></div>${special ? '</div></div>' : ''}</div>`;
        const desktop = document.querySelector(`.${name}`)!, inner = desktop.querySelector('b');
        const rect = { left: 0, top: 0, width: 390, height: 800, right: 390, bottom: 800, x: 0, y: 0, toJSON() {} };
        vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(rect);
        (document as any).elementFromPoint = vi.fn(() => inner);
        try {
            expect(isDesktopUnusable(probeDesktop()!)).toBe(false);
            // 只点到桌面空白的根，说明里面的内容都没了
            (document as any).elementFromPoint = () => desktop;
            expect(isDesktopUnusable(probeDesktop()!)).toBe(true);
            (document as any).elementFromPoint = () => inner;
            (document.querySelector('[class]') as HTMLElement).style.opacity = '0';
            expect(isDesktopUnusable(probeDesktop()!)).toBe(true);
        } finally { delete (document as any).elementFromPoint; }
    });
    it('桌面还没渲染出来不下结论；拿掉样式也不恢复的不算它造成的', () => {
        document.body.innerHTML = '<div data-sully-foreground-app="launcher"></div>';
        const sheet = { disabled: false } as CSSStyleSheet;
        expect(probeDesktop()).toBeNull(); expect(isDesktopBrokenBy(sheet)).toBe(false);
        document.body.innerHTML = '<div data-sully-foreground-app="launcher"><div class="launcher-desktop"><b>图标</b></div></div>';
        vi.spyOn(document.querySelector('.launcher-desktop')!, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 390, height: 800 } as DOMRect);
        try {
            // 全屏公告挡着：停用系统样式后仍然点不到桌面
            (document as any).elementFromPoint = () => document.body;
            expect(isDesktopBrokenBy(sheet)).toBe(false);
            // 系统样式挡着：停用后就点得到
            (document as any).elementFromPoint = () => sheet.disabled ? document.querySelector('b') : document.body;
            expect(isDesktopBrokenBy(sheet)).toBe(true);
            expect(sheet.disabled).toBe(false);
        } finally { delete (document as any).elementFromPoint; }
    });
    it('桌面被弄坏时重新提示；选「仍然保留」后同一份样式不再提示，换一份会重新检查', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const desktop = document.body.appendChild(document.createElement('div'));
        desktop.setAttribute('data-sully-foreground-app', 'launcher'); desktop.innerHTML = '<div class="launcher-desktop"><b>图标</b></div>';
        vi.spyOn(desktop.firstElementChild!, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 390, height: 800 } as DOMRect);
        const injected = () => document.body.querySelector('style')?.sheet;
        (document as any).elementFromPoint = () => injected()?.disabled ? desktop.querySelector('b') : document.body;
        const wait = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 1200)); });
        try {
            os.activeApp = AppID.Launcher; os.theme = { systemCustomCss: '.sully-dock{color:red}' };
            await render(); await wait();
            expect(bar()!.textContent).toContain('系统样式可能导致桌面无法显示');
            expect(warn).toHaveBeenCalled();
            await press('仍然保留'); expect(bar()).toBeNull();
            await refresh(); await wait(); expect(bar()).toBeNull();
            os.theme = { systemCustomCss: '.sully-dock{color:blue}' }; await render(); await wait();
            await press('还原');
            expect(os.updateTheme).toHaveBeenCalledWith({ systemCustomCss: undefined });
            expect(vi.mocked(trackEvent).mock.calls).toEqual([['仍然保留系统样式'], ['还原系统样式', { 桌面异常: '是' }]]);
        } finally { delete (document as any).elementFromPoint; }
    }, 15_000);
});

describe('备份', () => {
    const css = '.sully-dock{color:red}';
    beforeEach(async () => {
        saveUserSpaces([{ id: 'default', name: '小明' }]);
        const db = await openSpaceDB('default');
        await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).filter(name => name !== 'blob_assets').map(name => [name, []])), true);
    });
    it('系统样式随主题进备份并恢复；本机的确认状态不带走，也不被恢复改写', async () => {
        expect(isSharedSpaceKey(SYSTEM_STYLE_STATE_KEY)).toBe(false);
        expect(privateLocalExcluded(SYSTEM_STYLE_STATE_KEY)).toBe(true);
        localStorage.setItem('os_theme', JSON.stringify({ hue: 200, systemCustomCss: css }));
        markSystemStylePending(undefined, css);
        const blob = await exportUserSpaces('text_only', 'all');
        const manifest = JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('user-spaces.json')!.async('string'));
        expect(JSON.parse(manifest.spaces[0].local.os_theme).systemCustomCss).toBe(css);
        expect(manifest.spaces[0].local).not.toHaveProperty(SYSTEM_STYLE_STATE_KEY);
        localStorage.setItem('os_theme', JSON.stringify({ hue: 1 }));
        const zip = await openBackupZip(blob);
        try { await importUserSpaces(zip, false); } finally { await zip.close(); }
        expect(JSON.parse(localStorage.getItem('os_theme')!).systemCustomCss).toBe(css);
    });
    it('单用户备份迁入独立用户带着系统样式；旧备份没有这一项也不报错', async () => {
        const [user] = await importLegacyAsIndependentUser({ characters: [{ id: 'c1', name: '阿澈' }], theme: { hue: 200, systemCustomCss: css } } as any, null);
        expect(JSON.parse(readSpaceLocal(user.id).os_theme).systemCustomCss).toBe(css);
        const [old] = await importLegacyAsIndependentUser({ characters: [{ id: 'c2', name: '阿澈' }], theme: { hue: 200 } } as any, null);
        expect(JSON.parse(readSpaceLocal(old.id).os_theme).systemCustomCss).toBeUndefined();
    });
    it('提醒后保留的记录也只在本机', () => {
        keepSystemStyle(css, true);
        expect(localStorage.getItem(SYSTEM_STYLE_STATE_KEY)).not.toContain('sully-dock');
    });
});
