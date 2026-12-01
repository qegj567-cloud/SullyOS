/**
 * realtimeWorldCore — 天气 / 热搜 / 节日的取数与成段渲染（环境无关叶子模块）
 *
 * 「角色能看到外面的世界」这件事，前台聊天和主动消息到点生成要说同一套话：同样的
 * 数据源、同样的措辞、同样的分寸拿捏。所以取数（天气两源、热榜多平台、节日表）和
 * 把它们拼成提示词那一段，全都住在这里，浏览器（realtimeContext 的 Manager 委托
 * 调用）和 amsg worker（onBeforeFire 到点填槽）共用同一份。
 *
 * 缓存不在这里：浏览器把热榜快照存 IndexedDB，worker 存 D1，两边策略不同，各自在
 * 自己那层包一圈就好，这里只负责「真去拉一次」和「拉到的东西怎么写成话」。
 *
 * 往这里加代码前先确认：不 import 任何带浏览器依赖的模块（db / safeApi / keepAlive 等）。
 * `pnpm build:workers` 会把这份打进 amsg worker bundle，带进浏览器依赖会在构建期直接暴露。
 */

import { nowInTimeZone } from './timezone';

import { WEATHER_SOURCE_LABELS, weatherSourceOrder, type FreeWeatherSource, type WeatherSource } from './weatherSources';
export { normalizeFreeWeatherSource, WEATHER_SOURCE_LABELS, type FreeWeatherSource, type WeatherSource } from './weatherSources';

export interface WeatherData {
    temp: number;
    feelsLike: number;
    humidity: number;
    description: string;
    icon: string;
    city: string;
    source?: WeatherSource;
    fallbackFrom?: WeatherSource;
}

export interface NewsItem {
    title: string;
    source?: string;
    url?: string;
    desc?: string;
}

/**
 * 叶子里不用 safeApi 的 safeResponseJson——那份挂着开发面板的接口日志，是浏览器侧的东西。
 * 这里只要「响应不是 JSON 就抛出带原文片段的错」，让调用方能在日志里看出拉到了什么。
 */
const readJson = async (res: Response): Promise<any> => {
    const text = await res.text();
    try {
        return JSON.parse(text);
    } catch {
        throw new Error(`响应不是 JSON：${text.slice(0, 120)}`);
    }
};

// ==================== 天气 ====================

// Open-Meteo 地名解析缓存：城市名 → 坐标，避免每次取天气都多打一次 geocoding
const geocodeCache = new Map<string, { latitude: number; longitude: number; name: string }>();

/** 包含响应体读取；网络或上游卡住时不能让聊天和设置测试一直等下去。 */
const WEATHER_REQUEST_TIMEOUT_MS = 8_000;
const fetchWeatherJson = async (url: string, stage: string, timeoutMs = WEATHER_REQUEST_TIMEOUT_MS): Promise<any> => {
    if (timeoutMs <= 0) throw new Error(`${stage}超时，请稍后重试或检查网络`);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            reject(new Error(`${stage}超时，请稍后重试或检查网络`));
            controller.abort();
        }, timeoutMs);
    });
    const request = async () => {
        let response: Response;
        try {
            response = await fetch(url, { signal: controller.signal, __sullyHandlesFailure: true } as RequestInit);
        } catch {
            throw new Error(`${stage}连接失败，请检查网络或稍后重试`);
        }
        if (!response.ok) {
            const hint = response.status === 429 ? '，请求过多，请稍后重试' : '';
            throw new Error(`${stage} HTTP ${response.status}${hint}`);
        }
        try {
            return await readJson(response);
        } catch {
            throw new Error(`${stage}响应读取失败，请稍后重试`);
        }
    };
    try {
        return await Promise.race([request(), timeout]);
    } finally {
        clearTimeout(timer);
    }
};

const isWeatherNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

// WMO weather code（Open-Meteo 返回的 weather_code）→ 中文描述 + 近似 OWM icon 码
// 完整码表见 https://open-meteo.com/en/docs（WMO Weather interpretation codes）
const WMO_WEATHER_CODES: Record<number, { description: string; icon: string }> = {
    0: { description: '晴', icon: '01d' },
    1: { description: '大致晴朗', icon: '02d' },
    2: { description: '局部多云', icon: '03d' },
    3: { description: '阴', icon: '04d' },
    45: { description: '雾', icon: '50d' },
    48: { description: '雾凇', icon: '50d' },
    51: { description: '轻微毛毛雨', icon: '09d' },
    53: { description: '毛毛雨', icon: '09d' },
    55: { description: '浓密毛毛雨', icon: '09d' },
    56: { description: '冻毛毛雨', icon: '09d' },
    57: { description: '强冻毛毛雨', icon: '09d' },
    61: { description: '小雨', icon: '10d' },
    63: { description: '中雨', icon: '10d' },
    65: { description: '大雨', icon: '10d' },
    66: { description: '冻雨', icon: '13d' },
    67: { description: '强冻雨', icon: '13d' },
    71: { description: '小雪', icon: '13d' },
    73: { description: '中雪', icon: '13d' },
    75: { description: '大雪', icon: '13d' },
    77: { description: '雪粒', icon: '13d' },
    80: { description: '小阵雨', icon: '09d' },
    81: { description: '阵雨', icon: '09d' },
    82: { description: '强阵雨', icon: '09d' },
    85: { description: '小阵雪', icon: '13d' },
    86: { description: '强阵雪', icon: '13d' },
    95: { description: '雷阵雨', icon: '11d' },
    96: { description: '雷阵雨伴小冰雹', icon: '11d' },
    99: { description: '雷阵雨伴大冰雹', icon: '11d' },
};

