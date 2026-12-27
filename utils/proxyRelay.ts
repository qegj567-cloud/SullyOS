/**
 * 经官方主代理的小请求（点单、小红书、网易云、搜索与笔记）改走中转。
 *
 * 大陆网络连 Cloudflare 时好时坏，中转的线路稳一些。接在全局 fetch 包装里（context/OSContext.tsx），
 * 按地址认功能，调用点不用改；用户换了自己的代理地址就认不出来，照旧直连。
 * 开关和令牌在「设置 → 大陆连接优化」，设计见 docs/amsg2-relay.md「其他联网功能」。
 */
import { ActiveMsgStore } from './activeMsgStore';
import { isRelayActive, relayProxyUrl } from './amsgRelay';
import type { RelayProxyFeature } from './relayFeatures';
import { DEFAULT_PROXY_WORKER } from './proxyWorker';
import { noteProxyRoute, type RelayFailureReason } from './proxyRelayAnalytics';

/** 等中转把结果拿回来的上限，只用在重发也没关系的请求上，到点改直连。 */
const RELAY_TIMEOUT_MS = 15_000;
/**
 * 例外：展开短链、小红书探活的调用方自己只等 10–12 秒，要早点放弃才来得及直连；
 * 抓网页在主代理上最长要 28 秒（worker/index.js 的 /fetch-webpage），太早掐断会白抓一遍；
 * 小红书笔记详情连着评论一起取，也比较慢。
 */
const TIMEOUT_BY_PATH: Record<string, number> = {
  '/expand-url': 6_000, '/api/health': 5_000, '/fetch-webpage': 40_000, '/api/get-feed-detail': 30_000,
};
/** 等本机配置的上限。 */
const CONFIG_WAIT_MS = 1_000;
/** 中转不通时先直连这么久，免得每个请求都白等一次。 */
const RELAY_PAUSE_MS = 5 * 60_000;
const RELAY_RATE_LIMIT_PAUSE_MS = 30_000;
/** 中转单个请求体上限 1 MB，按字符数粗略拦在一半。 */
const MAX_BODY_CHARS = 500_000;

const XHS_READ = /^\/api\/(?:health|check-login|search|list-feeds|get-feed-detail|user-profile)$/;
const NETEASE_WRITE = /^\/netease\/(?:captcha\/sent|login\/cellphone|logout|like|daily_signin)$/;
const SEARCH_WRITE = /^\/(?:notion\/pages|feishu\/bitable\/[^/]+\/[^/]+\/records)$/;

// 两家点单的只读工具：查门店、菜单、优惠券、订单，算价，预览订单。名字不认得的一律当成会下单
const READ_TOOL = /^(?:(?:delivery-)?(?:query|search|calculate)[A-Za-z-]*|previewOrder|mall-product-detail)$/;
const isReadOnlyMcp = (body: unknown): boolean => {
  try {
    const message = JSON.parse(body as string);
    return typeof message?.method === 'string' && (message.method !== 'tools/call' || READ_TOOL.test(message.params?.name));
  } catch { return false; }
};

/**
 * 功能 → 路径；replayable = 中转那边断在半路时能不能直连再发一次。
 * 下单、发评论、写笔记发两次就是两份，这类一律不自动重发。
 */
const ROUTES: { feature: RelayProxyFeature; path: RegExp; replayable: (path: string, body: unknown) => boolean }[] = [
  { feature: 'ordering', path: /^\/mcp\/(?:mcd|luckin)$/, replayable: (_path, body) => isReadOnlyMcp(body) },
  { feature: 'xhs', path: /^\/api\/[a-z-]+$/, replayable: path => XHS_READ.test(path) },
  { feature: 'music', path: /^\/netease\/[a-z_/]+$/, replayable: path => !NETEASE_WRITE.test(path) },
  { feature: 'search', path: /^\/(?:search|news|expand-url|fetch-webpage|(?:notion|feishu)\/[A-Za-z0-9/_-]+)$/, replayable: path => !SEARCH_WRITE.test(path) },
];

export interface ProxyRoute { feature: RelayProxyFeature; pathWithQuery: string; replayable: boolean; timeoutMs: number }

/** 这个请求是不是能走中转的那几类；不是返回 null。 */
export function matchProxyRoute(resource: unknown, init?: RequestInit): ProxyRoute | null {
  if (typeof resource !== 'string' || !resource.startsWith(`${DEFAULT_PROXY_WORKER}/`)) return null;
  const method = (init?.method || 'GET').toUpperCase();
  const body = init?.body;
  if (method !== 'GET' && method !== 'POST') return null;
  if (body != null && (typeof body !== 'string' || body.length > MAX_BODY_CHARS)) return null;
  const url = new URL(resource);
  const route = ROUTES.find(item => item.path.test(url.pathname));
  return route
    ? {
        feature: route.feature, pathWithQuery: url.pathname + url.search,
        replayable: method === 'GET' || route.replayable(url.pathname, body),
        timeoutMs: TIMEOUT_BY_PATH[url.pathname] ?? RELAY_TIMEOUT_MS,
      }
    : null;
}

