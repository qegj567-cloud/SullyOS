// @vitest-environment jsdom
/** 系统样式：待确认记录跨刷新、守护样式、不合格时不注入、确认条的还原与保留、桌面自检、备份归属（docs/system-style.md）。 */
import { settleTurns } from './testSettle';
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
import { loadedRulesError } from './systemCustomCss';
import { checkSystemStyle, isDesktopUsable, isLockScreenUsable } from './systemStyleCheck';
import { keepSystemStyle, markSystemStylePending, rememberRevertedStyle, resetSystemStyleStateForTest, SYSTEM_STYLE_STATE_KEY } from './systemStyleState';
import { exportUserSpaces, importUserSpaces, privateLocalExcluded } from './userSpaceBackup';
import { commitSpaceRows } from './userSpaceData';
import { isSharedSpaceKey, readSpaceLocal, saveUserSpaces } from './userSpaces';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./systemCustomCss', async original => {
    const real = await original<typeof import('./systemCustomCss')>();
    return { ...real, loadedRulesError: vi.fn(real.loadedRulesError) };
});
const os = { theme: {} as { systemCustomCss?: string }, activeApp: 'launcher' as string, isLocked: false, addToast: vi.fn(), updateTheme: vi.fn() };
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const render = async () => {
    await act(async () => root.render(React.createElement(SystemStyleSlot)));
    await act(async () => { await vi.dynamicImportSettled(); await settleTurns(40); });
};
const mount = async () => { root = createRoot(document.body.appendChild(document.createElement('div'))); await render(); };
/** 相当于刷新页面：卸载界面、丢掉内存里的状态，存储不动。 */
const refresh = async () => { await act(async () => root.unmount()); resetSystemStyleStateForTest(); await mount(); };
/** 只重新挂载，内存里的状态还在：锁屏和主界面之间切换。 */
const refreshView = async () => { await act(async () => root.unmount()); await mount(); };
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
        expect(guard).toContain('.sully-lockscreen{display:block!important;visibility:visible!important;pointer-events:auto!important}');
        expect(guard).toContain('.sully-confirm,.sully-statusbar-error{display:flex!important}.sully-confirm-actions{display:grid!important}.sully-confirm-action,.sully-confirm-cancel{display:block!important;position:relative!important;z-index:1!important}');
        expect(guard).toContain('.sully-confirm,.sully-confirm-actions,.sully-confirm-action,.sully-confirm-cancel,.sully-statusbar-error{visibility:visible!important;pointer-events:auto!important}');
        // 禁用的按钮要能变淡
        expect(guard).toContain('.sully-confirm,.sully-confirm-actions,.sully-confirm-action:not(:disabled),.sully-confirm-cancel:not(:disabled),.sully-statusbar-error{opacity:1!important}');
        expect(guard).toContain('.sully-confirm::before,.sully-confirm::after,.sully-confirm ::before,.sully-confirm ::after{pointer-events:none!important}');
        const [plain, layered] = guard.split('@layer sully-system-guard{');
        expect(layered).toBe(`${plain}}`);
        // 没有待确认的改动就没有确认条
        expect(bar()).toBeNull();
    });
    it('来自预设或备份的不合格样式整段不注入，留下原因', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        os.theme = { systemCustomCss: '.sully-dock{color:red} html{display:none}' }; await render();
        expect(styles()).toEqual([]);
        expect(warn).toHaveBeenCalledWith('[systemStyle] 系统样式未通过校验，未应用', expect.stringContaining('系统界面名称'));
        // 主界面和锁屏各挂一处、反复挂载，同一份只计一次，不带规则内容
        await refreshView();
        expect(vi.mocked(trackEvent).mock.calls).toEqual([['系统样式未生效', { 原因: '校验未通过' }]]);
    });
    it('浏览器读出来的规则没通过复核时整段撤下，待确认的那一次也不给确认条', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.mocked(loadedRulesError).mockReturnValueOnce('包含嵌套规则');
        save('.sully-dock{color:red}'); await render();
        expect(styles()).toEqual([]); expect(bar()).toBeNull();
        expect(warn).toHaveBeenCalledWith('[systemStyle] 系统样式未通过复核，已撤下', '包含嵌套规则');
        expect(vi.mocked(trackEvent).mock.calls).toEqual([['系统样式未生效', { 原因: '复核未通过' }]]);
        // 换一份合格的照常生效
        save('.sully-dock{color:blue}'); await render();
        expect(styles()[0]).toContain('blue');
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
        expect(JSON.parse(localStorage.getItem(SYSTEM_STYLE_STATE_KEY)!).pending).toBeUndefined();
        save('.sully-dock{color:blue}'); os.theme = { systemCustomCss: '.sully-dock{color:pink}' }; await render();
        expect(bar()).toBeNull();
    });
    it('还原后留下被撤下的文本，点「保留」新样式后不再留；存不下时还原照样成功', async () => {
        const stored = () => JSON.parse(localStorage.getItem(SYSTEM_STYLE_STATE_KEY) ?? '{}').reverted;
        save('.sully-dock{color:blue}'); await render(); await press('还原');
        expect(stored()).toBe('.sully-dock{color:blue}');
        await refresh(); expect(stored()).toBe('.sully-dock{color:blue}');
        save('.sully-dock{color:green}'); expect(stored()).toBe('.sully-dock{color:blue}');
        await render(); await press('保留');
        expect(localStorage.getItem(SYSTEM_STYLE_STATE_KEY)).toBeNull();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
        expect(() => rememberRevertedStyle('.sully-dock{}')).not.toThrow();
        expect(warn).toHaveBeenCalledWith('[systemStyle] 未能留存还原前的样式', expect.any(Error));
    });
    it('主题没存成时放回原来的待确认记录', () => {
        markSystemStylePending('.a', '.b');
        const undo = markSystemStylePending('.b', '.c');
        undo();
        expect(JSON.parse(localStorage.getItem(SYSTEM_STYLE_STATE_KEY)!)).toEqual({ pending: { previous: '.a', applied: '.b' } });
    });
    it('点「保留」却写不进存储时提示并记日志，确认条仍在', async () => {
        save('.sully-dock{color:blue}'); await render();
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
        await press('保留');
        expect(error).toHaveBeenCalledWith('[systemStyle] 记录保留系统样式失败', expect.any(Error));
        expect(os.addToast).toHaveBeenCalledWith('保存失败，请重试', 'error');
        expect(bar()).not.toBeNull();
    });
    it('锁屏时也有；本机记录损坏时忽略并留下原因', async () => {
        os.isLocked = true; save('.sully-dock{color:blue}'); await render();
        expect(bar()).not.toBeNull();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        localStorage.setItem(SYSTEM_STYLE_STATE_KEY, '{'); await refresh();
        expect(bar()).toBeNull(); expect(warn).toHaveBeenCalledWith('[systemStyle] 本机状态无法解析，已忽略', expect.anything());
    });
});

