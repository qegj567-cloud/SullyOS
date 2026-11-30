// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import NovemberJournal from '../components/settings/receipts/NovemberJournal';
import { chapters } from '../components/settings/receipts/novemberJournalPages';
import { trackEvent } from './analytics';
import { handleLocalBack } from './localBackHandlers';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

it('opens an independent reader and counts arriving at the final page once without page or user data', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => root.render(React.createElement(NovemberJournal)));
        await act(async () => host.querySelector('button')!.click());
        const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!;
        const select = dialog.querySelector('select')!;
        expect(select.options.length).toBe(chapters.flatMap(c => c.pages).length);
        expect(select.options.length).toBeGreaterThan(30);
        for (const idx of [select.options.length - 1, 0, select.options.length - 1]) {
            act(() => { select.value = String(idx); select.dispatchEvent(new Event('change', { bubbles:true })); });
        }
        expect(vi.mocked(trackEvent).mock.calls).toEqual([['打开投喂工作手记'],['翻到投喂手记末页']]);
        act(() => { expect(handleLocalBack()).toBe(true); });
        expect(document.querySelector('dialog[open]')).toBeNull();
    } finally {
        act(() => root.unmount());
        host.remove();
    }
});
