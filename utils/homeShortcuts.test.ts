// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {HomeShortcuts, useHomeShortcutOpen, useHomeShortcuts} from '../components/os/HomeShortcuts';
import {AppID, type OSTheme} from '../types';
import {mergeAppliedTheme, selectBeautyShareContents} from './beautyShareContents';
import {assignHomeShortcut, cleanHomeShortcuts, homeShortcutById} from './homeShortcuts';
import {writeDisabledApps} from './disabledApps';
import {handleLocalBack} from './localBackHandlers';

const {os, track} = vi.hoisted(() => ({
  os: {
    theme: {} as Partial<OSTheme>, activeApp: 'launcher', isLocked: false, customIcons: {music: 'test.png'},
    openApp: vi.fn(), updateTheme: vi.fn(), addToast: vi.fn(),
  },
  track: vi.fn(),
}));
vi.mock('../context/OSContext', () => ({useOS: () => os}));
vi.mock('./homeShortcutAnalytics', () => ({trackHomeShortcut: track}));

const residentOpen = vi.fn();
function Fixture() {
  const shortcut = useHomeShortcuts();
  const first = shortcut('homely-call', AppID.Call, residentOpen);
  const second = shortcut('homely-date', AppID.Date);
  return React.createElement('nav', {'aria-expanded':useHomeShortcutOpen()}, [first, second].map(item =>
    React.createElement('button', {key:item.props['data-home-shortcut'], ...item.props}, item.icon, item.app.name)));
}

let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
const render = () => act(() => root.render(React.createElement(HomeShortcuts,{children:React.createElement(Fixture)})));
const first = () => host.querySelector<HTMLButtonElement>('[data-home-shortcut="homely-call"]')!;
const menu = () => host.querySelector<HTMLDialogElement>('dialog[open]');
const send = (type: string, x = 12) => act(() => {
  first().dispatchEvent(new PointerEvent(type, {bubbles:true, isPrimary:true, pointerId:1, clientX:x}));
});
const hold = () => {send('pointerdown'); act(() => {vi.advanceTimersByTime(500);});};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  os.theme = {skin:'homely'};
  os.activeApp = 'launcher';
  os.updateTheme.mockImplementation(async value => { os.theme = {...os.theme, ...value}; });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  render();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('短按沿用主题的角色入口，长按后松手不打开原应用，可搜索替换、自定义图标和还原', async () => {
  send('pointerdown');send('pointerup');
  act(() => first().click());
  expect(residentOpen).toHaveBeenCalledWith(AppID.Call);
  hold();
  send('pointerup');act(() => first().click());
  expect(residentOpen).toHaveBeenCalledOnce();
  expect(track).toHaveBeenCalledWith('打开','homely');
  expect(host.querySelector('nav')?.getAttribute('aria-expanded')).toBe('true');
  expect(document.documentElement.hasAttribute('data-sully-modal-open')).toBe(true);
  const input = menu()!.querySelector('input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'  音乐 ');
    input.dispatchEvent(new Event('input', {bubbles:true}));
  });
  const options = menu()!.querySelectorAll<HTMLButtonElement>('.home-shortcut-options button');
  expect(options.length).toBe(1);
  await act(async () => options[0].click());
  render();
  expect(menu()).toBeNull();
  expect(host.querySelector('nav')?.getAttribute('aria-expanded')).toBe('false');
  expect(first().textContent).toBe('音乐');
  expect(first().querySelector('img')?.getAttribute('src')).toBe('test.png');
  expect(os.updateTheme).toHaveBeenCalledWith({homeShortcuts:{homely:{'homely-call':AppID.Music}}});
  expect(track).toHaveBeenLastCalledWith('替换','homely');
  send('pointerdown');send('pointerup');act(() => first().click());
  expect(residentOpen).toHaveBeenLastCalledWith(AppID.Music);
  hold();
  await act(async () => menu()!.querySelector<HTMLButtonElement>('footer button')!.click());
  expect(os.updateTheme).toHaveBeenLastCalledWith({homeShortcuts:undefined});
  expect(track).toHaveBeenLastCalledWith('还原','homely');
});

