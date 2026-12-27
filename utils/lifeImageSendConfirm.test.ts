// @vitest-environment jsdom
import React, { act } from 'react';
import { Simulate } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    toast: vi.fn(), meal: vi.fn(), band: vi.fn(), label: vi.fn(), put: vi.fn(async () => 'blobref:meal'), detect: vi.fn(), lookup: vi.fn(),
}));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ addToast: mocks.toast }) }));
vi.mock('./lifeAiParser', async original => ({
    ...await original<typeof import('./lifeAiParser')>(),
    parseMealWithAi: mocks.meal, parseBandScreenshotWithAi: mocks.band, parseNutritionLabelWithAi: mocks.label,
}));
vi.mock('./foodBarcodeApi', async original => ({
    ...await original<typeof import('./foodBarcodeApi')>(), detectBarcodeFromFile: mocks.detect, lookupOpenFoodFacts: mocks.lookup,
}));
vi.mock('./file', async original => ({
    ...await original<typeof import('./file')>(),
    processImage: async () => 'data:image/jpeg;base64,QUJD', processImageToBlob: async () => new Blob(['ABC'], { type: 'image/jpeg' }),
}));
vi.mock('./blobRef', async original => ({
    ...await original<typeof import('./blobRef')>(), putImageBlob: mocks.put, blobToDataUrl: async () => 'data:image/jpeg;base64,QUJD',
}));
import { dismissGeneration } from './generationRuns';
import BandScreenshotImportSheet, { BAND_GENERATION } from '../components/lifeRecord/BandScreenshotImportSheet';
import DietModuleCard, { MEAL_GENERATION } from '../components/lifeRecord/DietModuleCard';
import FoodQuickLookupModal, { LABEL_GENERATION } from '../components/lifeRecord/FoodQuickLookupModal';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const addMeal = vi.fn(async () => {}), close = vi.fn(), saveSettings = vi.fn(async () => {});
const file = new File(['x'], 'a.png', { type: 'image/png' });
beforeEach(() => {
    vi.clearAllMocks();
    [MEAL_GENERATION, BAND_GENERATION, LABEL_GENERATION].forEach(dismissGeneration);
    mocks.detect.mockResolvedValue(null);
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const render = (element: React.ReactNode) => act(async () => root.render(element));
const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent === text || item.getAttribute('aria-label') === text)!;
const click = (text: string) => act(async () => button(text).click());
const preview = () => document.querySelector<HTMLImageElement>('img[alt="所选图片"]');
const pick = () => act(async () => {
    const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    Simulate.change(input);
});
const loaded = () => act(async () => { Simulate.load(preview()!); });

const common = { settings: null, apiConfig: {} as any, onSaveSettings: saveSettings, addToast: mocks.toast };
const diet = (records: any[] = []) => React.createElement(DietModuleCard, { ...common, dateLabel: '今日', records, onAddMeal: addMeal, onEditRecord: vi.fn(), onDeleteRecord: vi.fn() });

it('拍餐食：选图只预览，取消不调用模型也不存图，确认后才识别入库', async () => {
    mocks.meal.mockResolvedValue({ summaryText: '面', metrics: {} });
    await render(diet());
    await pick();
    expect(button('识别并记录').disabled).toBe(true);
    await loaded(); await click('关闭');
    expect(preview()).toBeNull();
    expect(mocks.meal).not.toHaveBeenCalled(); expect(mocks.put).not.toHaveBeenCalled(); expect(addMeal).not.toHaveBeenCalled();
    await pick(); await loaded(); await click('识别并记录');
    expect(preview()).toBeNull();
    expect(mocks.meal).toHaveBeenCalledOnce();
    expect(addMeal).toHaveBeenCalledWith(expect.objectContaining({ source: 'ai_photo' }), 'blobref:meal');
});

it('手环截图：确认后才识别；关闭预览不连带关闭导入面板', async () => {
    mocks.band.mockResolvedValue({ date: '2026-01-01', steps: 6840 });
    await render(React.createElement(BandScreenshotImportSheet, { defaultDate: '2026-01-01', apiConfig: {} as any, onClose: close, onConfirmImport: vi.fn(), addToast: mocks.toast }));
    await pick(); await loaded(); await click('关闭');
    expect(preview()).toBeNull(); expect(close).not.toHaveBeenCalled(); expect(mocks.band).not.toHaveBeenCalled();
    await pick(); await loaded(); await click('识别');
    expect(mocks.band).toHaveBeenCalledOnce();
    expect(host.querySelector<HTMLInputElement>('input[placeholder="如 6840"]')!.value).toBe('6840');
});

it('营养表：条码命中不预览也不识图；没命中时确认后才识图，并带上条码', async () => {
    const food = { barcode: '6901285991240', name: '水', basis: '100g', metrics: {} };
    await render(React.createElement(FoodQuickLookupModal, { ...common, initialTab: 'barcode', mealSlot: 'lunch', visibleMetrics: [], onClose: close, onLogFood: vi.fn() }));
    mocks.detect.mockResolvedValue(food.barcode);
    mocks.lookup.mockResolvedValueOnce(food);
    await pick();
    expect(mocks.detect).toHaveBeenCalledWith(file);
    expect(preview()).toBeNull(); expect(mocks.label).not.toHaveBeenCalled(); expect(host.textContent).toContain('水');
    await act(async () => { await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalled()); }); // 条码记录写完
    mocks.lookup.mockResolvedValueOnce(null);
    mocks.label.mockResolvedValue({ name: '饼干', basis: '100g', metrics: {} });
    await pick();
    expect(mocks.label).not.toHaveBeenCalled();
    await loaded(); await click('识别');
    expect(mocks.label).toHaveBeenCalledWith(expect.objectContaining({ barcodeHint: food.barcode }));
    expect(host.textContent).toContain('饼干');
});

