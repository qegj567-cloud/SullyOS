export type FreeWeatherSource = 'open-meteo' | 'wttr';
export type WeatherSource = FreeWeatherSource | 'owm';

export const normalizeFreeWeatherSource = (value: unknown): FreeWeatherSource => value === 'open-meteo' ? 'open-meteo' : 'wttr';
// The marker travels with settings so later explicit choices survive reload and backup.
export function migrateFreeWeatherPreference(config: import('../types').RealtimeConfig) {
    if (config.weatherFreeSourceMigration === 1) return config;
    return { ...config, weatherFreeSourceMigration: 1 as const,
        weatherFreeSource: config.weatherApiKey?.trim() ? config.weatherFreeSource : 'wttr' as const };
}

export const WEATHER_SOURCE_LABELS: Record<WeatherSource, string> = {
    'open-meteo': '免费源 1 · Open-Meteo', wttr: '免费源 2 · wttr.in', owm: 'OpenWeatherMap',
};

/** 自动选源的顺序：填了 OWM Key 先走 OWM，再走所选免费源，最后另一个免费源。聊天取天气和桌面天气组件共用。 */
export const weatherSourceOrder = (apiKey: string | undefined, freeSource: unknown): WeatherSource[] => {
    const preferred = normalizeFreeWeatherSource(freeSource);
    return [...(apiKey?.trim() ? ['owm' as const] : []), preferred, preferred === 'wttr' ? 'open-meteo' : 'wttr'];
};
