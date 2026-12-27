// @vitest-environment jsdom
import { applyApiSecret } from '../test/helpers/apiField';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import UserLocationSettings, { type UserLocationSettingsPage } from '../components/settings/UserLocationSettings';
import { handleLocalBack } from './localBackHandlers';
import { getCurrentPositionSmart } from './geo';
import { getUserLocationPreview } from './userLocation';
import type { UserLocationConfig } from './userLocationPrivacy';
vi.mock('./geo', async original => ({ ...await original<typeof import('./geo')>(), getCurrentPositionSmart: vi.fn() }));
vi.mock('./userLocation', () => ({ getUserLocationPreview: vi.fn() }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
const onSave = vi.fn();
beforeEach(() => {
    vi.clearAllMocks(); onSave.mockReturnValue(true);
    vi.mocked(getCurrentPositionSmart).mockResolvedValue({ latitude: 31, longitude: 121, accuracy: 10 });
    vi.mocked(getUserLocationPreview).mockResolvedValue({ context: '\n### 小雨当前的位置\n小雨现在的定位在家附近，作为辅助参考背景信息，具体以小雨的说明为准。\n' });
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    function App() {
        const [value, onChange] = useState<UserLocationConfig>({ enabled: false, regions: [] });
        const [page, onNavigate] = useState<UserLocationSettingsPage>('main');
        return React.createElement(UserLocationSettings, { value, onChange, onSave, page, onNavigate, userName: '小雨' });
    }
    act(() => root.render(React.createElement(App)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const button = (label: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.includes(label))!;
const openLocation = () => {
    const toggle = host.querySelector<HTMLButtonElement>('[aria-label="开启真实定位"]')!;
    if (toggle.getAttribute('aria-checked') !== 'true') act(() => toggle.click());
    act(() => button('设置与预览').click());
};
const selectProvider = (provider: string) => act(() => {
    const select = host.querySelector<HTMLSelectElement>('[aria-label="定位方式"]')!;
    select.value = provider;
    select.dispatchEvent(new Event('change',{bubbles:true}));
});
it('provides global street setup, automatically selects a pasted Key and hides it again on return',()=>{
    openLocation();expect(host.querySelector('[aria-label="定位方式"]')!.textContent).toContain('全球 · 街道地址');
    selectProvider('geoapify');expect(host.textContent).toContain('无需绑定信用卡');
    const input=host.querySelector<HTMLInputElement>('[aria-label="Geoapify Key"]')!;
    applyApiSecret(input, 'sample-global-key');
    act(()=>button('显示').click());expect(input.textContent).toBe('sample-global-key');selectProvider('basic');
    expect(host.querySelector<HTMLSelectElement>('[aria-label="定位方式"]')!.value).toBe('basic');selectProvider('geoapify');expect(host.querySelector<HTMLInputElement>('[aria-label="Geoapify Key"]')!.textContent).toBe('••••••••');
    expect(getCurrentPositionSmart).not.toHaveBeenCalled();expect(getUserLocationPreview).not.toHaveBeenCalled();
});
it('keeps attribution next to an overseas preview and clears it when the provider changes',async()=>{
    vi.mocked(getUserLocationPreview).mockResolvedValueOnce({context:'\n### 小雨当前的位置\n小雨现在的定位在 London · Oxford Street。\n',attribution:'geoapify'});
    act(()=>host.querySelector<HTMLInputElement>('[aria-label="开启真实定位"]')!.click());openLocation();await act(async()=>button('定位并预览').click());
    expect(host.textContent).toContain('Powered by');expect(host.querySelector('a[href="https://www.openstreetmap.org/copyright"]')).not.toBeNull();
    const select=host.querySelector<HTMLSelectElement>('[aria-label="定位方式"]')!;act(()=>{select.value='geoapify';select.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(host.textContent).not.toContain('Oxford Street');expect(getUserLocationPreview).toHaveBeenCalledOnce();
});
it('can show a Key, switches to AMap when pasted, and hides it again after leaving the page', () => {
    openLocation();
    selectProvider('amap');
    const input = host.querySelector<HTMLInputElement>('[aria-label="高德 Key"]')!;
    applyApiSecret(input, 'test-amap-key');
    expect(input.textContent).toBe('••••••••');
    act(() => button('显示').click());
    expect(input.textContent).toBe('test-amap-key');
    selectProvider('basic');
    expect(host.querySelector<HTMLSelectElement>('[aria-label="定位方式"]')!.value).toBe('basic');
    selectProvider('amap');
    expect(host.querySelector<HTMLInputElement>('[aria-label="高德 Key"]')!.textContent).toBe('••••••••');
    expect(onSave).not.toHaveBeenCalled(); expect(getUserLocationPreview).not.toHaveBeenCalled();
});
it('keeps the reason for a failed preview visible outside the folded prompt', async () => {
    vi.mocked(getUserLocationPreview).mockResolvedValueOnce({ context: '\n### 小雨当前的位置\n小雨现在的定位未知。\n', failureHint: '设备定位超时。尚未查询地图。' });
    act(() => host.querySelector<HTMLInputElement>('[aria-label="开启真实定位"]')!.click());
    openLocation();
    await act(async () => button('定位并预览').click());
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('设备定位超时');
    expect(host.querySelector('details')!.open).toBe(false);
});
it('does not locate on mount or toggle; captures a circle locally before saving and previews only after save', async () => {
    expect(getCurrentPositionSmart).not.toHaveBeenCalled();
    expect(host.textContent).toContain('真实定位');
    expect(host.textContent).not.toContain('API 中转站');
    expect(host.querySelector('[aria-label="定位方式"]')).toBeNull();
    openLocation();
    expect(getUserLocationPreview).not.toHaveBeenCalled();
    expect(host.textContent).toContain('角色可见内容');
    act(() => button('隐藏地点').click());
    await act(async () => button('将当前位置设为隐藏地点').click());
    expect(host.querySelector<HTMLInputElement>('[aria-label="隐私区域 1 名称"]')!.value).toBe('家');
    expect(host.querySelector<HTMLInputElement>('[aria-label="隐私区域 1 半径"]')!.value).toBe('3');
    expect(getUserLocationPreview).not.toHaveBeenCalled();
    expect(host.textContent).toContain('位置保存在你的设备，并随整合备份');
    act(() => button('返回真实定位').click());
    await act(async () => button('定位并预览').click());
    expect(onSave).toHaveBeenCalledOnce(); expect(getUserLocationPreview).toHaveBeenCalledWith('小雨');
    expect(host.querySelector('[role="status"]')!.textContent).toContain('小雨现在的定位在家附近');
    expect(host.textContent).toContain('查看完整位置提示词');
    expect(host.textContent).toContain('已设置 1 个地点');
    act(() => host.querySelector<HTMLInputElement>('[aria-label="开启真实定位"]')!.click());
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(host.querySelector('[aria-label="定位方式"]')).toBeNull();
    expect(getUserLocationPreview).toHaveBeenCalledOnce();
});
it('validation failure does not perform external lookup', async () => {
    act(() => host.querySelector<HTMLInputElement>('[aria-label="开启真实定位"]')!.click());
    openLocation();
    onSave.mockReturnValue(false);
    await act(async () => button('定位并预览').click());
    expect(getUserLocationPreview).not.toHaveBeenCalled();
});
it('does not record a hidden-place center from an imprecise fallback position', async () => {
    vi.mocked(getCurrentPositionSmart).mockResolvedValueOnce({ latitude: 31, longitude: 121, accuracy: 1500 });
    openLocation();
    act(() => button('隐藏地点').click());
    await act(async () => button('将当前位置设为隐藏地点').click());
    expect(host.querySelector('[aria-label="隐私区域 1 名称"]')).toBeNull();
    expect(host.querySelector('[role="status"]')!.textContent).toContain('精度不足');
    expect(button('返回真实定位').disabled).toBe(false);
    expect(getCurrentPositionSmart).toHaveBeenCalledWith({ quiet: true, retry: true });
    expect(getUserLocationPreview).not.toHaveBeenCalled();
});
it('offers optional AMap with the correct Key guide and plain-language hiding examples', async () => {
    openLocation();
    expect(host.textContent).not.toContain('任何形式的 API 中转站');
    act(() => button('定位说明').click());
    expect(host.textContent).toContain('任何形式的 API 中转站');
    expect(host.textContent).toContain('隐藏前：你现在在 XX市XX区XX路123号附近');
    expect(host.textContent).toContain('隐藏后：你现在在家附近');
    act(() => button('返回真实定位').click());
    expect(host.querySelector('[aria-label="高德 Key"]')).toBeNull();
    const select = host.querySelector<HTMLSelectElement>('[aria-label="定位方式"]')!;
    act(() => { select.value = 'amap'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.querySelector<HTMLInputElement>('[aria-label="高德 Key"]')!.textContent).toBe('粘贴高德 Web服务 Key');
    expect(host.querySelector('[aria-label="Geoapify Key"]')).toBeNull();
    expect(host.querySelector<HTMLAnchorElement>('a[href*="create-project-and-key"]')).not.toBeNull();
});
it('local back returns from subpages with edits intact and no implicit save or lookup', async () => {
    openLocation();
    act(() => button('隐藏地点').click());
    await act(async () => button('将当前位置设为隐藏地点').click());
    act(() => { expect(handleLocalBack()).toBe(true); });
    expect(host.querySelector('[aria-label="隐私区域 1 名称"]')).toBeNull();
    expect(host.textContent).toContain('已设置 1 个地点');
    selectProvider('amap');
    expect(host.querySelector('[aria-label="高德 Key"]')).not.toBeNull();
    act(() => button('隐藏地点').click());
    expect(host.querySelector<HTMLInputElement>('[aria-label="隐私区域 1 名称"]')!.value).toBe('家');
    expect(onSave).not.toHaveBeenCalled(); expect(getUserLocationPreview).not.toHaveBeenCalled();
    act(() => { expect(handleLocalBack()).toBe(true); });
    expect(host.textContent).toContain('定位并预览');
    act(() => { expect(handleLocalBack()).toBe(true); });
    expect(host.textContent).toContain('设置与预览');
    expect(host.querySelector('[aria-label="定位方式"]')).toBeNull();
});
it('back is blocked while recording a local point; the handler unregisters on unmount', async () => {
    let resolve!: (value: { latitude: number; longitude: number; accuracy: number }) => void;
    vi.mocked(getCurrentPositionSmart).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    openLocation();
    act(() => button('隐藏地点').click());
    act(() => button('将当前位置设为隐藏地点').click());
    act(() => { expect(handleLocalBack()).toBe(true); });
    expect(host.querySelector('[aria-label="隐私区域 1 名称"]')).toBeNull();
    expect(button('返回真实定位').disabled).toBe(true);
    await act(async () => resolve({ latitude: 31, longitude: 121, accuracy: 10 }));
    expect(host.querySelector('[aria-label="隐私区域 1 名称"]')).not.toBeNull();
    act(() => { expect(handleLocalBack()).toBe(true); });
    expect(host.textContent).toContain('已设置 1 个地点');
    act(() => root.unmount());
    expect(handleLocalBack()).toBe(false);
});