/**
 * OpenWeatherMap 源（需要 API Key）。失败时抛错，由调用方决定是否回落。
 */
export const fetchOwmWeather = async (city: string, apiKey: string, timeoutMs = WEATHER_REQUEST_TIMEOUT_MS): Promise<WeatherData> => {
    const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city.trim())}&appid=${encodeURIComponent(apiKey.trim())}&units=metric&lang=zh_cn`;
    const data = await fetchWeatherJson(url, 'OpenWeatherMap 天气服务', timeoutMs);
    if (![data?.main?.temp, data?.main?.feels_like, data?.main?.humidity].every(isWeatherNumber)) {
        throw new Error('OpenWeatherMap 天气数据不完整，请稍后重试');
    }
    return {
        temp: Math.round(data.main.temp),
        feelsLike: Math.round(data.main.feels_like),
        humidity: data.main.humidity,
        description: data.weather?.[0]?.description || '未知',
        icon: data.weather?.[0]?.icon || '01d',
        city: data.name
    };
};

/** Open-Meteo 的城市名 → 坐标（官方 geocoding，结果按城市名缓存在内存里）。 */
const resolveOpenMeteoPlace = async (city: string, deadline: number): Promise<{ latitude: number; longitude: number; name: string }> => {
    let geo = geocodeCache.get(city);
    if (!geo) {
        const lookup = (name: string) => fetchWeatherJson(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=zh&format=json`,
            'Open-Meteo 城市查询',
            deadline - Date.now(),
        );
        let hit = (await lookup(city))?.results?.[0];
        // GeoNames 常收录「北京 / 深圳」而非「北京市 / 深圳市」。仅无结果时
        // 重试简称；不能无条件去掉「市」，海外地名也可能以这个字结尾。
        if (!hit && /^[\u3400-\u9fff]{2,}市$/.test(city)) {
            hit = (await lookup(city.slice(0, -1)))?.results?.[0];
        }
        if (!hit) {
            throw new Error(`Open-Meteo 找不到城市: ${city}，请尝试城市简称或英文名（如北京 / Beijing）`);
        }
        if (!isWeatherNumber(hit.latitude) || Math.abs(hit.latitude) > 90
            || !isWeatherNumber(hit.longitude) || Math.abs(hit.longitude) > 180
            || typeof hit.name !== 'string' || !hit.name.trim()) {
            throw new Error('Open-Meteo 城市数据不完整，请稍后重试');
        }
        geo = { latitude: hit.latitude, longitude: hit.longitude, name: hit.name };
        geocodeCache.set(city, geo);
    }
    return geo;
};

/**
 * Open-Meteo 源（免费、免 key、CORS 友好）。城市名先过官方 geocoding（支持中文），失败时抛错。
 */
export const fetchOpenMeteoWeather = async (city: string, timeoutMs = WEATHER_REQUEST_TIMEOUT_MS): Promise<WeatherData> => {
    city = city.trim();
    if (!city) throw new Error('请先填写城市');
    const deadline = Date.now() + timeoutMs;
    const geo = await resolveOpenMeteoPlace(city, deadline);

    const url = `https://api.open-meteo.com/v1/forecast?latitude=${geo.latitude}&longitude=${geo.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code&timezone=auto`;
    const data = await fetchWeatherJson(url, 'Open-Meteo 天气服务', deadline - Date.now());
    const current = data?.current;
    if (![current?.temperature_2m, current?.apparent_temperature, current?.relative_humidity_2m, current?.weather_code].every(isWeatherNumber)) {
        throw new Error('Open-Meteo 天气数据不完整，请稍后重试');
    }
    const wmo = WMO_WEATHER_CODES[current.weather_code] || { description: '未知', icon: '01d' };
    return {
        temp: Math.round(current.temperature_2m),
        feelsLike: Math.round(current.apparent_temperature),
        humidity: Math.round(current.relative_humidity_2m),
        description: wmo.description,
        icon: wmo.icon,
        city: geo.name
    };
};

// wttr.in 的 WWO code → 已有 WMO 描述与图标；不依赖上游中文翻译是否可用。
// https://www.worldweatheronline.com/weather-api/api/docs/weather-icons.aspx
const WWO_TO_WMO: Record<number, number> = {
    113: 0, 116: 2, 119: 3, 122: 3, 143: 45, 176: 61, 179: 71, 182: 67,
    185: 56, 200: 95, 227: 75, 230: 75, 248: 45, 260: 48, 263: 51, 266: 53,
    281: 56, 284: 57, 293: 61, 296: 61, 299: 63, 302: 63, 305: 65, 308: 65,
    311: 66, 314: 67, 317: 67, 320: 67, 323: 71, 326: 71, 329: 73, 332: 73,
    335: 75, 338: 75, 350: 77, 353: 80, 356: 81, 359: 82, 362: 67, 365: 67,
    368: 85, 371: 86, 374: 77, 377: 77, 386: 95, 389: 95, 392: 95, 395: 95,
};

