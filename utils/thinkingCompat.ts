/**
 * 思考参数的兼容处理：各代 Claude 的差异，以及接口不认思考参数时去掉重发。
 * 叶子文件：会打进 Worker bundle，不引用浏览器专属的东西。
 */

/** 用 adaptive + effort 控制思考的 Claude（4.6 及以后）；更早的只认 budget_tokens。 */
export const isAdaptiveThinkingClaude = (model: unknown): boolean =>
  /(?:opus|sonnet)[-.](?:4[-.][6-9]|[5-9])\b|(?:fable|mythos)[-.]5\b|haiku[-.]5[-.]5\b/i.test(String(model));

/** 不传 thinking 也会思考的 Claude（5 代及以后）。 */
const thinksByDefault = (model: unknown): boolean =>
  /(?:opus|sonnet)[-.][5-9]\b|(?:fable|mythos)[-.](?:5|preview)\b|haiku[-.]5[-.]5\b/i.test(String(model));

/** 默认只返回空思考块的 Claude（4.7 及以后），要思考摘要得写明 display。 */
const omitsThinkingText = (model: unknown): boolean =>
  thinksByDefault(model) || /opus[-.]4[-.][7-9]\b/i.test(String(model));

/**
 * Anthropic 原生请求的 thinking 字段：只要模型会思考，就一并要回思考摘要。display 只决定返回不返回，
 * 不改变生成内容和计费，所以不看心象开没开；存不存、显不显示由收到之后的各处决定。
 * 没有请求思考、模型默认又不思考时返回 undefined，不替用户打开。
 */
export const withThinkingSummary = (thinking: Record<string, unknown> | undefined, model: unknown): Record<string, unknown> | undefined => {
  if (!omitsThinkingText(model)) return thinking;
  if (thinking) return thinking.type === 'disabled' ? thinking : { ...thinking, display: 'summarized' };
  // 对这些模型，写明 adaptive 与不传 thinking 等价
  return thinksByDefault(model) ? { type: 'adaptive', display: 'summarized' } : undefined;
};

// ─── 接口不认思考参数时去掉重发 ───

const CARRIES_THINKING = /"(?:reasoning_effort|thinking)"\s*:/;
/** 400 / 422 是服务商在生成之前退回的，不计费，去掉参数重发不会扣两次。 */
const REJECTED_STATUSES = new Set([400, 422]);
/**
 * 报错里提到思考参数，或者只说「参数无效」、不说是哪一个（Google 的 Request contains an invalid argument）。
 * 不认 INVALID_ARGUMENT 这个状态名：Google 的密钥无效、内容超长也用它，那些去掉思考参数没有用。
 */
const MAY_BE_THINKING = /reasoning|thinking|effort|budget_tokens|display|contains an invalid argument/i;
/** 本次打开期间被退回过的组合，之后直接不带，免得每轮都先撞一次。不含密钥。 */
const rejected = new Set<string>();

/** 去掉请求体里的思考参数，OpenAI 兼容和 Anthropic 原生两种格式都认。历史消息里的思考块不动。 */
const stripThinkingParams = (body: Record<string, any>): Record<string, any> => {
  const { reasoning_effort: _effort, thinking: _thinking, ...next } = body;
  for (const [key, field] of [['extra_body', 'thinking'], ['output_config', 'effort']] as const) {
    if (next[key]?.[field] === undefined) continue;
    const { [field]: _removed, ...rest } = next[key];
    if (Object.keys(rest).length) next[key] = rest; else delete next[key];
  }
  return next;
};

/** 不是带思考参数的对话请求体时返回 null。 */
const parseThinkingBody = (url: string, body: string): { parsed: any; key: string } | null => {
  let parsed: any;
  try { parsed = JSON.parse(body); } catch { return null; /* 不是 JSON，原样发 */ }
  if (typeof parsed?.model !== 'string' || !Array.isArray(parsed.messages) || !(parsed.reasoning_effort || parsed.thinking)) return null;
  return { parsed, key: JSON.stringify([url.split('?')[0], parsed.model, parsed.reasoning_effort ?? parsed.output_config?.effort,
    parsed.thinking?.type, !!parsed.tools?.length]) };
};

/** 发一次对话请求；接口不认思考参数时，去掉这几个参数再发一次。其余失败原样交回。 */
export async function sendWithThinkingFallback(
  url: string,
  body: unknown,
  send: (body?: string) => Promise<Response>,
): Promise<Response> {
  if (typeof body !== 'string' || !CARRIES_THINKING.test(body)) return send();
  // 带图的请求体可能有十几 MiB，用得上时才解析，等回复期间不多留一份
  if (rejected.size) {
    const known = parseThinkingBody(url, body);
    if (known && rejected.has(known.key)) return send(JSON.stringify(stripThinkingParams(known.parsed)));
  }
  const response = await send();
  if (!REJECTED_STATUSES.has(response.status)) return response;
  const reason = await response.clone().text();
  const request = MAY_BE_THINKING.test(reason) ? parseThinkingBody(url, body) : null;
  if (!request) return response;
  const { parsed, key } = request;
  console.warn('[思考参数] 接口不接受，去掉后重发', {
    status: response.status, model: parsed.model, effort: parsed.reasoning_effort ?? parsed.output_config?.effort,
    thinking: parsed.thinking?.type, withTools: !!parsed.tools?.length, reason: reason.replace(/\s+/g, ' ').slice(0, 160),
  });
  const retried = await send(JSON.stringify(stripThinkingParams(parsed)));
  // 去掉之后能发出去，才说明问题出在这几个参数上
  if (retried.ok) rejected.add(key);
  return retried;
}

/** 只给测试用。 */
export const resetThinkingFallback = (): void => rejected.clear();
