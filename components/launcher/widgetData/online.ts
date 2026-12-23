/**
 * 「天气」和「Spark 热帖」的取数 Hook。这两个是桌面上仅有的会发网络请求的组件，条件写死在这里：
 *
 * 天气：实时感知里开了天气、填了城市才联网。挂载或回到前台时先显示本机缓存，缓存满 30 分钟、页面可见时才发新请求，
 *   失败后同样至少隔 30 分钟再试；多个天气组件同一时间只发一个请求。城市名只发给天气服务，不经过 Worker 或代理，
 *   和聊天取天气走同一条路径（realtimeWorldCore 的直连 fetch，经全局拦截器）。
 * Spark：默认只显示库里已有的帖子，从不发请求。手动 / 自动刷新会调用 Spark 用的主 API 生成新帖子（花用户额度），
 *   和 Spark App 共用同一把锁（utils/sparkRefresh.ts）；自动刷新只在组件挂载着、页面可见、不在整理模式时到点跑。
 *
 * staticPreview 时不读库、不联网，直接返回示例数据。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../../../context/OSContext';
import { DB } from '../../../utils/db';
import type { SocialPost } from '../../../types';
import { fetchWeatherForecast, normalizeFreeWeatherSource, type WeatherForecast } from '../../../utils/realtimeWorldCore';
import { abortSparkRefresh, isSparkRefreshing, loadSparkIdentity, refreshSparkFeed, SPARK_POSTS_ADDED_EVENT, SPARK_REFRESH_KEY, useSparkRefreshing } from '../../../utils/sparkRefresh';
import { useGeneration } from '../../../hooks/useGeneration';
import {
    PREVIEW_SPARK_POSTS,
    WEATHER_WIDGET_CACHE_KEY,
    WEATHER_WIDGET_MAX_AGE_MS,
    isSparkAutoDue,
    isWeatherCacheStale,
    latestPostTime,
    mergeHotPosts,
    parseWeatherCache,
    pickHotPosts,
    previewWeather,
    type SparkHotPost,
    type SparkRefreshMode,
    type WeatherWidgetCache,
} from '../../../utils/launcherWidgetData/online';

// ==================== 天气 ====================

export type WidgetWeatherState =
    | { status: 'off' }
    | { status: 'loading' }
    | { status: 'empty' }
    | { status: 'ready'; data: WeatherForecast; fetchedAt: number; stale: boolean; now: number };

function readWeatherCache(city: string): WeatherWidgetCache | null {
    try { return parseWeatherCache(localStorage.getItem(WEATHER_WIDGET_CACHE_KEY), city); } catch { return null; }
}

// 模块级去重：同一组设置同一时间只有一个请求，上次尝试（不论成败）不满 30 分钟不再发
const weatherInFlight = new Map<string, Promise<void>>();
const weatherLastAttempt = new Map<string, number>();

function refreshWeather(city: string, apiKey: string, freeSource: string | undefined): Promise<void> {
    const key = JSON.stringify([city, apiKey, normalizeFreeWeatherSource(freeSource)]);
    const pending = weatherInFlight.get(key);
    if (pending) return pending;
    if (Date.now() - (weatherLastAttempt.get(key) ?? 0) < WEATHER_WIDGET_MAX_AGE_MS) return Promise.resolve();
    weatherLastAttempt.set(key, Date.now());
    const job = fetchWeatherForecast(city, apiKey, normalizeFreeWeatherSource(freeSource))
        .then(data => {
            const cache: WeatherWidgetCache = { query: city, fetchedAt: Date.now(), data };
            try { localStorage.setItem(WEATHER_WIDGET_CACHE_KEY, JSON.stringify(cache)); } catch { /* 存不进就只少一份缓存 */ }
        })
        .catch(error => console.warn('Weather widget could not refresh', error))
        .finally(() => { weatherInFlight.delete(key); });
    weatherInFlight.set(key, job);
    return job;
}

