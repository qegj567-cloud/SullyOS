// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const runtime = readFileSync(resolve(__dirname, '../public/vendor/tailwind-3.4.17.js'), 'utf8');
const frames: HTMLIFrameElement[] = [];

async function loadRuntime() {
    // Each runtime owns its own document, Tailwind config and virtual input.
    const frame = document.createElement('iframe');
    document.body.append(frame);
    frames.push(frame);
    const window = frame.contentWindow as Window & typeof globalThis;
    window.document.body.innerHTML = '<div class="w-4 h-4"></div>';
    const observers: Array<() => Promise<void>> = [];
    // Safari can deliver the next mutation before the compiler reads its virtual
    // input. Control delivery here; keep the actual bundled compiler and CSSOM.
    window.MutationObserver = class extends window.MutationObserver {
        constructor(callback: MutationCallback) {
            super(() => {});
            observers.push(async () => { await callback(this.takeRecords(), this); });
        }
    };
    window.console.warn = () => {}; // Upstream's expected Play CDN production warning.
    window.eval(runtime);
    const notify = () => observers[0]();
    await notify();
    const rule = (selector: string) => Array.from(window.document.styleSheets)
        .flatMap(sheet => Array.from(sheet.cssRules))
        .find((entry: any) => entry.selectorText === selector) as CSSStyleRule | undefined;
    return { window, notify, rule, stylesChanged: () => observers[1]() };
}

afterEach(() => {
    vi.restoreAllMocks();
    frames.splice(0).forEach(frame => frame.remove());
});

