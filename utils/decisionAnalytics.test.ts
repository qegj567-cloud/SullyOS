/**
 * 决策模型复核填空题的结局埋点：四种结果各有一条，失败原因按固定分类，
 * 题目、答案、Key、地址、模型名和报错原文一个字都不能出门（docs/analytics.md「加新埋点的规矩」）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./amsgStateSync', () => ({ syncAmsgLlmCredentials: vi.fn() }));

import * as analyticsMod from './analytics';
import type { APIConfig, QuizQuestion } from '../types';
import { DEMO_MODEL_BASE } from './demoModel';
import { DecisionApiError, requestDecisions } from './decisionApi';
import { decisionElapsedBucket, decisionFailureReason } from './decisionAnalytics';
import { gradeQuizQuestions } from './studyQuizGrading';

const POISON = { stem: '小明的毒药题干-417', answer: '毒药标准答案-418', user: '毒药用户答案-419', key: 'poison-key-420', url: 'https://poison-host-421.example.invalid/v1beta', model: 'poison-model-422' };
const decisionApi = { format: 'gemini' as const, apiKey: POISON.key, baseUrl: POISON.url, model: POISON.model };
const api: Pick<APIConfig, 'baseUrl' | 'decisionApi'> = { baseUrl: 'https://chat.example.invalid/v1', decisionApi };
const quiz: QuizQuestion[] = [
    { id: 'a', type: 'fill_blank', stem: POISON.stem, answer: POISON.answer, explanation: '' },
    { id: 'b', type: 'fill_blank', stem: '第二题', answer: '北京', explanation: '' },
];
const userAnswers = { a: POISON.user, b: '北京市' };

let track: ReturnType<typeof vi.spyOn>;
beforeEach(() => { track = vi.spyOn(analyticsMod, 'trackEvent').mockImplementation(() => {}); });
afterEach(() => { track.mockRestore(); vi.unstubAllGlobals(); });

const respond = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
const reported = () => track.mock.calls.map(([name, props]) => [name, props]);
const expectNoLeak = () => {
    const serialized = JSON.stringify(track.mock.calls);
    for (const secret of Object.values(POISON)) expect(serialized).not.toContain(secret);
};

describe('决策模型复核填空题 · 结局', () => {
    it('有改判：至少一题过阈值', async () => {
        respond({ answers: { q1: { type: 'noul', noul: 0.02, confidence: 0.98 }, q2: { type: 'noul', noul: 0.95, confidence: 0.95 } } });
        await gradeQuizQuestions(quiz, userAnswers, api);
        expect(reported()).toEqual([['决策模型复核填空题', { 结果: '有改判', 用时: '不到0.5秒', 有题没答: '否' }]]);
        expectNoLeak();
    });

    it('无改判：问成了但都没过阈值；有题拒答时标「有题没答」', async () => {
        respond({ answers: { q1: { type: 'noul', noul: 0.02, confidence: 0.98 }, q2: { type: 'refusal' } } });
        await gradeQuizQuestions(quiz, userAnswers, api);
        expect(reported()).toEqual([['决策模型复核填空题', { 结果: '无改判', 用时: '不到0.5秒', 有题没答: '是' }]]);
        expectNoLeak();
    });

    it('失败：所有题都没答案归「返回内容为空」；HTTP 失败带分类，不带报错原文', async () => {
        respond({ answers: { q1: { type: 'refusal' } } });
        await gradeQuizQuestions(quiz, userAnswers, api);
        respond({ error: { code: 'safety', message: `${POISON.user} blocked` } }, 400);
        await gradeQuizQuestions(quiz, userAnswers, api);
        expect(reported()).toEqual([
            ['决策模型复核填空题', { 结果: '失败', 原因: '返回内容为空', 用时: '不到0.5秒' }],
            ['决策模型复核填空题', { 结果: '失败', 原因: '内容被拦', 用时: '不到0.5秒' }],
        ]);
        expectNoLeak();
    });

    it('没配：有待复核的题时报一条，不发请求', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        await gradeQuizQuestions(quiz, userAnswers, { baseUrl: api.baseUrl });
        expect(reported()).toEqual([['决策模型复核填空题', { 结果: '没配' }]]);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('不报：没有待复核的题、演示模式', async () => {
        await gradeQuizQuestions(quiz, { a: POISON.answer, b: '北京' }, { baseUrl: api.baseUrl });
        await gradeQuizQuestions(quiz, userAnswers, { baseUrl: DEMO_MODEL_BASE, decisionApi });
        expect(track).not.toHaveBeenCalled();
    });
});

describe('失败原因分类', () => {
    const failWith = async (response: () => Promise<Response>, timeoutMs?: number) => {
        vi.stubGlobal('fetch', vi.fn(response));
        return requestDecisions(decisionApi, '输入', { q1: { type: 'yesno', prompt: '？' } }, { timeoutMs })
            .then(() => { throw new Error('应当失败'); }, (e: DecisionApiError) => e);
    };

    it('内容被拦只认 400 + 安全过滤错误码；填错 Key 的 400 归「其他」', async () => {
        for (const code of ['safety', 'prohibited_content', 'blocklist', 'image_safety', 'content_blocked']) {
            expect(decisionFailureReason(await failWith(async () => new Response(JSON.stringify({ error: { code, message: 'x' } }), { status: 400 })))).toBe('内容被拦');
        }
        const badKey = await failWith(async () => new Response(JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }), { status: 400 }));
        expect(decisionFailureReason(badKey)).toBe('其他');
    });

    it('鉴权、网络、超时、没有答案表、全没答', async () => {
        expect(decisionFailureReason(await failWith(async () => new Response('{}', { status: 401 })))).toBe('鉴权失败');
        expect(decisionFailureReason(await failWith(async () => { throw new TypeError('Failed to fetch'); }))).toBe('网络或跨域');
        expect(decisionFailureReason(new DecisionApiError('请求超时', undefined, true))).toBe('请求超时');
        expect(decisionFailureReason(await failWith(async () => new Response('{}', { status: 200 })))).toBe('返回内容为空');
        expect(decisionFailureReason()).toBe('返回内容为空');
    });

    it('用时档位', () => {
        expect([0, 499, 500, 999, 1000, 2999, 3000].map(decisionElapsedBucket))
            .toEqual(['不到0.5秒', '不到0.5秒', '0.5到1秒', '0.5到1秒', '1到3秒', '1到3秒', '3秒以上']);
    });
});
