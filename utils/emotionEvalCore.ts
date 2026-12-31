/**
 * 云端情绪评估的共用内核：占位符还原 + 副 API 请求 + 失败文案（先打码后截断）。
 *
 * amsg worker 的即时对话路径吃的是前端 `buildEmotionEvalPrompt(..., includeContext=false, ...)`
 * 生成的模板，还原与请求逻辑必须跟模板约定**逐字同款**。报错文案里的 apiKey 一定要先打码
 * 再截断，否则副 API key 会随 push 带出去。
 *
 * 零浏览器 / 零 worker 运行时依赖（会被打进 amsg worker bundle）。
 */

import { isEmptyCompletionAtOutputLimit, outputLimitMessage, readFinishReason } from './outputLimit';
import { withReasoningEffort, type ReasoningEffort } from './reasoningEffort';

/**
 * 评估默认要的输出上限，本机和云端共用；用户填的怎么折算见 outputLimit.ts 的 taskMaxTokens，由前端算好再交上来。
 * 一定要带：部分中转不传 max_tokens 时默认很小，评估输出很长，会被截成半截 JSON。
 */
export const EMOTION_EVAL_DEFAULT_MAX_TOKENS = 8000;

/** 副 API 凭据（没单独配就是主 API 那一份）。 */
export interface EmotionEvalApi { baseUrl: string; apiKey: string; model: string; reasoningEffort?: ReasoningEffort; maxTokens?: number }

export const EMOTION_EVAL_SYSTEM_SLOT = '__EMOTION_EVAL_SYSTEM_PROMPT__';
export const EMOTION_EVAL_HISTORY_SLOT = '__EMOTION_EVAL_HISTORY__';

/** Trusted transport marker keeps the expected task ID even if the model omits its mandatory fields. */
export const tagHomeSecretEval = (raw: string, requestId?: string): string =>
  requestId && /^[\w-]+$/.test(requestId) ? `HOME_SECRET_REQUEST:${requestId}\n${raw}` : raw;
export const homeSecretEvalRequestId = (raw: string): string | undefined =>
  raw.match(/^HOME_SECRET_REQUEST:([\w-]+)\r?\n/)?.[1];

/** 单次评估请求的时限；副 API 卡住的话，主流程不该跟着一起被扣在这儿。 */
export const EMOTION_EVAL_TIMEOUT_MS = 120_000;
const EMOTION_EVAL_MAX_TIMEOUT_MS = 300_000;

/**
 * 输出上限调大了，时限按同样的比例放宽，最多 5 分钟：只放开上限的话，写得长的评估会改成超时失败。
 * 默认上限不放宽：评估没跑完时，同一个角色的下一条即时对话要排队等它（收尾 hook 占着同角色的串行位）。
 */
export const emotionEvalTimeoutMs = (maxTokens: number): number =>
  Math.min(EMOTION_EVAL_MAX_TIMEOUT_MS, Math.max(EMOTION_EVAL_TIMEOUT_MS,
    Math.round(EMOTION_EVAL_TIMEOUT_MS * maxTokens / EMOTION_EVAL_DEFAULT_MAX_TOKENS)));

/**
 * 消息 content → 一行文本。结构化分段（带图片的消息）拍平成「文字 [图片]」。
 * 与本地 buildEmotionEvalPrompt 的 recentLines 同款：用空格连接、空段丢掉。
 */
export const flattenEvalContent = (content: unknown): string => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part: any) => (part?.type === 'text'
        ? (part.text || '')
        : (part?.type === 'image_url' ? '[图片]' : '')))
      .filter(Boolean)
      .join(' ');
  }
  return '';
};

/**
 * 把模板里的两个占位符用本次请求的消息还原掉。
 *
 * - `messages[0]`（role=system）= 本地的 mainSystemPrompt
 * - `messages[1..]` = 本地的 cleanedApiMessages，拼成 `[用户]: …` / `[角色名]: …` / `[系统]: …`
 *
 * 用函数式 replacer：system prompt 和对话里出现 `$&`、`$1` 这类字符时，
 * String.replace 会把它们当成替换模式解析，评估看到的就不是原话了。
 */
export const restoreEvalPrompt = (
  template: string,
  chatMessages: Array<{ role: string; content: unknown }>,
  charName: string,
): string => {
  const messages = Array.isArray(chatMessages) ? chatMessages : [];
  let systemPromptText = '';
  let conversation = messages;
  if (messages.length > 0 && messages[0]?.role === 'system') {
    systemPromptText = flattenEvalContent(messages[0].content);
    conversation = messages.slice(1);
  }
  const recentLines = conversation
    .map((m) => {
      const role = m.role === 'user' ? '用户' : (m.role === 'assistant' ? charName : '系统');
      return `[${role}]: ${flattenEvalContent(m.content)}`;
    })
    .join('\n');
  return String(template)
    .replace(EMOTION_EVAL_SYSTEM_SLOT, () => systemPromptText)
    .replace(EMOTION_EVAL_HISTORY_SLOT, () => recentLines);
};

/** 报错正文最多带回这么长——够定位是限流还是鉴权就行，不是日志转发通道。 */
export const ERROR_SNIPPET_MAX = 120;

/**
 * 「先打码、后截断」的唯一出口：所有会随 push 出门的失败文案（HTTP 分支、catch 分支）
 * 都要过这里。打码在截断之前——先截的话，切口正好落在 key 中间时整串就查不到 key，
 * 半截凭据原样带出去。个别中转会把整个请求（含 Authorization 头）回显在错误页里。
 */
