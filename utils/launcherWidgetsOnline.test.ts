// @vitest-environment jsdom
/**
 * 「天气」和「Spark 热帖」：纯计算、取预报的选源与解析、联网条件（不开不请求、缓存没过期不请求、多实例只请求一次）、
 * Spark 刷新的共用锁、静态预览和属性里不放私人数据。
 */
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SocialPost } from '../types';
import { weatherSourceOrder } from './weatherSources';
import {
    WEATHER_WIDGET_CACHE_KEY,
    formatSparkLikes,
    isSparkAutoDue,
    isWeatherCacheStale,
    latestPostTime,
    mergeHotPosts,
    parseSparkRefresh,
    parseWeatherCache,
    pickDaily,
    pickHotPosts,
    pickHourly,
    weatherAgeLabel,
    weatherIconKind,
} from './launcherWidgetData/online';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUR = 3_600_000;
const post = (id: string, likes: number, timestamp: number, title = id): SocialPost => ({
    id, authorName: 'a', authorAvatar: '', title, content: '', images: ['🌧️'], likes, isCollected: false, isLiked: false, comments: [], timestamp, tags: [],
});

describe('天气：纯计算', () => {
    it('选源顺序：有 Key 先 OWM，再所选免费源，最后另一个', () => {
        expect(weatherSourceOrder(' k ', 'open-meteo')).toEqual(['owm', 'open-meteo', 'wttr']);
        expect(weatherSourceOrder('', 'wttr')).toEqual(['wttr', 'open-meteo']);
        expect(weatherSourceOrder(undefined, undefined)).toEqual(['wttr', 'open-meteo']);
    });

    it('缓存：换了城市或格式不对都当没有；满 30 分钟算过期', () => {
        const cache = { query: '北京', fetchedAt: 1000, data: { temp: 3, hourly: [], daily: [] } };
        expect(parseWeatherCache(JSON.stringify(cache), ' 北京 ')?.fetchedAt).toBe(1000);
        expect(parseWeatherCache(JSON.stringify(cache), '上海')).toBeNull();
        expect(parseWeatherCache('{bad', '北京')).toBeNull();
        expect(parseWeatherCache(null, '北京')).toBeNull();
        expect(isWeatherCacheStale(0, 30 * 60_000 - 1)).toBe(false);
        expect(isWeatherCacheStale(0, 30 * 60_000)).toBe(true);
        expect(weatherAgeLabel(0, 45 * 60_000)).toBe('45 分钟前');
        expect(weatherAgeLabel(0, 3 * HOUR)).toBe('3 小时前');
    });

    it('逐时只取此刻之后的，按城市时区标几时', () => {
        const now = Date.UTC(2026, 11, 1, 12, 30);
        const hourly = [0, 1, 2, 3, 4, 5, 6, 7].map(i => ({ time: Date.UTC(2026, 11, 1, 12 + i), temp: i, icon: '01d' }));
        const picked = pickHourly({ hourly, utcOffsetSec: 8 * 3600 }, now, 6);
        expect(picked.map(slot => slot.label)).toEqual(['21时', '22时', '23时', '0时', '1时', '2时']);
    });

    it('逐日从城市当地的今天起，温度条按整段范围定位', () => {
        const now = Date.UTC(2026, 11, 1, 20); // 北京时间 12-02 04:00
        const daily = [
            { date: '2026-12-01', low: 0, high: 5, icon: '01d' },
            { date: '2026-12-02', low: 0, high: 10, icon: '01d' },
            { date: '2026-12-03', low: 5, high: 20, icon: '10d' },
        ];
        const days = pickDaily({ daily, utcOffsetSec: 8 * 3600 }, now, 5);
        expect(days.map(day => day.label)).toEqual(['今天', '周四']);
        expect(days[0]).toMatchObject({ left: 0, width: 50 });
        expect(days[1]).toMatchObject({ left: 25, width: 75 });
    });

    it('图标码归类', () => {
        expect(weatherIconKind('01d')).toBe('sun');
        expect(weatherIconKind('01n')).toBe('moon');
        expect(weatherIconKind('10d')).toBe('rain');
        expect(weatherIconKind('13d')).toBe('snow');
        expect(weatherIconKind('zz')).toBe('cloud');
    });
});

