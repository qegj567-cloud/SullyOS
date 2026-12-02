import { describe, expect, it } from 'vitest';
import type { APIConfig } from '../types';
import {
    extractLooseJson,
    normalizeVisibleDietMetrics,
    parseBandScreenshotWithAi,
    parseMealWithAi,
    parseNutritionLabelWithAi,
    sanitizeDietMetrics,
} from './lifeAiParser';
import {
    MAX_MOVE_THUMBS,
    computeSampleTimestamps,
    extractWorkoutRoutineFromText,
    formatSecondsClock,
    getMoveThumbs,
    normalizeRoutinePayload,
} from './videoRoutineExtractor';
import { DEMO_MODEL_BASE, DEMO_MODEL_ID } from './demoModel';

const demoApi: APIConfig = {
    baseUrl: DEMO_MODEL_BASE,
    apiKey: 'demo',
    model: DEMO_MODEL_ID,
};

describe('lifeAiParser & videoRoutineExtractor', () => {
    it('extractLooseJson 兼容代码块包裹与尾逗号', () => {
        const parsed = extractLooseJson<{ a: number }>('好的：\n```json\n{"a": 42,}\n```');
        expect(parsed).toEqual({ a: 42 });
    });

    it('normalizeVisibleDietMetrics 保留空数组纯文字模式并过滤非法键', () => {
        expect(normalizeVisibleDietMetrics(undefined)).toEqual(['carb', 'protein']);
        expect(normalizeVisibleDietMetrics([])).toEqual([]);
        expect(normalizeVisibleDietMetrics(['protein', 'bad_key' as any, 'fiber'])).toEqual(['protein', 'fiber']);
        expect(sanitizeDietMetrics({ kcal: '320.44', carb: -5, protein: 24.2 })).toEqual({ kcal: 320.4, protein: 24.2 });
    });

    it('fake 模型下识餐、手环截图识别与跟练文本整理端到端可用', async () => {
        const meal = await parseMealWithAi({ text: '全麦贝果配鸡蛋', apiConfig: demoApi });
        expect(meal.summaryText).toContain('全麦贝果配鸡蛋');
        expect(meal.metrics.protein).toBeGreaterThan(0);

        const label = await parseNutritionLabelWithAi({
            imageUrl: 'data:image/png;base64,AAAA',
            apiConfig: demoApi,
        });
        expect(label.barcode).toBe('6921234567890');
        expect(label.metrics.kcal).toBe(Math.round(1088 / 4.184));
        expect(label.metrics.protein).toBe(11.2);

        const band = await parseBandScreenshotWithAi({
            imageUrl: 'data:image/png;base64,AAAA',
            today: '2026-12-02',
            apiConfig: demoApi,
        });
        expect(band.date).toBe('2026-12-02');
        expect(band.steps).toBeGreaterThan(1000);
        expect(band.sleepDurationMin).toBeGreaterThan(60);

        const routine = await extractWorkoutRoutineFromText({
            rawText: '开合跳45秒，休息15秒，深蹲45秒',
            titleHint: '晨间唤醒',
            apiConfig: demoApi,
        });
        expect(routine.moves.length).toBeGreaterThanOrEqual(3);
        expect(routine.totalDurationSec).toBe(routine.moves.reduce((s, m) => s + m.durationSec, 0));
    });

    it('computeSampleTimestamps 与 normalizeRoutinePayload 边界稳健', () => {
        const pts = computeSampleTimestamps(180, 20);
        expect(pts.length).toBeGreaterThanOrEqual(4);
        expect(pts.length).toBeLessThanOrEqual(20);
        expect(pts[0]).toBeGreaterThan(0);
        expect(pts[pts.length - 1]).toBeLessThan(180);
        expect(formatSecondsClock(125)).toBe('02:05');

        const { routine, moveTimestamps } = normalizeRoutinePayload({
            title: '体态拉伸',
            moves: [
                { name: '扩胸伸展', durationSec: 3, cue: '吸气打开胸腔', atSec: 12 },
                { name: '组间休息', durationSec: 15, atSec: 40 },
            ],
        }, '默认标题');
        expect(routine.title).toBe('体态拉伸');
        expect(routine.moves[0].durationSec).toBe(5); // 最小夹紧到 5s
        expect(routine.moves[1].isRest).toBe(true);
        expect(moveTimestamps).toEqual([12, 40]);

        expect(MAX_MOVE_THUMBS).toBe(4);
        expect(getMoveThumbs({ id: 'm0', name: '空图', durationSec: 30 })).toEqual([]);
        expect(getMoveThumbs({ id: 'm1', name: '旧单图', durationSec: 30, thumbRef: 'blob:1' })).toEqual(['blob:1']);
        expect(
            getMoveThumbs({
                id: 'm2',
                name: '多步参考图',
                durationSec: 30,
                thumbRef: 'blob:1',
                thumbRefs: ['blob:a', 'blob:b', 'blob:c', 'blob:d', 'blob:e'],
            }),
        ).toEqual(['blob:a', 'blob:b', 'blob:c', 'blob:d']);
    });
});