it('移动、取消、失焦和切换到其他应用会中止长按，不会触发幽灵点击', () => {
  for (const cancel of [
    () => send('pointermove', 30), () => send('pointercancel'), () => send('lostpointercapture'),
    () => window.dispatchEvent(new Event('blur')), () => {os.activeApp='settings';render();},
  ]) {
    send('pointerdown');
    cancel();
    act(() => {vi.advanceTimersByTime(600);});
    act(() => first().click());
  }
  expect(track).not.toHaveBeenCalled();
  expect(residentOpen).not.toHaveBeenCalled();
  expect(menu()).toBeNull();
});

it('右键、系统返回和键盘菜单均可用，失败后保留菜单并允许重试', async () => {
  act(() => {first().dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));});
  expect(menu()).toBeTruthy();
  act(() => {expect(handleLocalBack()).toBe(true);});
  expect(document.activeElement).toBe(first());
  expect(handleLocalBack()).toBe(false);
  act(() => {first().dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'F10',shiftKey:true}));});
  os.updateTheme.mockRejectedValueOnce(new Error('failed'));
  const option = menu()!.querySelector<HTMLButtonElement>('.home-shortcut-options button[aria-pressed="false"]')!;
  await act(async () => option.click());
  expect(track).toHaveBeenLastCalledWith('保存失败','homely');
  expect(os.addToast).toHaveBeenCalledOnce();
  expect(option.disabled).toBe(false);
  await act(async () => option.click());
  expect(menu()).toBeNull();
});

it('独立保存每种皮肤的常用应用，剔除私有条目、隐藏页面、无效应用和未登记槽位', () => {
  const music = assignHomeShortcut(undefined, 'homely', 'homely-call', AppID.Music);
  const multi = assignHomeShortcut(music, 'tamagotchi', 'tamagotchi-call', AppID.DesktopPet);
  expect(multi).toEqual({...music, tamagotchi:{'tamagotchi-call':AppID.DesktopPet}});
  expect(assignHomeShortcut(multi,'tamagotchi','tamagotchi-call',AppID.Call)).toEqual(music);
  for (const id of [AppID.WorldHome, AppID.CharCreatorDev, AppID.CustomApp, AppID.Launcher, 'custom:private' as AppID]) {
    expect(homeShortcutById.has(id)).toBe(false);
    expect(cleanHomeShortcuts({homely:{'homely-call':id}})).toBeUndefined();
  }
  const pack = {type:'sully_appearance_preset',theme:{
    homeShortcuts:{...multi, companion:{private:AppID.Music}},homeWidgetPage:{launcherMusicVisible:true},
  }};
  expect(selectBeautyShareContents(pack).theme.homeShortcuts).toEqual(multi);
  expect(selectBeautyShareContents(pack,{desktop:false}).theme).toEqual({});
  const local = {homeShortcuts:music,homeWidgetPage:{launcherMusicVisible:false}};
  expect(mergeAppliedTheme(pack.theme,local,{desktop:false})).toMatchObject(local);
  expect(mergeAppliedTheme({},local).homeShortcuts).toEqual(music);
});

it('换上来的应用停用时退回原来的图标，保存的选择不变', () => {
  os.theme = {skin:'homely', homeShortcuts:{homely:{'homely-call':AppID.Social}}};
  render();
  expect(first().textContent).toContain('Spark');
  act(() => writeDisabledApps([AppID.Social]));
  expect(first().textContent).toContain('电话');
  expect(first().hidden).toBe(false);
  expect(os.theme.homeShortcuts?.homely?.['homely-call']).toBe(AppID.Social);
  act(() => writeDisabledApps([]));
  expect(first().textContent).toContain('Spark');
});

it('原来的应用停用、又没换过别的时隐藏这个位置', () => {
  act(() => root.render(React.createElement(function Slot() {
    const item = useHomeShortcuts()('mobilegame-dock-social', AppID.Social);
    return React.createElement('button', item.props, item.app.name);
  })));
  const slot = () => host.querySelector<HTMLButtonElement>('[data-home-shortcut="mobilegame-dock-social"]')!;
  expect(slot().hidden).toBe(false);
  act(() => writeDisabledApps([AppID.Social]));
  expect(slot().hidden).toBe(true);
});
