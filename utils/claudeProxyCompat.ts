import { LLM_RETRY_LIMIT } from './llmRetry';
import type { RequestFailure } from './requestFailure';
import { mergeSystemMessages } from './systemMessageMerge';

type ChatRequestBody = Record<string, any> & {
  model?: unknown;
  messages?: Array<{ role: string; content: unknown }>;
  tools?: unknown[];
};

const isClaudeModel = (model: unknown): boolean =>
  typeof model === 'string' && /claude|anthropic/i.test(model);

const hasThinkingDialect = (body: ChatRequestBody): boolean =>
  !!(body.thinking || body.reasoning_effort || body.extra_body?.thinking);

/** 带着这种组合的请求遇到 502 时，值得先换兼容请求体。 */
export const isClaudeProxyCompatibilityCandidate = (body: ChatRequestBody): boolean =>
  isClaudeModel(body.model) && Array.isArray(body.tools) && body.tools.length > 0 && hasThinkingDialect(body);

/**
 * Some OpenAI-compatible Claude relays turn upstream request-shape rejection
 * into an opaque 502 `bad_response_status_code`. Only retry this very narrow
 * combination: Claude + tools + thinking dialects + a 502 that came back fast and
 * before any output (a slow or mid-stream 502 may already be billed).
 *
 * 返回兼容请求还能自动重试几次（传给 __sullyAutoRetries），不该换兼容请求体时返回 null。
 * 换请求体的这一发也算一次重试，首发总共不超过 1 + LLM_RETRY_LIMIT 次。
 */
export const claudeProxyCompatibilityRetries = (error: unknown, body: ChatRequestBody): number | null => {
  const { httpStatus, notStarted, sends = 1 } = (error ?? {}) as RequestFailure;
  if (httpStatus !== 502 || !notStarted || !isClaudeProxyCompatibilityCandidate(body)) return null;
  return sends > LLM_RETRY_LIMIT ? null : LLM_RETRY_LIMIT - sends;
};

/**
 * Compatibility retry body for strict Claude relays:
 * - consolidate late system messages at the front;
 * - remove the three competing thinking dialects;
 * - keep tools and all user content intact.
 */
export const buildClaudeProxyCompatibilityBody = (body: ChatRequestBody): ChatRequestBody => {
  const next: ChatRequestBody = {
    ...body,
    messages: Array.isArray(body.messages) ? mergeSystemMessages(body.messages) : body.messages,
  };
  delete next.thinking;
  delete next.reasoning_effort;
  if (next.extra_body && typeof next.extra_body === 'object') {
    const extraBody = { ...next.extra_body };
    delete extraBody.thinking;
    if (Object.keys(extraBody).length) next.extra_body = extraBody;
    else delete next.extra_body;
  }
  return next;
};
