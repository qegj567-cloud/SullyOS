import type { DreamScript } from '../types';
import { trackEvent } from './analytics';
import { isLostDream, type DreamSeries } from './dreamWeave';

export const seriesName = (series: DreamSeries) => series === 'lost' ? '失物' : '喵梦';

export function dreamResult(script: DreamScript, outcome: 'complete' | 'early' | 'exit') {
    const lost = isLostDream(script.archetype);
    trackEvent('梦境演出结果', {
        系列: lost ? '失物' : '喵梦',
        结果: outcome === 'complete' ? '看完' : outcome === 'early' ? '提前醒来' : '放弃',
    });
}

export function dreamFailure(series: DreamSeries, error: unknown) {
    const message = error instanceof Error ? error.message : '';
    trackEvent('梦境演出结果', {
        系列: seriesName(series), 结果: '失败',
        原因: message === '梦境生成被截断' ? '输出上限'
            : message === '梦境为空' ? '空梦境'
            : message === '梦境解析失败' ? '格式'
            : message === 'API' ? '接口' : '其他',
    });
}
