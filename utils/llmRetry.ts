/**
 * 对话模型请求失败后，要不要自动再发。本机（utils/safeApi.ts）和主动消息 Worker 共用这一份判断。
 * 规则与取舍见 docs/api-call-log.md「自动重试」。叶子文件：会打进 Worker bundle，不引用浏览器专属的东西。
 *
 * 只重试「服务商还没开始生成」的失败。对话请求按次计费，断网、超时、504、读到一半断开都说明不了上游有没有生成，
 * 重发可能扣两次费，一律不重试，由用户决定。
 */

/** 第一次失败后再发几次。 */
export const LLM_RETRY_LIMIT = 2;
const DELAYS_MS = [2_000, 5_000];
/** 500、502 只在这么久以内返回才重试：很快被退回的多半没有开始生成，拖久了才报的可能已经计费。 */
export const LLM_FAST_FAILURE_MS = 10_000;
/** 服务商要求等得比这更久时不重试，立即报给用户。 */
const MAX_RETRY_AFTER_MS = 10_000;

const BUSY_STATUSES = new Set([429, 503, 529]);
const FAST_ONLY_STATUSES = new Set([500, 502]);
/**
 * 有的服务商用 429、503 表示余额或额度用完，再发也没用。只收说得明确的写法：云端会据此把定时消息当场判失败，误认比漏认更糟。
 * 「exceeded your current quota」不算：Gemini 的每分钟限流也这么写，OpenAI 真用完时另有 insufficient_quota。
 */
const OUT_OF_QUOTA = /insufficient[_\s-]?(?:(?:user|account)[_\s-]?)?(?:quota|balance|credit|fund)|(?:credit|balance|billing)[_\s-]?(?:balance[_\s-]?)?(?:exhausted|hard[_\s-]?limit|limit[_\s-]?reached)|exceeded_current_quota_error|\bbalance\b[^.\n]{0,20}(?:not enough|exhausted|used up|too low)|(?:余额|额度)(?:已经?)?(?:不足|用尽|用完|耗尽)|余额为\s*0(?![.\d])|欠费/i;
/** Gemini 把要等多久写在正文里：「Please retry in 37.2s」、"retryDelay": "37s"。 */
const RETRY_HINT = /(?:retry in |"retryDelay"\s*:\s*")(\d+(?:\.\d+)?)s/i;

/** 报错正文说的是余额或额度用完。 */
export const isOutOfQuota = (body: string): boolean => OUT_OF_QUOTA.test(body);

export interface LlmFailure {
    status: number;
    /** 从发出到收到失败用了多久。 */
    elapsedMs: number;
    /** 响应正文或报错文字，用来认出余额不足。 */
    body?: string;
    /** Retry-After 响应头的原值；浏览器跨域时常常读不到，日期写法按没有处理。 */
    retryAfter?: string | null;
    /** 已经自动重试过几次。 */
    retried: number;
}

/** 返回要等多少毫秒再发；不该重试时返回 null。random 只给测试用。 */
export function llmRetryDelay({ status, elapsedMs, body = '', retryAfter, retried }: LlmFailure, random = Math.random): number | null {
    if (retried >= LLM_RETRY_LIMIT) return null;
    if (!BUSY_STATUSES.has(status) && !(FAST_ONLY_STATUSES.has(status) && elapsedMs <= LLM_FAST_FAILURE_MS)) return null;
    if (isOutOfQuota(body)) return null;
    // 错开：群聊几位成员、几个后台任务同时被限流时，不要又在同一刻一起重发
    const delay = Math.round(DELAYS_MS[retried] * (1 + random() * 0.6));
    const seconds = Number(retryAfter?.trim() || RETRY_HINT.exec(body)?.[1] || NaN);
    if (!(seconds >= 0)) return delay;
    return seconds * 1000 > MAX_RETRY_AFTER_MS ? null : Math.max(delay, seconds * 1000);
}