/** wttr.in 的 WWO 天气码 → 中文描述与近似 OWM 图标码；认不出的返回 undefined。 */
const wttrCondition = (code: number): { description: string; icon: string } | undefined =>
    code === 149 ? { description: '霾', icon: '50d' }
        : [182, 317, 320, 362, 365].includes(code) ? { description: '雨夹雪', icon: '13d' }
        : [392, 395].includes(code) ? { description: '雷阵雪', icon: '13d' }
        : WMO_WEATHER_CODES[WWO_TO_WMO[code]];

/** 备用免费源独立按指定城市查询，不借用 Open-Meteo 的地名接口或设备定位。 */
export const fetchWttrWeather = async (city: string, timeoutMs = WEATHER_REQUEST_TIMEOUT_MS): Promise<WeatherData> => {
    city = city.trim();
    if (!city) throw new Error('请先填写城市');
    // 禁止 wttr 特殊路径与空路径（空路径会按请求 IP 定位）。
    if (/^\.{1,2}$|[/\\:@~?#]/.test(city)) throw new Error('请填写城市名称，不要填写网址');
    const data = await fetchWeatherJson(`https://wttr.in/${encodeURIComponent(city)}?format=j1&lang=zh`, 'wttr.in 天气服务', timeoutMs);
    const current = data?.current_condition?.[0];
    const number = (value: unknown): number => typeof value === 'string' && value.trim() ? Number(value) : typeof value === 'number' ? value : NaN;
    const temp = number(current?.temp_C), feelsLike = number(current?.FeelsLikeC), humidity = number(current?.humidity);
    if (![temp, feelsLike, humidity].every(isWeatherNumber) || humidity < 0 || humidity > 100) {
        throw new Error('wttr.in 天气数据不完整，请稍后重试');
    }
    const mapped = wttrCondition(number(current?.weatherCode));
    const description = current.lang_zh?.[0]?.value || current.lang_xx?.[0]?.value || current.weatherDesc?.[0]?.value;
    return {
        temp: Math.round(temp), feelsLike: Math.round(feelsLike), humidity: Math.round(humidity),
        description: mapped?.description || (typeof description === 'string' ? description.trim().slice(0, 80) : '') || '未知',
        icon: mapped?.icon || '01d',
        // nearest_area 是气象站附近的地名，不一定是用户填写的城市（如成都返回郫县）。
        city,
    };
};

/** 单源测试不自动切换，否则源 1 失败却会被源 2 的成功掩盖。 */
export const fetchWeatherFromSource = async (
    city: string, source: WeatherSource, apiKey = '', timeoutMs = WEATHER_REQUEST_TIMEOUT_MS,
): Promise<WeatherData> => {
    if (!city.trim()) throw new Error('请先填写城市');
    const data = source === 'owm' ? await fetchOwmWeather(city, apiKey, timeoutMs)
        : source === 'wttr' ? await fetchWttrWeather(city, timeoutMs)
        : await fetchOpenMeteoWeather(city, timeoutMs);
    return { ...data, source };
};

/** 预览与聊天共用路由；自动查询总预算最多 8/9 秒，给后台 10 秒总预算留余量。 */
export const fetchWeatherOrThrow = async (
    city: string, apiKey?: string, freeSource?: FreeWeatherSource,
): Promise<WeatherData> => {
    city = city.trim();
    if (!city) throw new Error('请先填写城市');
    const key = apiKey?.trim() || '';
    const sources = weatherSourceOrder(key, freeSource);
    const failures: string[] = [];
    for (const source of sources) {
        try {
            const weather = await fetchWeatherFromSource(city, source, key, key ? 3_000 : 4_000);
            return failures.length ? { ...weather, fallbackFrom: sources[0] } : weather;
        } catch (error) {
            failures.push(error instanceof Error ? error.message : `${WEATHER_SOURCE_LABELS[source]}连接失败`);
        }
    }
    throw new Error(failures.join('；'));
};

/**
 * 聊天调用的容错入口：OWM（有 key 时）→ 所选免费源 → 另一免费源。全失败才返回 null。
 */
export const fetchWeatherWithFallback = async (
    city: string,
    apiKey?: string,
    freeSource?: FreeWeatherSource,
): Promise<WeatherData | null> => {
    city = city.trim();
    apiKey = apiKey?.trim();
    if (!city) return null;

    try {
        return await fetchWeatherOrThrow(city, apiKey, freeSource);
    } catch (e) {
        console.error('Failed to fetch weather:', e);
        return null;
    }
};

// ==================== 天气预报（桌面天气组件用） ====================

/**
 * 当前天气加逐时与逐日预报。各源给的粒度不同，照实返回：
 * - Open-Meteo：逐小时、5 天（hourly / daily 参数）
 * - OpenWeatherMap 免费档：/data/2.5/forecast，3 小时一档、5 天
 * - wttr.in：format=j1 里 3 天，每天 8 档（3 小时一档）
 */
export interface WeatherForecast {
    city: string;
    temp: number;
    description: string;
    /** 近似 OWM 图标码（如 01d、10n） */
    icon: string;
    /** 今天的最高 / 最低（含此刻气温） */
    high: number;
    low: number;
    /** 逐时预报，time 是 UTC 毫秒，按时间先后排 */
    hourly: { time: number; temp: number; icon: string }[];
    /** 逐日预报，date 是城市当地的 YYYY-MM-DD，第一项是今天 */
    daily: { date: string; low: number; high: number; icon: string }[];
    /** 城市相对 UTC 的秒数，给逐时预报标「几时」用 */
    utcOffsetSec: number;
    source: WeatherSource;
}

const FORECAST_DAYS = 5;
const pad2 = (n: number) => String(n).padStart(2, '0');
/** 带偏移的 UTC 毫秒 → 当地日期 YYYY-MM-DD。 */
const localDateKey = (utcMs: number, offsetSec: number) => {
    const d = new Date(utcMs + offsetSec * 1000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
};
/** 今天的最高最低把此刻气温也算进去：OWM 的今天只剩下几档预报，可能比现在还低或还高。 */
const withTodayRange = (forecast: Omit<WeatherForecast, 'high' | 'low'>): WeatherForecast => {
    const today = forecast.daily[0];
    return {
        ...forecast,
        high: Math.max(forecast.temp, today?.high ?? forecast.temp),
        low: Math.min(forecast.temp, today?.low ?? forecast.temp),
    };
};

/** OpenWeatherMap：当前天气和 5 天 / 3 小时预报各一次请求，并发发出。 */
export const fetchOwmForecast = async (city: string, apiKey: string, timeoutMs = WEATHER_REQUEST_TIMEOUT_MS): Promise<WeatherForecast> => {
    const url = `https://api.openweathermap.org/data/2.5/forecast?q=${encodeURIComponent(city.trim())}&appid=${encodeURIComponent(apiKey.trim())}&units=metric&lang=zh_cn`;
    const [current, data] = await Promise.all([
        fetchOwmWeather(city, apiKey, timeoutMs),
        fetchWeatherJson(url, 'OpenWeatherMap 预报服务', timeoutMs),
    ]);
    const offset = isWeatherNumber(data?.city?.timezone) ? data.city.timezone : 0;
    const list: any[] = Array.isArray(data?.list) ? data.list : [];
    const hourly = list
        .filter(item => isWeatherNumber(item?.dt) && isWeatherNumber(item?.main?.temp))
        .map(item => ({ time: item.dt * 1000, temp: Math.round(item.main.temp), icon: item.weather?.[0]?.icon || '01d' }));
    if (!hourly.length) throw new Error('OpenWeatherMap 预报数据不完整，请稍后重试');
    // 3 小时一档按当地日期归成逐日：最低最高取各档极值，图标取最接近当地正午的那一档
    const days = new Map<string, { low: number; high: number; icon: string; noonGap: number }>();
    for (const item of list) {
        if (!isWeatherNumber(item?.dt) || !isWeatherNumber(item?.main?.temp)) continue;
        const ms = item.dt * 1000;
        const date = localDateKey(ms, offset);
        const low = isWeatherNumber(item.main.temp_min) ? item.main.temp_min : item.main.temp;
        const high = isWeatherNumber(item.main.temp_max) ? item.main.temp_max : item.main.temp;
        const noonGap = Math.abs(new Date(ms + offset * 1000).getUTCHours() - 12);
        const day = days.get(date);
        if (!day) days.set(date, { low, high, icon: item.weather?.[0]?.icon || '01d', noonGap });
        else {
            day.low = Math.min(day.low, low);
            day.high = Math.max(day.high, high);
            if (noonGap < day.noonGap) { day.noonGap = noonGap; day.icon = item.weather?.[0]?.icon || day.icon; }
        }
    }
    const daily = [...days.entries()].slice(0, FORECAST_DAYS)
        .map(([date, day]) => ({ date, low: Math.round(day.low), high: Math.round(day.high), icon: day.icon.replace(/n$/, 'd') }));
    return withTodayRange({
        city: current.city || city.trim(), temp: current.temp, description: current.description, icon: current.icon,
        hourly, daily, utcOffsetSec: offset, source: 'owm',
    });
};

/** Open-Meteo：一次请求拿到当前、逐小时和 5 天预报（城市坐标走同一份地名缓存）。 */
export const fetchOpenMeteoForecast = async (city: string, timeoutMs = WEATHER_REQUEST_TIMEOUT_MS): Promise<WeatherForecast> => {
    city = city.trim();
    if (!city) throw new Error('请先填写城市');
    const deadline = Date.now() + timeoutMs;
    const geo = await resolveOpenMeteoPlace(city, deadline);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${geo.latitude}&longitude=${geo.longitude}`
        + '&current=temperature_2m,weather_code,is_day&hourly=temperature_2m,weather_code,is_day'
        + `&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=${FORECAST_DAYS}&timezone=auto`;
    const data = await fetchWeatherJson(url, 'Open-Meteo 预报服务', deadline - Date.now());
    const current = data?.current;
    if (![current?.temperature_2m, current?.weather_code].every(isWeatherNumber)) {
        throw new Error('Open-Meteo 天气数据不完整，请稍后重试');
    }
    const offset = isWeatherNumber(data?.utc_offset_seconds) ? data.utc_offset_seconds : 0;
    const icon = (code: unknown, night = false) => {
        const base = (isWeatherNumber(code) && WMO_WEATHER_CODES[code]?.icon) || '01d';
        return night ? base.replace(/d$/, 'n') : base;
    };
    const times: unknown[] = Array.isArray(data?.hourly?.time) ? data.hourly.time : [];
    const hourly = times.flatMap((time, index) => {
        const temp = data.hourly.temperature_2m?.[index];
        // 时间是城市当地时间（timezone=auto），不带时区，按 UTC 解析后减掉偏移
        const ms = typeof time === 'string' ? Date.parse(`${time}Z`) - offset * 1000 : NaN;
        return isWeatherNumber(temp) && Number.isFinite(ms) ? [{ time: ms, temp: Math.round(temp), icon: icon(data.hourly.weather_code?.[index], data.hourly.is_day?.[index] === 0) }] : [];
    });
    const dates: unknown[] = Array.isArray(data?.daily?.time) ? data.daily.time : [];
    const daily = dates.flatMap((date, index) => {
        const high = data.daily.temperature_2m_max?.[index];
        const low = data.daily.temperature_2m_min?.[index];
        return typeof date === 'string' && isWeatherNumber(high) && isWeatherNumber(low)
            ? [{ date, low: Math.round(low), high: Math.round(high), icon: icon(data.daily.weather_code?.[index]) }] : [];
    });
    const wmo = WMO_WEATHER_CODES[current.weather_code];
    return withTodayRange({
        city: geo.name, temp: Math.round(current.temperature_2m), description: wmo?.description || '未知',
        icon: icon(current.weather_code, current.is_day === 0), hourly, daily, utcOffsetSec: offset, source: 'open-meteo',
    });
};

/** wttr.in：format=j1 一次请求，含当前天气和 3 天、每天 8 档（3 小时一档）的预报。 */
export const fetchWttrForecast = async (city: string, timeoutMs = WEATHER_REQUEST_TIMEOUT_MS): Promise<WeatherForecast> => {
    city = city.trim();
    if (!city) throw new Error('请先填写城市');
    if (/^\.{1,2}$|[/\\:@~?#]/.test(city)) throw new Error('请填写城市名称，不要填写网址');
    const data = await fetchWeatherJson(`https://wttr.in/${encodeURIComponent(city)}?format=j1&lang=zh`, 'wttr.in 天气服务', timeoutMs);
    const number = (value: unknown): number => typeof value === 'string' && value.trim() ? Number(value) : typeof value === 'number' ? value : NaN;
    const current = data?.current_condition?.[0];
    const temp = number(current?.temp_C);
    if (!isWeatherNumber(temp)) throw new Error('wttr.in 天气数据不完整，请稍后重试');
    const condition = wttrCondition(number(current?.weatherCode));
    const description = current?.lang_zh?.[0]?.value || current?.lang_xx?.[0]?.value || current?.weatherDesc?.[0]?.value;
    // shortcut: j1 不给城市的时区，逐时时刻按设备时区解读；城市和设备不在一个时区时「几时」会错位，要准就改用带时区的源
    const offset = -new Date().getTimezoneOffset() * 60;
    const days: any[] = Array.isArray(data?.weather) ? data.weather : [];
    const hourly = days.flatMap(day => (Array.isArray(day?.hourly) ? day.hourly : []).flatMap((slot: any) => {
        const hhmm = number(slot?.time);
        const slotTemp = number(slot?.tempC);
        const ms = typeof day?.date === 'string' && isWeatherNumber(hhmm)
            ? new Date(`${day.date}T${pad2(Math.floor(hhmm / 100))}:${pad2(hhmm % 100)}:00`).getTime() : NaN;
        return isWeatherNumber(slotTemp) && Number.isFinite(ms)
            ? [{ time: ms, temp: Math.round(slotTemp), icon: wttrCondition(number(slot?.weatherCode))?.icon || '01d' }] : [];
    }));
    const daily = days.flatMap(day => {
        const high = number(day?.maxtempC), low = number(day?.mintempC);
        // 每天 8 档里第 5 档是当地 12 点
        const noon = Array.isArray(day?.hourly) ? day.hourly[4] : undefined;
        return typeof day?.date === 'string' && isWeatherNumber(high) && isWeatherNumber(low)
            ? [{ date: day.date, low: Math.round(low), high: Math.round(high), icon: wttrCondition(number(noon?.weatherCode))?.icon || '01d' }] : [];
    });
    return withTodayRange({
        city, temp: Math.round(temp),
        description: condition?.description || (typeof description === 'string' ? description.trim().slice(0, 80) : '') || '未知',
        icon: condition?.icon || '01d', hourly, daily, utcOffsetSec: offset, source: 'wttr',
    });
};

/** 预报的自动选源，顺序和聊天取天气一样（weatherSourceOrder）。全部失败时抛出合并后的报错。 */
export const fetchWeatherForecast = async (
    city: string, apiKey?: string, freeSource?: FreeWeatherSource,
): Promise<WeatherForecast> => {
    city = city.trim();
    if (!city) throw new Error('请先填写城市');
    const key = apiKey?.trim() || '';
    const failures: string[] = [];
    for (const source of weatherSourceOrder(key, freeSource)) {
        try {
            return source === 'owm' ? await fetchOwmForecast(city, key)
                : source === 'wttr' ? await fetchWttrForecast(city)
                : await fetchOpenMeteoForecast(city);
        } catch (error) {
            failures.push(error instanceof Error ? error.message : `${WEATHER_SOURCE_LABELS[source]}连接失败`);
        }
    }
    throw new Error(failures.join('；'));
};

/**
 * 生成天气建议
 */
export const generateWeatherAdvice = (weather: WeatherData): string => {
    const advices: string[] = [];

    // 温度建议
    if (weather.temp < 5) {
        advices.push('天气很冷，记得多穿点');
    } else if (weather.temp < 15) {
        advices.push('有点凉，注意保暖');
    } else if (weather.temp > 30) {
        advices.push('天气炎热，注意防暑');
    } else if (weather.temp > 25) {
        advices.push('天气不错，适合出门');
    }

    // 天气状况建议
    const desc = weather.description.toLowerCase();
    if (desc.includes('雨')) {
        advices.push('记得带伞');
    } else if (desc.includes('雪')) {
        advices.push('路上小心，注意防滑');
    } else if (desc.includes('雾') || desc.includes('霾')) {
        advices.push('空气不太好，建议戴口罩');
    } else if (desc.includes('晴')) {
        advices.push('阳光明媚');
    }

    // 湿度建议
    if (weather.humidity > 80) {
        advices.push('湿度较高，可能会闷热');
    } else if (weather.humidity < 30) {
        advices.push('空气干燥，记得多喝水');
    }

    return advices.join('，') || '天气正常';
};

/** 清掉城市坐标缓存（设置页换城市后重新解析用）。 */
export const clearGeocodeCache = () => geocodeCache.clear();

// ==================== 节日 ====================

// 特殊日期表
const SPECIAL_DATES: Record<string, string> = {
    '01-01': '元旦',
    '02-14': '情人节',
    '03-08': '妇女节',
    '03-12': '植树节',
    '03-14': '白色情人节',
    '04-01': '愚人节',
    '05-01': '劳动节',
    '05-04': '青年节',
    '06-01': '儿童节',
    '09-10': '教师节',
    '10-01': '国庆节',
    '10-31': '万圣节',
    '11-11': '光棍节',
    '12-24': '平安夜',
    '12-25': '圣诞节'
};

/**
 * 农历节日对应的公历日期（除夕 / 春节 / 元宵 / 端午 / 七夕 / 中秋 / 重阳）。
 *
 * 农历日子要靠天文历推算才知道落在公历哪天，而这份文件是打进 worker bundle 的零依赖
 * 叶子，装不了历法库、也不适合到点再去联网查，所以把日期预先算好平铺在这里，查表即可。
 *
 * 数据来源：香港天文台《公曆與農曆日期對照表》
 * https://www.hko.gov.hk/tc/gts/time/calendar/text/T20XXc.htm （逐年逐日对照后取出七个节日）
 *
 * 覆盖 2026–2035 十年。**过了 2035 需要按同一份对照表续表**：查不到的日期就当那天没有
 * 农历节日，不会报错也不会猜——续之前只是「角色不知道今天是中秋」，不会说错话。
 */
const LUNAR_FESTIVAL_DATES: Record<string, string> = {
    // 2026
    '2026-02-16': '除夕', '2026-02-17': '春节', '2026-03-03': '元宵节',
    '2026-06-19': '端午节', '2026-08-19': '七夕', '2026-09-25': '中秋节',
    '2026-10-18': '重阳节',
    // 2027
    '2027-02-05': '除夕', '2027-02-06': '春节', '2027-02-20': '元宵节',
    '2027-06-09': '端午节', '2027-08-08': '七夕', '2027-09-15': '中秋节',
    '2027-10-08': '重阳节',
    // 2028
    '2028-01-25': '除夕', '2028-01-26': '春节', '2028-02-09': '元宵节',
    '2028-05-28': '端午节', '2028-08-26': '七夕', '2028-10-03': '中秋节',
    '2028-10-26': '重阳节',
    // 2029
    '2029-02-12': '除夕', '2029-02-13': '春节', '2029-02-27': '元宵节',
    '2029-06-16': '端午节', '2029-08-16': '七夕', '2029-09-22': '中秋节',
    '2029-10-16': '重阳节',
    // 2030
    '2030-02-02': '除夕', '2030-02-03': '春节', '2030-02-17': '元宵节',
    '2030-06-05': '端午节', '2030-08-05': '七夕', '2030-09-12': '中秋节',
    '2030-10-05': '重阳节',
    // 2031
    '2031-01-22': '除夕', '2031-01-23': '春节', '2031-02-06': '元宵节',
    '2031-06-24': '端午节', '2031-08-24': '七夕', '2031-10-01': '中秋节',
    '2031-10-24': '重阳节',
    // 2032
    '2032-02-10': '除夕', '2032-02-11': '春节', '2032-02-25': '元宵节',
    '2032-06-12': '端午节', '2032-08-12': '七夕', '2032-09-19': '中秋节',
    '2032-10-12': '重阳节',
    // 2033
    '2033-01-30': '除夕', '2033-01-31': '春节', '2033-02-14': '元宵节',
    '2033-06-01': '端午节', '2033-08-01': '七夕', '2033-09-08': '中秋节',
    '2033-10-01': '重阳节',
    // 2034
    '2034-02-18': '除夕', '2034-02-19': '春节', '2034-03-05': '元宵节',
    '2034-06-20': '端午节', '2034-08-20': '七夕', '2034-09-27': '中秋节',
    '2034-10-20': '重阳节',
    // 2035
    '2035-02-07': '除夕', '2035-02-08': '春节', '2035-02-22': '元宵节',
    '2035-06-10': '端午节', '2035-08-10': '七夕', '2035-09-16': '中秋节',
    '2035-10-09': '重阳节',
};

/**
 * 检查特殊日期（公历节日 + 农历节日）。
 * tz 非空时按角色所在时区判「今天几号」——否则角色会跟着用户的日历过节：
 * 用户这边 2/14 早上，角色在纽约还是 13 号晚上，却被告知今天是情人节。
 *
 * 公历和农历撞在同一天时两个都给（比如 2031 年的中秋恰好也是国庆）。
 */
export const checkSpecialDates = (tz?: string, nowMs?: number): string[] => {
    const now = nowInTimeZone(tz, nowMs == null ? undefined : new Date(nowMs));
    const monthDay = `${(now.getMonth() + 1).toString().padStart(2, '0')}-${now.getDate().toString().padStart(2, '0')}`;
    const fullDate = `${now.getFullYear()}-${monthDay}`;

    const special: string[] = [];

    if (SPECIAL_DATES[monthDay]) {
        special.push(SPECIAL_DATES[monthDay]);
    }

    if (LUNAR_FESTIVAL_DATES[fullDate]) {
        special.push(LUNAR_FESTIVAL_DATES[fullDate]);
    }

    return special;
};

// ==================== 热搜 ====================

// Upstream moved the hot_news API from orz.ai to news.orz.ai on 2026-08-01.
export const HOTNEWS_API_BASE_URL = 'https://news.orz.ai/api/v1/dailynews';

// hot_news（news.orz.ai）平台 key → 中文展示名。用于 source 标注，让提示词读起来自然。
export const HOTNEWS_PLATFORM_LABELS: Record<string, string> = {
    baidu: '百度', sspai: '少数派', weibo: '微博', zhihu: '知乎', tskr: '36氪',
    ftpojie: '吾爱破解', bilibili: 'B站', douban: '豆瓣', hupu: '虎扑', tieba: '贴吧',
    juejin: '掘金', douyin: '抖音', vtex: 'V2EX', jinritoutiao: '今日头条',
    stackoverflow: 'Stack Overflow', github: 'GitHub', hackernews: 'Hacker News',
    sina_finance: '新浪财经', eastmoney: '东方财富', xueqiu: '雪球', cls: '财联社',
    tenxunwang: '腾讯网',
};

export const DEFAULT_HOTNEWS_PLATFORMS = ['weibo', 'zhihu', 'baidu', 'bilibili', 'douyin'];

/** 平台清单：用户没配就用内置默认。 */
export const resolveHotNewsPlatforms = (platforms?: string[]): string[] =>
    (platforms && platforms.length > 0) ? platforms : DEFAULT_HOTNEWS_PLATFORMS;

/**
 * 使用 hot_news（news.orz.ai）获取中文多平台热榜。
 * 免鉴权、半小时刷新。浏览器端优先直连；若被 CORS 拦截则本调用返回 []，
 * 由 fetchNews 自然回落到 Brave / Hacker News。
 * 多平台并发拉取，每平台取前几条后 round-robin 交错合并，避免单一平台霸屏。
 */
export const fetchHotNews = async (platforms?: string[], perPlatform = 12, total = 240): Promise<NewsItem[]> => {
    const list = resolveHotNewsPlatforms(platforms);

    const perPlatformResults = await Promise.all(list.map(async (p): Promise<NewsItem[]> => {
        const label = HOTNEWS_PLATFORM_LABELS[p] || p;
        try {
            const res = await fetch(`${HOTNEWS_API_BASE_URL}/?platform=${encodeURIComponent(p)}`, {
                headers: { 'Accept': 'application/json' }, __sullyHandlesFailure: true,
            } as RequestInit);
            if (!res.ok) {
                console.warn(`[hot_news] ${label}(${p}) HTTP ${res.status}`);
                return [];
            }
            const data = await readJson(res);
            const items: any[] = Array.isArray(data?.data) ? data.data : [];
            const picked = items
                .filter(it => it && it.title)
                .slice(0, perPlatform)
                .map(it => {
                    const rawDesc = typeof it.desc === 'string'
                        ? it.desc
                        : typeof it.content === 'string' ? it.content : '';
                    const desc = rawDesc.replace(/\s+/g, ' ').trim();
                    const normalizedDesc = desc && desc !== String(it.title).trim() ? desc : undefined;
                    return { title: String(it.title), source: label, url: it.url, desc: normalizedDesc };
                });
            const withDesc = picked.filter(x => x.desc).length;
            console.log(`[hot_news] ${label}(${p}) ✓ 取 ${picked.length}/${items.length} 条（含简介 ${withDesc} 条）`);
            return picked;
        } catch (e: any) {
            console.warn(`[hot_news] ${label}(${p}) ✗ 拉取失败（多半是 CORS / 网络）:`, e?.message || e);
            return [];
        }
    }));

    // round-robin 交错：第1名各平台轮一遍，再第2名……保证各平台都有露出
    const merged: NewsItem[] = [];
    for (let rank = 0; rank < perPlatform; rank++) {
        for (const arr of perPlatformResults) {
            if (arr[rank]) merged.push(arr[rank]);
        }
    }
    return merged.slice(0, total);
};

/**
 * 一天分 6 段（每 4 小时）：0-4 凌晨 / 4-8 清晨 / 8-12 上午 / 12-16 午后 / 16-20 傍晚 / 20-24 夜间。
 * slot = floor(hour/4)。tz 非空时按该时区判时段——worker 在 UTC 上跑，不指定的话
 * 「今日上午」会和用户看到的差好几个时段。
 */
export const getHotNewsSlot = (
    opts?: { tz?: string; now?: Date },
): { id: string; date: string; slot: number; label: string } => {
    const d = opts?.tz ? nowInTimeZone(opts.tz, opts.now) : (opts?.now ?? new Date());
    const slot = Math.min(5, Math.floor(d.getHours() / 4));
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = ['凌晨', '清晨', '上午', '午后', '傍晚', '夜间'][slot];
    return { id: `${date}#${slot}`, date, slot, label };
};

/** 两次拉取的平台集是不是同一批（顺序无关）——快照能不能复用看它。 */
export const sameHotNewsPlatforms = (a: string[] = [], b: string[] = []): boolean =>
    a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');

/**
 * 从热点池里随机抽 n 条（Fisher–Yates 打散后取前 n）。每次生成都重新 roll：
 * 同一个时段的快照要被复用很多轮，不打散的话角色会连着几次都在聊同样那几条。
 */
export const pickRandomNews = (news: NewsItem[], n: number): NewsItem[] => {
    const pool = [...news];
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, n);
};

/** 一轮注入几条热点。 */
export const REALTIME_NEWS_PICK_COUNT = 5;

// ==================== 成段渲染 ====================

export interface RealtimeWorldRenderInput {
    /**
     * 「当前真实时间」那一行的正文（调用方按角色时区格式化好）。不传就不出这行——
     * 主动消息到点生成时当前时刻由 fire_pack 自己的槽位给，这里再出一次，
     * 一份 prompt 里就有了两个钟。
     */
    timeLine?: string;
    /** 今日节日。归「时间感知」管：角色关掉时间感知时调用方传空。 */
    specialDates?: string[];
    /** 天气读数；没拉到传 null，天气那段连同它的用法提示一起消失。 */
    weather?: WeatherData | null;
    /** Already privacy-filtered device text, only supplied for foreground requests. */
    userLocationText?: string;
    /** 本轮要注入的热点（抽样交给调用方，渲染保持纯净好测）。 */
    news?: NewsItem[];
}

/**
 * 把手上有的实时世界信息拼成注入提示词的那一段。
 * 四样都空时返回空串——只剩一个「你能看到外面的世界」的抬头却什么都没有，
 * 比不注入更容易让角色即兴编。
 */
export const renderRealtimeWorldBlock = (input: RealtimeWorldRenderInput): string => {
    const timeLine = input.timeLine?.trim();
    const specialDates = input.specialDates?.filter(Boolean) ?? [];
    const weather = input.weather ?? null;
    const news = input.news ?? [];
    const userLocationText = input.userLocationText?.trim();

    if (!timeLine && specialDates.length === 0 && !weather && news.length === 0 && !userLocationText) {
        return '';
    }

    const parts: string[] = [];

    // 开头强调：这是真实世界的信息
    parts.push(`### 【真实世界感知系统】`);
    parts.push(`⚠️ 重要：以下信息来自真实世界，不是虚构的。你现在真的能"看到"外面的世界。`);
    parts.push('');

    // 1. 时间信息。时差提示（tzAwarenessNote）统一由 ContextBuilder.buildCoreContext 注入，
    //    这里不再追加，避免双份。
    if (timeLine) {
        parts.push(`📅 当前真实时间: ${timeLine}`);
    }

    // 2. 特殊日期（跟上面的「当前真实时间」同一个时区，否则同一段里日期和节日会打架）
    if (specialDates.length > 0) {
        parts.push(`🎉 今日特殊: ${specialDates.join('、')}`);
    }

    // 3. 天气信息
    if (weather) {
        parts.push('');
        parts.push(`🌤️ 【${weather.city}实时天气】`);
        parts.push(`现在外面: ${weather.description}，气温 ${weather.temp}°C（体感 ${weather.feelsLike}°C），湿度 ${weather.humidity}%`);
        parts.push(`你的建议: ${generateWeatherAdvice(weather)}`);
    }

    // Device location sits next to weather, never inside permanent profile/history.
    if (userLocationText) { parts.push(''); parts.push(userLocationText); }

    // 4. 新闻热点（背景认知）
    if (news.length > 0) {
        parts.push('');
        parts.push(`📰 【最近真实发生的热点 · 你的背景知识】`);
        parts.push(`（以下是现实里真实在发生 / 被热议的事，是你认知的一部分，不是必须播报的清单。`);
        parts.push(`拿捏分寸：当对方明显在放松、闲着打发时间、话头也淡下来时，可以自然地挑一两条你感兴趣的聊起来、活跃下气氛；`);
        parts.push(`但如果对方正在说一件明确的事 / 在认真聊某个话题 / 带着情绪，就别硬插热点，安静当背景知识就好。）`);
        news.forEach((n) => {
            const source = n.source ? `（${n.source}）` : '';
            let line = `- ${n.title}${source}`;
            if (n.desc && n.desc !== n.title) {
                line += `：${n.desc}`;
            }
            parts.push(line);
        });
        parts.push('');
        parts.push(`若你想主动把其中某条当作"新闻卡片"分享给对方，可单独输出一行：[[NEWS_CARD: 来源|标题]]（标题照抄上面的）。它会以卡片形式呈现，然后你再就此展开聊。别滥用，自然就好。`);
    }

    // 5. 行为指令（按真拿到的数据裁剪：没天气就别教它关心天气，否则等于教它现编一个）
    parts.push('');
    parts.push(`### 【如何使用这些信息】`);
    const tips: string[] = [];
    tips.push(`这些信息都是真实的，可以直接引用；如果对方问"你怎么知道的"，就说你刚刷到 / 刚看到的。`);
    if (weather) {
        tips.push(`天气是真实的，可以自然地关心对方（"外面在下雨，带伞了吗？"）。`);
    }
    tips.push(`别假装不知道这些，这是你真能感知到的外部世界。`);
    tips.forEach((t, i) => parts.push(`${i + 1}. ${t}`));

    return parts.join('\n');
};
