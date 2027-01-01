// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { SignalMemorial } from '../../apps/VRWorldApp';
import * as analytics from '../analytics';
import { SIGNAL_ARCHIVE_REVISION as revision } from './bifangConfig';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

it('打开纪念馆不发请求，点「认领旧诗句」才核对一次，完成后刷新诗集', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('vr_po_device', 'old-id');
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ ok: false }, { status: 503 }))
        .mockResolvedValueOnce(Response.json({ ok: true, completed: true, revision }));
    vi.stubGlobal('fetch', fetcher);
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const onClaimed = vi.fn(async () => {});
    const host = document.createElement('div');
    const root = createRoot(host);
    const button = () => [...host.querySelectorAll('button')].find(node => node.textContent === '认领旧诗句');
    try {
        await act(async () => root.render(React.createElement(SignalMemorial, { feed: [], leftover: null, onOpen: vi.fn(), onClaimed })));
        expect(fetcher).not.toHaveBeenCalled();
        expect(host.textContent).toContain('不受本项目控制');
        expect(host.textContent).toContain('匿名身份码送去那里核对');
        await act(async () => button()!.click());
        expect(host.querySelector('[role=alert]')?.textContent).toContain('没有回应');
        expect(onClaimed).not.toHaveBeenCalled();
        await act(async () => button()!.click());
        expect(fetcher).toHaveBeenCalledTimes(2);
        expect(onClaimed).toHaveBeenCalledTimes(1);
        expect(button()).toBeUndefined();
        expect(track.mock.calls).toEqual([['认领彼方旧诗句', { 结果: '失败' }], ['认领彼方旧诗句', { 结果: '核对完成' }]]);
    } finally { await act(async () => root.unmount()); }
});

it('记录对不上时说明无法认领，不再让人稍后重试', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('vr_po_device', 'old-id');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false, stage: 'validate-claims' }, { status: 503 })));
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
        await act(async () => root.render(React.createElement(SignalMemorial, { feed: [], leftover: null, onOpen: vi.fn(), onClaimed: vi.fn(async () => {}) })));
        await act(async () => [...host.querySelectorAll('button')].find(node => node.textContent === '认领旧诗句')!.click());
        expect(host.textContent).toContain('已无法认领');
        expect(host.textContent).not.toContain('过一会儿');
        expect(host.querySelector('button')).toBeNull();
        expect(track.mock.calls).toEqual([['认领彼方旧诗句', { 结果: '对不上' }]]);
    } finally { await act(async () => root.unmount()); }
});
