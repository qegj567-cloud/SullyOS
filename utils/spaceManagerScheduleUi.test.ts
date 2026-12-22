// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import SpaceManager from '../apps/SpaceManager';
import { getAcnhIcon } from '../components/os/acnhIcons';
import { Icons } from '../constants';
import { AppID } from '../types';
import { DB, openDB } from './db';
import { recordPictureScan } from './spaceManagerAnalytics';
import { commitSpaceRows } from './userSpaceData';

vi.mock('../context/OSContext', () => ({
    useOS: () => ({ characters: [{ id: 'a', name: '阿月' }, { id: 'b', name: '小梨' }], closeApp: vi.fn() }),
}));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));
vi.mock('./amsgStateSync', () => ({ markAmsgStateDirty: vi.fn() }));
vi.mock('./spaceManagerAnalytics', () => ({
    recordPictureScan: vi.fn(), recordPictureFilter: vi.fn(), recordPictureClean: vi.fn(),
}));

it('空间管家默认图标继承文字颜色，动森桌面保留彩色图标', () => {
    const regular = renderToStaticMarkup(React.createElement(Icons.SpaceManager, { className: 'app-icon' }));
    expect(regular).toContain('class="app-icon"');
    expect(regular).toContain('fill="currentColor"');
    expect(regular).not.toMatch(/(?:fill|stroke)="#/);
    const island = renderToStaticMarkup(React.createElement(React.Fragment, null, getAcnhIcon(AppID.SpaceManager)));
    expect(island).toMatch(/fill="#/);
    expect(island).toMatch(/stroke="#/);
});

it('跨日沿用的日程封面按角色收起，全选不选中整组，查看同图位置后可以按日选择', async () => {
    localStorage.clear();
    const coverImage = 'blobref:b_schedule';
    await commitSpaceRows(await openDB(), {
        blob_assets: [{ id: 'b_schedule', blob: new NodeBlob(['cover'], { type: 'image/png' }) }],
        daily_schedule: [],
        anniversaries: [{ id: 'birthday', charId: 'a', title: '生日', date: '2026-12-20', coverImage }],
    }, true);
    const schedule = (charId: string, date: string, coverImage?: string) =>
        DB.saveDailySchedule({ id: charId + '_' + date, charId, date, slots: [], generatedAt: 1234, coverImage });
    await schedule('a', '2026-12-13', coverImage);
    await schedule('a', '2026-12-14');
    await schedule('b', '2026-12-15', coverImage);

    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const tiles = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.sp-tile'));
    const button = (label: RegExp) => {
        const match = Array.from(host.querySelectorAll('button')).find(b => label.test(b.textContent || ''));
        expect(match, label.source).toBeTruthy();
        return match!;
    };
    try {
        await act(async () => root.render(React.createElement(SpaceManager)));
        await act(async () => {
            button(/扫描本机图片/).click();
            await vi.waitFor(() => expect(recordPictureScan).toHaveBeenCalledWith('done'));
        });
        expect(tiles()).toHaveLength(3);
        const group = tiles().find(t => t.textContent?.includes('阿月') && t.textContent.includes('日程'));
        expect(group).toBeTruthy();
        expect(group!.textContent).toContain('2 天');
        expect(tiles().some(t => t.textContent?.includes('小梨'))).toBe(true);
        expect(host.querySelector('button[aria-label*="纪念日"]')).toBeTruthy();
        await act(async () => button(/全选本页/).click());
        expect(host.querySelector('footer')?.textContent).toContain('已选 2 项');
        expect(group!.closest('article')?.getAttribute('data-selected')).toBe('false');

        // jsdom 不提供元素滚动，切换筛选时只需验证列表和选择状态。
        const scroll = host.querySelector<HTMLElement>('.sp-scroll')!;
        scroll.scrollTo = scroll.parentElement!.scrollTo = vi.fn();
        await act(async () => group!.click());
        expect(host.querySelector('[role="dialog"]')?.textContent).toContain('2 天的日程共用一份图片文件');
        await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
        expect(host.querySelector('[role="dialog"]')).toBeTruthy();
        await act(async () => button(/查看此图片的\s*4\s*个使用位置/).click());
        expect(tiles()).toHaveLength(4);
        expect(host.querySelectorAll('.sp-check[aria-pressed="true"]')).toHaveLength(0);
        const day = (date: string) => tiles().find(t => t.textContent?.includes(date))
            ?.closest('article')?.querySelector<HTMLButtonElement>('.sp-check');
        expect(day('2026-12-13')).toBeTruthy();
        expect(day('2026-12-14')).toBeTruthy();
        await act(async () => day('2026-12-13')!.click());
        expect(day('2026-12-13')?.getAttribute('aria-pressed')).toBe('true');
        expect(day('2026-12-14')?.getAttribute('aria-pressed')).toBe('false');
        expect(host.querySelector('footer')?.textContent).toContain('已选 1 项');

        // 导入旧数据之后，扫描结果应说明有多少天真正存了整张图。
        // jsdom 的 Blob 与 crypto 不提供完整的读字节和 SHA-256 接口。
        vi.stubGlobal('Blob', NodeBlob);
        vi.stubGlobal('crypto', webcrypto);
        const legacy = ['2026-12-10', '2026-12-11'].map(date => ({
            id: 'a_' + date, charId: 'a', date, slots: [], generatedAt: 1234,
            coverImage: 'data:image/png;base64,AQID',
        }));
        await commitSpaceRows(await openDB(), {daily_schedule: legacy, anniversaries: []}, true);
        await schedule('a', '2026-12-12');
        expect((await DB.getDailySchedule('a', '2026-12-12'))?.coverImage).toMatch(/^blobref:/);
        await act(async () => root.render(null));
        await act(async () => root.render(React.createElement(SpaceManager)));
        vi.mocked(recordPictureScan).mockClear();
        await act(async () => {
            button(/扫描本机图片/).click();
            await vi.waitFor(() => expect(recordPictureScan).toHaveBeenCalledWith('done'));
        });
        expect(tiles()).toHaveLength(1);
        await act(async () => tiles()[0].click());
        const text = host.querySelector('[role="dialog"]')?.textContent;
        expect(text).toContain('有 2 天的日程单独保存了完整图片');
        expect(text).toContain('其余 1 天使用共享文件');
        expect(text).toContain('一键优化');
    } finally {
        act(() => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});
