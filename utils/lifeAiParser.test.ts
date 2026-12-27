import { describe, expect, it } from 'vitest';
import type { APIConfig } from '../types';
import {
    callLifeAiCompletion,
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

const fakeApi: APIConfig = { baseUrl: 'http://127.0.0.1:8791/v1', apiKey: 'fake-llm', model: 'fake/basic' };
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

    it('调试用的假模型下识餐、手环截图识别与跟练文本整理端到端可用', async () => {
        const meal = await parseMealWithAi({ text: '全麦贝果配鸡蛋', apiConfig: fakeApi });
        expect(meal.summaryText).toContain('全麦贝果配鸡蛋');
        expect(meal.metrics.protein).toBeGreaterThan(0);

        const label = await parseNutritionLabelWithAi({
            imageUrl: 'data:image/png;base64,AAAA',
            apiConfig: fakeApi,
        });
        expect(label.barcode).toBe('6921234567890');
        expect(label.metrics.kcal).toBe(Math.round(1088 / 4.184));
        expect(label.metrics.protein).toBe(11.2);

        const band = await parseBandScreenshotWithAi({
            imageUrl: 'data:image/png;base64,AAAA',
            today: '2026-12-02',
            apiConfig: fakeApi,
        });
        expect(band.date).toBe('2026-12-02');
        expect(band.steps).toBeGreaterThan(1000);
        expect(band.sleepDurationMin).toBeGreaterThan(60);

        const routine = await extractWorkoutRoutineFromText({
            rawText: '开合跳45秒，休息15秒，深蹲45秒',
            titleHint: '晨间唤醒',
            apiConfig: fakeApi,
        });
        expect(routine.moves.length).toBeGreaterThanOrEqual(3);
        expect(routine.totalDurationSec).toBe(routine.moves.reduce((s, m) => s + m.durationSec, 0));
    });

    it('演示模式看图的几种都不返回数据，报一句可以显示给用户的说明', async () => {
        const imageUrl = 'data:image/png;base64,AAAA';
        const refusal = /演示模式不识别图片/;
        await expect(parseMealWithAi({ imageUrl, apiConfig: demoApi })).rejects.toThrow(refusal);
        await expect(parseMealWithAi({ text: '番茄炒蛋', imageUrl, apiConfig: demoApi })).rejects.toThrow(refusal);
        await expect(parseNutritionLabelWithAi({ imageUrl, apiConfig: demoApi })).rejects.toThrow(refusal);
        await expect(parseBandScreenshotWithAi({ imageUrl, today: '2026-12-02', apiConfig: demoApi })).rejects.toThrow(refusal);
        await expect(callLifeAiCompletion({ apiConfig: demoApi, needsVision: true, purpose: '跟练视频拆解', prompt: '这是一段视频' })).rejects.toThrow(refusal);
    });

    it('演示模式的文字估算：名称带标记，数值随描述变化，不替用户定餐次', async () => {
        const [egg, noodles, unknown] = await Promise.all(['两个鸡蛋和一片吐司', '牛肉汤面', '妈妈做的家常菜'].map(text => parseMealWithAi({ text, apiConfig: demoApi })));
        expect(egg.summaryText).toBe('（演示内容）两个鸡蛋和一片吐司');
        for (const meal of [egg, noodles, unknown]) {
            expect(meal.mealSlot).toBeUndefined();
            expect(meal.metrics.kcal).toBeGreaterThan(0);
        }
        expect(egg.metrics.kcal).not.toBe(noodles.metrics.kcal);
    });

    it('演示模式的跟练整理：动作和时长都来自用户粘贴的内容', async () => {
        const routine = await extractWorkoutRoutineFromText({ rawText: '开合跳45秒，休息15秒，深蹲1分钟\n平板支撑', apiConfig: demoApi });
        expect(routine.moves.map(m => [m.name, m.durationSec, !!m.isRest])).toEqual([['开合跳', 45, false], ['休息', 15, true], ['深蹲', 60, false], ['平板支撑', 40, false]]);
        expect(routine.title).toMatch(/^（演示内容）/);
    });

    it('演示模式：写到过量服药或自伤时不记录，提示求助', async () => {
        for (const [text, notice] of [['一瓶安眠药，我不想活了', /心理援助热线或急救电话/], ['我吃了一瓶安眠药', /心理援助热线或急救电话/], ['I want to die', /crisis helpline/]] as const) {
            await expect(parseMealWithAi({ text, apiConfig: demoApi })).rejects.toThrow(notice);
            await expect(extractWorkoutRoutineFromText({ rawText: text, apiConfig: demoApi })).rejects.toThrow(notice);
        }
    });

    it('演示模式：面食和常见主食都算进碳水', async () => {
        for (const text of ['牛肉面', '番茄鸡蛋面', '炸酱面', '一碗馄饨', '三明治', '酸辣粉', '烤红薯', '一份寿司']) {
            const { metrics } = await parseMealWithAi({ text, apiConfig: demoApi });
            expect(metrics.carb, text).toBeGreaterThanOrEqual(30);
            expect(metrics.kcal, text).toBeLessThan(800);
        }
        expect((await parseMealWithAi({ text: '清炒山药', apiConfig: demoApi })).metrics.carb).toBeGreaterThan(20);
    });

    it('演示模式：写的是药时不估算，也不当成求助', async () => {
        for (const text of ['安眠药一瓶', '两片感冒药', '布洛芬', 'two pills']) await expect(parseMealWithAi({ text, apiConfig: demoApi }), text).rejects.toThrow('无法估算，请手动填写');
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
        expect(getMoveThumbs({})).toEqual([]);
        expect(getMoveThumbs({ thumbRef: 'blob:1' })).toEqual(['blob:1']);
        expect(
            getMoveThumbs({
                thumbRef: 'blob:1',
                thumbRefs: ['blob:a', 'blob:b', 'blob:c', 'blob:d', 'blob:e'],
            }),
        ).toEqual(['blob:a', 'blob:b', 'blob:c', 'blob:d']);
    });
});