describe('bundled Tailwind runtime', () => {
    it('skips the hand-styled actor but still compiles the same utilities in a sibling menu', async () => {
        const { window, notify, rule } = await loadRuntime();
        const { document } = window;
        const sheet = document.head.querySelector('style')!;
        const firstText = sheet.firstChild;
        document.body.insertAdjacentHTML('beforeend',
            '<div data-tw-static="self" class="pet-stage h-7"><div data-tw-static class="pet-travel"><button class="pet-at w-8"></button></div></div>');
        const actor = document.querySelector('button')!;
        await notify();
        actor.classList.add('dragging', 'w-9');
        actor.innerHTML = '<svg class="h-9"><g class="pet-fx-item"></g></svg>';
        await notify();
        for (const name of ['.h-7','.w-8','.w-9','.h-9']) expect(rule(name)).toBeUndefined();
        expect(sheet.firstChild).toBe(firstText);
        document.querySelector('.pet-stage')!.insertAdjacentHTML('beforeend','<aside class="w-9 h-7"></aside>');
        await notify();
        expect(rule('.w-9')?.style.width).toBe('2.25rem');
        expect(rule('.h-7')?.style.height).toBe('1.75rem');
        document.body.append(actor);
        await notify();
        expect(rule('.w-8')?.style.width).toBe('2rem');
        expect(rule('.h-9')?.style.height).toBe('2.25rem');
    });

    it('keeps the same text node when a new class produces no new CSS', async () => {
        const { window, notify } = await loadRuntime();
        const sheet = window.document.head.querySelector('style')!;
        const firstText = sheet.firstChild;
        window.document.body.classList.add('ios-keyboard-open');
        await notify();
        expect(sheet.firstChild).toBe(firstText);
    });

    it('orders same-property utilities by class name, whichever page introduced them first', async () => {
        const { window, notify } = await loadRuntime();
        const { document } = window;
        const box = document.body.firstElementChild!;
        for (const name of ['w-8', 'w-5', 'w-2']) { box.className = name; await notify(); }
        const css = document.head.querySelector('style')!.textContent!;
        const order = ['.w-2{', '.w-5{', '.w-8{'].map(rule => css.replace(/\s*\{/g, '{').indexOf(rule));
        expect(order[0]).toBeGreaterThan(-1);
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('scans only changed elements and added subtrees after startup', async () => {
        const { window, notify, rule } = await loadRuntime();
        const { document } = window;
        const list = document.createElement('main');
        list.innerHTML = '<div class="w-4 h-4"></div>'.repeat(1000);
        document.body.append(list);
        await notify();
        const query = vi.spyOn(document, 'querySelectorAll');
        const row = list.firstElementChild!;
        row.classList.remove('w-4');
        await notify();
        row.textContent = 'updated';
        await notify();
        row.classList.add('w-6');
        await notify();
        list.insertAdjacentHTML('beforeend', '<section class="h-8"><div><svg class="w-3 h-3"></svg></div></section>');
        await notify();
        row.remove();
        await notify();
        expect(rule('.w-6')?.style.width).toBe('1.5rem');
        expect(rule('.h-8')?.style.height).toBe('2rem');
        expect(rule('.w-3')?.style.width).toBe('0.75rem');
        expect(query.mock.calls.filter(([selector]) => selector.includes('[class]'))).toHaveLength(0);
    });

    it('restores the generated stylesheet and observes custom styles in inserted subtrees', async () => {
        const { window, notify, rule } = await loadRuntime();
        const { document } = window;
        document.head.querySelector('style')!.remove();
        await notify();
        expect(rule('.w-4')?.style.width).toBe('1rem');
        document.body.insertAdjacentHTML('beforeend',
            '<section><style type="text/tailwindcss">.nested { @apply w-3; }</style></section>');
        await notify();
        expect(rule('.nested')?.style.width).toBe('0.75rem');
        const style = document.querySelector('section style')!;
        style.setAttribute('type', 'text/plain');
        await notify();
        expect(rule('.nested')).toBeUndefined();
        style.setAttribute('type', 'text/tailwindcss');
        await notify();
        expect(rule('.nested')?.style.width).toBe('0.75rem');
        document.querySelector('section')!.remove();
        await notify();
        expect(rule('.nested')).toBeUndefined();
        expect(rule('.h-4')?.style.height).toBe('1rem');
    });

    it.each([false, true])('keeps icon sizes when a guide highlight arrives (yield between notifications: %s)', async yieldBetween => {
        const { window, notify, rule } = await loadRuntime();
        window.document.body.insertAdjacentHTML('beforeend', '<svg class="w-3 h-3 text-slate-300"></svg>');
        const icons = notify();
        if (yieldBetween) await Promise.resolve();
        window.document.querySelector('svg')!.classList.add('first-use-highlight');
        const highlight = notify();
        await Promise.all([icons, highlight]);

        expect(rule('.w-3')?.style.width).toBe('0.75rem');
        expect(rule('.h-3')?.style.height).toBe('0.75rem');
        expect(rule('.text-slate-300')).toBeDefined();
        expect(rule('.w-4')?.style.width).toBe('1rem');
    });

    it.each([false, true])('keeps classes from rapid updates and earlier pages (yield between notifications: %s)', async yieldBetween => {
        const { window, notify, rule } = await loadRuntime();
        const builds: Promise<void>[] = [];
        window.document.body.innerHTML = '';
        for (const classes of ['w-3 h-3', 'w-5 h-5', 'w-7 h-7']) {
            window.document.body.insertAdjacentHTML('beforeend', `<svg class="${classes}"></svg>`);
            builds.push(notify());
            if (yieldBetween) await Promise.resolve();
        }
        await Promise.all(builds);
        expect(rule('.w-3')?.style.width).toBe('0.75rem');
        expect(rule('.w-5')?.style.width).toBe('1.25rem');
        expect(rule('.w-7')?.style.width).toBe('1.75rem');
        expect(rule('.w-4')?.style.width).toBe('1rem');
    });

    it('applies the latest theme reset while a previous build is pending', async () => {
        const { window, notify, rule } = await loadRuntime();
        window.document.body.innerHTML = '<svg class="w-3 h-3 text-brand"></svg>';
        const previous = notify();
        await Promise.resolve();
        (window as any).tailwind.config = { theme: { extend: { colors: { brand: '#123456' } } } };
        (window as any).tailwind.config.theme.extend.colors.brand = '#abcdef';
        await Promise.all([previous, notify()]);
        expect(rule('.w-3')?.style.width).toBe('0.75rem');
        expect(rule('.text-brand')?.style.color).toContain('171 205 239');
    });

    it('rebuilds custom Tailwind styles changed during compilation', async () => {
        const { window, notify, rule, stylesChanged } = await loadRuntime();
        window.document.body.innerHTML = '<svg class="w-3 h-3"></svg>';
        const icons = notify();
        await Promise.resolve();
        const custom = window.document.createElement('style');
        custom.type = 'text/tailwindcss';
        custom.textContent = '.custom-icon { @apply w-5; }';
        window.document.head.append(custom);
        const first = stylesChanged();
        custom.textContent = '.custom-icon { @apply w-7; }';
        await Promise.all([icons, first, stylesChanged()]);
        expect(rule('.custom-icon')?.style.width).toBe('1.75rem');
        expect(rule('.w-3')?.style.width).toBe('0.75rem');
    });

    it('recovers classes marked as seen by a failed compilation', async () => {
        const { window, notify, rule, stylesChanged } = await loadRuntime();
        window.document.body.innerHTML = '<svg class="w-3 h-3"></svg>';
        const custom = window.document.createElement('style');
        custom.type = 'text/tailwindcss';
        custom.textContent = '.custom-icon { @apply nonexistent-utility; }';
        window.document.head.append(custom);
        await expect(stylesChanged()).rejects.toThrow('nonexistent-utility');
        custom.remove();
        await notify();
        expect(rule('.w-3')?.style.width).toBe('0.75rem');
        expect(rule('.h-3')?.style.height).toBe('0.75rem');
    });
});
