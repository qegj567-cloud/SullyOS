import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { BIFANG_BASE, SIGNAL_ARCHIVE_REVISION as revision } from './bifangConfig';
import { getPostOfficeBase, importPostOfficeLocal } from './postOffice';
import { canClaimOldLines, claimOldLines } from './signalRecovery';
import { getMyAuthorship, importSignalLocal, Signal } from './signal';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
it('migrates the exact old default, including imported backups, and preserves custom destinations', () => {
    expect(getPostOfficeBase()).toBe(BIFANG_BASE);
    importPostOfficeLocal({ vr_po_base: 'https://noir2.cc.cd/po/', vr_po_device: 'old-id' });
    expect(getPostOfficeBase()).toBe(BIFANG_BASE); expect(localStorage.getItem('vr_po_device')).toBe('old-id');
    for (const url of ['https://mine.example/po', 'https://noir2.cc.cd.example/po', 'https://noir2.cc.cd/custom', 'https://example.org/noir2.cc.cd']) {
        localStorage.setItem('vr_po_base', url); expect(getPostOfficeBase()).toBe(url);
    }
});
it('没有身份、自建后端都不提供认领，也不会为此生成身份', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    expect(canClaimOldLines()).toBe(false);
    expect(await claimOldLines()).toBe('failed'); expect(localStorage.getItem('vr_po_device')).toBeNull();
    localStorage.setItem('vr_po_device', 'old-id'); localStorage.setItem('vr_po_base', 'https://mine.example/po');
    expect(canClaimOldLines()).toBe(false);
    expect(await claimOldLines()).toBe('failed'); expect(fetcher).not.toHaveBeenCalled();
});
it('读诗集不会把设备标识交给旧后端；认领失败后也不自动重试', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('vr_po_device', 'old-id');
    // 旧版本留下的「未完成、到点重试」记录不再触发任何请求
    localStorage.setItem('signal_ownership_recovery', JSON.stringify({ device: 'old-id', base: BIFANG_BASE, revision, completed: false, retryAt: 0 }));
    const fetcher = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => String(input).includes('recover-ownership')
        ? Response.json({ ok: false, stage: 'legacy-request' }, { status: 503 }) : Response.json({ ok: true, poems: [], poem: null }));
    vi.stubGlobal('fetch', fetcher);
    const claims = () => fetcher.mock.calls.filter(([url]) => String(url).includes('recover-ownership'));
    await Signal.current(); await Signal.feed();
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(claims()).toHaveLength(0);

    expect(await claimOldLines()).toBe('failed');
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(claims()).toHaveLength(1);
    expect(canClaimOldLines()).toBe(true);
    expect(console.warn).toHaveBeenCalledWith(expect.any(String), { status: 503, stage: 'legacy-request', legacyStatus: undefined });
});
it('只提交身份；按身份记住完成，不动本地署名', async () => {
    localStorage.setItem('vr_po_device', 'old-id');
    importSignalLocal({ signal_my_authorship: '{"p":{"3":"角色"}}', signal_my_lines: '{"角色":["旧诗句"]}', signal_notice_ack: '1' });
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true, completed: true, revision })); vi.stubGlobal('fetch', fetcher);
    expect(await claimOldLines()).toBe('done');
    expect(JSON.parse(fetcher.mock.calls[0][1].body as string)).toEqual({ device: 'old-id' });
    expect(canClaimOldLines()).toBe(false);
    expect(await claimOldLines()).toBe('failed'); expect(fetcher).toHaveBeenCalledTimes(1);
    expect(getMyAuthorship('p')).toEqual({ '3': '角色' });
    expect(localStorage.getItem('signal_my_lines')).toBe('{"角色":["旧诗句"]}');
    expect(localStorage.getItem('signal_notice_ack')).toBe('1');
    localStorage.setItem('vr_po_device', 'other-id'); expect(canClaimOldLines()).toBe(true);
});
it('请求途中换了身份时，不把新身份记成已完成', async () => {
    localStorage.setItem('vr_po_device', 'old-id');
    let resolve!: (value: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(yes => { resolve = yes; })));
    const task = claimOldLines(); localStorage.setItem('vr_po_device', 'new-id');
    resolve(Response.json({ ok: true, completed: true, revision })); await task;
    expect(canClaimOldLines()).toBe(true);
});
it('旧后端的记录对不上时单独报，不当成稍后可重试', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('vr_po_device', 'old-id');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false, stage: 'validate-claims' }, { status: 503 })));
    expect(await claimOldLines()).toBe('rejected');
});