export const maskAndSnip = (text: string, apiKey: string): string => {
  let snippet = text.replace(/\s+/g, ' ').trim();
  if (apiKey && snippet.includes(apiKey)) snippet = snippet.split(apiKey).join('***');
  return snippet.slice(0, ERROR_SNIPPET_MAX);
};

/** 评估响应里供应商回报的 token 用量（只取标准入/出两个数）。 */
export interface EmotionEvalUsage {
  promptTokens?: number;
  completionTokens?: number;
}

/** 一次评估的结局：拿到原文，或者一句能给用户看的短失败原因。 */
export interface EmotionEvalOutcome {
  /** 评估模型的输出原文；没跑出来时为 null。 */
  raw: string | null;
  /** 没跑出来的原因（人话、一句话）；成功时为 null。 */
  error: string | null;
  /** 供应商回报的 token 用量；未返回或请求失败时为空。 */
  usage?: EmotionEvalUsage;
}

/**
 * 发一次评估请求并解析输出。promptContent 传 restoreEvalPrompt 还原好的整段。
 * 失败绝不抛：给一句已打码的短原因（它最终要走 push 出门，凭据绝不进 push 是红线）。
 */
export const requestEmotionEval = async (
  api: EmotionEvalApi,
  promptContent: string,
  timeoutMs?: number,
  signal?: AbortSignal,
): Promise<EmotionEvalOutcome> => {
  const maxTokens = api.maxTokens && api.maxTokens > 0 ? api.maxTokens : EMOTION_EVAL_DEFAULT_MAX_TOKENS;
  timeoutMs ??= emotionEvalTimeoutMs(maxTokens);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) return { raw: null, error: null };
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const baseUrl = String(api.baseUrl).replace(/\/+$/, '');
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${api.apiKey || 'sk-none'}`,
      },
      body: JSON.stringify(withReasoningEffort({
        model: api.model,
        messages: [{ role: 'user', content: promptContent }],
        temperature: 0.85,
        max_tokens: maxTokens,
        stream: false,
      }, api)),
      signal: controller.signal,
    });
    if (!res.ok) {
      // 正文可能是 HTML 错误页，提取标题摘要避免把原始标签弹进前台 Toast。
      let body = '';
      try { body = await res.text(); } catch { /* 读不出正文就只报状态码 */ }
      console.warn('[emotion-eval] 副 API 拒了这次评估（主流程不受影响）', res.status);
      const trimmedBody = body.trim();
      let cleanedBody = body;
      if (/^(?:<!doctype\s+html|<html\b|<head\b|<body\b|<title\b|<!--)/i.test(trimmedBody)) {
        const titleMatch = trimmedBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const title = titleMatch?.[1]?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        cleanedBody = title ? `HTML 错误页 (${title.slice(0, 80)})` : 'HTML 错误页';
      }
      const snippet = maskAndSnip(cleanedBody, api.apiKey);
      return { raw: null, error: `副 API HTTP ${res.status}${snippet ? `：${snippet}` : ''}` };
    }
    const data = await res.json() as any;
    const rawUsage = data?.usage;
    const promptTokens = typeof rawUsage?.prompt_tokens === 'number' && Number.isFinite(rawUsage.prompt_tokens)
      ? rawUsage.prompt_tokens : undefined;
    const completionTokens = typeof rawUsage?.completion_tokens === 'number' && Number.isFinite(rawUsage.completion_tokens)
      ? rawUsage.completion_tokens : undefined;
    const usage: EmotionEvalUsage | undefined = (promptTokens !== undefined || completionTokens !== undefined)
      ? {
        ...(promptTokens !== undefined ? { promptTokens } : {}),
        ...(completionTokens !== undefined ? { completionTokens } : {}),
      }
      : undefined;
    // 达到上限且没有正文：思考把额度用光了，reasoning_content 里是一段没写完的思考，
    // 不能拿它当评估结果去解析，直接按失败报。
    if (isEmptyCompletionAtOutputLimit(data)) {
      return { raw: null, error: outputLimitMessage(), ...(usage ? { usage } : {}) };
    }
    // 个别中转把全部输出塞进 reasoning_content 而 content 留空——与客户端
    // utils/emotionApply.ts 的 extractAssistantText 同一套兜底。
    const message = data?.choices?.[0]?.message;
    const raw = flattenEvalContent(message?.content)
      || (!message?.anthropic_thinking?.length && typeof message?.reasoning_content === 'string' ? message.reasoning_content : '');
    if (!raw.trim()) {
      return {
        raw: null,
        error: `评估模型没有输出内容（finish_reason: ${readFinishReason(data) ?? '?'}）`,
        ...(usage ? { usage } : {}),
      };
    }
    return { raw, error: null, ...(usage ? { usage } : {}) };
  } catch (error) {
    if (signal?.aborted) return { raw: null, error: null };
    console.warn('[emotion-eval] 评估失败（主流程不受影响）', error);
    // 只带异常名/消息，不带栈：这句要走 push 出门，短一点、也别把内部路径抖出去。
    // 异常消息同样过打码：fetch 异常一般不含请求头，但 URL 解析类错误会回显传入的
    // 地址，用户把 key 拼在 baseUrl 里时不打码就漏了。
    const reason = controller.signal.aborted
      ? `评估超时（${Math.round(timeoutMs / 1000)} 秒未返回）`
      : `评估请求发送失败：${maskAndSnip(error instanceof Error ? error.message : String(error), api.apiKey)}`;
    return { raw: null, error: reason };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
};