/** 天气组件的数据。没开天气或没填城市时是 off，不联网。 */
export function useWidgetWeather(staticPreview: boolean): WidgetWeatherState {
    const { realtimeConfig } = useOS();
    const city = realtimeConfig.weatherEnabled ? realtimeConfig.weatherCity?.trim() || '' : '';
    const apiKey = realtimeConfig.weatherApiKey?.trim() || '';
    const freeSource = realtimeConfig.weatherFreeSource;
    const [cache, setCache] = useState<WeatherWidgetCache | null>(null);
    // 这次挂载里有没有一次「该请求的请求过了（成功、失败或被频率上限挡下）」；没缓存又没结果时显示加载中
    const [settled, setSettled] = useState(false);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (staticPreview || !city) return;
        let cancelled = false;
        setSettled(false);
        const sync = () => {
            if (cancelled) return;
            const current = readWeatherCache(city);
            setCache(current);
            setNow(Date.now());
            if (current && !isWeatherCacheStale(current.fetchedAt, Date.now())) { setSettled(true); return; }
            // 页面不可见时不请求，回到前台再说
            if (document.visibilityState !== 'visible') return;
            void refreshWeather(city, apiKey, freeSource).then(() => {
                if (cancelled) return;
                setCache(readWeatherCache(city));
                setNow(Date.now());
                setSettled(true);
            });
        };
        sync();
        const onVisible = () => { if (document.visibilityState === 'visible') sync(); };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', sync);
        return () => {
            cancelled = true;
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', sync);
        };
    }, [city, apiKey, freeSource, staticPreview]);

    const preview = useMemo(() => staticPreview ? previewWeather(Date.now()) : null, [staticPreview]);
    if (preview) return { status: 'ready', data: preview, fetchedAt: Date.now(), stale: false, now: Date.now() };
    if (!city) return { status: 'off' };
    if (cache && cache.query === city) return { status: 'ready', data: cache.data, fetchedAt: cache.fetchedAt, stale: isWeatherCacheStale(cache.fetchedAt, now), now };
    return settled ? { status: 'empty' } : { status: 'loading' };
}

// ==================== Spark 热帖 ====================

/**
 * 最热的 count 条和库里最新帖子的时间。social_posts 没有时间索引，只能整表读（挂载和窗口回到前台时各一次），
 * state 里只留要显示的几条。新生成的一批按事件并进来，不回库重读。返回 undefined = 还在读。
 */
export function useSparkHot(staticPreview: boolean, count: number): { posts: SparkHotPost[]; latest: number | null } | undefined {
    const { isDataLoaded } = useOS();
    const [loaded, setLoaded] = useState<{ posts: SparkHotPost[]; latest: number | null } | undefined>(undefined);
    useEffect(() => {
        if (staticPreview || !isDataLoaded) return;
        let cancelled = false;
        const refresh = async () => {
            try {
                const posts = await DB.getSocialPosts();
                if (!cancelled) setLoaded({ posts: pickHotPosts(posts, count), latest: latestPostTime(posts) });
            } catch (error) { console.warn('Spark widget could not load', error); }
        };
        const onAdded = (event: Event) => {
            const added = (event as CustomEvent<SocialPost[]>).detail || [];
            const addedLatest = latestPostTime(added);
            setLoaded(prev => prev && {
                posts: mergeHotPosts(prev.posts, added, count),
                latest: Math.max(prev.latest ?? 0, addedLatest ?? 0) || null,
            });
        };
        void refresh();
        window.addEventListener('focus', refresh);
        window.addEventListener(SPARK_POSTS_ADDED_EVENT, onAdded);
        return () => {
            cancelled = true;
            window.removeEventListener('focus', refresh);
            window.removeEventListener(SPARK_POSTS_ADDED_EVENT, onAdded);
        };
    }, [count, isDataLoaded, staticPreview]);
    if (staticPreview) return { posts: PREVIEW_SPARK_POSTS.slice(0, count), latest: null };
    return loaded;
}

