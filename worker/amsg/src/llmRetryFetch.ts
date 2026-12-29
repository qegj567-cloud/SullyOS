/**
 * Worker 发出的对话请求在同一次触发里的短重试。规则（哪些状态码、隔多久、几次）在 utils/llmRetry.ts，
 * 和本机同一份；为什么云端这样分两段见 docs/amsg2-overview.md「失败后的重试」。
 *
 * 接在全局 fetch 外面：上游 amsg-server 调模型、情绪评估、Anthropic 原生地址都从这里出去，
 * 重试和等待都算在调用方原来的超时里，取消和超时的 signal 一到就不再发。
 */
import { sleep } from '../../../utils/abortSignal';
import { isAnthropicEndpoint, statusInOkBody } from '../../../utils/llmEndpoint';
import { LLM_RETRY_LIMIT, isOutOfQuota, llmRetryDelay } from '../../../utils/llmRetry';
import { isNotRetryable } from '../../../utils/requestFailure';
import { sseToJsonResponse, streamErrorToResponse } from '../../../utils/sseCompletion';

/** 一次触发的短重试约定与留痕，挂在上游每次触发独有的 scratch 上。 */
export interface FireLlmRetry {
  /** 定时类第二轮起每轮只发一次。 */
  singleTry: boolean;
  /** 自动重发之前的那几次失败，记账用。 */
  failed: Array<{ at: number; status: number }>;
  /** failed 里已经写进即时对话逐次调用记录的条数。 */
  recorded: number;
  /** 余额用完时服务商实际回的状态码（交给上游的换成了 402，见 asOutOfQuota），记账用。 */
  quotaStatus?: number;
}

type Send = typeof fetch & { __sullyLlmRetry?: boolean; __sullyAnthropic?: boolean };

/**
 * 正在发请求的是哪一次触发。同一个 isolate 会并发跑多条任务，所以它只在「拼请求体 → 调 fetch」
 * 这一段同步代码里有值：fetch 一进来就取走，没取走的在微任务里清掉，别的任务看不到。
 */
let sending: FireLlmRetry | 'once' | null = null;

/** send 同步段里发出的请求只发一次，不重试（定时类第二轮起的情绪评估）。 */
export function sendOnce<T>(send: () => T): T {
  sending = 'once';
  try { return send(); } finally { sending = null; }
}

export const getFireLlmRetry = (scratch: Record<string, unknown> | undefined): FireLlmRetry | undefined =>
  scratch?.llmRetry as FireLlmRetry | undefined;

/**
 * 登记这次触发，并让上游用这组消息发请求时能认出它来。上游在同一段同步代码里先 JSON.stringify
 * 请求体、再调 fetch，于是借第一条消息的 toJSON 登记：请求体里不多任何字段，也不用为了剥标记
 * 再拷一份大请求体（带图的一轮有十几 MB，Worker 内存经不起）。升级 amsg-server 时由
 * llmRetryFetch.test.ts 验证这个次序。
 */
export function trackFireLlm<T>(ctx: { scratch: Record<string, unknown>; task: { retryCount?: number } }, result: T): T {
  const messages = (result as { messages?: object[] } | null)?.messages;
  if (!Array.isArray(messages) || !messages.length) return result;
  const retry: FireLlmRetry = { singleTry: (ctx.task.retryCount ?? 0) > 0, failed: [], recorded: 0 };
  ctx.scratch.llmRetry = retry;
  const first = Object.defineProperty({ ...messages[0] }, 'toJSON', {
    value(this: object) {
      sending = retry;
      queueMicrotask(() => { if (sending === retry) sending = null; });
      return { ...this };
    },
  });
  return { ...result, messages: [first, ...messages.slice(1)] };
}

/** 200 里没有正文的 JSON 对象；正常回复、解析不了的都返回 null，由调用方照原样处理。 */
function parseNonCompletion(text: string): object | null {
  let data: any;
  try { data = JSON.parse(text); } catch { return null; /* 不是 JSON，由调用方按原样报 */ }
  return data && typeof data === 'object' && !data.choices?.length ? data : null;
}

