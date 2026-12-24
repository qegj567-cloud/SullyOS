// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import React, { act, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AssetLibrary from '../apps/pixelHome/AssetLibrary';
import { PixelAssetDB } from '../apps/pixelHome/pixelHomeDb';
import type { PixelAsset } from '../apps/pixelHome/types';
import { handleLocalBack } from './localBackHandlers';

const addToast = vi.hoisted(() => vi.fn());
vi.mock('../context/OSContext', () => ({ useOS: () => ({ addToast }) }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../apps/pixelHome/PixelAssetGenerator', () => ({ default: () => null }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const asset = (id: string, tags: string[]): PixelAsset => ({
    id, name: id, originalPrompt: '', originalImage: '', pixelImage: 'data:,', width: 16, height: 16, pixelSize: 16, palette: [], tags, createdAt: 1,
} as PixelAsset);

// jsdom 不排版：每个字按 10px、标签左右内边距共 12px 算，卡片内一行宽 95px，和 375px 宽的手机一致
const textWidth = (el: HTMLElement) => (el.textContent ?? '').length * 10 + 12;
const Library = () => {
    const [assets, setAssets] = useState<PixelAsset[]>([]);
    const load = async () => setAssets(await PixelAssetDB.getAll());
    useEffect(() => { void load(); }, []);
    return React.createElement(AssetLibrary, { assets, onChanged: load, onSelectAsset: vi.fn() });
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
const button = (label: string, scope: ParentNode = document) => [...scope.querySelectorAll<HTMLButtonElement>('button')]
    .find(el => el.getAttribute('aria-label') === label || el.textContent === label);
const click = async (label: string) => { await act(async () => button(label)!.click()); await settle(); };
const sheet = () => document.querySelector('[role=dialog]');
const input = (index: number) => sheet()!.querySelectorAll('input')[index];
const type = (el: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
});
const card = (name: string) => document.querySelector(`img[alt="${name}"]`)!.closest<HTMLElement>('.relative')!;
const shownTags = (name: string) => [...card(name).querySelectorAll('[data-tag]')].filter(el => !el.classList.contains('invisible')).map(el => el.textContent);

beforeEach(async () => {
    addToast.mockClear();
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) { return textWidth(this); });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(95);
    for (const old of await PixelAssetDB.getAll()) await PixelAssetDB.delete(old.id);
    await PixelAssetDB.saveBatch([asset('空', []), asset('两个', ['卧室', '复古']), asset('很多', ['卧室', '复古', '地毯', '冬天', '毛绒']), asset('长标签', ['冬天的毛绒大地毯', '卧室']), asset('预设', ['default', '卧室'])]);
    host = document.createElement('div'); document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(React.createElement(Library)));
    await settle();
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

it('卡片上的标签只占一行，放不下的计入「+N」，卡片上没有删除键', () => {
    expect(shownTags('两个')).toEqual(['卧室', '复古']);
    expect(card('两个').textContent).not.toContain('+');
    // 95px 里给「+N」留出位置后只放得下一个
    expect(shownTags('很多')).toEqual(['卧室']);
    expect(card('很多').textContent).toContain('+4');
    expect(shownTags('长标签')).toEqual(['冬天的毛绒大地毯']);
    expect(card('长标签').textContent).toContain('+1');
    expect(shownTags('空')).toEqual([]);
    // 只剩图片和「编辑」两个按钮
    for (const name of ['空', '两个', '很多']) expect(card(name).querySelectorAll('button')).toHaveLength(2);
});

it('经面板加标签、删标签和改名，数据和卡片一起更新', async () => {
    await click('编辑两个');
    await type(input(1), ' Winter ');
    await click('添加');
    await click('删除标签卧室');
    // 已有的标签不重复添加
    await type(input(1), 'WINTER');
    await click('添加');
    expect(input(1).value).toBe('');
    await type(input(0), ' 旧木桌 ');
    await click('关闭');
    expect(sheet()).toBeNull();
    expect(await PixelAssetDB.getById('两个')).toMatchObject({ name: '旧木桌', tags: ['复古', 'winter'] });
    expect(card('旧木桌').textContent).toContain('复古');
});

it('改名后立刻加标签，两项改动都保留；系统返回关闭面板并存下没提交的输入', async () => {
    await click('编辑空');
    await type(input(0), '沙发');
    await type(input(1), '客厅');
    await act(async () => { expect(handleLocalBack()).toBe(true); });
    await settle();
    expect(sheet()).toBeNull();
    expect(await PixelAssetDB.getById('空')).toMatchObject({ name: '沙发', tags: ['客厅'] });
});

it('名称清空时不保存', async () => {
    await click('编辑空');
    await type(input(0), '  ');
    await click('关闭');
    expect((await PixelAssetDB.getById('空'))!.name).toBe('空');
});

it('保存失败时提示并记下原因', async () => {
    const cause = new Error('quota'), log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(PixelAssetDB, 'update').mockRejectedValue(cause);
    await click('编辑两个');
    await click('删除标签卧室');
    expect(addToast).toHaveBeenCalledWith(expect.stringContaining('保存失败'), 'error');
    expect(log).toHaveBeenCalledWith(expect.any(String), cause);
});

it('键盘弹出、面板变矮后，正在输入的框滚回可见范围', async () => {
    await click('编辑两个');
    const scroll = vi.fn();
    input(1).scrollIntoView = scroll;
    input(1).focus();
    document.body.classList.add('ios-keyboard-open');
    window.dispatchEvent(new Event('sully-soft-keyboard-change'));
    await settle();
    document.body.classList.remove('ios-keyboard-open');
    expect(scroll).toHaveBeenCalled();
});

it('多选时不显示「编辑」', async () => {
    await click('多选');
    expect(button('编辑两个')).toBeUndefined();
});

it('随预设导入的 default 标签不在卡片上显示，编辑面板里照常列出', async () => {
    expect(shownTags('预设')).toEqual(['卧室']);
    await click('编辑预设');
    expect(sheet()!.textContent).toContain('default');
});
