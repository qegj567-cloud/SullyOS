/**
 * 推理强度：把设置里的六档换成各家模型认的请求字段。规则与取舍见 docs/reasoning-effort.md。
 * 叶子文件：会打进 Worker bundle，不引用浏览器专属的东西。
 *
 * 所有带强度的请求都从 reasoningFields / withReasoningEffort 取字段，不在调用点自己拼。
 */
import { isAnthropicEndpoint } from './llmEndpoint';
import { isAdaptiveThinkingClaude } from './thinkingCompat';
import { effortBlockedByTools } from './thinkingGate';

/** 从低到高；不在这里面的值（含「自动」）一律按没设处理。 */
export const REASONING_EFFORTS = ['min', 'low', 'medium', 'high', 'max'] as const;
export type ReasoningEffort = typeof REASONING_EFFORTS[number];

export const REASONING_EFFORT_LABELS: Record<ReasoningEffort, string> = {
  min: '最低', low: '低', medium: '中', high: '高', max: '最高',
};

/** 界面和日志用的档位名，没设就是「自动」。 */
export const describeReasoningEffort = (value: unknown): string => {
  const effort = normalizeReasoningEffort(value);
  return effort ? REASONING_EFFORT_LABELS[effort] : '自动';
};

/** 认不出的值当作没设（自动）。 */
export const normalizeReasoningEffort = (value: unknown): ReasoningEffort | undefined =>
  REASONING_EFFORTS.find(effort => effort === value);

/** Anthropic 要求 budget_tokens 不小于 1024。 */
export const MIN_THINKING_BUDGET = 1024;

/** 思考额度占输出上限的比例，最多一半：思考也算进 max_tokens，正文至少要留一半。 */
const BUDGET_SHARE: Record<ReasoningEffort, number> = { min: 0, low: 1 / 8, medium: 1 / 4, high: 1 / 2, max: 1 / 2 };

const budgetFor = (effort: ReasoningEffort, maxTokens: number): number | null =>
  Math.floor(maxTokens / 2) < MIN_THINKING_BUDGET ? null
    : Math.max(MIN_THINKING_BUDGET, Math.floor(maxTokens * BUDGET_SHARE[effort]));

type EffortRow = readonly [min: string, low: string, medium: string, high: string, max: string];

/**
 * 各家模型认的 reasoning_effort 取值。档位对不上时取相邻的档；返回 null 表示这个模型不靠这个字段调强度。
 * 认不出的模型用最通行的三档，接口不认时由 fetchLlm 去掉重发。
 */
const effortRowFor = (model: string): EffortRow | null => {
  if (/claude|anthropic/.test(model)) {
    if (/claude-(?:2|instant|(?:opus-|sonnet-|haiku-)?3(?![-.]7))/.test(model)) return null;
    return isAdaptiveThinkingClaude(model) ? ['low', 'low', 'medium', 'high', 'max'] : ['low', 'low', 'medium', 'high', 'high'];
  }
  if (/gpt-oss/.test(model)) return ['low', 'low', 'medium', 'high', 'high'];
  if (/\bo1-(?:mini|preview)/.test(model)) return null;
  if (/(?:^|\/)o[1-9](?:-|$)/.test(model)) return ['low', 'low', 'medium', 'high', 'high'];
  const gpt = /(?:\b|chat)gpt-?(\d+)(?:\.(\d+))?/.exec(model);
  if (gpt) {
    const major = Number(gpt[1]), minor = Number(gpt[2] ?? 0);
    // gpt-35 是 Azure 对 3.5 的写法
    if (major < 5 || major === 35 || /-chat\b|-pro\b/.test(model)) return null;
    if (major === 5 && minor === 0) return ['minimal', 'low', 'medium', 'high', 'high'];
    if (major === 5 && minor < 4) return ['low', 'low', 'medium', 'high', 'high'];
    if (major === 5) return ['none', 'low', 'medium', 'high', 'xhigh'];
    return [/gpt-?6-(?:sol|luna)|gpt-?6\.1-terra/.test(model) ? 'none' : 'low', 'low', 'medium', 'high', 'max'];
  }
  if (/gemini/.test(model)) {
    if (/gemini-(?:1|2\.0)/.test(model)) return null;
    return [
      /gemini-3[.\d]*-flash/.test(model) && !/gemini-3\.[78]/.test(model) ? 'minimal' : 'low',
      'low', 'medium', 'high', /helium|neon|hydrogen/.test(model) ? 'xhigh' : 'high',
    ];
  }
  if (/deepseek/.test(model)) return ['low', 'low', 'high', 'high', 'max'];
  if (/\bglm/.test(model)) {
    if (!/glm-(?:5\.[2-9]|[6-9])/.test(model)) return null;
    return ['low', 'low', /glm-5\.2/.test(model) ? 'medium' : 'high', 'high', 'max'];
  }
  if (/kimi|moonshot/.test(model)) return /\bk3/.test(model) ? ['low', 'low', 'high', 'high', 'max'] : null;
  if (/qwen|qwq/.test(model)) {
    if (/qwen-?3\.8-max/.test(model)) return ['low', 'low', 'medium', 'xhigh', 'xhigh'];
    return /qwen-?4/.test(model) ? ['low', 'low', 'medium', 'high', 'max'] : null;
  }
  if (/grok/.test(model)) {
    if (/grok-3-mini/.test(model)) return ['low', 'low', 'high', 'high', 'high'];
    return /grok-(?:4\.[3-9]|[5-9])/.test(model) ? ['low', 'low', 'medium', 'high', 'xhigh'] : null;
  }
  if (/minimax/.test(model)) return /m(?:3\.[1-9]|[4-9])/.test(model) ? ['low', 'low', 'medium', 'high', 'max'] : null;
  if (/doubao|seed-/.test(model)) return ['minimal', 'low', 'medium', 'high', 'max'];
  return ['low', 'low', 'medium', 'high', 'high'];
};

