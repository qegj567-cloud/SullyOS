/**
 * 决策模型：对一段输入回答预先定义的封闭题，返回带概率的答案，不生成文字。
 * 题目与答案用厂商无关的类型；各家请求格式在 DECISION_FORMATS 里各占一项。
 * 约定、接入点清单与加新格式的步骤见 docs/decision-model.md。
 */
import type { APIConfig, DecisionApiConfig, DecisionUse } from '../types';
import { isOnDemoModel } from './demoModel';
import { hasProviderConsent, isProviderConsentDeclined, ProviderConsentDeclinedError, providerHostOf } from './providerConsent';

export type DecisionQuestion =
    | { type: 'yesno'; prompt: string; criteria?: { whenTrue: string; whenFalse: string } }
    /** options：选项名 → 什么时候选它（可留空字符串），2–255 项。 */
    | { type: 'choice'; prompt: string; options: Record<string, string> }
    /** levels：从最低档到最高档的描述，2–255 档。 */
    | { type: 'score'; prompt: string; levels: string[] };

/** confidence 始终有值：服务商没给时按概率推出。 */
export type DecisionAnswer =
    | { type: 'yesno'; probability: number; confidence: number }
    | { type: 'choice'; choice: string; probabilities: Record<string, number>; confidence: number }
    | { type: 'score'; score: number; probabilities: Record<string, number>; confidence: number };

/** 每道题都可能缺：没答、拒答、答案类型对不上的题不出现在表里。 */
export type DecisionAnswers<Q extends Record<string, DecisionQuestion>> = {
    [K in keyof Q]?: Extract<DecisionAnswer, { type: Q[K]['type'] }>;
};

type WireQuestions = Record<string, { type: string; instructions: string; criteria?: unknown }>;

interface DecisionFormat {
    defaultBaseUrl: string;
    defaultModel: string;
    headers: (apiKey: string) => Record<string, string>;
    body: (model: string, input: string, questions: WireQuestions) => unknown;
    yesnoCriteria: (criteria: { whenTrue: string; whenFalse: string }) => Record<string, string>;
}

