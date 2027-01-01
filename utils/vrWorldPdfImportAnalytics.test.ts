// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { UploadModal } from '../apps/VRWorldApp';
import * as analytics from './analytics';
import * as pdfText from './pdfText';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('导入 PDF 小说只上报页数和字数的档位，不带精确数值和书名', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(pdfText, 'extractPdfText').mockResolvedValue({ text: '字'.repeat(43219), pageCount: 287, unreadable: false } as Awaited<ReturnType<typeof pdfText.extractPdfText>>);
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
        await act(async () => root.render(React.createElement(UploadModal, { categories: [], onClose: vi.fn(), onCommit: vi.fn(), onError: vi.fn() })));
        const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
        Object.defineProperty(input, 'files', { value: [{ name: '私人书名.pdf', type: 'application/pdf', arrayBuffer: async () => new ArrayBuffer(8) }] });
        await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
        expect(host.textContent).toContain('287 页');
        expect(track.mock.calls).toEqual([['导入 PDF 小说到彼方书库', { pages: '101-500', chars: '10000+' }]]);
    } finally { await act(async () => root.unmount()); }
});