it('图片打不开时不能识别；已记录的配图可点开看大图', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await render(diet([{ id: 'r', module: 'diet', photoRef: 'data:image/png;base64,QUJD', payload: { text: '面' }, recordedBy: 'user' }]));
    await pick();
    await act(async () => { Simulate.error(preview()!); });
    expect(button('识别并记录').disabled).toBe(true);
    expect(document.querySelector('[role=alert]')?.textContent).toContain('图片无法打开');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    await click('关闭'); await click('查看大图');
    expect(document.querySelector('dialog.fullscreen-layer img')?.getAttribute('src')).toBe('data:image/png;base64,QUJD');
});

const later = () => vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
const band = () => React.createElement(BandScreenshotImportSheet, { defaultDate: '2026-01-01', apiConfig: {} as any, onClose: close, onConfirmImport: vi.fn(), addToast: mocks.toast });
const steps = () => host.querySelector<HTMLInputElement>('input[placeholder="如 6840"]')?.value;

it('识别失败写在原处，不用重新选图就能重试', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.band.mockRejectedValueOnce(new Error('识别超时')).mockResolvedValueOnce({ date: '2026-01-01', steps: 6840 });
    await render(band());
    await pick(); await loaded(); await click('识别');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('识别超时');
    await click('重试');
    expect(steps()).toBe('6840');

    mocks.label.mockRejectedValueOnce(new Error('识读超时')).mockResolvedValueOnce({ name: '饼干', basis: '100g', metrics: {} });
    await render(React.createElement(FoodQuickLookupModal, { ...common, initialTab: 'barcode', mealSlot: 'lunch', visibleMetrics: [], onClose: close, onLogFood: vi.fn() }));
    await pick(); await loaded(); await click('识别');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('识读超时');
    await click('重试');
    expect(host.textContent).toContain('饼干');
    expect(mocks.toast).not.toHaveBeenCalledWith(expect.anything(), 'error');
    log.mockRestore();
});

it('手环截图：停止后回到预览；关掉面板期间识别完，再打开能看到结果', async () => {
    let finish!: (value: unknown) => void;
    mocks.band.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    await render(band());
    await pick(); await loaded(); await click('识别');
    const now = later();
    await click('停止');
    now.mockRestore();
    expect(mocks.band.mock.calls[0][0].signal.aborted).toBe(true);
    expect(preview()).not.toBeNull();
    await loaded(); await click('识别');
    await render(null);
    await act(async () => finish({ date: '2026-01-01', steps: 6840 }));
    await render(band());
    expect(steps()).toBe('6840');
});

it('餐食估算失败：文字和照片留在输入区，重试只入库一次', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.meal.mockRejectedValueOnce(new Error('估算超时')).mockResolvedValueOnce({ summaryText: '面', metrics: {} });
    await render(diet());
    await pick(); await loaded(); await click('识别并记录');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('估算超时');
    expect(host.querySelector('img[alt="餐食配图"]')).not.toBeNull();
    expect(addMeal).not.toHaveBeenCalled();
    await click('重试');
    expect(addMeal).toHaveBeenCalledOnce();
    expect(host.querySelector('img[alt="餐食配图"]')).toBeNull();
    log.mockRestore();
});

it('AI 估算等待期间新填的餐食内容，不随本次提交一起清空', async () => {
    let finish!: (value: unknown) => void;
    mocks.meal.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await render(diet());
    const input = () => host.querySelector<HTMLInputElement>('[aria-label="餐食内容"]')!;
    const type = (value: string) => act(async () => { input().value = value; Simulate.change(input()); });
    await type('一碗面');
    await act(async () => [...host.querySelectorAll('button')].find(item => item.textContent?.includes('AI 估算'))!.click());
    expect(mocks.meal).toHaveBeenCalledOnce();
    await type('下午的苹果');
    await act(async () => finish({ summaryText: '面', metrics: {} }));
    expect(addMeal).toHaveBeenCalledOnce();
    expect(input().value).toBe('下午的苹果');
});