export const DECISION_FORMATS: Record<DecisionApiConfig['format'], DecisionFormat> = {
    gemini: {
        defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        defaultModel: 'gemini-decision-1',
        headers: apiKey => ({ 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' }),
        body: (model, input, questions) => ({ model, input, questions }),
        yesnoCriteria: c => ({ true_description: c.whenTrue, false_description: c.whenFalse }),
    },
    openrouter: {
        defaultBaseUrl: 'https://openrouter.ai/api/alpha',
        defaultModel: 'google/gemini-decision-1',
        headers: apiKey => ({ Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }),
        body: (model, input, questions) => ({ model, state: input, questions }),
        yesnoCriteria: c => ({ true: c.whenTrue, false: c.whenFalse }),
    },
};

const WIRE_TYPE = { yesno: 'noul', choice: 'choice', score: 'score' } as const;
/** Gemini 输入被安全过滤拦下时 400 回的错误码。填错 Key 也是 400，但不带这些码。 */
const CONTENT_BLOCKED_CODES = new Set(['safety', 'prohibited_content', 'blocklist', 'image_safety', 'content_blocked']);
const QUESTION_KEY = /^[A-Za-z0-9_-]{1,64}$/;
export const DEFAULT_DECISION_TIMEOUT_MS = 10_000;

export const isDecisionApiReady = (config?: DecisionApiConfig): config is DecisionApiConfig =>
    !!config?.apiKey?.trim() && Object.hasOwn(DECISION_FORMATS, config.format);

/**
 * 各用途没点过开关时的默认值。配了决策模型就是想用它，所以默认都开；
 * 逐项开关留给用户按「发出去什么、要不要多等」取舍。
 */
export const DECISION_USE_DEFAULTS: Record<DecisionUse, boolean> = {
    study: true,
    smartContext: true,
    memoryLinks: true,
};

export const isDecisionUseEnabled = (config: DecisionApiConfig | undefined, use: DecisionUse): boolean =>
    config?.uses?.[use] ?? DECISION_USE_DEFAULTS[use];

/**
 * 配了、不在演示模式、这个用途开着：只有这时 askDecisions 才会真的发请求。
 * 发出去的内容（题目、聊天、记忆）和带来的等待因用途而异，所以由用户按用途决定，闸门只在这里。
 */
export const canAskDecisions = (api: Pick<APIConfig, 'baseUrl' | 'decisionApi'>, use: DecisionUse): boolean =>
    isDecisionApiReady(api.decisionApi) && !isOnDemoModel(api) && isDecisionUseEnabled(api.decisionApi, use);

/** React 之外的接入点（记忆宫殿管线）从本机保存的主对话配置里读决策模型这一块。 */
export function readStoredDecisionApi(): Pick<APIConfig, 'baseUrl' | 'decisionApi'> {
    try {
        const parsed = JSON.parse(localStorage.getItem('os_api_config') || '{}');
        return { baseUrl: typeof parsed?.baseUrl === 'string' ? parsed.baseUrl : '', decisionApi: parsed?.decisionApi };
    } catch {
        return { baseUrl: '' };
    }
}

export function buildDecisionRequest(config: DecisionApiConfig, input: string, questions: Record<string, DecisionQuestion>) {
    const format = DECISION_FORMATS[config.format];
    const wire: WireQuestions = {};
    for (const [key, q] of Object.entries(questions)) {
        wire[key] = q.type === 'yesno'
            ? { type: 'noul', instructions: q.prompt, ...(q.criteria ? { criteria: format.yesnoCriteria(q.criteria) } : {}) }
            : { type: WIRE_TYPE[q.type], instructions: q.prompt, criteria: q.type === 'choice' ? q.options : q.levels };
    }
    return {
        url: `${(config.baseUrl.trim() || format.defaultBaseUrl).replace(/\/+$/, '')}/decisions`,
        headers: format.headers(config.apiKey.trim()),
        body: format.body(config.model.trim() || format.defaultModel, input, wire),
    };
}

const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;

function probabilityMap(value: unknown): Record<string, number> | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const entries = Object.entries(value);
    return entries.length && entries.every(([, p]) => num(p) !== undefined) ? value as Record<string, number> : undefined;
}

/** 单道题的答案；拒答（refusal）、暂不支持的类型（如 box）和形状不对的都算没答。 */
export function parseDecisionAnswer(question: DecisionQuestion, raw: unknown): DecisionAnswer | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const answer = raw as Record<string, unknown>;
    if (answer.type !== WIRE_TYPE[question.type]) return undefined;
    const confidence = num(answer.confidence);
    if (question.type === 'yesno') {
        const probability = num(answer.noul);
        if (probability === undefined) return undefined;
        return { type: 'yesno', probability, confidence: confidence ?? Math.max(probability, 1 - probability) };
    }
    const probabilities = probabilityMap(answer.probabilities);
    const resolvedConfidence = confidence ?? (probabilities ? Math.max(...Object.values(probabilities)) : undefined);
    if (resolvedConfidence === undefined) return undefined;
    if (question.type === 'choice') {
        if (typeof answer.choice !== 'string' || !Object.hasOwn(question.options, answer.choice)) return undefined;
        return { type: 'choice', choice: answer.choice, probabilities: probabilities ?? {}, confidence: resolvedConfidence };
    }
    const score = num(answer.score);
    if (score === undefined) return undefined;
    return { type: 'score', score, probabilities: probabilities ?? {}, confidence: resolvedConfidence };
}

export class DecisionApiError extends Error {
    constructor(message: string, readonly status?: number, readonly timedOut = false, readonly contentBlocked = false) {
        super(message);
        this.name = 'DecisionApiError';
    }
}

export interface DecisionRequestOptions {
    timeoutMs?: number;
    signal?: AbortSignal;
}

/** 请求真的发出去之后的结局，给效果埋点用；没发（没配、演示模式）时不回调。 */
export interface DecisionSettled {
    error?: DecisionApiError;
    elapsedMs: number;
}

