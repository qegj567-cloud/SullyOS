// @vitest-environment jsdom
import React, { act } from 'react';
import { Simulate } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import NavigationBall, { DraggableNavigationBall } from '../components/os/NavigationBall';
import NavigationBallSettings from '../components/settings/NavigationBallSettings';
import { NAVIGATION_SLOT_APPS, resetNavigationBallPosition, setNavigationBallEnabled, setNavigationBallSlot } from './navigationBall';
import { AppID, type ApiPreset } from '../types';
import { handleLocalBack } from './localBackHandlers';
import { requestSettingsFocus, useSettingsFocus } from './settingsNavigation';
import { NAV_APPEARANCE_KEY } from './floatingSettings';
import { readNavigationBallAppearance } from './navigationBallAppearance';
import * as files from './file';
const state = vi.hoisted(() => ({
  isDataLoaded: true, theme: {}, realtimeConfig: {}, cloudBackupConfig: {}, characters: [], characterGroups: [], groups: [], userProfile: {},
  availableModels: [], sysOperation: { status: 'idle' }, isLocked: false, handleBack: vi.fn(), closeApp: vi.fn(), openApp: vi.fn(), addToast: vi.fn(), updateApiConfig: vi.fn(),
  apiConfig: { baseUrl: 'https://first.test', model: 'first', apiKey: 'first-key' }, apiPresets: [] as ApiPreset[],
}));
const sync = vi.hoisted(() => vi.fn());
vi.mock('./amsgStateSync', () => ({ syncAmsgLlmCredentials: sync }));
vi.mock('../context/OSContext', () => ({ useOS: () => state }));
// 裁剪本身另测，这里点一下就交出成品
vi.mock('../components/os/ImageCropDialog', async original => ({
  ...await original<typeof import('../components/os/ImageCropDialog')>(),
  default: ({ onDone, onClose }: { onDone: (blob: Blob) => void; onClose: () => void }) => React.createElement('button', {
    onClick: () => { onDone(new Blob(['cropped'], { type: 'image/jpeg' })); onClose(); },
  }, '裁剪完成'),
}));
vi.mock('./iosStandalone', () => ({ isIOSStandaloneWebApp: () => false, readSafeAreaInsets: () => ({ top: 20, bottom: 24 }) }));
let root: Root, host: HTMLDivElement;
let resize: () => void;
beforeAll(async () => { await import('../apps/Settings'); await import('../components/settings/NavigationSlotPicker'); }, 30000);
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear(); setNavigationBallEnabled(false); state.isLocked = false; vi.clearAllMocks();
  window.dispatchEvent(new StorageEvent('storage', { key: null }));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ width: 320, height: 600, left: 0, top: 0 } as DOMRect);
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resize = callback; } observe() {} disconnect() {} });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const render = async (element: React.ReactNode) => act(async () => root.render(element));
const click = async (button: Element) => act(async () => (button as HTMLElement).click());
it('在当前页面打开聊天预设，取消不改配置，选中整套同步，空库原地打开 API 配置', async () => {
  const preset = { id: 'second', name: '备用', config: { baseUrl: 'https://second.test', apiKey: 'second-key', model: 'second' } };
  state.apiPresets = [preset];
  await act(async () => {
    setNavigationBallEnabled(true);
    setNavigationBallSlot(0, { appId: AppID.Settings, entryId: 'chat-presets' });
  });
  await render(React.createElement(NavigationBall));
  const open = async () => {
    await click(host.querySelector('.navigation-ball-toggle')!);
    await click(host.querySelector('[aria-label="打开设置 › API 配置 › 切换聊天 API 预设"]')!);
  };
  await open();
  const close = () => [...host.querySelectorAll('dialog button')].find(b => b.textContent === '关闭')!;
  await vi.waitFor(() => expect(close()).toBeTruthy());
  expect(host.querySelector('dialog input')).toBeNull();
  await click(close());
  expect(state.updateApiConfig).not.toHaveBeenCalled();
  await open(); await click(host.querySelector('.api-preset-row button')!);
  expect(host.querySelector('dialog')).toBeNull();
  expect(state.updateApiConfig).toHaveBeenCalledWith(expect.objectContaining({ ...preset.config, presetId: preset.id, apiType: 'openai' }));
  expect(sync).toHaveBeenCalledOnce();
  expect(state.openApp).not.toHaveBeenCalled();
  state.apiPresets = [];
  await render(React.createElement(NavigationBall));
  await open();
  expect(host.querySelector('[role=dialog][aria-label="API 配置"]')).toBeTruthy();
  expect(state.openApp).not.toHaveBeenCalled();
});
it('starts disabled, enables from settings immediately, separates back/home and hides on lock/disable', async () => {
  await render(React.createElement(React.Fragment, null, React.createElement(NavigationBallSettings), React.createElement(NavigationBall)));
  expect(host.querySelector('.navigation-ball')).toBeNull();
  const sectionToggle = [...host.querySelectorAll('button')].find(button => button.textContent === '悬浮球设置')!;
  expect(sectionToggle.getAttribute('aria-expanded')).toBe('false'); expect(host.querySelector('[role=switch]')).toBeNull();
  await click(sectionToggle);
  const toggle = host.querySelector('[role=switch]') as HTMLButtonElement;
  await click(toggle); expect(toggle.getAttribute('aria-checked')).toBe('true'); expect(localStorage.getItem('sully_navigation_ball_enabled_v1')).toBe('1');
  await click(sectionToggle); expect(host.querySelector('[role=switch]')).toBeNull(); expect(host.querySelector('.navigation-ball')).not.toBeNull();
  const scroll = vi.fn(); Object.defineProperty(host.querySelector('section'), 'scrollIntoView', { value: scroll });
  await act(async () => requestSettingsFocus('navigation'));
  expect(sectionToggle.getAttribute('aria-expanded')).toBe('true'); expect(scroll).toHaveBeenCalledOnce();
  await click(host.querySelector('.navigation-ball-toggle')!);
  await click(host.querySelector('[aria-label="返回上一级"]')!);
  expect(state.handleBack).toHaveBeenCalledOnce(); expect(state.closeApp).not.toHaveBeenCalled();
  await click(host.querySelector('.navigation-ball-toggle')!);
  await click(host.querySelector('[aria-label="回到桌面"]')!);
  expect(state.closeApp).toHaveBeenCalledOnce();
  state.isLocked = true; await render(React.createElement(NavigationBall)); expect(host.querySelector('.navigation-ball')).toBeNull();
  state.isLocked = false; await act(async()=>setNavigationBallEnabled(false)); await render(React.createElement(NavigationBall)); expect(host.querySelector('.navigation-ball')).toBeNull();
});
it('改色失焦后、传图完成后同步预览和悬浮球，换图取消、复位和重新开启都保留样式', async () => {
  const byText = (text: string) => [...document.querySelectorAll('button')].find(button => button.textContent === text)!;
  const draw = () => render(React.createElement(React.Fragment, null, React.createElement(NavigationBallSettings), React.createElement(NavigationBall)));
  await draw();
  await click(byText('悬浮球设置'));
  await click(host.querySelector('[role=switch]')!);
  const color = host.querySelector<HTMLInputElement>('input[type=color]')!;
  const face = () => host.querySelector<HTMLElement>('.navigation-ball-toggle .navigation-ball-face')!;
  await act(async () => {
    color.value = '#ffffff';
    color.dispatchEvent(new Event('change', { bubbles: true }));
    color.dispatchEvent(new Event('blur')); // 改色在停手或失焦时才保存，悬浮球跟的是保存后的样式
  });
  expect(face().style.backgroundColor).toBe('rgb(255, 255, 255)');
  expect(face().style.color).toBe('rgb(35, 38, 43)');
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
  const file = new File(['original'], 'private.png', { type: 'image/png' });
  const encode = vi.spyOn(files, 'processImageToBlob').mockResolvedValue(new Blob(['ABC'], { type: 'image/webp' }));
  const upload = async () => {
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => { Simulate.change(input); });
    // 裁剪层盖在最上面，换图确认要等它关掉
    expect(byText('更换')).toBeUndefined();
    await click(byText('裁剪完成'));
    expect(byText('裁剪完成')).toBeUndefined();
  };
  await upload();
  await vi.waitFor(() => expect(host.querySelectorAll('.navigation-ball-face img')).toHaveLength(2));
  expect(encode).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/jpeg' }), expect.objectContaining({ maxWidth: 144, flattenGif: true }));
  expect(face().querySelector('img')?.draggable).toBe(false);
  const saved = { color: '#ffffff', image: 'data:image/webp;base64,QUJD' };
  expect(readNavigationBallAppearance()).toEqual(saved);
  await click(byText('恢复悬浮球默认位置'));
  await click(host.querySelector('[role=switch]')!);
  await click(host.querySelector('[role=switch]')!);
  expect(face().querySelector('img')?.getAttribute('src')).toBe(saved.image);
  encode.mockResolvedValueOnce(new Blob(['DEF'], { type: 'image/webp' }));
  await upload();
  await vi.waitFor(() => expect(byText('取消')).toBeTruthy());
  await click(byText('取消'));
  expect(readNavigationBallAppearance()).toEqual(saved);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failure = new Error('decode');
  encode.mockRejectedValueOnce(failure);
  await upload();
  expect(warn).toHaveBeenCalledWith(expect.any(String), failure);
  expect(host.querySelector('[role=alert]')?.textContent).toContain('无法读取');
  expect(readNavigationBallAppearance()).toEqual(saved);
  await click(byText('移除图片'));
  await click(byText('移除'));
  expect(face().querySelector('img')).toBeNull();
  expect(readNavigationBallAppearance().color).toBe('#ffffff');
  await click(byText('恢复默认样式'));
  expect(localStorage.getItem(NAV_APPEARANCE_KEY)).toBeNull();
  expect(face().style.backgroundColor).toBe('');
  expect(color.value).toBe('#23262b');
});
it('损坏或外链图片不会加载，跨页更新同步当前样式，存储失败保留原样', async () => {
  localStorage.setItem(NAV_APPEARANCE_KEY, JSON.stringify({ color: 'red', image: 'https://example.org/user.png' }));
  setNavigationBallEnabled(true);
  await render(React.createElement(React.Fragment, null, React.createElement(NavigationBallSettings), React.createElement(NavigationBall)));
  const face = host.querySelector<HTMLElement>('.navigation-ball-toggle .navigation-ball-face')!;
  expect(face.querySelector('img')).toBeNull();
  expect(face.style.backgroundColor).toBe('');
  await click(host.querySelector('section button')!);
  localStorage.setItem(NAV_APPEARANCE_KEY, JSON.stringify({ color: '#123456', image: 'data:image/png;base64,QUJD' }));
  await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: NAV_APPEARANCE_KEY })); });
  expect(face.style.backgroundColor).toBe('rgb(18, 52, 86)');
  await act(async () => { Simulate.error(face.querySelector('img')!); });
  expect(face.querySelector('span')).toBeTruthy();
  const color = host.querySelector<HTMLInputElement>('input[type=color]')!;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota'); });
  await act(async () => {
    color.value = '#abcdef';
    color.dispatchEvent(new Event('change', { bubbles: true }));
    color.dispatchEvent(new Event('blur'));
  });
  expect(host.querySelector('[role=alert]')?.textContent).toContain('无法保存');
  expect(face.style.backgroundColor).toBe('rgb(18, 52, 86)');
  expect(color.value).toBe('#123456');
});
it('clamps dragging and restored position to safe bounds, saves only on release and does not open on drag/cancel', async () => {
  localStorage.setItem('sully_navigation_ball_position_v1', JSON.stringify({ x: 900, y: 900 }));
  await render(React.createElement(DraggableNavigationBall, { onBack: vi.fn(), onHome: vi.fn(), onApi: vi.fn(), onShortcut: vi.fn(), onConfigure: vi.fn() }));
  const bubble = host.querySelector('.navigation-ball-toggle') as HTMLButtonElement, wrapper = host.querySelector('.navigation-ball') as HTMLElement;
  expect(wrapper.style.left).toBe('268px'); expect(wrapper.style.top).toBe('524px');
  const writes = vi.spyOn(Storage.prototype, 'setItem');
  await act(async () => {
    Simulate.pointerDown(bubble, { pointerId: 1, button: 0, clientX: 280, clientY: 540 } as any);
    Simulate.pointerMove(bubble, { pointerId: 1, clientX: -500, clientY: -500 } as any);
  });
  expect(wrapper.style.left).toBe('8px'); expect(wrapper.style.top).toBe('28px'); expect(writes).not.toHaveBeenCalled();
  await act(async () => { Simulate.pointerUp(bubble, { pointerId: 1 } as any); bubble.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); });
  expect(JSON.parse(localStorage.getItem('sully_navigation_ball_position_v1')!)).toEqual({x:8,y:28});
  expect(writes).toHaveBeenCalledOnce(); expect(bubble.getAttribute('aria-expanded')).toBe('false');
  await act(async () => { Simulate.pointerDown(bubble, { pointerId: 2, button: 0, clientX: 20, clientY: 40 } as any); Simulate.pointerCancel(bubble, { pointerId: 2 } as any); });
  expect(bubble.getAttribute('aria-expanded')).toBe('false');
  vi.mocked(host.getBoundingClientRect).mockReturnValue({ width: 180, height: 260, left: 0, top: 0 } as DOMRect);
  await act(async () => resize()); expect(parseInt(wrapper.style.top)).toBeLessThanOrEqual(184);
  await click(bubble);
  const panel = host.querySelector('.navigation-ball-panel') as HTMLElement;
  expect(panel.style.maxHeight).toBe('192px');
  expect(parseFloat(wrapper.style.left) + parseFloat(panel.style.left)).toBe(12);
  expect(parseFloat(wrapper.style.top) + parseFloat(panel.style.top)).toBe(32);
  expect(panel.style.width).toBe('156px');
  vi.mocked(host.getBoundingClientRect).mockReturnValue({ width: 180, height: 180, left: 0, top: 0 } as DOMRect);
  await act(async () => resize()); expect(panel.style.maxHeight).toBe('112px'); expect(panel.style.overflowY).toBe('auto');
});
it('外壳挂载时还没排版（0×0）：等尺寸正常后仍在右下角，不被夹到左上；尺寸临时变小后恢复原位', async () => {
  vi.mocked(host.getBoundingClientRect).mockReturnValue({ width: 0, height: 0, left: 0, top: 0 } as DOMRect);
  await render(React.createElement(DraggableNavigationBall, { onBack: vi.fn(), onHome: vi.fn(), onApi: vi.fn(), onShortcut: vi.fn(), onConfigure: vi.fn() }));
  const wrapper = host.querySelector('.navigation-ball') as HTMLElement;
  vi.mocked(host.getBoundingClientRect).mockReturnValue({ width: 320, height: 600, left: 0, top: 0 } as DOMRect);
  await act(async () => resize());
  expect(wrapper.style.left).toBe('264px'); expect(wrapper.style.top).toBe('460px');
  vi.mocked(host.getBoundingClientRect).mockReturnValue({ width: 320, height: 200, left: 0, top: 0 } as DOMRect);
  await act(async () => resize());
  vi.mocked(host.getBoundingClientRect).mockReturnValue({ width: 320, height: 600, left: 0, top: 0 } as DOMRect);
  await act(async () => resize());
  expect(wrapper.style.left).toBe('264px'); expect(wrapper.style.top).toBe('460px');
});
it('opens API directly, migrates and persists four slots including Settings and rejects hidden/invalid entries', async () => {
  const apiFocus = vi.fn(), navigationFocus = vi.fn();
  function FocusTargets() {
    useSettingsFocus('api', apiFocus); useSettingsFocus('navigation', navigationFocus); return null;
  }
  await act(async () => setNavigationBallEnabled(true));
  await render(React.createElement(React.Fragment, null, React.createElement(NavigationBallSettings), React.createElement(FocusTargets), React.createElement(NavigationBall)));
  await click([...host.querySelectorAll('button')].find(button => button.textContent === '悬浮球设置')!);
  await act(async () => {
    setNavigationBallSlot(0, { appId: AppID.Chat }); setNavigationBallSlot(1, { appId: AppID.Room, roomTab: 'room' });
    setNavigationBallSlot(2, { appId: AppID.Appearance }); setNavigationBallSlot(3, { appId: AppID.Settings });
  });
  expect(JSON.parse(localStorage.getItem('sully_navigation_ball_slots_v1')!)).toEqual([{ appId: AppID.Chat }, { appId: AppID.Room, roomTab: 'room' }, { appId: AppID.Appearance }, { appId: AppID.Settings }]);
  const action = async (label: string) => { await click(host.querySelector('.navigation-ball-toggle')!); await click(host.querySelector(`[aria-label="${label}"]`)!); };
  await action('打开Message'); expect(state.openApp).toHaveBeenLastCalledWith(AppID.Chat);
  await click(host.querySelector('.navigation-ball-toggle')!);
  await click([...host.querySelectorAll('.navigation-ball-panel button')].find(button => button.textContent === 'API 配置')!);
  expect(host.querySelector('[aria-label="API 配置"][role=dialog]')).toBeTruthy(); expect(apiFocus).not.toHaveBeenCalled();
  await act(async () => { handleLocalBack(); });
  await action('打开设置');
  expect(state.openApp).toHaveBeenLastCalledWith(AppID.Settings); expect(apiFocus).not.toHaveBeenCalled();
  await act(async () => setNavigationBallSlot(2, null)); await action('设置 App 槽位 3'); expect(host.querySelector('[role=dialog] [role=switch]')).toBeTruthy(); expect(navigationFocus).not.toHaveBeenCalled();
  await act(async () => { handleLocalBack(); });
  expect(NAVIGATION_SLOT_APPS.some(app => app.id === AppID.CharCreatorDev || app.id === AppID.ThemeMaker || app.id === AppID.WorldHome)).toBe(false);
  localStorage.setItem('sully_navigation_ball_slots_v1', JSON.stringify([AppID.Room, 'invalid', AppID.CharCreatorDev]));
  await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: 'sully_navigation_ball_slots_v1' })));
  expect(host.querySelector('[aria-label="配置悬浮球槽位 1"]')?.textContent).toContain('小小窝');
  expect(host.querySelector('[aria-label="配置悬浮球槽位 2"]')?.textContent).toContain('未设置');
  expect(host.querySelectorAll('[aria-label^="配置悬浮球槽位"]').length).toBe(4);
  const reads = vi.spyOn(Storage.prototype, 'getItem');
  await render(React.createElement(NavigationBall));
  expect(reads).not.toHaveBeenCalledWith('sully_navigation_ball_slots_v1');
  reads.mockClear(); await render(React.createElement(NavigationBall)); expect(reads).not.toHaveBeenCalled();
});
it('rescues a displaced ball immediately, closes its menu and preserves enabled state and shortcuts', async () => {
  setNavigationBallEnabled(true); setNavigationBallSlot(0, { appId: AppID.Chat, characterId: 'sully' });
  localStorage.setItem('sully_navigation_ball_position_v1', JSON.stringify({ x: 8, y: 28 }));
  await render(React.createElement(React.Fragment, null, React.createElement(NavigationBallSettings), React.createElement(NavigationBall)));
  const wrapper = host.querySelector('.navigation-ball') as HTMLElement;
  const slotsBefore = localStorage.getItem('sully_navigation_ball_slots_v1');
  await click(host.querySelector('.navigation-ball-toggle')!); expect(host.querySelector('.navigation-ball-panel')).not.toBeNull();
  await click([...host.querySelectorAll('button')].find(button => button.textContent === '悬浮球设置')!);
  await click([...host.querySelectorAll('button')].find(button => button.textContent === '恢复悬浮球默认位置')!);
  expect(wrapper.style.left).toBe('264px'); expect(wrapper.style.top).toBe('460px');
  expect(host.querySelector('.navigation-ball-panel')).toBeNull(); expect(localStorage.getItem('sully_navigation_ball_position_v1')).toBeNull();
  expect(localStorage.getItem('sully_navigation_ball_enabled_v1')).toBe('1'); expect(localStorage.getItem('sully_navigation_ball_slots_v1')).toBe(slotsBefore);
  const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('storage unavailable'); });
  await act(async () => resetNavigationBallPosition()); expect(wrapper.style.left).toBe('264px');
  remove.mockRestore();
  await act(async () => setNavigationBallEnabled(false));
  await click([...host.querySelectorAll('button')].find(button => button.textContent === '恢复悬浮球默认位置')!);
  expect(host.querySelector('.navigation-ball')).toBeNull(); expect(localStorage.getItem('sully_navigation_ball_enabled_v1')).toBe('0');
});