describe('Spark：纯计算', () => {
    it('最热：按点赞，同分取新的', () => {
        const hot = pickHotPosts([post('a', 5, 1), post('b', 9, 1), post('c', 5, 2)], 2);
        expect(hot.map(p => p.id)).toEqual(['b', 'c']);
        expect(mergeHotPosts(hot, [post('d', 7, 3), post('b', 1, 1)], 2).map(p => p.id)).toEqual(['d', 'c']);
        expect(latestPostTime([post('a', 1, 5), post('b', 1, 9)])).toBe(9);
        expect(latestPostTime([])).toBeNull();
        expect(formatSparkLikes(12_345)).toBe('1.2万');
        expect(formatSparkLikes(10_000)).toBe('1万');
    });

    it('刷新设置：默认只显示缓存、间隔 6 小时，认不出的值退回默认', () => {
        expect(parseSparkRefresh({})).toEqual({ mode: 'cache', intervalHours: 6 });
        expect(parseSparkRefresh({ sparkRefresh: 'auto', sparkInterval: '3' })).toEqual({ mode: 'auto', intervalHours: 3 });
        expect(parseSparkRefresh({ sparkRefresh: 'boom', sparkInterval: '5' })).toEqual({ mode: 'cache', intervalHours: 6 });
    });

    it('自动刷新到点：从最新帖子和上次失败里较晚的那个算起', () => {
        expect(isSparkAutoDue(null, null, 6, Date.UTC(2026, 11, 1))).toBe(true);
        expect(isSparkAutoDue(0, null, 6, 6 * HOUR - 1)).toBe(false);
        expect(isSparkAutoDue(0, null, 6, 6 * HOUR)).toBe(true);
        expect(isSparkAutoDue(0, 5 * HOUR, 6, 7 * HOUR)).toBe(false);
    });
});

describe('天气预报的取数', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    it('OWM 失败回落到所选免费源；只把城市名发给天气服务，Open-Meteo 的逐时按 UTC 解析', async () => {
        const urls: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            urls.push(url);
            if (url.includes('openweathermap')) return new Response('nope', { status: 401 });
            if (url.includes('geocoding-api')) return new Response(JSON.stringify({ results: [{ latitude: 39.9, longitude: 116.4, name: '北京' }] }));
            return new Response(JSON.stringify({
                utc_offset_seconds: 28800,
                current: { temperature_2m: 4.6, weather_code: 3, is_day: 1 },
                hourly: { time: ['2026-12-01T21:00'], temperature_2m: [3.2], weather_code: [61], is_day: [0] },
                daily: { time: ['2026-12-01'], weather_code: [3], temperature_2m_max: [8.7], temperature_2m_min: [1.1] },
            }));
        }));
        const { fetchWeatherForecast } = await import('./realtimeWorldCore');
        const forecast = await fetchWeatherForecast('北京测试', 'key', 'open-meteo');
        expect(forecast).toMatchObject({ source: 'open-meteo', city: '北京', temp: 5, high: 9, low: 1, utcOffsetSec: 28800 });
        expect(forecast.hourly).toEqual([{ time: Date.UTC(2026, 11, 1, 13), temp: 3, icon: '10n' }]);
        expect(urls.some(url => url.startsWith('https://api.openweathermap.org/data/2.5/forecast?q='))).toBe(true);
        expect(urls.every(url => /^https:\/\/(api\.openweathermap\.org|geocoding-api\.open-meteo\.com|api\.open-meteo\.com)\//.test(url))).toBe(true);
    });

    it('wttr 的 j1 取 3 天、3 小时一档', async () => {
        const hourly = [0, 300, 600, 900, 1200, 1500, 1800, 2100].map(time => ({ time: String(time), tempC: '6', weatherCode: '113' }));
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
            current_condition: [{ temp_C: '6', FeelsLikeC: '2', humidity: '30', weatherCode: '116' }],
            weather: ['2026-12-01', '2026-12-02', '2026-12-03'].map(date => ({ date, maxtempC: '8', mintempC: '2', hourly })),
        }))));
        const { fetchWeatherForecast } = await import('./realtimeWorldCore');
        const forecast = await fetchWeatherForecast('北京', '', 'wttr');
        expect(forecast.source).toBe('wttr');
        expect(forecast.daily).toHaveLength(3);
        expect(forecast.hourly).toHaveLength(24);
        expect(forecast.hourly[1].time - forecast.hourly[0].time).toBe(3 * HOUR);
    });
});

// ---- 组件 ----

const os = vi.hoisted(() => ({
    value: {} as Record<string, unknown>,
}));
const baseOS = () => ({
    theme: {}, characters: [], activeCharacterId: null, unreadMessages: {}, lastMsgTimestamp: 0, isDataLoaded: true,
    virtualTime: { hours: 9, minutes: 0, day: 'Mon' }, userProfile: { name: '小明' },
    apiConfig: { baseUrl: 'https://llm.test', apiKey: 'k', model: 'm' },
    realtimeConfig: { weatherEnabled: true, weatherCity: '北京', weatherApiKey: '', weatherFreeSource: 'wttr' },
    openApp: () => {}, setActiveCharacterId: () => {}, addToast: () => {},
});
vi.mock('../context/OSContext', () => ({ isPaperWallpaper: () => false, useOS: () => os.value }));
beforeEach(() => { os.value = baseOS(); });

