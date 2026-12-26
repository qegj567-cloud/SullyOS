// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, expect, it, vi} from 'vitest';
import {contrastRatio} from '../accentTokens';
import {handleLocalBack} from '../localBackHandlers';
import {emptyPets, parsePets, resolvePetTheme, type PetState} from './state';
import {petThemes} from './theme';
import {petThemeStyle} from '../../components/desktopPet/petThemeStyle';
import {PetThemeControl} from '../../components/desktopPet/PetThemeControl';
import {petEvent} from './actions';
import {changePets} from './store';

vi.mock('./actions', () => ({petEvent: vi.fn()}));
vi.mock('./store', () => ({changePets: vi.fn()}));

it('保留老三色，校验十六进制色值，拒绝损坏或拼接的 CSS', () => {
    const read = (theme: unknown) => parsePets(JSON.stringify({...emptyPets(), theme, tide:'night'}));
    for (const {id} of petThemes) expect(read(id)).toMatchObject({theme:id, tide:'night'});
    expect(read('#1AfD26').theme).toBe('#1afd26');
    for (const invalid of [null, false, 0, {}, ['#ab2300'], 'red', '#fff', '#abcdef00', '#fff000;url(x)']) {
        expect(read(invalid).theme).toBeUndefined();
        expect(resolvePetTheme(read(invalid))).toBe('sakura');
    }
});

it('自选极亮、极暗和高饱和颜色下气泡的文字仍有足够对比度', () => {
    for (const hex of ['#ffffff','#000000','#ffff00','#00ffff','#ff0000','#00ff00','#0000ff','#fcf7ee','#999999'] as const) {
        const p = petThemeStyle(hex)!;
        expect(contrastRatio(p['--pet-ink'], '#ffffff')).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(p['--pet-accent-deep'], p['--pet-accent-soft'])).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(p['--pet-accent-deep'], '#ffffff')).toBeGreaterThanOrEqual(4.5);
    }
});

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement('div');
document.body.append(host);
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    vi.resetAllMocks();
    vi.restoreAllMocks();
});
function setup() {
    const saved: PetState = {...emptyPets(), theme:'mint'};
    vi.mocked(changePets).mockImplementation(async update => update(saved));
    root = createRoot(host);
    act(() => root!.render(React.createElement(PetThemeControl, {theme:'mint'})));
    const open = () => act(() => host.querySelector('button')!.click());
    const apply = async () => act(async () => host.querySelector<HTMLButtonElement>('.pet-tide-sheet-head button:last-child')!.click());
    const preset = () => act(() => host.querySelector<HTMLButtonElement>('[aria-label="雾蓝"]')!.click());
    return {open, apply, preset, saved};
}

it('只在应用时保存一次，取消、系统返回和重复应用当前主题都不写库', async () => {
    const {open, apply, preset, saved} = setup();
    open();
    preset();
    act(() => host.querySelector<HTMLButtonElement>('.pet-tide-sheet-head button')!.click());
    open();
    preset();
    act(() => {expect(handleLocalBack()).toBe(true);});
    expect(host.querySelector('dialog')).toBeNull();
    open();
    await apply();
    expect(changePets).not.toHaveBeenCalled();
    open();
    preset();
    await apply();
    expect(saved.theme).toBe('#7897dd');
    expect(changePets).toHaveBeenCalledTimes(1);
    expect(petEvent).toHaveBeenLastCalledWith('应用桌宠主题色');
});

it('输入颜色时仅更新预览，非法输入禁止提交，六位 HEX 可直接使用', async () => {
    const {open, apply, saved} = setup();
    open();
    const input = host.querySelector<HTMLInputElement>('input[type=text]')!;
    const fill = (value: string) => act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', {bubbles:true}));
    });
    fill('#fffxyz');
    await apply();
    expect(changePets).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    fill('AfBdCc');
    expect(host.querySelector('.pet-theme-preview')?.getAttribute('data-pet-theme')).toBe('#afbdcc');
    expect(changePets).not.toHaveBeenCalled();
    await apply();
    expect(saved.theme).toBe('#afbdcc');
});

it('保存失败显示可重试提示并向日志传递原始原因，重试仍保留草稿', async () => {
    const {open, apply, preset, saved} = setup();
    const cause = Error('storage full');
    vi.mocked(changePets).mockRejectedValueOnce(cause);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    open();
    preset();
    await apply();
    expect(saved.theme).toBe('mint');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('重试');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('desktop_pet_v1.theme'), cause);
    expect(petEvent).toHaveBeenLastCalledWith('主题色写入失败');
    await apply();
    expect(saved.theme).toBe('#7897dd');
});