it('设置里的「还原系统样式」先确认，只清系统样式并留下可载回的文本；没有系统样式或不是文本时不可点', async () => {
  const { default: Settings } = await import('../apps/Settings');
  const updateTheme = vi.fn(async (patch: object) => { state.theme = { ...state.theme, ...patch }; });
  Object.assign(state, { updateTheme, theme: { hue: 200, systemCustomCss: '.sully-dock{color:red}' } });
  try {
    await render(React.createElement(Settings));
    const find = (label: string) => [...host.querySelectorAll('button')].filter(item => item.textContent === label).pop()!;
    await click(find('外观恢复')); await click(find('还原系统样式'));
    expect(updateTheme).not.toHaveBeenCalled();
    await click(host.querySelector('.sully-confirm-action')!);
    await vi.waitFor(() => expect(updateTheme).toHaveBeenCalledWith({ systemCustomCss: undefined }));
    expect(JSON.parse(localStorage.getItem('sullyos_system_style_state_v1')!).reverted).toBe('.sully-dock{color:red}');
    for (const systemCustomCss of [undefined, 42]) {
      state.theme = { systemCustomCss } as object;
      await render(React.createElement(Settings));
      expect(find('暂无系统样式').disabled).toBe(true);
    }
  } finally { state.theme = {}; }
});