const sizeOf = (text: string) => { const [w, h] = text.split('x').map(Number); return { w, h }; };
const props = (kind: string, size: string, staticPreview: boolean, config: Record<string, string> = {}) =>
    ({ id: `widget:${kind}#a1b2c`, size: sizeOf(size), config, editing: false, staticPreview });

describe('静态预览', () => {
    it('每个尺寸同步排出示例内容，根是 sully-widget-card 按钮', async () => {
        const widgets = [
            ['weather', (await import('../components/launcher/widgets/WeatherWidget')).default, ['2x2', '4x2', '4x4'], '上海'],
            ['sparkHot', (await import('../components/launcher/widgets/SparkHotWidget')).default, ['2x2', '4x2'], '楼下新开的面包店'],
        ] as const;
        for (const [kind, Widget, sizes, expected] of widgets) {
            for (const size of sizes) {
                const html = renderToStaticMarkup(React.createElement(Widget, props(kind, size, true)));
                expect(html, `${kind} ${size}`).toContain(expected);
                expect(html).toContain(`data-widget-kind="${kind}"`);
                expect(html).toMatch(/^<button[^>]*class="sully-widget-card/);
            }
        }
        const fourByFour = renderToStaticMarkup(React.createElement(widgets[0][1], props('weather', '4x4', true)));
        expect(fourByFour).toContain('今天');
        expect(fourByFour).toContain('时<');
    });
});

describe('天气组件的联网条件', () => {
    const fetchSpy = vi.fn();
    beforeEach(() => {
        vi.resetModules();
        fetchSpy.mockReset();
        localStorage.clear();
        vi.doMock('./realtimeWorldCore', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchWeatherForecast: fetchSpy }));
    });
    afterEach(() => { vi.doUnmock('./realtimeWorldCore'); });

    const mount = async (count: number) => {
        const Widget = (await import('../components/launcher/widgets/WeatherWidget')).default;
        const container = document.createElement('div');
        const root = createRoot(container);
        await act(async () => {
            root.render(React.createElement(React.Fragment, null,
                ...Array.from({ length: count }, (_, i) => React.createElement(Widget, { key: i, ...props('weather', '2x2', false) }))));
        });
        return { container, unmount: () => act(() => root.unmount()) };
    };
    const forecast = { city: '北京', temp: 7, description: '晴', icon: '01d', high: 9, low: 1, hourly: [], daily: [], utcOffsetSec: 28800, source: 'wttr' };

    it('没开天气不请求，提示去实时感知里打开', async () => {
        os.value = { ...baseOS(), realtimeConfig: { weatherEnabled: false, weatherCity: '北京', weatherApiKey: '' } };
        const { container, unmount } = await mount(1);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(container.textContent).toContain('请在实时感知中开启天气');
        await unmount();
    });

    it('两个组件同时挂载只请求一次，成功后写缓存、缓存里没有 Key', async () => {
        os.value = { ...baseOS(), realtimeConfig: { weatherEnabled: true, weatherCity: '北京', weatherApiKey: 'SECRETKEY', weatherFreeSource: 'wttr' } };
        fetchSpy.mockResolvedValue(forecast);
        const { container, unmount } = await mount(2);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(container.textContent).toContain('7°');
        expect(localStorage.getItem(WEATHER_WIDGET_CACHE_KEY)).not.toContain('SECRETKEY');
        await unmount();
    });

    it('缓存没满 30 分钟不请求；失败后没缓存显示「-」且 30 分钟内不再试', async () => {
        localStorage.setItem(WEATHER_WIDGET_CACHE_KEY, JSON.stringify({ query: '北京', fetchedAt: Date.now() - 60_000, data: forecast }));
        let view = await mount(1);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(view.container.textContent).toContain('7°');
        await view.unmount();

        localStorage.clear();
        fetchSpy.mockRejectedValue(new Error('boom'));
        view = await mount(1);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(view.container.textContent).toContain('暂时无法获取天气');
        await act(async () => { window.dispatchEvent(new Event('focus')); });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        await view.unmount();
    });
});