// 只有这一个码表示请求可能已经送到主代理，其余都是中转没往外送就退回来的（infra/amsg-relay/relay.py 的 handle_proxy）
const MAYBE_SENT = 'upstream_interrupted';
const REASONS: Record<string, RelayFailureReason> = {
  invalid_token: '令牌失效', rate_limited: '限额', quota_exceeded: '限额',
  upstream_unreachable: '代理不通', [MAYBE_SENT]: '代理不通',
};

/** 有副作用的请求断在半路时抛这个。用 TypeError 是为了让报错日志照样归到「连接被掐断」。 */
const maybeSubmittedError = (cause?: unknown) =>
  Object.assign(new TypeError('中转线路断开，本次操作可能已提交，请先确认结果再重试'), { cause });

// 按令牌 + 功能分开停：抓一个慢网页超时，不该连累点单和音乐
const pausedUntil = new Map<string, number>();

const now = () => performance.now();

// 每次都读存盘的值，开关一关马上生效；本地库偶尔会挂住不回，等不到就直连，不拖住请求
const readConfig = () => Promise.race([
  ActiveMsgStore.getGlobalConfig().catch(() => null),
  new Promise<null>(resolve => { setTimeout(() => resolve(null), CONFIG_WAIT_MS); }),
]);

export function withProxyRelay(transport: typeof fetch): typeof fetch {
  return async (resource, init) => {
    const route = matchProxyRoute(resource, init);
    if (!route) return transport(resource, init);
    const { feature, replayable } = route;
    const config = await readConfig();
    const startedAt = now();

    if (!config?.relayFeatures?.[feature]) {
      try {
        const response = await transport(resource, init);
        noteProxyRoute(feature, '直连', now() - startedAt);
        return response;
      } catch (error) {
        if (!init?.signal?.aborted) noteProxyRoute(feature, '直连', now() - startedAt, '连不上');
        throw error;
      }
    }

    // 开着却没在走中转的（没填令牌、非官方渠道、刚失败过）不记进「直连」那一组，那是没开中转的人的对照
    const token = config.relayToken?.trim() || '';
    const pauseKey = `${token}|${feature}`;
    if (!isRelayActive(true, token) || Date.now() < (pausedUntil.get(pauseKey) ?? 0)) return transport(resource, init);
    const fail = (reason: RelayFailureReason, pauseMs = RELAY_PAUSE_MS) => {
      noteProxyRoute(feature, '中转', now() - startedAt, reason);
      pausedUntil.set(pauseKey, Date.now() + pauseMs);
    };

    const caller = init?.signal;
    caller?.throwIfAborted();
    const controller = new AbortController();
    caller?.addEventListener('abort', () => controller.abort(caller.reason), { once: true });
    let timedOut = false;
    const timer = replayable
      ? setTimeout(() => { timedOut = true; controller.abort(); }, route.timeoutMs)
      : undefined;
    let response: Response;
    try {
      response = await transport(relayProxyUrl(token, route.pathWithQuery), { ...init, signal: controller.signal });
      // 这几类都是一次返回的小响应。可以重发的先读完正文，断在半截也能改直连，不会把残缺的结果交出去
      if (replayable && response.body && !response.headers.has('X-Amsg-Relay-Error')) {
        response = new Response(await response.arrayBuffer(), response);
      }
    } catch (error) {
      if (caller?.aborted) {
        // 调用方自带的时限到了，也说明中转这条线卡住了；用户自己取消的不算
        if ((caller.reason as { name?: string } | undefined)?.name === 'TimeoutError') fail('超时');
        throw error;
      }
      fail(timedOut ? '超时' : '连不上');
      if (replayable) return transport(resource, init);
      throw maybeSubmittedError(error);
    } finally {
      clearTimeout(timer);
    }

    const code = response.headers.get('X-Amsg-Relay-Error');
    if (!code) {
      noteProxyRoute(feature, '中转', now() - startedAt);
      return response;
    }
    fail(REASONS[code] ?? '其他', code === 'rate_limited' ? RELAY_RATE_LIMIT_PAUSE_MS : RELAY_PAUSE_MS);
    if (code === MAYBE_SENT && !replayable) throw maybeSubmittedError();
    return transport(resource, init);
  };
}