// 上次自动刷新失败的时刻，所有实例共用：失败后从这一刻起再等一个间隔，免得每次回桌面都再花一次额度
let lastAutoFailureAt: number | null = null;

/**
 * 刷新 Spark：manual 时给按钮用的 refresh；auto 时到点自己跑。cache 模式什么都不做。
 * latest 是库里最新帖子的时间（undefined = 还没读出来，先不判断）。
 */
export function useSparkRefresher({ mode, intervalHours, latest, editing, staticPreview }: {
    mode: SparkRefreshMode;
    intervalHours: number;
    latest: number | null | undefined;
    editing: boolean;
    staticPreview: boolean;
}): { running: boolean; failed: boolean; refresh: () => void; stop: () => void } {
    const { apiConfig, characters, userProfile } = useOS();
    const running = useSparkRefreshing();
    const [failed, setFailed] = useState(false);
    // 手动刷新的状态与 Spark 里共用一份：卡片放不下原因，点开 Spark 能看到并重试
    const generation = useGeneration(SPARK_REFRESH_KEY);
    // 每次刷新结束加一，让自动刷新重新排下一次检查
    const [runs, setRuns] = useState(0);
    const mounted = useRef(true);
    useEffect(() => () => { mounted.current = false; }, []);
    // 生成时才用到角色和 API，放进 ref，不让整个角色数组进 effect 依赖
    const latestInputs = useRef({ apiConfig, characters, userProfile });
    latestInputs.current = { apiConfig, characters, userProfile };

    // 自动刷新：用户没在等，失败只在卡片上写一句
    const run = useCallback(async () => {
        if (isSparkRefreshing()) return;
        setFailed(false);
        try {
            const { apiConfig, characters, userProfile } = latestInputs.current;
            const identity = await loadSparkIdentity(userProfile);
            // 生成结果经 SPARK_POSTS_ADDED_EVENT 进 useSparkHot；null = 别处正在刷新或被取消，
            // 自动刷新这时也按失败退避一个间隔，保证不会连着再发
            const posts = await refreshSparkFeed({ apiConfig, characters, userProfile, identity, source: 'widget' });
            if (!posts) lastAutoFailureAt = Date.now();
        } catch (error) {
            // 报错原文只进控制台，卡片上是固定文案
            console.warn('Spark widget refresh failed', error);
            lastAutoFailureAt = Date.now();
            if (mounted.current) setFailed(true);
        } finally {
            if (mounted.current) setRuns(n => n + 1);
        }
    }, []);

    useEffect(() => {
        if (staticPreview || editing || mode !== 'auto' || latest === undefined) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const check = () => {
            clearTimeout(timer);
            if (document.visibilityState !== 'visible') return;
            const now = Date.now();
            if (isSparkAutoDue(latest, lastAutoFailureAt, intervalHours, now)) { void run(); return; }
            const since = Math.max(latest ?? 0, lastAutoFailureAt ?? 0);
            // setTimeout 上限约 24.8 天，间隔最长 24 小时用不到
            timer = setTimeout(check, since + intervalHours * 3_600_000 - now + 1000);
        };
        check();
        const onVisible = () => { if (document.visibilityState === 'visible') check(); else clearTimeout(timer); };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [mode, intervalHours, latest, editing, staticPreview, run, runs]);

    const { run: runManual, stop: stopManual, running: manualRunning } = generation;
    const refresh = useCallback(() => {
        if (editing || staticPreview || isSparkRefreshing()) return;
        void runManual('正在获取新动态', async gen => {
            const { apiConfig, characters, userProfile } = latestInputs.current;
            const identity = await loadSparkIdentity(userProfile);
            return refreshSparkFeed({ apiConfig, characters, userProfile, identity, source: 'widget', signal: gen.signal, onCommit: () => { gen.commit(); } });
        });
    }, [editing, staticPreview, runManual]);
    const stop = manualRunning ? stopManual : abortSparkRefresh;
    return { running: !staticPreview && running, failed: !staticPreview && (failed || !!generation.failure), refresh, stop };
}
