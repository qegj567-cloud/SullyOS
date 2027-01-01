// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SullySupportPage from '../components/settings/SullySupportPage';
import { fetchBlobForShare, shareOrDownloadBlob } from './shareExport';
import { SULLY_SUPPORT_NOTICE_KEY } from './novemberNotices';
import { handleLocalBack } from './localBackHandlers';

vi.mock('./shareExport', () => ({ fetchBlobForShare: vi.fn(), shareOrDownloadBlob: vi.fn() }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
const close = vi.fn();
const button = (text: string) => [...host.querySelectorAll('button')].find(element => element.textContent?.includes(text))!;
const click = async (element: HTMLElement) => { await act(async () => element.click()); };

beforeEach(async () => {
    vi.resetAllMocks();
    localStorage.setItem(SULLY_SUPPORT_NOTICE_KEY, '1');
    vi.mocked(fetchBlobForShare).mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    vi.mocked(shareOrDownloadBlob).mockResolvedValue('downloaded');
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root.render(React.createElement(SullySupportPage, { onClose: close })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('opens December from the launch notice and homepage, with November still reachable from the archive', async () => {
    const lookup = vi.fn(async () => Response.json({version:'test',page:0,total:1,names:['旅客']}));
    vi.stubGlobal('fetch',lookup);
    try {
        await click(button('12 月打赏感谢名单'));
        expect(host.querySelector('.feeding-report h1')?.textContent).toBe('12 月打赏报告');
        const reportStats = () => Array.from(host.querySelectorAll('.feeding-report .support-work-stats dd'), el => el.textContent);
        expect(reportStats()).toEqual(['1,029', '30+', '338', '176']);
        expect(host.querySelector('.feeding-report')?.textContent).toContain('完成答疑');
        await click(host.querySelector('[aria-label="返回打赏页面"]')!);
        await click(button('往期打赏记录'));
        expect(host.querySelector('.feeding-report h1')?.textContent).toBe('11 月打赏报告');
        expect(reportStats()).toEqual(['306', '30+', '111', '192']);
        expect(host.querySelector('.feeding-report')?.textContent).toContain('个 DC 答疑区新帖');
        expect(host.querySelector('.feeding-report')?.textContent).toContain('11 月工作手记');
        expect(host.querySelector('.feeding-claim-name')).toBeTruthy();
        await act(async () => root.render(React.createElement(SullySupportPage,{key:'launch',initialReport:true,onClose:close})));
        expect(host.querySelector('.feeding-report h1')?.textContent).toBe('12 月打赏报告');
        expect(lookup).toHaveBeenCalledTimes(3);
    } finally { vi.unstubAllGlobals(); }
});

it('only offers WeChat and treats a cancelled share as cancellation', async () => {
    expect(host.textContent).not.toContain('支付宝');
    expect(host.querySelector('[role=tablist]')).toBeNull();
    await click(button('保存投喂小票'));
    expect(fetchBlobForShare).toHaveBeenLastCalledWith(expect.stringContaining('wechat-support-card'), 'image/png');
    expect(shareOrDownloadBlob).toHaveBeenLastCalledWith(expect.objectContaining({ fileName: 'Sully-微信投喂小票.png' }));
    expect(host.textContent).toContain('已交给浏览器下载');
    vi.mocked(shareOrDownloadBlob).mockResolvedValueOnce('cancelled');
    await click(button('保存投喂小票'));
    expect(host.querySelector('[role=status]')?.textContent).toBe('');
});

it('prepares before the tap and invokes sharing synchronously in the click gesture', async () => {
    let resolve!: (value: Blob) => void;
    vi.mocked(fetchBlobForShare).mockReturnValueOnce(new Promise(done => { resolve = done; }));
    await click(button('打开原始赞赏码'));
    expect(button('正在准备图片').disabled).toBe(true);
    await click(host.querySelector('[aria-label="返回打赏页面"]')!);
    await act(async () => resolve(new Blob(['original png'])));
    expect(shareOrDownloadBlob).not.toHaveBeenCalled();
    act(() => {
        button('保存投喂小票').click();
        expect(shareOrDownloadBlob).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'Sully-微信投喂小票.png' }));
    });
    await act(async () => {});
});

it('reports save errors, keeps the original-code fallback and returns one level', async () => {
    vi.mocked(shareOrDownloadBlob).mockRejectedValueOnce(new Error('share unavailable'));
    await click(button('保存投喂小票'));
    expect(host.textContent).toContain('暂时无法保存');
    const trigger = button('打开原始赞赏码');
    await click(trigger);
    expect(host.querySelector('.original-page img')?.getAttribute('src')).toContain('wechat-original');
    await click(button('保存原始码'));
    expect(fetchBlobForShare).toHaveBeenLastCalledWith(expect.stringContaining('wechat-original'), 'image/png');
    await act(async () => { expect(handleLocalBack()).toBe(true); });
    expect(host.querySelector('.original-page')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(close).not.toHaveBeenCalled();
    await click(host.querySelector('[aria-label="返回设置"]')!);
    expect(close).toHaveBeenCalledOnce();
    expect(handleLocalBack()).toBe(false);
});

it('allows preparation to be retried without automatically sharing on completion', async () => {
    vi.mocked(fetchBlobForShare).mockRejectedValueOnce(new Error('offline'));
    await click(button('打开原始赞赏码'));
    expect(host.textContent).toContain('图片暂未准备好');
    await click(button('重新准备图片'));
    expect(shareOrDownloadBlob).not.toHaveBeenCalled();
    await click(button('保存原始码'));
    expect(shareOrDownloadBlob).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'Sully-微信赞赏-原始码.png' }));
});