describe('Spark 刷新的共用锁', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.doMock('./socialGeneration', () => ({
            buildSparkGenerationContext: async () => 'ctx',
            resolveSparkAuthor: (item: { authorName: string }) => ({ name: item.authorName }),
        }));
        vi.doMock('./context', () => ({ ContextBuilder: { buildGroupWorldbookRequest: () => [] } }));
        vi.doMock('./chatContextRange', () => ({ loadCharacterContextMessages: async () => [] }));
        vi.doMock('./db', () => ({ DB: { saveSocialPost: vi.fn(async () => {}), getAsset: async () => null } }));
        vi.doMock('./analytics', () => ({ trackEvent: vi.fn() }));
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        for (const path of ['./socialGeneration', './context', './chatContextRange', './db', './analytics']) vi.doUnmock(path);
    });

    it('同时只有一次在跑，后来的拿到 null；组件触发的带「桌面组件」来源和用途', async () => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => {
            await gate;
            return new Response(JSON.stringify({ choices: [{ message: { content: '[{"authorName":"路人","title":"t","content":"c","likes":3}]' } }] }));
        });
        vi.stubGlobal('fetch', fetchMock);
        const { refreshSparkFeed, isSparkRefreshing } = await import('./sparkRefresh');
        const { trackEvent } = await import('./analytics');
        const input = {
            apiConfig: { baseUrl: 'https://llm.test', apiKey: 'k', model: 'm' } as never, characters: [], userProfile: { name: '小明' } as never,
            identity: { socialProfile: { name: '我', avatar: '', bio: '' }, characterHandles: {} },
        };
        const added: unknown[] = [];
        window.addEventListener('sully-spark-posts-added', event => added.push((event as CustomEvent).detail));
        const first = refreshSparkFeed({ ...input, source: 'widget' });
        expect(isSparkRefreshing()).toBe(true);
        expect(await refreshSparkFeed({ ...input, source: 'app' })).toBeNull();
        release();
        const posts = await first;
        expect(posts).toHaveLength(1);
        expect(added).toHaveLength(1);
        expect(isSparkRefreshing()).toBe(false);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect((fetchMock.mock.calls[0][1] as { __sullyMeta?: { purpose?: string } }).__sullyMeta?.purpose).toBe('刷新推荐流（桌面组件）');
        expect(trackEvent).toHaveBeenCalledWith('刷新 Spark 推荐流', { 来源: '桌面组件' });
    });

    it('没有 API Key 直接报错，不占锁', async () => {
        const { refreshSparkFeed, isSparkRefreshing } = await import('./sparkRefresh');
        await expect(refreshSparkFeed({
            apiConfig: { baseUrl: '', apiKey: '', model: '' } as never, characters: [], userProfile: { name: '小明' } as never,
            identity: { socialProfile: { name: '我', avatar: '', bio: '' }, characterHandles: {} }, source: 'widget',
        })).rejects.toThrow();
        expect(isSparkRefreshing()).toBe(false);
    });
});

describe('私人数据只在文本节点里', () => {
    const POISON = { city: '毒药城POISONCITY', desc: '毒药天气POISONDESC', title: '毒药帖子POISONPOST', temp: 4321, likes: 9876 };
    const FORBIDDEN = ['POISON', String(POISON.temp), String(POISON.likes)];
    beforeEach(() => {
        vi.resetModules();
        vi.doMock('../components/launcher/widgetData/online', () => ({
            useWidgetWeather: () => ({
                status: 'ready', fetchedAt: 0, now: 1, stale: true,
                data: {
                    city: POISON.city, temp: POISON.temp, description: POISON.desc, icon: '10d', high: POISON.temp, low: POISON.temp, utcOffsetSec: 0, source: 'wttr',
                    hourly: [{ time: 2, temp: POISON.temp, icon: '01d' }],
                    daily: [{ date: '1970-01-01', low: 1, high: POISON.temp, icon: '01d' }, { date: '1970-01-02', low: 2, high: 3, icon: '01d' }],
                },
            }),
            useSparkHot: () => ({ posts: [{ id: 'x', title: POISON.title, emoji: '🌧️', likes: POISON.likes, timestamp: 1 }], latest: 1 }),
            useSparkRefresher: () => ({ running: false, failed: false, refresh: () => {} }),
        }));
    });
    afterEach(() => { vi.doUnmock('../components/launcher/widgetData/online'); });

    it.each([
        ['weather', '../components/launcher/widgets/WeatherWidget', ['2x2', '4x2', '4x4'], [POISON.city, POISON.desc, `${POISON.temp}°`]],
        ['sparkHot', '../components/launcher/widgets/SparkHotWidget', ['2x2', '4x2'], [POISON.title, String(POISON.likes)]],
    ] as const)('%s', async (kind, path, sizes, shown) => {
        const Widget = (await import(path)).default as React.FC<Record<string, unknown>>;
        for (const config of [{}, { sparkRefresh: 'manual' }] as Record<string, string>[]) {
            for (const size of sizes) {
                const markup = renderToStaticMarkup(React.createElement(Widget, props(kind, size, false, config)));
                const root = document.createElement('div');
                root.innerHTML = markup;
                for (const value of shown) expect(root.textContent, `${kind} ${size}`).toContain(value);
                const attributes = [...root.querySelectorAll('*')].flatMap(el => [...el.attributes].map(attr => `${el.tagName} ${attr.name}="${attr.value}"`));
                for (const attribute of attributes) for (const forbidden of FORBIDDEN) expect(attribute, `${kind} ${size}`).not.toContain(forbidden);
            }
        }
    });
});