/**
 * 简化的布局：带 data-rect="左,上,宽,高" 的元素占那块地方，写在后面的盖住前面的。
 * isGone 返回的选择器命中的元素（连同里面的）当作 display:none。
 */
function stage(html: string, isGone: () => string = () => '') {
    const box = document.body.appendChild(document.createElement('div'));
    box.innerHTML = html;
    const rectOf = (element: Element) => {
        const hidden = !element.hasAttribute('data-rect') || (!!isGone() && !!element.closest(isGone()));
        const [left, top, width, height] = hidden ? [0, 0, 0, 0] : element.getAttribute('data-rect')!.split(',').map(Number);
        return { left, top, width, height, right: left + width, bottom: top + height };
    };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return rectOf(this) as DOMRect; });
    (document as any).elementFromPoint = (x: number, y: number) => [...document.querySelectorAll('[data-rect]')].reverse()
        .find(element => { const r = rectOf(element); return x >= r.left && x < r.right && y >= r.top && y < r.bottom; }) ?? null;
    return box;
}
const FULL = 'data-rect="0,0,390,800"';
const icon = (attributes = '') => `<button class="sully-app-icon" data-rect="20,400,60,80" ${attributes}><span class="sully-app-icon-tile" data-rect="20,400,60,60"></span><span class="sully-app-icon-label" data-rect="20,460,60,20"></span></button>`;
const desktop = (content: string, name = 'launcher-desktop') => `<div data-sully-foreground-app="launcher" ${FULL}><div class="${name}" ${FULL}>${content}</div></div>`;
const grid = (content: string) => desktop(`<div class="launcher-pages" ${FULL}><button data-rect="20,40,350,90">时钟组件</button>${content}</div>`);
const injected = () => document.body.querySelector('style')?.sheet;
const wait = (ms = 1300) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });

describe('自检', () => {
    afterEach(() => { delete (document as any).elementFromPoint; });
    const usableIn = (html: string, gone = '') => { vi.restoreAllMocks(); document.body.innerHTML = ''; stage(html, () => gone); return isDesktopUsable(); };
    it('至少有一个应用图标看得见也点得到才算可用；只点到空容器或组件不算', () => {
        expect(usableIn(grid(icon()))).toBe(true);
        expect(usableIn(grid(icon()), '.sully-app-icon')).toBe(false);
        expect(usableIn(grid(icon()), '.launcher-desktop')).toBe(false);
        // 按钮还占着位置，里面的底板和名称都没了
        expect(usableIn(grid(icon()), '.sully-app-icon-tile,.sully-app-icon-label')).toBe(false);
        expect(usableIn(grid(`<div style="opacity:0">${icon()}</div>`))).toBe(false);
        expect(usableIn(grid(icon('style="visibility:hidden"')))).toBe(false);
        expect(usableIn(grid(icon()) + `<div ${FULL}></div>`)).toBe(false);
        expect(usableIn(grid(icon('style="opacity:0"') + icon()))).toBe(true);
    });
    it.each(['homely-desktop', 'sully-launcher-companion', 'sully-launcher-mobilegame', 'sully-launcher-tamagotchi'])('%s：没有应用图标，看按钮；外层被藏掉也认得出', name => {
        const page = (style = '') => `<div data-sully-foreground-app="launcher"><div class="special-home-pages"><div class="special-home-front" style="${style}">${desktop('<button data-rect="20,400,60,60">聊天</button>', name)}</div></div></div>`;
        expect(usableIn(page())).toBe(true);
        expect(usableIn(page('opacity:0'))).toBe(false);
        expect(usableIn(page(), 'button')).toBe(false);
    });
    it('桌面没渲染出来、特殊桌面还停在占位时不下结论；组件页打开后不看底下的首页', () => {
        expect(usableIn('<div data-sully-foreground-app="launcher"></div>')).toBeNull();
        expect(usableIn(`<div data-sully-foreground-app="launcher"><div class="special-home-pages"><div class="special-home-front"><div ${FULL}>正在回家…</div></div></div></div>`)).toBeNull();
        expect(usableIn(`<div data-sully-foreground-app="launcher"><div inert>${desktop('<button data-rect="1,1,50,50"></button>', 'homely-desktop')}</div></div>`)).toBeNull();
    });
    it('锁屏按外面那层的范围看，缩成一小块或移走都算无法使用', () => {
        const lock = (rect: string) => { vi.restoreAllMocks(); document.body.innerHTML = ''; stage(`<main ${FULL}><div class="sully-lockscreen" data-rect="${rect}"><b data-rect="${rect}"></b></div></main>`); return isLockScreenUsable(); };
        expect(lock('0,0,390,800')).toBe(true); expect(lock('40,80,310,640')).toBe(true);
        for (const rect of ['0,0,0,0', '0,0,390,40', '780,0,390,800']) expect(lock(rect), rect).toBe(false);
        document.body.innerHTML = ''; expect(isLockScreenUsable()).toBeNull();
    });
    it('拿掉样式就恢复才算它造成的；拿掉也不能用、或还没渲染出来，都不下结论', () => {
        const sheet = { disabled: false } as CSSStyleSheet;
        expect(checkSystemStyle(sheet, () => true)).toBe('ok');
        expect(checkSystemStyle(sheet, () => null)).toBe('unknown');
        expect(checkSystemStyle(sheet, () => false)).toBe('unknown');
        expect(checkSystemStyle(sheet, () => sheet.disabled)).toBe('broken');
        expect(sheet.disabled).toBe(false); expect(document.head.textContent).not.toContain('transition:none');
    });
    it('桌面被弄坏时重新提示；选「仍然保留」后同一份样式不再提示，换一份会重新检查', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        stage(grid(icon()), () => injected()?.disabled ? '' : '.sully-app-icon');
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
    }, 15_000);
    it('开头得不出结论时继续查：特殊桌面加载完、公告关掉之后仍能发现', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const box = stage('<div data-sully-foreground-app="launcher"><div class="special-home-pages"><div class="special-home-front"></div></div></div>', () => injected()?.disabled ? '' : '.homely-desktop');
        os.activeApp = AppID.Launcher; os.theme = { systemCustomCss: '.homely-desktop{display:none}' };
        await render(); expect(bar()).toBeNull();
        box.querySelector('.special-home-front')!.innerHTML = '<div class="homely-desktop" data-rect="0,0,390,800"><button data-rect="20,400,60,60"></button></div>';
        const cover = document.body.appendChild(document.createElement('div')); cover.setAttribute('data-rect', '0,0,390,800');
        await wait(1700); expect(bar()).toBeNull();
        cover.remove(); await wait(4000);
        expect(bar()!.textContent).toContain('系统样式可能导致桌面无法显示');
    }, 15_000);
    it('锁屏点不到时提示，只能还原；之前选过保留也照样提示', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        stage(`<main ${FULL}><div class="sully-lockscreen" ${FULL}></div></main>`, () => injected()?.disabled ? '' : '.sully-lockscreen');
        const css = '.sully-lockscreen{height:0!important}';
        keepSystemStyle(css, true);
        os.isLocked = true; os.theme = { systemCustomCss: css }; await render(); await wait();
        expect(bar()!.textContent).toContain('系统样式可能导致锁屏无法显示');
        expect([...bar()!.querySelectorAll('button')].map(button => button.textContent)).toEqual(['还原']);
        await press('还原');
        expect(os.theme.systemCustomCss).toBeUndefined();
        expect(vi.mocked(trackEvent).mock.calls).toEqual([['还原系统样式', { 桌面异常: '锁屏' }]]);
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