const isOfficialAnthropicHost = (baseUrl: string): boolean => {
  try { return new URL(baseUrl).hostname === 'api.anthropic.com'; } catch { return false; /* 地址没填好，按普通接口处理 */ }
};

export interface ReasoningFields {
  /** 并进请求体的字段，只有一种写法：几种同发时有的服务商直接报错。 */
  body: Record<string, unknown>;
  /** 开着思考时这个模型不收 temperature / top_p / top_k。 */
  dropSampling: boolean;
}

/**
 * 这一档在这个模型上要发的字段。返回 null 表示不额外指定，调用方按「自动」处理：
 * 没设强度、模型不能按档调、输出上限太小放不下思考额度，或这一轮不能与工具同发。
 */
export function reasoningFields(value: unknown, input: {
  model: string;
  baseUrl: string;
  maxTokens: number;
  /** 这一轮带工具、不能同时指定强度；明确不思考（none）不受影响。 */
  blockedByTools?: boolean;
}): ReasoningFields | null {
  const effort = normalizeReasoningEffort(value);
  if (!effort) return null;
  const model = (input.model || '').toLowerCase();
  const isClaude = /claude|anthropic/.test(model);
  const row = effortRowFor(model);
  if (!row && isClaude) return null;

  // Anthropic 原生接口，以及官方的 OpenAI 兼容接口（会忽略 reasoning_effort）。
  const native = isAnthropicEndpoint(input.baseUrl);
  if (native || isOfficialAnthropicHost(input.baseUrl)) {
    if (input.blockedByTools) return null;
    if (native && isClaude && isAdaptiveThinkingClaude(model)) {
      // 由 anthropicApi 换成 output_config.effort
      return { body: { thinking: { type: 'adaptive' }, reasoning_effort: row![REASONING_EFFORTS.indexOf(effort)] }, dropSampling: true };
    }
    const budget = budgetFor(effort, input.maxTokens);
    return budget === null ? null : { body: { thinking: { type: 'enabled', budget_tokens: budget } }, dropSampling: true };
  }

  if (!row) return null;
  const sent = row[REASONING_EFFORTS.indexOf(effort)];
  if (input.blockedByTools && sent !== 'none') return null;
  return {
    body: { reasoning_effort: sent },
    dropSampling: isClaude || (sent !== 'none' && /\bgpt-?[5-9]|(?:^|\/)o[1-9](?:-|$)/.test(model)),
  };
}

/** 给一份拼好的 Chat Completions 请求体加上强度字段。带工具时加不加见 effortBlockedByTools。 */
export function withReasoningEffort<T extends Record<string, any>>(
  body: T,
  api: { baseUrl: string; reasoningEffort?: unknown },
): T {
  const model = String(body.model ?? '');
  const fields = reasoningFields(api.reasoningEffort, {
    model,
    baseUrl: api.baseUrl,
    maxTokens: body.max_tokens ?? 8000,
    blockedByTools: effortBlockedByTools({ model, toolModeActive: !!body.tools?.length }),
  });
  if (!fields) return body;
  const next: Record<string, any> = { ...body, ...fields.body };
  if (fields.dropSampling) for (const key of ['temperature', 'top_p', 'top_k']) delete next[key];
  return next as T;
}
