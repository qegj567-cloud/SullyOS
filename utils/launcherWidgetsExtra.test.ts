// @vitest-environment jsdom
/**
 * 桌面组件 extra 分区：纯计算、彼方排程和电量的读法、每个组件每个尺寸的静态预览、私人数据只进文本节点。
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NovelBook, SongSheet, VRGuestbookMessage } from '../types';
import {
    PREVIEW_GUESTBOOK, PREVIEW_MUSIC_ROOM, PREVIEW_NOVEL, PREVIEW_SONG, PREVIEW_VR_RECENT,
    formatBatteryPercent, formatSpecialDayHeading, formatVRNextLogin, isBatteryLow, latestGuestbookEntries, normalizeBattery,
    novelExcerpt, pickLatestByActivity, songStyleText, specialDayInfo, storageView,
} from './launcherWidgetData/extra';
import { getLocalDateKey } from './localDate';

const native = vi.hoisted(() => ({ isNative: false, getBatteryInfo: vi.fn() }));
vi.mock('@capacitor/core', async importOriginal => ({
    ...(await importOriginal<typeof import('@capacitor/core')>()),
    Capacitor: { isNativePlatform: () => native.isNative, getPlatform: () => (native.isNative ? 'ios' : 'web') },
}));
vi.mock('@capacitor/device', () => ({ Device: { getBatteryInfo: native.getBatteryInfo } }));

vi.mock('../context/OSContext', () => ({
    isPaperWallpaper: () => false,
    useOS: () => ({
        theme: {}, characters: [{ id: 'c1', name: '小明', avatar: '', description: '' }], activeCharacterId: null,
        novels: [], songs: [], unreadMessages: {}, lastMsgTimestamp: 0, isDataLoaded: true,
        virtualTime: { hours: 9, minutes: 0, day: 'Mon' }, userProfile: { name: '小明' },
        openApp: () => {}, setActiveCharacterId: () => {},
    }),
}));

const sizeOf = (text: string) => {
    const [w, h] = text.split('x').map(Number);
    return { w, h };
};

describe('笔友会 / 写歌的挑选', () => {
    it('挑 lastActiveAt 最大的那个，空列表是 null', () => {
        expect(pickLatestByActivity([{ id: 'a', lastActiveAt: 1 }, { id: 'b', lastActiveAt: 3 }, { id: 'c', lastActiveAt: 2 }])?.id).toBe('b');
        expect(pickLatestByActivity([])).toBeNull();
    });
    it('最新一段正文的开头；讨论段跳过，没有正文用简介', () => {
        const seg = (type: 'story' | 'discussion', content: string) => ({ id: content, type, authorId: 'c1', content, timestamp: 0 });
        const book = { summary: '简介', segments: [seg('story', '第一段'), seg('story', '第二段\n\n  接着'), seg('discussion', '讨论')] } as Pick<NovelBook, 'segments' | 'summary'>;
        expect(novelExcerpt(book)).toBe('第二段 接着');
        expect(novelExcerpt({ summary: '只有简介', segments: [seg('discussion', '讨论')] } as Pick<NovelBook, 'segments' | 'summary'>)).toBe('只有简介');
        expect(novelExcerpt({ summary: '', segments: [seg('story', '长'.repeat(300))] } as Pick<NovelBook, 'segments' | 'summary'>)).toHaveLength(120);
    });
    it('曲风和情绪写成中文', () => {
        expect(songStyleText({ genre: 'folk', mood: 'nostalgic' } as Pick<SongSheet, 'genre' | 'mood'>)).toBe('民谣 · 怀旧');
        expect(songStyleText({ genre: 'pop', mood: 'unknown' } as unknown as Pick<SongSheet, 'genre' | 'mood'>)).toBe('流行');
    });
});

describe('彼方', () => {
    it('下次登入的写法', () => {
        const now = new Date(2026, 11, 1, 20, 0);
        expect(formatVRNextLogin(new Date(2026, 11, 1, 21, 30).getTime(), now)).toBe('下次 21:30');
        expect(formatVRNextLogin(new Date(2026, 11, 2, 8, 0).getTime(), now)).toBe('下次 明天 08:00');
        expect(formatVRNextLogin(new Date(2026, 11, 3, 8, 0).getTime(), now)).toBe('下次 12/3 08:00');
        expect(formatVRNextLogin(now.getTime() - 1, now)).toBe('马上就来');
    });
    it('留言簿取最新几条、新的在前，空留言跳过', () => {
        const msg = (id: string, createdAt: number, content = id): VRGuestbookMessage => ({ id, authorId: 'c1', authorName: '小明', content, createdAt });
        const list = [msg('旧', 1), msg('新', 3), msg('空', 4, '  '), { ...msg('中', 2), replyToName: '小红' }];
        expect(latestGuestbookEntries(list, 2)).toEqual([
            { id: '新', author: '小明', content: '新' },
            { id: '中', author: '小明', content: '中', replyTo: '小红' },
        ]);
        expect(latestGuestbookEntries(undefined, 3)).toEqual([]);
    });
    it('排程读法：间隔和失败次数走调度器，上次触发读 vr_last_fire', async () => {
        const { readVRLoginSchedule } = await import('./launcherWidgetReads/extra');
        localStorage.setItem('vr_schedules', JSON.stringify({ c1: { charId: 'c1', intervalMs: 120 * 60_000 } }));
        localStorage.setItem('vr_last_fire', JSON.stringify({ c1: 5_000 }));
        localStorage.setItem('vr_fail_streak', JSON.stringify({ c1: 2 }));
        expect(readVRLoginSchedule('c1')).toEqual({ nextAt: 5_000 + 120 * 60_000, failStreak: 2 });
        expect(readVRLoginSchedule('c2')).toEqual({ nextAt: null, failStreak: 0 });
        localStorage.setItem('vr_last_fire', '坏掉的');
        expect(readVRLoginSchedule('c1').nextAt).toBeNull();
        for (const key of ['vr_schedules', 'vr_last_fire', 'vr_fail_streak']) localStorage.removeItem(key);
    });
    it('调度器的下次时刻和它判断到点是同一个时刻：差 1 毫秒不触发，到点就触发', async () => {
        const { VRScheduler } = await import('./vrWorld/scheduler');
        vi.useFakeTimers({ now: 10_000_000 });
        const fired: string[] = [];
        try {
            localStorage.setItem('vr_schedules', JSON.stringify({ c1: { charId: 'c1', intervalMs: 30 * 60_000 } }));
            expect(VRScheduler.getNextFireAt('c1')).toBeNull();
            expect(VRScheduler.getNextFireAt('c2')).toBeNull();
            localStorage.setItem('vr_last_fire', JSON.stringify({ c1: 9_000_000 }));
            const nextAt = VRScheduler.getNextFireAt('c1')!;
            expect(nextAt).toBe(9_000_000 + 30 * 60_000);
            VRScheduler.onTrigger(charId => { fired.push(charId); });
            vi.setSystemTime(nextAt - 1);
            window.dispatchEvent(new Event('focus'));
            expect(fired).toEqual([]);
            vi.setSystemTime(nextAt);
            window.dispatchEvent(new Event('focus'));
            expect(fired).toEqual(['c1']);
            // 触发后从这一刻重新起算
            expect(VRScheduler.getNextFireAt('c1')).toBe(nextAt + 30 * 60_000);
        } finally {
            VRScheduler.reconcile([]);
            vi.useRealTimers();
            for (const key of ['vr_schedules', 'vr_last_fire', 'vr_fail_streak']) localStorage.removeItem(key);
        }
    });
});

describe('存储空间', () => {
    const overview = { supported: true, usageBytes: 512 * 1024 * 1024, quotaBytes: 2 * 1024 * 1024 * 1024, indexedDbBytes: null, persisted: true };
    it('用量、上限和百分比', () => {
        expect(storageView(overview)).toEqual({ used: '512.0 MB', quota: '2.00 GB', fraction: 0.25, percentText: '25%', persisted: true });
    });
    it('不到 1% 写成 <1%，没有上限时没有比例，读不到返回 null', () => {
        expect(storageView({ ...overview, usageBytes: 1024 })?.percentText).toBe('<1%');
        expect(storageView({ ...overview, quotaBytes: null })).toMatchObject({ quota: null, fraction: null, percentText: null });
        expect(storageView({ ...overview, supported: false, usageBytes: null, quotaBytes: null })).toBeNull();
    });
});

describe('电量', () => {
    it('0–1 的小数换成整数百分比，范围外（iOS 没开监控时的 -1）当读不到', () => {
        expect(normalizeBattery(0.756, true)).toEqual({ percent: 76, charging: true });
        expect(normalizeBattery(1, undefined)).toEqual({ percent: 100, charging: false });
        expect(normalizeBattery(-1, false)).toBeNull();
        expect(normalizeBattery(undefined, false)).toBeNull();
        expect(formatBatteryPercent({ percent: 8, charging: false })).toBe('8%');
    });
    it('不在充电且不超过 20% 算电量低', () => {
        expect(isBatteryLow({ percent: 20, charging: false })).toBe(true);
        expect(isBatteryLow({ percent: 20, charging: true })).toBe(false);
        expect(isBatteryLow({ percent: 21, charging: false })).toBe(false);
    });

    describe('subscribeBattery', () => {
        const nav = navigator as Navigator & { getBattery?: unknown };
        afterEach(() => {
            delete nav.getBattery;
            native.isNative = false;
            vi.useRealTimers();
        });

        it('网页：读一次并监听变化；取消订阅后把两个监听都摘掉', async () => {
            const battery = Object.assign(new EventTarget(), { level: 0.5, charging: false });
            const remove = vi.spyOn(battery, 'removeEventListener');
            nav.getBattery = () => Promise.resolve(battery);
            const { subscribeBattery } = await import('./launcherWidgetReads/extra');
            const seen: unknown[] = [];
            const stop = subscribeBattery(reading => seen.push(reading));
            await Promise.resolve();
            await Promise.resolve();
            expect(seen).toEqual([{ percent: 50, charging: false }]);
            battery.level = 0.49;
            battery.dispatchEvent(new Event('levelchange'));
            battery.charging = true;
            battery.dispatchEvent(new Event('chargingchange'));
            expect(seen.slice(1)).toEqual([{ percent: 49, charging: false }, { percent: 49, charging: true }]);
            stop();
            expect(remove.mock.calls.map(call => call[0]).sort()).toEqual(['chargingchange', 'levelchange']);
            battery.dispatchEvent(new Event('levelchange'));
            expect(seen).toHaveLength(3);
        });

        it('网页：getBattery 还没返回就取消了，不再挂监听', async () => {
            const battery = Object.assign(new EventTarget(), { level: 0.5, charging: false });
            const add = vi.spyOn(battery, 'addEventListener');
            let resolve!: (value: typeof battery) => void;
            nav.getBattery = () => new Promise(r => { resolve = r; });
            const { subscribeBattery } = await import('./launcherWidgetReads/extra');
            const onChange = vi.fn();
            subscribeBattery(onChange)();
            resolve(battery);
            await Promise.resolve();
            await Promise.resolve();
            expect(add).not.toHaveBeenCalled();
            expect(onChange).not.toHaveBeenCalled();
        });

        it('没有 getBattery（iOS Safari）时读不到', async () => {
            const { subscribeBattery } = await import('./launcherWidgetReads/extra');
            const onChange = vi.fn();
            subscribeBattery(onChange);
            expect(onChange).toHaveBeenCalledWith(null);
        });

        it('原生壳：每分钟读一次，页面不可见时不读，取消后停', async () => {
            vi.useFakeTimers();
            native.isNative = true;
            native.getBatteryInfo.mockReset().mockResolvedValue({ batteryLevel: 0.9, isCharging: false });
            const { subscribeBattery } = await import('./launcherWidgetReads/extra');
            const onChange = vi.fn();
            const stop = subscribeBattery(onChange);
            await vi.advanceTimersByTimeAsync(0);
            expect(onChange).toHaveBeenLastCalledWith({ percent: 90, charging: false });
            await vi.advanceTimersByTimeAsync(60_000);
            expect(native.getBatteryInfo).toHaveBeenCalledTimes(2);
            const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
            await vi.advanceTimersByTimeAsync(60_000);
            expect(native.getBatteryInfo).toHaveBeenCalledTimes(2);
            visibility.mockRestore();
            stop();
            await vi.advanceTimersByTimeAsync(120_000);
            expect(native.getBatteryInfo).toHaveBeenCalledTimes(2);
        });
    });
});

describe('今天是什么日子', () => {
    it('不是节日时给下一个节日和天数', () => {
        expect(specialDayInfo('2026-12-01')).toEqual({ today: [], next: { name: '平安夜', days: 23, dateKey: '2026-12-24' } });
    });
    it('农历节日从同一张表里找', () => {
        expect(specialDayInfo('2026-09-24').next).toEqual({ name: '中秋节', days: 1, dateKey: '2026-09-25' });
    });
    it('今天是节日；公历和农历撞在同一天时两个都给', () => {
        expect(specialDayInfo('2026-12-25').today).toEqual(['圣诞节']);
        expect(specialDayInfo('2031-09-30').next).toEqual({ name: '国庆节、中秋节', days: 1, dateKey: '2031-10-01' });
    });
    it('抬头的日期', () => {
        expect(formatSpecialDayHeading('2026-12-01')).toBe('12月1日 周二');
    });
});

const WIDGETS = {
    novelLatest: ['../components/launcher/widgets/NovelLatestWidget', ['2x2', '4x2']],
    songLatest: ['../components/launcher/widgets/SongLatestWidget', ['2x2']],
    vrRecent: ['../components/launcher/widgets/VRRecentWidget', ['2x2', '4x2']],
    vrMusicRoom: ['../components/launcher/widgets/VRMusicRoomWidget', ['2x2']],
    vrGuestbook: ['../components/launcher/widgets/VRGuestbookWidget', ['2x2', '4x2']],
    askSully: ['../components/launcher/widgets/AskSullyWidget', ['1x1', '2x1']],
    storage: ['../components/launcher/widgets/StorageWidget', ['2x1', '2x2']],
    battery: ['../components/launcher/widgets/BatteryWidget', ['2x1', '2x2']],
    todaySpecial: ['../components/launcher/widgets/TodaySpecialWidget', ['2x1', '2x2']],
} as const;

const render = (Widget: React.FC<Record<string, unknown>>, kind: string, size: string, staticPreview: boolean) =>
    renderToStaticMarkup(React.createElement(Widget, { id: `widget:${kind}#a1b2c`, size: sizeOf(size), config: {}, editing: false, staticPreview }));

describe('静态预览', () => {
    it('每个组件每个尺寸都同步排出示例内容', async () => {
        const expected: Record<keyof typeof WIDGETS, string> = {
            novelLatest: PREVIEW_NOVEL.title,
            songLatest: PREVIEW_SONG.title,
            vrRecent: PREVIEW_VR_RECENT.activity,
            vrMusicRoom: PREVIEW_MUSIC_ROOM.title,
            vrGuestbook: PREVIEW_GUESTBOOK[0].content,
            askSully: '问 Sully',
            storage: '1.2 GB',
            battery: '76%',
            todaySpecial: formatSpecialDayHeading(getLocalDateKey()),
        };
        for (const [kind, [path, sizes]] of Object.entries(WIDGETS)) {
            const Widget = (await import(path)).default;
            for (const size of sizes) {
                const html = render(Widget, kind, size, true);
                expect(html, `${kind} ${size}`).toContain(expected[kind as keyof typeof WIDGETS]);
                expect(html, `${kind} ${size}`).toContain(`data-widget-kind="${kind}"`);
                expect(html, `${kind} ${size}`).toMatch(/^<button[^>]*class="sully-widget-card/);
            }
        }
    });
});

describe('私人数据只在文本节点里', () => {
    const POISON = '毒药POISON';
    const FORBIDDEN = ['POISON', '47%', '43%', '0.43'];

    beforeEach(() => {
        vi.resetModules();
        vi.doMock('../components/launcher/widgetData', () => ({
            useWidgetCharacter: () => ({ id: 'c1', name: '小明', avatar: '', description: '' }),
        }));
        vi.doMock('../components/launcher/widgetData/extra', () => ({
            useLatestNovel: () => ({ title: `${POISON}书名`, excerpt: `${POISON}正文`, collaborators: [{ name: '小明', avatar: '' }] }),
            useLatestSong: () => ({ title: `${POISON}歌名`, style: '流行 · 浪漫', status: 'draft', collaborator: { name: '小明', avatar: '' } }),
            useVRRecent: () => ({
                status: 'ready', card: { room: '图书馆', activity: `${POISON}活动`, at: Date.now() }, mode: 'auto',
                schedule: { nextAt: Date.now() + 3_600_000, failStreak: 0 }, running: true,
            }),
            useVRMusicRoom: () => ({ title: `${POISON}歌`, artists: `${POISON}歌手`, by: '小明', vibe: `${POISON}心情` }),
            useVRGuestbook: (count: number) => Array.from({ length: count }, (_, i) => ({ id: `g${i}`, author: '小明', content: `${POISON}留言${i}`, replyTo: '小红' })),
            useStorageView: () => ({ used: `${POISON}已用`, quota: `${POISON}上限`, fraction: 0.4321, percentText: '43%', persisted: false }),
            useBattery: () => ({ percent: 47, charging: true }),
        }));
    });
    afterEach(() => {
        vi.doUnmock('../components/launcher/widgetData');
        vi.doUnmock('../components/launcher/widgetData/extra');
    });

    it.each(Object.entries(WIDGETS).filter(([kind]) => kind !== 'askSully' && kind !== 'todaySpecial'))('%s', async (kind, [path, sizes]) => {
        const Widget = (await import(path)).default;
        for (const size of sizes) {
            const root = document.createElement('div');
            root.innerHTML = render(Widget, kind, size, false);
            const text = root.textContent || '';
            // 数据确实渲染出来了（否则这条测试什么也没测到）
            expect(text, `${kind} ${size}`).toMatch(kind === 'battery' ? /47%/ : kind === 'storage' ? /POISON已用/ : /POISON/);
            for (const element of root.querySelectorAll('*')) {
                for (const attr of element.attributes) {
                    for (const forbidden of FORBIDDEN) expect(`${element.tagName} ${attr.name}="${attr.value}"`, `${kind} ${size}`).not.toContain(forbidden);
                }
            }
        }
    });
});
