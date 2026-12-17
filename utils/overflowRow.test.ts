// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import OverflowRow from '../components/os/OverflowRow';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const container = document.createElement('div');
const root = createRoot(container);
afterEach(async () => { await act(async () => { root.render(null); }); });

/** jsdom 不排版，手动给出内容宽和可见宽 */
async function renderRow(contentWidth: number, visibleWidth: number) {
    await act(async () => { root.render(createElement(OverflowRow, { 'data-testid': 'row' } as any, 'tabs')); });
    const row = container.querySelector<HTMLDivElement>('[data-testid="row"]')!;
    Object.defineProperty(row, 'scrollWidth', { configurable: true, get: () => contentWidth });
    Object.defineProperty(row, 'clientWidth', { configurable: true, get: () => visibleWidth });
    return row;
}
/** 露出来的箭头在哪一侧（渐隐写在 mask-image 上，jsdom 不认这个属性，测不了） */
const arrows = () => Array.from(container.querySelectorAll(':scope > div > span[aria-hidden]'))
    .map(arrow => arrow.className.includes('right-0') ? 'end' : 'start');
async function scrollTo(row: HTMLDivElement, left: number) {
    await act(async () => { row.scrollLeft = left; row.dispatchEvent(new Event('scroll')); });
}

describe('OverflowRow 放不下时的提示', () => {
    it('放得下时不渐隐、不出箭头', async () => {
        const row = await renderRow(300, 300);
        await scrollTo(row, 0);
        expect(arrows()).toEqual([]);
    });

    it('哪头有被挤出去的项，哪头出箭头', async () => {
        const row = await renderRow(400, 300);
        await scrollTo(row, 0);
        expect(arrows()).toEqual(['end']);
        await scrollTo(row, 50);
        expect(arrows()).toEqual(['start', 'end']);
        await scrollTo(row, 100);
        expect(arrows()).toEqual(['start']);
    });
});