/** 底层请求：失败时抛出带原因的 DecisionApiError，给设置页「测试连接」显示真实报错。 */
export async function requestDecisions<Q extends Record<string, DecisionQuestion>>(
    config: DecisionApiConfig, input: string, questions: Q, opts: DecisionRequestOptions = {},
): Promise<DecisionAnswers<Q>> {
    if (!Object.keys(questions).every(key => QUESTION_KEY.test(key))) throw new DecisionApiError('题目编号仅支持字母、数字、下划线和短横线，最长 64 个字符');
    const { url, headers, body } = buildDecisionRequest(config, input, questions);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, opts.timeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS);
    const forwardAbort = () => controller.abort();
    if (opts.signal?.aborted) controller.abort();
    opts.signal?.addEventListener('abort', forwardAbort);
    try {
        let response: Response;
        try {
            response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal });
        } catch (error) {
            // iOS 包：这家服务商还没同意（被拒绝，或确认卡没答复时先超时了），请求没有发出去
            if (!hasProviderConsent(url)) throw new ProviderConsentDeclinedError(providerHostOf(url)!);
            if (timedOut) throw new DecisionApiError('请求超时', undefined, true);
            throw new DecisionApiError(`网络错误：${error instanceof Error ? error.message : String(error)}`);
        }
        const json = await response.json().catch(() => null) as { answers?: unknown; error?: { code?: unknown; message?: unknown } } | null;
        if (timedOut) throw new DecisionApiError('请求超时', undefined, true);
        if (!response.ok) {
            const detail = [json?.error?.code, json?.error?.message].filter(part => typeof part === 'string' && part).join(' · ');
            const code = json?.error?.code;
            const contentBlocked = response.status === 400 && typeof code === 'string' && CONTENT_BLOCKED_CODES.has(code);
            throw new DecisionApiError(`HTTP ${response.status}${detail ? `：${detail}` : ''}`, response.status, false, contentBlocked);
        }
        const answers = json?.answers;
        if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new DecisionApiError('返回内容中未包含答案', response.status);
        const result: DecisionAnswers<Q> = {};
        for (const key of Object.keys(questions) as (keyof Q & string)[]) {
            const parsed = parseDecisionAnswer(questions[key], (answers as Record<string, unknown>)[key]);
            if (parsed) result[key] = parsed as DecisionAnswers<Q>[typeof key];
        }
        return result;
    } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener('abort', forwardAbort);
    }
}

/**
 * 业务调用点用这个。返回 null = 整次没问成（没配、演示模式、用途关着、网络错、超时、非 2xx、响应整体不对），
 * 调用方全部按原来的办法处理；某道题不在返回表里 = 这道题按原来的办法处理。
 * 决策模型是可选增强，任何失败都不能改变原有行为，所以这里不抛异常。
 */
export async function askDecisions<Q extends Record<string, DecisionQuestion>>(
    input: string, questions: Q,
    opts: DecisionRequestOptions & {
        api: Pick<APIConfig, 'baseUrl' | 'decisionApi'>;
        use: DecisionUse;
        onSettled?: (outcome: DecisionSettled) => void;
    },
): Promise<DecisionAnswers<Q> | null> {
    const config = opts.api.decisionApi;
    // 演示模式承诺不联网，决策请求也不发；用途关着同样不发。
    if (!canAskDecisions(opts.api, opts.use) || !config) return null;
    const startedAt = Date.now();
    let answers: DecisionAnswers<Q> | null = null;
    let error: DecisionApiError | undefined;
    try {
        answers = await requestDecisions(config, input, questions, opts);
    } catch (caught) {
        // 没发出去就不回调：不算一次失败，照没配决策模型处理
        if (isProviderConsentDeclined(caught)) return null;
        error = caught instanceof DecisionApiError ? caught : new DecisionApiError(String(caught));
    }
    try {
        opts.onSettled?.({ error, elapsedMs: Date.now() - startedAt });
    } catch { /* 统计回调出错不能影响调用方的结果 */ }
    return answers;
}

/** 设置页「测试连接」：问一道固定的是非题，失败时抛出 DecisionApiError。 */
export async function testDecisionApi(config: DecisionApiConfig): Promise<string> {
    const answers = await requestDecisions(config, '今天天空很蓝，一朵云都没有。', {
        probe: { type: 'yesno', prompt: '这段话是否在描述天气晴朗？' },
    });
    if (!answers.probe) throw new DecisionApiError('连接成功，但返回内容中未包含该题的答案', 200);
    return `连接成功 · 判为「是」的概率 ${Math.round(answers.probe.probability * 100)}%`;
}