/**
 * 余额用完时让上游按永久失败处理：它的永久名单认 402，不认 429、5xx 和 200 里的报错，
 * 原样交过去，定时类会隔几分钟再白发几次。真实状态码留在 statusText 里，正文不动。
 */
const asOutOfQuota = (response: Response, body: string, status: number): Response => new Response(body, {
  status: 402, statusText: `Payment Required (provider returned HTTP ${status})`, headers: response.headers,
});

/**
 * 读出失败的状态码和正文；正文读过一遍，换成一份调用方还能照常读的响应。body 只在失败时有。
 * 服务商没给出状态码的（200 里没写明，或转换层自己填的）status 为空，不短重试。
 */
async function readFailure(response: Response): Promise<{ response: Response; status?: number; body: string }> {
  let body: string;
  try {
    body = await response.text();
  } catch (error) {
    // Anthropic 原生地址在流里报错时，是读正文的途中抛出来的
    const failed = streamErrorToResponse(error);
    if (failed) {
      response = failed;
      body = await failed.clone().text();
    } else if (response.ok) {
      throw error;
    } else {
      console.warn('[amsg:llm-retry] 报错正文没读完，只按状态码处理', response.status, error);
      body = '';
    }
  }
  // 有的中转不管请求怎么写都返回流式数据，上游和情绪评估只会读整包 JSON：在这里换好，费用已经产生的回复才不会作废
  const assembled = response.ok ? sseToJsonResponse(body, response) : null;
  if (assembled) {
    response = assembled;
    body = await assembled.clone().text();
  }
  // 正文已经解压读完，不能再带着原来的编码和长度
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  const nonCompletion = response.ok ? parseNonCompletion(body) : null;
  return {
    response: new Response(body || null, { status: response.status, statusText: response.statusText, headers }),
    status: response.ok ? nonCompletion && statusInOkBody(nonCompletion) || undefined
      : isNotRetryable(response) ? undefined : response.status,
    body: response.ok && !nonCompletion ? '' : body,
  };
}

function isChatRequest(resource: RequestInfo | URL, init?: RequestInit): boolean {
  if (init?.method?.toUpperCase() !== 'POST' || typeof init.body !== 'string') return false;
  const url = resource instanceof Request ? resource.url : String(resource);
  return isAnthropicEndpoint(url) || /\/chat\/completions\/?(?:\?|$)/.test(url);
}

/** 包在 installAnthropicFetch 外面：重试看到的是换算好的状态码，每次重发都重新走一遍格式转换。 */
export function installLlmRetryFetch(): void {
  const send = globalThis.fetch as Send;
  if (send.__sullyLlmRetry) return;
  const retrying: Send = async (resource, init) => {
    const fire = sending === 'once' ? null : sending;
    const singleTry = sending === 'once' || fire?.singleTry;
    sending = null;
    // safeFetchJson 自己会重试，带着这个标记的不再叠一层
    const handled = (init as { __sullyRetryHandled?: boolean } | undefined)?.__sullyRetryHandled;
    if (handled || !(fire || isChatRequest(resource, init))) return send(resource, init);
    for (let retried = 0; ; retried++) {
      const startedAt = Date.now();
      const received = await send(resource, init);
      const { response, status, body } = await readFailure(received);
      if (fire && isOutOfQuota(body) && (response.ok || response.status === 429 || response.status >= 500)) {
        fire.quotaStatus = status ?? received.status;
        return asOutOfQuota(response, body, received.status);
      }
      if (!status || singleTry) return response;
      const at = Date.now();
      const delay = llmRetryDelay({ status, body, retried, elapsedMs: at - startedAt, retryAfter: response.headers.get('retry-after') });
      if (delay === null) return response;
      console.warn(`[amsg:llm-retry] 第 ${retried + 1} 次请求返回 ${status}，${delay} 毫秒后重试（${retried + 1}/${LLM_RETRY_LIMIT}）`);
      try {
        await sleep(delay, init?.signal);
      } catch {
        return response; // 等待期间被取消或到了总超时：不再发，照最后一次的真实失败收场
      }
      fire?.failed.push({ at, status });
    }
  };
  retrying.__sullyLlmRetry = true;
  retrying.__sullyAnthropic = send.__sullyAnthropic;
  globalThis.fetch = retrying;
}
