// 全局 fetch 拦截器（context/OSContext.tsx）抓到「请求压根没拿到响应」时，把浏览器那句
// 光秃秃的 `TypeError: Failed to fetch` 翻成一条能照着排查的日志。
//
// 为什么值得单开一份：
//   1. 浏览器出于安全，把「DNS 解析不了」「梯子把连接掐了」「扩展屏蔽了」「对方返回的
//      响应没有 CORS 头」这四件完全不同的事，统统报成同一句 Failed to fetch，不带任何
//      细节。用户把日志复制出来发到群里，信息量是零——这份文件的活就是把能补的旁证
//      （耗时、在线状态、是否跨域、Resource Timing 里那条记录）全补上，再给一句初判。
//   2. 其中最关键的一条旁证是「换 no-cors 再打一次这个域名」：no-cors 不做 CORS 校验，
//      只要网络路径通就会拿到一个 opaque 响应。它成功而原请求失败 ⇒ 网络没问题，是响应
//      头/CORS 的事（多半是对方挡在 Cloudflare 限流页或人机验证页后面）；它也失败 ⇒ 这台
//      设备到这个域名是真的不通，该去查梯子规则 / DNS / 防火墙 / 扩展。这一刀把排查范围
//      直接砍掉一半，是整份文件存在的理由。
//   3. 判定全是纯函数，能脱开浏览器单测；探测那部分把 fetch 当参数传进来，测试塞假的。
//
// ⚠️ 探测必须用**未被拦截的原生 fetch**（拦截器里的 originalFetch），否则探测自己失败会
// 再写一条日志，一条网络错误滚成一屏。

import type { SystemLog, SystemLogContext } from '../types';
import type { ApiCallMeta } from './apiCallLog';
import { cleanErrorStack, formatUnknownError } from './errorSelfCheck';
import {
    buildIdentityErrorAdvice,
    formatDiagnosticTimestamp,
    identifyApplicationErrorSource,
    identifyNetworkRequestSource,
    readCompactBuildString,
    redactRelayTokensInText,
    sanitizeUrlForLog,
    type ConfiguredEndpointSnapshot,
    type NetworkRequestIdentity,
} from './networkRequestSource';

/** 连接失败的粗分类。用于选那句初判，也用于决定要不要做 no-cors 复检。 */
export type FetchFailureKind =
    | 'aborted'             // 调用方主动取消（页面/组件卸载、用户点停）
    | 'timeout'             // AbortSignal.timeout() 到点掐的：连接挂住不返回，跟「被拒」是两回事
    | 'stream-interrupted'  // 已收到 HTTP 响应头，在读取正文或 SSE 流式传输中途断开
    | 'offline'             // navigator.onLine === false，浏览器自己知道没网
    | 'mixed-content'       // https 页面打 http 地址，被浏览器直接拦
    | 'bad-url'             // 地址本身就不合法（拼错、少了协议头）
    | 'blocked'             // 拿不到响应：代理/DNS/扩展/CORS 四选一，靠复检再分
    | 'unknown';

export interface ReceivedResponseHeadersInfo {
    status: number;
    headersMs: number;
    contentType?: string;
    streamUpgraded?: boolean;
}

export interface FetchFailureContext {
    url: string;
    /** 请求方法，取不到按 GET 记。 */
    method?: string;
    /** 从发起到抛错的毫秒数。 */
    durationMs?: number;
    error?: unknown;
    /** 以下三项默认读全局，测试里显式传。 */
    online?: boolean;
    pageOrigin?: string;
    pageProtocol?: string;
    /** 只含体积/结构，不含消息正文；用于比较“同 API、不同功能”的请求差异。 */
    requestSummary?: FetchRequestSummary;
    /** 调用方显式标注的用途，例如“剧情见面生成”。 */
    requestPurpose?: string;
    /** 调用方显式传入的完整归属（`__sullyMeta`）。 */
    explicitMeta?: ApiCallMeta;
    /** 发起时刻的前台界面快照（无显式归属时作参考）。 */
    ambientMeta?: ApiCallMeta;
    /** 识别出的具体功能来源（模块、转发链路、配置归属、模型名等）。 */
    identity?: NetworkRequestIdentity;
    /** 发起时与报错时的页面可见性，以及期间是否进入过后台/锁屏。 */
    visibilityAtStart?: string;
    visibilityAtEnd?: string;
    backgroundedDuringRequest?: boolean;
    /** 精简调用栈线索。 */
    caller?: string;
    /** 若请求在拿到响应头后、读取响应体/流中途才抛错，传入当时已收到的响应头信息。 */
    responseHeadersReceived?: ReceivedResponseHeadersInfo;
    /** 同一 method + URL 在本页面生命周期内最近一次成功读完整个响应正文的记录。 */
    recentSuccessfulSameRequest?: { timestamp: number; status: number };
}

export interface FetchRequestSummary {
    bodyBytes: number;
    messageCount?: number;
    contentChars?: number;
    lastMessageRole?: string;
    stream?: boolean;
    optionalParams?: string[];
}

const utf8ByteLength = (value: string): number => {
    try {
        if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(value).byteLength;
    } catch { /* fall through */ }
    return value.length;
};

/**
 * 提取 chat/completions 请求的安全结构摘要。绝不把 prompt、API key 或角色正文写进日志。
 * 这组旁证专门回答“同一个 API 为什么陪伴能出、剧情不能出”：两边 URL 相同不代表
 * 请求相同，剧情常见差异是更大的 messages、assistant 预填充和额外采样参数。
 */
export const summarizeFetchRequestBody = (body: unknown): FetchRequestSummary | undefined => {
    if (typeof body !== 'string') return undefined;
    const summary: FetchRequestSummary = { bodyBytes: utf8ByteLength(body) };
    try {
        const parsed = JSON.parse(body);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return summary;
        if (Array.isArray(parsed.messages)) {
            summary.messageCount = parsed.messages.length;
            summary.contentChars = parsed.messages.reduce((total: number, message: any) => {
                const content = message?.content;
                if (typeof content === 'string') return total + content.length;
                if (content == null) return total;
                try { return total + JSON.stringify(content).length; } catch { return total; }
            }, 0);
            const lastRole = parsed.messages.at(-1)?.role;
            if (typeof lastRole === 'string') summary.lastMessageRole = lastRole;
        }
        if (typeof parsed.stream === 'boolean') summary.stream = parsed.stream;
        const optionalParams = ['top_p', 'frequency_penalty', 'presence_penalty', 'reasoning_effort', 'tools']
            .filter(key => parsed[key] !== undefined);
        if (optionalParams.length > 0) summary.optionalParams = optionalParams;
    } catch { /* 非 JSON 只记录字节数 */ }
    return summary;
};

const readError = (error: unknown): { name: string; message: string; cause?: string } => {
    const extractCause = (val: unknown): string | undefined => {
        if (!val || typeof val !== 'object') return undefined;
        const c = (val as { cause?: unknown }).cause;
        if (c == null) return undefined;
        const formatted = formatUnknownError(c, '');
        return formatted || undefined;
    };
    if (error instanceof Error) {
        const name = error.name || 'Error';
        const baseMsg = error.message?.trim() || '';
        const cause = extractCause(error);
        const message = baseMsg
            ? (cause && !baseMsg.includes(cause) ? `${baseMsg} (cause: ${cause})` : baseMsg)
            : (cause ? `${name} (cause: ${cause})` : name);
        return { name, message, ...(cause ? { cause } : {}) };
    }
    if (error && typeof error === 'object') {
        const anyErr = error as { name?: unknown; message?: unknown };
        const name = typeof anyErr.name === 'string' && anyErr.name.trim() ? anyErr.name.trim() : 'Error';
        const formatted = formatUnknownError(error, '');
        const cause = extractCause(error);
        return {
            name,
            message: formatted || name,
            ...(cause ? { cause } : {}),
        };
    }
    return { name: 'Error', message: String(error ?? '') };
};

/**
 * 各家浏览器对「连不上」的说法不一样，漏认一种就会掉进 unknown：
 * Chrome/Edge 是 Failed to fetch，Safari 是 Load failed，Firefox 是
 * NetworkError when attempting to fetch resource。
 */
const looksLikeNetworkError = (message: string) => (
    /failed to fetch/i.test(message)
    || /load failed/i.test(message)
    || /networkerror/i.test(message)
    || /network request failed/i.test(message)
);

/** 把 URL 拆成 origin/host，拆不动（相对路径、拼错）时用当前页面兜底。 */
export const parseTargetUrl = (url: string, base?: string): { ok: boolean; origin: string; host: string; protocol: string; href: string } => {
    try {
        const parsed = new URL(url, base || (typeof location !== 'undefined' ? location.href : undefined));
        return { ok: true, origin: parsed.origin, host: parsed.host, protocol: parsed.protocol, href: parsed.href };
    } catch {
        return { ok: false, origin: '', host: '', protocol: '', href: url };
    }
};

/** http://localhost / 127.0.0.1 在 Chrome 里算可信来源，不当混合内容拦；Firefox 会拦。 */
const isLoopbackHost = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);

/**
 * 读响应正文时抛的错，按调用方有没有中止来认。演示模式的响应由脚本造的流拼成，中止后 Chrome 的 Response.text()
 * 抛 TypeError: Failed to fetch、不是中止原因，照原样归类会把用户点的停止报成「传输中途断开」。
 */
export const bodyReadError = (error: unknown, signal: AbortSignal | null | undefined): unknown =>
    signal?.aborted && !(error as any)?.__sullyUpstreamStreamError ? signal.reason : error;

export const classifyFetchFailure = (ctx: FetchFailureContext): FetchFailureKind => {
    const { name, message } = readError(ctx.error);
    // AbortSignal.timeout() 抛的是 TimeoutError（"signal timed out"），跟用户/组件主动
    // abort 抛的 AbortError 不是一回事：前者说明连接挂住了，必须继续往下查；后者到此为止。
    // 先按 TimeoutError 判，再判 AbortError——顺序反了会把超时吞进「主动取消」。
    const isTimeout = name === 'TimeoutError' || /timed?\s?out|timeout/i.test(message);
    if (!isTimeout && (name === 'AbortError' || /aborted|abort/i.test(message))) return 'aborted';

    // 已经拿到 HTTP 响应头、在读取正文或 SSE 流式传输中途抛错：说明 DNS、握手和 CORS
    // 响应头都已经过了，不能再混进 blocked 让人去查 DNS 或跨域头。
    if (ctx.responseHeadersReceived) return 'stream-interrupted';
    if (isTimeout) return 'timeout';

    const target = parseTargetUrl(ctx.url);
    if (!target.ok) return 'bad-url';

    const pageProtocol = ctx.pageProtocol ?? (typeof location !== 'undefined' ? location.protocol : '');
    if (pageProtocol === 'https:' && target.protocol === 'http:' && !isLoopbackHost(target.host)) return 'mixed-content';

    const online = ctx.online ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
    if (online === false) return 'offline';

    if (looksLikeNetworkError(message) || name === 'TypeError') return 'blocked';
    return 'unknown';
};

/** 每种分类给一句「现在能确定什么」+ 一行「可能是什么」。 */
const VERDICTS: Record<FetchFailureKind, { verdict: string; causes: string }> = {
    aborted: {
        verdict: '请求被主动取消（页面/组件已卸载，或由调用方撤销）。',
        causes: '中途离开了页面 · 手动点击了停止',
    },
    timeout: {
        verdict: '请求超时：在截止时间前未完成。仅凭超时无法判断是连接、上游处理还是响应传输阶段。',
        causes: '网络代理工具已接受连接但上游无响应 · 该域名未走代理、直连被拦截丢包 · 解析到的 IP 不可达 · 对方服务器无响应',
    },
    'stream-interrupted': {
        verdict: '已收到服务端响应头，但在读取响应正文或流式传输途中连接断开（DNS、跨域头和初始握手均已通过）。',
        causes: '上游生成耗时过长，被网关/中转因空闲断开 · 流式传输中途网络或代理抖动 · 请求期间切换至后台/锁屏，被系统中断连接 · 上游提前关闭了流',
    },
    offline: {
        verdict: '浏览器报告当前离线，请求未发出。',
        causes: '网络已断开 · 网络代理工具刚切换或已断开 · 设备处于飞行模式',
    },
    'mixed-content': {
        verdict: 'https 页面请求 http 地址，被浏览器的混合内容策略拦截，请求未发出。',
        causes: '地址缺少 s（http:// 应为 https://） · 自建服务未配置证书',
    },
    'bad-url': {
        verdict: '该地址不是合法 URL，请求未发出。',
        causes: '地址填写有误/缺少 https:// · 复制时混入了空格或中文引号',
    },
    blocked: {
        verdict: '浏览器没有向页面提供可读取的响应；可能是连接失败，也可能已收到响应但被 CORS 拦截，暂时无法确定。',
        causes: '网络代理工具断开了该域名的连接 · DNS 无法解析 · 被浏览器扩展（广告拦截/隐私盾/脚本管理器）屏蔽 · 对方返回了不带 CORS 头的页面（限流、人机验证、网关报错）',
    },
    unknown: {
        verdict: '请求失败，且不符合已知的几种失败形态。',
        causes: '请查看下方的错误原文',
    },
};

// 安装包里没有浏览器和扩展，这几类换成对得上的说法。
const PACKAGED_APP_VERDICTS: Partial<Record<FetchFailureKind, { verdict: string; causes: string }>> = {
    // 写成纯字面量：顶层展开 VERDICTS 会让 esbuild 摇不掉这两张表，把它们打进 amsg Worker
    offline: {
        verdict: '系统报告当前离线，请求未发出。',
        causes: '网络已断开 · 网络代理工具刚切换或已断开 · 设备处于飞行模式',
    },
    'mixed-content': {
        verdict: 'https 页面请求 http 地址，被系统的混合内容策略拦截，请求未发出。',
        causes: '地址缺少 s（http:// 应为 https://） · 自建服务未配置证书',
    },
    blocked: {
        verdict: '系统没有向应用提供可读取的响应；可能是连接失败，也可能已收到响应但被 CORS 拦截，暂时无法确定。',
        causes: '网络代理工具断开了该域名的连接 · DNS 无法解析 · 对方返回了不带 CORS 头的页面（限流、人机验证、网关报错）',
    },
};

const formatVisibilityLabel = (state?: string): string => {
    if (state === 'hidden') return '后台/锁屏(hidden)';
    if (state === 'visible') return '前台(visible)';
    return state || '未知';
};

/**
 * 生成写进 `SystemLog.message` 的单行摘要：不用点开 detail 也能一眼看出「哪个接口、什么动作、为什么失败」。
 */
export const formatFetchFailureHeadline = (ctx: FetchFailureContext): string => {
    const { message } = readError(ctx.error);
    const kind = classifyFetchFailure(ctx);
    const method = (ctx.method || 'GET').toUpperCase();
    const safeUrl = sanitizeUrlForLog(ctx.url);
    const parsed = parseTargetUrl(safeUrl);
    let compactTarget = safeUrl;
    if (parsed.ok) {
        try {
            const u = new URL(parsed.href);
            compactTarget = ctx.identity?.via === 'amsg-relay' && ctx.identity.upstreamTarget
                ? `中转→${ctx.identity.upstreamTarget}${u.pathname.replace(/^\/t\/<redacted>\/[^/]+/, '') || '/'}`
                : `${u.host}${u.pathname}`;
        } catch {
            compactTarget = parsed.host || safeUrl;
        }
    }
    const kindLabel: Record<FetchFailureKind, string> = {
        aborted: '已取消',
        timeout: '超时',
        'stream-interrupted': `流式读取中断(HTTP ${ctx.responseHeadersReceived?.status ?? 200})`,
        offline: '当前离线',
        'mixed-content': '混合内容拦截',
        'bad-url': '地址格式错误',
        blocked: '连接/跨域失败',
        unknown: '请求异常',
    };
    const dur = typeof ctx.durationMs === 'number' ? ` · ${ctx.durationMs}ms` : '';
    const bgTag = ctx.backgroundedDuringRequest && kind !== 'aborted' ? ' · 期间曾切换至后台' : '';
    const rawMsg = redactRelayTokensInText(message || 'Fetch Failed');
    return `${method} ${compactTarget} ${kindLabel[kind]}: ${rawMsg}${dur}${bgTag}`;
};

/**
 * Resource Timing 里那条记录能补两个关键旁证：到底有没有收到响应状态码、传了多少字节。
 *
 * ⚠️ 必须按发起时刻筛。getEntriesByName() 捞的是整个页面生命周期内打过这个地址的**全部**
 * 记录，而像 /client-state 这种反复请求的端点，timeline 里一直躺着早先成功那次的 200。
 * 偏偏「连接压根没建立」的失败什么都不会往 timeline 里写——于是不筛的话，越是老用户、
 * 越是之前一直用得好好的地址，越会拿到一条陈旧的成功记录，并据此打出「对方其实回了 200，
 * 是被 CORS 拦的」，跟同一条日志里的耗时线索和 no-cors 复检结论正面打架。
 *
 * startedAt 用 performance.now() 的基准（跟 entry.startTime 同一条时间轴，不能换成
 * Date.now()）。取不到就整段不出——宁可少说一句，也不能说反。
 */
export const readResourceTimingHint = (
    href: string,
    opts: { startedAt: number; perf?: { getEntriesByName?: (name: string, type?: string) => any[] }; isPackagedApp?: boolean },
): string => {
    const { startedAt } = opts;
    if (!Number.isFinite(startedAt)) return '';
    const target = opts.perf ?? (typeof performance !== 'undefined' ? (performance as any) : undefined);
    if (!target?.getEntriesByName) return '';
    let entries: any[] = [];
    try {
        entries = target.getEntriesByName(href, 'resource') || [];
    } catch {
        return '';
    }
    const entry = entries
        .filter(item => typeof item?.startTime === 'number' && item.startTime >= startedAt)
        .pop();
    if (!entry) return `Resource Timing: 未找到此请求的记录；无法据此判断连接是否建立，或响应是否被${opts.isPackagedApp ? '系统' : '浏览器'}隐藏。`;
    // 跨域资源拿不到 Timing-Allow-Origin 授权时，规范要求把 responseStatus、transferSize、
    // 各阶段时间戳统统置 0。这时候「transferSize=0」的意思是「没授权看」，不是「一个字节都
    // 没传」——照字面读会得出跟事实相反的结论，所以这些字段整个不印，改成一句说明。
    // responseStart 是判断有没有授权最稳的探针：它比 responseStatus 老得多，Safari 也有。
    const timingAllowed = (typeof entry.responseStart === 'number' && entry.responseStart > 0)
        || (typeof entry.responseStatus === 'number' && entry.responseStatus > 0);
    const parts: string[] = [];
    if (timingAllowed) {
        if (typeof entry.responseStatus === 'number' && entry.responseStatus > 0) {
            parts.push(`responseStatus=${entry.responseStatus}`);
        }
        if (typeof entry.transferSize === 'number') parts.push(`transferSize=${entry.transferSize}`);
    }
    if (typeof entry.duration === 'number') parts.push(`duration=${Math.round(entry.duration)}ms`);
    let note = '';
    if (timingAllowed && typeof entry.responseStatus === 'number' && entry.responseStatus > 0) {
        note = ` → 对方实际已返回 HTTP ${entry.responseStatus}，是响应被 CORS 拦截，并非网络不通`;
    } else if (!timingAllowed) {
        note = '（对方未提供 Timing-Allow-Origin，无法查看状态码和字节数，仅耗时可信）';
    }
    return `Resource Timing: ${parts.join(', ') || '有记录'}${note}`;
};

/**
 * 耗时只能帮助缩小范围，不能区分 DNS、握手、上游处理和响应 CORS 检查。
 */
export const readStallHint = (durationMs?: number, kind?: FetchFailureKind, isPackagedApp = false): string => {
    if (typeof durationMs !== 'number' || !Number.isFinite(durationMs)) return '';
    if (kind && kind !== 'blocked' && kind !== 'timeout' && kind !== 'unknown') return '';
    if (durationMs >= 5000) {
        return `耗时线索: ${(durationMs / 1000).toFixed(1)}s 后失败，可能涉及代理/连接等待、上游处理或传输中断；也可能是较晚返回的响应被 CORS 拦截，不能仅凭耗时确定失败阶段。`;
    }
    if (durationMs <= 300) {
        return `耗时线索: ${Math.round(durationMs)}ms 后失败，${isPackagedApp ? '可能是快速的 CORS 拒绝或 DNS/代理失败' : '可能是快速的 CORS 拒绝、DNS/代理失败或扩展拦截'}；不能仅凭耗时认定请求未发出。`;
    }
    return '';
};

/**
 * 拼出写进调试终端 detail 的那一段。同步、无副作用——no-cors 复检结论由
 * describeReachabilityProbe() 单独产出，异步补到这段后面。
 */
export const buildFetchFailureDetail = (
    ctx: FetchFailureContext,
    opts: { startedAt: number; perf?: { getEntriesByName?: (name: string, type?: string) => any[] }; now?: number; isPackagedApp?: boolean },
): string => {
    const inApp = Boolean(opts.isPackagedApp);
    const verdicts = inApp ? { ...VERDICTS, ...PACKAGED_APP_VERDICTS } : VERDICTS;
    const { name, message } = readError(ctx.error);
    const kind = classifyFetchFailure(ctx);
    const target = parseTargetUrl(ctx.url);
    const safeUrl = sanitizeUrlForLog(ctx.url);
    const pageOrigin = ctx.pageOrigin ?? (typeof location !== 'undefined' ? location.origin : '');
    const online = ctx.online ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
    const method = (ctx.method || 'GET').toUpperCase();
    const id = ctx.identity;

    const lines: string[] = [];
    if (id?.source) lines.push(`模块来源: ${id.source}`);
    if (id?.operation && id.operation !== id.source) lines.push(`具体操作: ${id.operation}`);
    if (id?.configSource) lines.push(`配置归属: ${id.configSource}`);
    if (id?.via && id.via !== 'direct' && id.via !== 'same-origin') {
        const viaLabel = id.via === 'amsg-relay'
            ? '主动消息 2.0 大陆中转 (amsg-relay)'
            : id.via === 'proxy-worker'
                ? 'SullyOS 网络代理 Worker'
                : 'MCP 代理转发';
        lines.push(`转发链路: ${viaLabel}${id.upstreamTarget ? ` → ${id.upstreamTarget}` : ''}`);
    }
    if (id?.model) lines.push(`请求模型: ${id.model}`);

    lines.push(`URL: ${safeUrl}`);
    const durationText = typeof ctx.durationMs === 'number' ? ` · 失败于 ${ctx.durationMs}ms` : '';
    lines.push(`请求: ${method}${durationText}`);
    const safeErrText = redactRelayTokensInText(message);
    const errLine = !safeErrText || safeErrText === name
        ? name
        : (safeErrText.startsWith(`${name}:`) ? safeErrText : `${name}: ${safeErrText}`);
    lines.push(`错误: ${errLine}`);
    if (ctx.responseHeadersReceived) {
        const hdr = ctx.responseHeadersReceived;
        const ctText = hdr.contentType ? ` (${hdr.contentType})` : '';
        const upgText = hdr.streamUpgraded ? ' · 透明流式升级传输' : '';
        lines.push(`响应阶段: 已于 ${hdr.headersMs}ms 收到 HTTP ${hdr.status} 响应头${ctText}${upgText}，读取响应正文途中中断`);
    }
    if (target.ok) {
        const crossOrigin = pageOrigin && target.origin !== pageOrigin;
        lines.push(`目标域名: ${target.host}${crossOrigin ? '（跨域请求，受 CORS 约束）' : '（同源）'}`);
    }
    if (pageOrigin) lines.push(`本页来源: ${pageOrigin}`);
    lines.push(`${inApp ? '系统' : '浏览器'}联网状态: ${online === false ? '离线' : '在线'}`);

    const wasBackgrounded = Boolean(
        ctx.backgroundedDuringRequest
        || ctx.visibilityAtStart === 'hidden'
        || ctx.visibilityAtEnd === 'hidden',
    );
    if (wasBackgrounded) {
        const visRange = (ctx.visibilityAtStart || ctx.visibilityAtEnd)
            ? `（发起时${formatVisibilityLabel(ctx.visibilityAtStart)} → 结束时${formatVisibilityLabel(ctx.visibilityAtEnd)}）`
            : '';
        lines.push(`页面状态: 请求期间进入过后台/锁屏${visRange} → ${inApp ? '系统常会在应用进入后台时' : '移动端浏览器（尤其 iOS Safari/PWA）常会在后台'}挂起或中断进行中的网络连接`);
    } else if (ctx.visibilityAtStart || ctx.visibilityAtEnd) {
        lines.push(`页面状态: 全程前台 (${ctx.visibilityAtStart || 'visible'} → ${ctx.visibilityAtEnd || 'visible'})`);
    }

    const purpose = ctx.requestPurpose || ctx.explicitMeta?.purpose;
    if (purpose) lines.push(`调用用途: ${purpose}`);
    if (ctx.explicitMeta && (ctx.explicitMeta.appName || ctx.explicitMeta.charName)) {
        const parts = [
            ctx.explicitMeta.appName ? `App=${ctx.explicitMeta.appName}` : '',
            ctx.explicitMeta.charName ? `角色=${ctx.explicitMeta.charName}` : '',
        ].filter(Boolean);
        lines.push(`调用归属: ${parts.join(' · ')}（调用点显式标记）`);
    } else if (ctx.ambientMeta && (ctx.ambientMeta.appName || ctx.ambientMeta.charName)) {
        const parts = [
            ctx.ambientMeta.appName ? `界面=${ctx.ambientMeta.appName}` : '',
            ctx.ambientMeta.charName ? `当前角色=${ctx.ambientMeta.charName}` : '',
        ].filter(Boolean);
        lines.push(`当时前台状态: ${parts.join(' · ')}（未显式传归属，可能是后台自动任务）`);
    }
    if (ctx.caller) {
        lines.push(`调用入口: ${ctx.caller}`);
    }

    if (ctx.requestSummary) {
        const requestParts = [`${ctx.requestSummary.bodyBytes} bytes`];
        if (typeof ctx.requestSummary.messageCount === 'number') requestParts.push(`messages=${ctx.requestSummary.messageCount}`);
        if (typeof ctx.requestSummary.contentChars === 'number') requestParts.push(`消息内容=${ctx.requestSummary.contentChars} 字符`);
        if (typeof ctx.requestSummary.lastMessageRole) requestParts.push(`末条 role=${ctx.requestSummary.lastMessageRole}`);
        if (typeof ctx.requestSummary.stream === 'boolean') requestParts.push(`stream=${ctx.requestSummary.stream}`);
        lines.push(`请求体摘要: ${requestParts.join(' · ')}`);
        if (ctx.requestSummary.optionalParams?.length) {
            lines.push(`额外参数: ${ctx.requestSummary.optionalParams.join(', ')}`);
        }
    }
    if (!ctx.responseHeadersReceived) {
        const timing = readResourceTimingHint(target.href, { startedAt: opts.startedAt, perf: opts.perf, isPackagedApp: inApp });
        if (timing) lines.push(timing);
    }
    const stall = readStallHint(ctx.durationMs, kind, inApp);
    if (stall) lines.push(stall);
    const now = opts.now ?? Date.now();
    const recentSuccess = ctx.recentSuccessfulSameRequest;
    const successAgeMs = recentSuccess ? now - recentSuccess.timestamp : Number.POSITIVE_INFINITY;
    const hasRecentSameRequestSuccess = kind === 'blocked'
        && successAgeMs >= 0
        && successAgeMs <= 10 * 60 * 1000;
    if (hasRecentSameRequestSuccess && recentSuccess) {
        const ageSeconds = Math.max(1, Math.round(successAgeMs / 1000));
        lines.push(`同接口对照: ${ageSeconds} 秒前，同一个 ${method} 已成功返回 HTTP ${recentSuccess.status}`);
        lines.push('初判: 同一接口刚刚成功过，基本排除域名整体不可达、DNS 错误或代理拦截整个域名；此失败为当前请求/响应所特有。');
        if (purpose === '剧情见面生成') {
            lines.push('更可能原因: 剧情上下文或请求体更大 · 服务商不接受末条 assistant 预填充或额外参数 · 上游生成/流式传输中途断开 · 上游错误页缺少 CORS 响应头');
        } else {
            lines.push('更可能原因: 当前请求体或响应与刚才成功的请求不同 · 上游限流或临时故障 · 生成/传输中途断开 · 上游错误页缺少 CORS 响应头');
        }
    } else if (kind === 'blocked' && wasBackgrounded) {
        lines.push(`初判: 请求期间页面进入过后台或锁屏，${inApp ? '系统' : '移动端浏览器'}很可能直接挂起并切断了此连接；其次才是代理/跨域问题。`);
        lines.push(`可能原因: 切换至后台/锁屏导致${inApp ? '系统' : '浏览器'}中断连接（优先保持前台重试一次） · ${verdicts.blocked.causes}`);
    } else {
        lines.push(`初判: ${verdicts[kind].verdict}`);
        lines.push(`可能原因: ${verdicts[kind].causes}`);
    }
    if (id?.impactHint) {
        lines.push(`影响范围: ${id.impactHint}`);
    }
    return lines.join('\n');
};

// ─── no-cors 连通性复检 ───

export type ReachabilityVerdict = 'reachable' | 'unreachable' | 'timeout' | 'cooldown' | 'skipped';

/**
 * 只有「拿不到响应」和「超时」两类值得复检：
 * 主动取消 / 混合内容 / 地址非法 / 离线 都已经有确定结论，再打一次纯属浪费。
 */
export const shouldProbeReachability = (kind: FetchFailureKind): boolean => (
    kind === 'blocked' || kind === 'timeout' || kind === 'unknown'
);

/** 同一个域名 30s 内只复检一次，避免一串请求同时炸时打出一片探测流量。 */
const probeCooldown = new Map<string, number>();
const PROBE_COOLDOWN_MS = 30_000;

export const resetReachabilityProbeCooldown = () => probeCooldown.clear();

/**
 * 用 no-cors 打一次目标域名的根路径，只为回答一个问题：这台设备到底能不能碰到这个域名。
 *
 * - 打根路径而不是原地址：原地址可能是有副作用的接口（下单、发消息），复检不该顺手触发它；
 *   而 DNS / 梯子 / 防火墙 / 扩展这几层拦的都是整个域名，打根路径一样能测出来。
 * - no-cors 拿到的是 opaque 响应，读不出状态码——但「拿到了」本身就是结论。
 */
export const probeOriginReachability = async (
    url: string,
    fetchImpl: typeof fetch,
    opts?: { timeoutMs?: number; now?: () => number },
): Promise<ReachabilityVerdict> => {
    const target = parseTargetUrl(url);
    if (!target.ok || !target.origin || target.origin === 'null') return 'skipped';

    const now = opts?.now ?? (() => Date.now());
    const last = probeCooldown.get(target.origin);
    const at = now();
    if (typeof last === 'number' && at - last < PROBE_COOLDOWN_MS) return 'cooldown';
    probeCooldown.set(target.origin, at);

    const timeoutMs = opts?.timeoutMs ?? 6000;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
    try {
        await fetchImpl(`${target.origin}/`, {
            method: 'GET',
            mode: 'no-cors',
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'follow',
            signal: controller?.signal,
        });
        return 'reachable';
    } catch (e) {
        const { name } = readError(e);
        return name === 'AbortError' ? 'timeout' : 'unreachable';
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }
};

/** 把复检结论翻成给人看的一句话 + 下一步该往哪查。 */
export const describeReachabilityProbe = (verdict: ReachabilityVerdict, host: string, method = 'GET', isPackagedApp = false): string => {
    const who = host || '该域名';
    switch (verdict) {
        case 'reachable':
            return `连通性复检: no-cors 直连 ${who} 成功 → 仅能确认该域名当前可达，无法确认原文件或接口可用；原 ${method.toUpperCase()} 可能被网关关闭、链接失效，或因响应缺少 CORS 头而被${isPackagedApp ? '系统' : '浏览器'}拦截。`
                + (method.toUpperCase() === 'POST' ? '上游若已开始生成，即使页面显示失败也可能计费；请先核对服务商日志，请勿连续重发。' : '资源加载失败不等于生成失败；请检查原资源链接的有效期及响应头。');
        case 'unreachable':
            return `连通性复检: no-cors 直连 ${who} 同样失败 → 此设备确实无法连接 ${who}。请依次检查：网络代理工具的分流规则（将该域名加入代理）、DNS、${isPackagedApp ? '' : '浏览器扩展（广告拦截/隐私盾）、'}系统或路由器防火墙。`;
        case 'timeout':
            return `连通性复检: no-cors 直连 ${who} 超时（连接未返回）→ 很可能是代理/网关未转发连接，或对方正被限速。建议优先更换网络代理工具的节点后重试。`;
        case 'cooldown':
            return `连通性复检: 30 秒内已对 ${who} 检测过，结论请查看此前的一条日志（同一次故障产生多条日志，复检结果相同）。`;
        default:
            return '';
    }
};

/** 网络自查步骤；only 登记只在网页版（web）或只在安装包（app）里做得到的几步。 */
const NETWORK_SELF_CHECK_STEPS: readonly { text: string; only?: 'web' | 'app' }[] = [
    { text: '更换网络代理工具的节点，或先关闭网络代理工具直连重试；两种方式均失败，才能排除线路问题' },
    { text: '禁用全部浏览器扩展（广告拦截、隐私盾、脚本管理器）后重试，或改用无痕窗口', only: 'web' },
    { text: '在新标签页直接打开日志中的 URL：能显示 JSON 说明网络通畅，是页面的跨域请求被拦截；无法打开则为线路/DNS 问题', only: 'web' },
    { text: '更换浏览器、改用手机热点各重试一次，可判断问题在于设备还是当前网络', only: 'web' },
    { text: '更换手机热点或其他 Wi-Fi 后重试，可判断问题来自「此设备」还是「当前网络」', only: 'app' },
    { text: '如果仅部分功能报错，请在设置中检查对应的服务地址是否有误（缺少 https://、多余的空格或结尾斜杠）' },
];

/** 给调试终端用的通用自查清单——网络类错误一律先照这个走一遍。 */
export const networkSelfCheckSteps = (isPackagedApp = false): string[] =>
    NETWORK_SELF_CHECK_STEPS.filter(step => !step.only || step.only === (isPackagedApp ? 'app' : 'web')).map(step => step.text);

/**
 * 终端顶部是否展示「网络连接失败？按这个顺序自查」折叠卡片：
 * 只在确实存在连接层失败（不含 HTTP 4xx/5xx 业务报错与主动取消）时展示。
 * 兼容旧结构（没有 `context.failureKind` 时回退认 `source === 'Network'`）。
 */
export const shouldShowNetworkSelfCheck = (logs: SystemLog[]): boolean => logs.some((log) => {
    if (log.type !== 'network') return false;
    const kind = log.context?.failureKind;
    if (kind) return kind !== 'http-status' && kind !== 'aborted';
    return log.source === 'Network';
});

const RELAY_ERROR_DESCRIPTIONS: Record<string, string> = {
    unofficial_client: '当前来源不是官方网址或官方安装包，官方中转拒绝放行（403）',
    invalid_token: '中转令牌无效、超过 30 天未使用或已在群内重置，请重新复制粘贴令牌（401）',
    not_relayable: '请求目标或接口路径不在主动消息 2.0 中转白名单内',
    rate_limited: '触发中转请求频率限制，请稍后重试（429）',
    quota_exceeded: '今日经中转流量已超过单账号 1 GB 上限（429）',
    upstream_unreachable: '中转服务器无法连接你的 Cloudflare Worker，请检查 Worker 地址是否正确（502）',
};

/**
 * 主动消息 2.0 里属于正常流程的非 2xx 回复，读到响应正文后据此跳过、不写日志：
 * - 即时对话 `409 CHAT_BLOBS_MISSING`：每发一张云端没见过的图都会先收到它，前端补传后重发
 *   （见 docs/amsg2-chat-blobs.md）。补传后仍缺由业务代码单独抛错，不靠这条日志。
 * - 任务更新 `404 TASK_NOT_FOUND`：任务已发完被删，业务代码本就按「不用动」处理。
 */
export const isExpectedAmsgHttpReply = (input: {
    status: number;
    identity: NetworkRequestIdentity;
    responseText: string;
}): boolean => {
    const { status, identity } = input;
    if (identity.category !== 'amsg2' || !identity.operation) return false;
    let code: unknown;
    try {
        code = JSON.parse(input.responseText)?.error?.code;
    } catch {
        return false;
    }
    if (status === 409 && code === 'CHAT_BLOBS_MISSING') return identity.operation.endsWith('(/instant-chat)');
    if (status === 404 && code === 'TASK_NOT_FOUND') return identity.operation.endsWith('(/update-message)');
    return false;
};

/**
 * 判断哪些非 2xx HTTP 响应应当写进 `systemLogs`：
 * - 对话模型、Embedding、Rerank、Supabase 向量库：任何非 2xx 都是明确故障；
 * - 主动消息 2.0（直连 Worker、经大陆中转、或 `/cf-api` 部署代理）：除旧版 Worker 探测可选能力路由返回 404 外，其余 4xx/5xx 一律入库；
 * - 语音 TTS/STT、音乐、写歌 Replicate、装扮服务、MCP、云备份、微博、小红书、彼方、网页抓取、决策模型：
 *   排除正常控制流探测（WebDAV PROPFIND 404 探目录、GitHub 404 探 Release、同源 MiniMax 404 回退、MCP 405/GET 404 协议协商）后全部入库，
 *   其中后台旁路接口由 `isSilentHttpStatusError` 标记为 `silent: true`（收入日志池供回看与复制，不主动闪顶部红条打扰聊天）。
 */
export const shouldLogHttpStatusError = (input: {
    status: number;
    identity: NetworkRequestIdentity;
    relayErrorCode?: string;
    method?: string;
}): boolean => {
    const { status, identity } = input;
    const { category, via, operation } = identity;
    const upperMethod = (input.method || '').toUpperCase();

    if (category === 'external-media') return false;
    if (category === 'llm' || category === 'embedding' || category === 'rerank' || category === 'vector-db') return true;
    if (input.relayErrorCode) return true;

    if (category === 'amsg2') {
        // 旧版 Worker 上探测可选能力路由（/capabilities、/self-update/check、/tick-report）返回 404 属于版本探测，不报红
        if (status === 404 && operation && /\/(?:capabilities|self-update\/check|tick-report)\)/.test(operation)) {
            return false;
        }
        return true;
    }

    if (category === 'backup') {
        // WebDAV PROPFIND 404（目录尚未创建）与 GitHub 404（首次备份无 Release）属于正常探测
        return status !== 404;
    }

    if (category === 'tts' || category === 'stt') {
        // 本地开发代理未启动时的同源 404 回退不误报
        if (via === 'same-origin' && status === 404) return false;
        return true;
    }

    if (category === 'mcp') {
        // Streamable HTTP 协议允许服务端对 GET SSE 流或 DELETE 会话返回 405 / 404
        if (status === 405) return false;
        if ((upperMethod === 'GET' || upperMethod === 'DELETE') && status === 404) return false;
        return true;
    }

    if (
        category === 'music'
        || category === 'replicate'
        || category === 'beauty'
        || category === 'weibo'
        || category === 'xhs'
        || category === 'bifang'
        || category === 'webpage'
        || category === 'realtime'
        || category === 'decision'
    ) {
        return true;
    }

    if (category === 'local-asset' && status >= 500) {
        return true;
    }

    return false;
};

/**
 * 判断入库的非 2xx HTTP 日志是否只静默记录、不主动亮起状态栏顶部的红色「查看报错」胶囊：
 * 后台天气/热榜/节假日、微博/小红书/彼方旁路同步、决策模型，或不在音乐界面时的后台歌单缓存失败不打断当前对话，
 * 但用户打开「报错自检」或设置底部的错误记录复制时仍完整可见。
 */
export const isSilentHttpStatusError = (input: {
    status: number;
    identity: NetworkRequestIdentity;
    explicitMeta?: ApiCallMeta;
    ambientMeta?: ApiCallMeta;
}): boolean => {
    const { category, operation } = input.identity;
    if (category === 'realtime' || category === 'weibo' || category === 'xhs' || category === 'bifang' || category === 'webpage') {
        return !input.explicitMeta?.appName;
    }
    // 决策模型失败时调用方已照原规则判断，只留记录供回看，不亮红条。
    if (category === 'decision') return true;
    if (category === 'amsg2') {
        if (operation && /\/instant-chat\b/.test(operation)) return false;
        if (input.explicitMeta?.appName || input.ambientMeta?.appName === '设置') return false;
        return true;
    }
    if (category === 'vector-db' && !input.explicitMeta?.appName && input.ambientMeta?.appName && input.ambientMeta.appName !== '记忆宫殿') {
        return true;
    }
    if (category === 'music' && input.ambientMeta?.appName && input.ambientMeta.appName !== '音乐') {
        return true;
    }
    return false;
};

const decodeBasicHtmlEntities = (value: string): string => value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

export const summarizeHtmlErrorBody = (html: string): { headline: string; detailSummary: string } => {
    const bounded = typeof html === 'string' ? html.slice(0, 65536) : '';
    const titleMatch = bounded.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const h1Match = bounded.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const h2Match = bounded.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const rayMatch = bounded.match(/(?:Ray ID|ray-id)\s*[:：]?\s*(?:<[^>]+>\s*)*([0-9a-f]{12,24})\b/i);

    const cleanTagText = (raw?: string) => raw
        ? decodeBasicHtmlEntities(raw.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
        : '';

    const title = cleanTagText(titleMatch?.[1]);
    const h1 = cleanTagText(h1Match?.[1]);
    const h2 = cleanTagText(h2Match?.[1]);
    const rayId = rayMatch?.[1] || '';

    const bestLabel = title || h1 || h2;
    const headline = bestLabel
        ? `HTML 错误页 (${bestLabel.slice(0, 80)}${rayId && !bestLabel.includes(rayId) ? ` · Ray ${rayId}` : ''})`
        : (rayId ? `HTML 错误页 (Ray ${rayId})` : 'HTML 错误页');

    const summaryParts: string[] = [];
    if (title) summaryParts.push(`title="${title.slice(0, 120)}"`);
    if (h1 && h1 !== title) summaryParts.push(`h1="${h1.slice(0, 120)}"`);
    if (h2 && h2 !== title && h2 !== h1) summaryParts.push(`h2="${h2.slice(0, 120)}"`);
    if (rayId) summaryParts.push(`cf-ray=${rayId}`);
    if (!summaryParts.length) {
        // 剥除 <style>/<script> 与 HTML 标签后保留可读纯文本摘要，避免倾倒成片样式表代码
        const stripped = decodeBasicHtmlEntities(
            bounded
                .replace(/<(style|script|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
                .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, ' ')
                .replace(/<!--[\s\S]*?-->/g, ' ')
                .replace(/<[^>]+>/g, ' '),
        ).replace(/\s+/g, ' ').trim();
        if (stripped) summaryParts.push(stripped.slice(0, 200));
    }
    return {
        headline,
        detailSummary: summaryParts.length ? `[HTML 错误页摘要] ${summaryParts.join(' · ')}` : '[HTML 错误页，无可读正文]',
    };
};

const extractShortHttpErrorMessage = (responseText: string | undefined, status: number): string => {
    const trimmed = (responseText || '').trim();
    if (!trimmed) return `HTTP ${status}`;
    if (/^(?:<!doctype\s+html|<html\b|<head\b|<body\b|<title\b|<!--)/i.test(trimmed)) {
        return summarizeHtmlErrorBody(trimmed).headline;
    }
    if (trimmed.startsWith('<')) {
        // XML 错误响应（如 WebDAV <d:error> / S3 / 网关 XML）：剥掉标签取可读信息
        const titleMatch = trimmed.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        if (titleMatch?.[1]) return summarizeHtmlErrorBody(trimmed).headline;
        const xmlText = decodeBasicHtmlEntities(trimmed.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
        return xmlText ? xmlText.slice(0, 140) : `XML/HTML 错误响应 (HTTP ${status})`;
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
            const parsed = JSON.parse(trimmed);
            const target = Array.isArray(parsed) ? parsed[0] : parsed;
            const err = target?.error;
            if (typeof err === 'string' && err.trim()) {
                const extra = typeof target?.detail === 'string' && target.detail.trim() ? ` (${target.detail.trim()})` : '';
                return `${err.trim()}${extra}`.slice(0, 160);
            }
            if (err && typeof err === 'object') {
                const formattedErr = formatUnknownError(err, '');
                if (formattedErr) return formattedErr.slice(0, 160);
            }
            const formattedTop = formatUnknownError(target, '');
            if (formattedTop) return formattedTop.slice(0, 160);
        } catch { /* 非标准 JSON 原样截断 */ }
    }
    return trimmed.replace(/\s+/g, ' ').slice(0, 140);
};

const buildAttributionContext = (
    explicitMeta?: ApiCallMeta,
    ambientMeta?: ApiCallMeta,
): Pick<SystemLogContext, 'attributionMode' | 'appName' | 'charName' | 'purpose'> => {
    const hasExplicit = Boolean(
        explicitMeta && Object.values(explicitMeta).some(v => v != null && v !== ''),
    );
    if (hasExplicit && explicitMeta) {
        return {
            attributionMode: 'explicit',
            ...(explicitMeta.appName ? { appName: explicitMeta.appName } : {}),
            ...(explicitMeta.charName ? { charName: explicitMeta.charName } : {}),
            ...(explicitMeta.purpose ? { purpose: explicitMeta.purpose } : {}),
        };
    }
    if (ambientMeta && (ambientMeta.appName || ambientMeta.charName)) {
        return {
            attributionMode: 'ambient',
            ...(ambientMeta.appName ? { appName: ambientMeta.appName } : {}),
            ...(ambientMeta.charName ? { charName: ambientMeta.charName } : {}),
        };
    }
    return {};
};

export interface BuildFetchFailureSystemLogInput {
    identity?: NetworkRequestIdentity;
    id?: string;
    timestamp?: number;
    url: string;
    method?: string;
    headers?: HeadersInit;
    body?: unknown;
    durationMs?: number;
    error: unknown;
    startedAtPerf: number;
    explicitMeta?: ApiCallMeta;
    ambientMeta?: ApiCallMeta;
    visibilityAtStart?: string;
    visibilityAtEnd?: string;
    backgroundedDuringRequest?: boolean;
    caller?: string;
    responseHeadersReceived?: ReceivedResponseHeadersInfo;
    recentSuccessfulSameRequest?: { timestamp: number; status: number };
    advice?: { title: string; action: string };
    /** 宿主是安装包（iOS 与安卓）时传 true，诊断文案不提浏览器和扩展。 */
    isPackagedApp?: boolean;
    endpoints?: ConfiguredEndpointSnapshot;
    pageOrigin?: string;
    pageProtocol?: string;
    online?: boolean;
    perf?: { getEntriesByName?: (name: string, type?: string) => any[] };
}

export const buildFetchFailureSystemLog = (input: BuildFetchFailureSystemLogInput): {
    log: SystemLog;
    kind: FetchFailureKind;
    identity: NetworkRequestIdentity;
} => {
    const ts = input.timestamp ?? Date.now();
    const id = input.id || `log-${ts}-${Math.random().toString(36).slice(2, 8)}`;
    const method = (input.method || 'GET').toUpperCase();
    const identity = input.identity ?? identifyNetworkRequestSource({
        url: input.url,
        method,
        headers: input.headers,
        body: input.body,
        explicitMeta: input.explicitMeta,
        ambientMeta: input.ambientMeta,
        pageOrigin: input.pageOrigin,
        endpoints: input.endpoints,
        isPackagedApp: input.isPackagedApp,
    });

    const wasBackgrounded = Boolean(
        input.backgroundedDuringRequest
        || input.visibilityAtStart === 'hidden'
        || input.visibilityAtEnd === 'hidden',
    );
    const safeCaller = input.caller ? redactRelayTokensInText(input.caller) : undefined;
    const diagCtx: FetchFailureContext = {
        url: input.url,
        method,
        durationMs: input.durationMs,
        error: input.error,
        online: input.online,
        pageOrigin: input.pageOrigin,
        pageProtocol: input.pageProtocol,
        requestSummary: summarizeFetchRequestBody(input.body),
        requestPurpose: input.explicitMeta?.purpose,
        explicitMeta: input.explicitMeta,
        ambientMeta: input.ambientMeta,
        identity,
        visibilityAtStart: input.visibilityAtStart,
        visibilityAtEnd: input.visibilityAtEnd,
        backgroundedDuringRequest: wasBackgrounded,
        caller: safeCaller,
        responseHeadersReceived: input.responseHeadersReceived,
        recentSuccessfulSameRequest: input.recentSuccessfulSameRequest,
    };

    const kind = classifyFetchFailure(diagCtx);
    const safeUrl = sanitizeUrlForLog(input.url);
    const parsedTarget = parseTargetUrl(safeUrl);
    const detail = buildFetchFailureDetail(diagCtx, {
        startedAt: input.startedAtPerf,
        perf: input.perf,
        now: ts,
        isPackagedApp: input.isPackagedApp,
    });

    const context: SystemLogContext = {
        build: readCompactBuildString(),
        category: identity.category,
        failureKind: kind,
        ...(identity.operation ? { operation: identity.operation } : {}),
        method,
        url: safeUrl,
        ...(parsedTarget.host ? { host: parsedTarget.host } : {}),
        via: identity.via,
        ...(identity.upstreamTarget ? { upstreamTarget: identity.upstreamTarget } : {}),
        ...(identity.configSource ? { configSource: identity.configSource } : {}),
        ...(identity.model ? { model: identity.model } : {}),
        ...(input.responseHeadersReceived ? {
            httpStatus: input.responseHeadersReceived.status,
            headersMs: input.responseHeadersReceived.headersMs,
        } : {}),
        ...(typeof input.durationMs === 'number' ? { durationMs: input.durationMs } : {}),
        ...buildAttributionContext(input.explicitMeta, input.ambientMeta),
        ...(input.visibilityAtStart || input.visibilityAtEnd
            ? { visibility: `${input.visibilityAtStart || 'unknown'} -> ${input.visibilityAtEnd || 'unknown'}` }
            : {}),
        backgroundedDuringRequest: wasBackgrounded,
        ...(safeCaller ? { caller: safeCaller } : {}),
    };

    // A caller cancellation is not evidence of a provider/network failure.
    const resolvedAdvice = kind === 'aborted'
        ? { title: `${identity.source} · 请求已取消`, action: '该请求由应用主动停止（例如打断、切换页面或同轮其它步骤失败）。请查看当前功能状态及同一时刻的原始错误；此记录本身不能说明网络或 Key 有问题。' }
        : input.advice ?? buildIdentityErrorAdvice({
        identity,
        failureKind: kind,
        backgroundedDuringRequest: wasBackgrounded,
        isPackagedApp: input.isPackagedApp,
    });
    const silent = kind === 'aborted' || isSilentHttpStatusError({
        status: 0,
        identity,
        explicitMeta: input.explicitMeta,
        ambientMeta: input.ambientMeta,
    });

    return {
        kind,
        identity,
        log: {
            ...(resolvedAdvice ? { advice: resolvedAdvice } : {}),
            ...(silent ? { silent: true } : {}),
            id,
            timestamp: ts,
            time: formatDiagnosticTimestamp(ts),
            type: 'network',
            source: identity.source,
            message: formatFetchFailureHeadline(diagCtx),
            context,
            detail,
        },
    };
};

export interface BuildHttpErrorSystemLogInput {
    id?: string;
    timestamp?: number;
    url: string;
    method?: string;
    headers?: HeadersInit;
    body?: unknown;
    status: number;
    statusText?: string;
    contentType?: string;
    requestId?: string;
    cfRay?: string;
    retryAfter?: string;
    silent?: boolean;
    responseText?: string;
    unreadableBody?: boolean;
    relayErrorCode?: string;
    durationMs?: number;
    explicitMeta?: ApiCallMeta;
    ambientMeta?: ApiCallMeta;
    caller?: string;
    identity?: NetworkRequestIdentity;
    advice?: { title: string; action: string };
    endpoints?: ConfiguredEndpointSnapshot;
    pageOrigin?: string;
}

export const buildHttpErrorSystemLog = (input: BuildHttpErrorSystemLogInput): SystemLog => {
    const ts = input.timestamp ?? Date.now();
    const id = input.id || `log-${ts}-${Math.random().toString(36).slice(2, 8)}`;
    const method = (input.method || 'GET').toUpperCase();
    const identity = input.identity ?? identifyNetworkRequestSource({
        url: input.url,
        method,
        headers: input.headers,
        body: input.body,
        explicitMeta: input.explicitMeta,
        ambientMeta: input.ambientMeta,
        pageOrigin: input.pageOrigin,
        endpoints: input.endpoints,
    });
    const safeUrl = sanitizeUrlForLog(input.url);
    const parsedTarget = parseTargetUrl(safeUrl);
    const displayHost = identity.via === 'amsg-relay' && identity.upstreamTarget
        ? `中转→${identity.upstreamTarget}`
        : (parsedTarget.host || safeUrl);

    const relayNote = input.relayErrorCode
        ? (RELAY_ERROR_DESCRIPTIONS[input.relayErrorCode] || `中转错误码 ${input.relayErrorCode}`)
        : '';
    const shortErr = input.unreadableBody
        ? '响应体无法读取'
        : redactRelayTokensInText(relayNote || extractShortHttpErrorMessage(input.responseText, input.status));
    const modelPart = identity.model ? ` · ${identity.model}` : '';
    const durPart = typeof input.durationMs === 'number' ? ` · ${input.durationMs}ms` : '';
    const statusLabel = input.statusText ? `HTTP ${input.status} ${input.statusText}` : `HTTP ${input.status}`;

    const detailLines: string[] = [];
    detailLines.push(`模块来源: ${identity.source}`);
    if (identity.operation && identity.operation !== identity.source) detailLines.push(`具体操作: ${identity.operation}`);
    if (identity.configSource) detailLines.push(`配置归属: ${identity.configSource}`);
    detailLines.push(`URL: ${safeUrl}`);
    detailLines.push(`请求: ${method} → ${statusLabel}${durPart}`);
    const headerNotes = [
        input.contentType ? `content-type=${input.contentType}` : '',
        input.requestId ? `request-id=${input.requestId}` : '',
        input.cfRay ? `cf-ray=${input.cfRay}` : '',
        input.retryAfter ? `retry-after=${input.retryAfter}` : '',
    ].filter(Boolean);
    if (headerNotes.length > 0) {
        detailLines.push(`响应头线索: ${redactRelayTokensInText(headerNotes.join(' · '))}`);
    }
    if (input.relayErrorCode) {
        detailLines.push(`中转错误码: ${input.relayErrorCode}（${relayNote}）`);
    }
    if (input.explicitMeta && (input.explicitMeta.appName || input.explicitMeta.charName || input.explicitMeta.purpose)) {
        const parts = [
            input.explicitMeta.appName ? `App=${input.explicitMeta.appName}` : '',
            input.explicitMeta.purpose ? `用途=${input.explicitMeta.purpose}` : '',
            input.explicitMeta.charName ? `角色=${input.explicitMeta.charName}` : '',
        ].filter(Boolean);
        detailLines.push(`调用归属: ${parts.join(' · ')}（调用点显式标记）`);
    } else if (input.ambientMeta && (input.ambientMeta.appName || input.ambientMeta.charName)) {
        const parts = [
            input.ambientMeta.appName ? `界面=${input.ambientMeta.appName}` : '',
            input.ambientMeta.charName ? `当前角色=${input.ambientMeta.charName}` : '',
        ].filter(Boolean);
        detailLines.push(`当时前台状态: ${parts.join(' · ')}（未显式传归属，可能是后台自动任务）`);
    }
    const safeCaller = input.caller ? redactRelayTokensInText(input.caller) : undefined;
    if (safeCaller) detailLines.push(`调用入口: ${safeCaller}`);

    if (!input.unreadableBody && input.responseText !== undefined) {
        const trimmedBody = input.responseText.trim();
        if (/^(?:<!doctype\s+html|<html\b|<head\b|<body\b|<title\b|<!--)/i.test(trimmedBody)) {
            detailLines.push(`Response: ${redactRelayTokensInText(summarizeHtmlErrorBody(trimmedBody).detailSummary)}`);
        } else {
            detailLines.push(`Response: ${redactRelayTokensInText(input.responseText).slice(0, 600)}`);
        }
    }

    if (typeof input.body === 'string' && input.body.trim().startsWith('{')) {
        try {
            const j = JSON.parse(input.body);
            if (Array.isArray(j.messages)) {
                const toolNames = Array.isArray(j.tools) ? j.tools.map((t: any) => t?.function?.name || t?.name).filter(Boolean) : [];
                const roles = j.messages.map((m: any) => (m?.role || 'unknown') + (m?.tool_calls ? '(tool_calls)' : '')).join(',');
                const paramParts = [
                    j.temperature !== undefined ? `temperature: ${j.temperature}` : '',
                    j.top_p !== undefined ? `top_p: ${j.top_p}` : '',
                    j.reasoning_effort !== undefined ? `reasoning_effort: ${j.reasoning_effort}` : '',
                    `thinking: ${j.thinking ? 'on' : 'off'}`,
                ].filter(Boolean).join(' | ');
                detailLines.push(
                    `--- Request ---\nmodel: ${j.model || 'unknown'}\n${paramParts}\ntools(${toolNames.length}): ${toolNames.join(', ')}\nmessages(${j.messages.length}) roles: ${roles}`,
                );
            } else if (j.model || Array.isArray(j.input)) {
                const batchLen = Array.isArray(j.input) ? j.input.length : (typeof j.input === 'string' ? 1 : undefined);
                detailLines.push(
                    `--- Request ---\nmodel: ${j.model || 'unknown'}${batchLen != null ? ` | inputCount: ${batchLen}` : ''}${j.dimensions ? ` | dimensions: ${j.dimensions}` : ''}`,
                );
            }
        } catch { /* ignore */ }
    }

    if (identity.impactHint) {
        detailLines.push(`影响范围: ${identity.impactHint}`);
    }

    const silent = input.silent ?? isSilentHttpStatusError({
        status: input.status,
        identity,
        explicitMeta: input.explicitMeta,
        ambientMeta: input.ambientMeta,
    });

    const context: SystemLogContext = {
        build: readCompactBuildString(),
        category: identity.category,
        failureKind: 'http-status',
        httpStatus: input.status,
        ...(input.statusText ? { statusText: input.statusText } : {}),
        ...(input.contentType ? { contentType: input.contentType } : {}),
        ...(input.requestId ? { requestId: input.requestId } : {}),
        ...(input.cfRay ? { cfRay: input.cfRay } : {}),
        ...(input.retryAfter ? { retryAfter: input.retryAfter } : {}),
        ...(identity.operation ? { operation: identity.operation } : {}),
        method,
        url: safeUrl,
        ...(parsedTarget.host ? { host: parsedTarget.host } : {}),
        via: identity.via,
        ...(identity.upstreamTarget ? { upstreamTarget: identity.upstreamTarget } : {}),
        ...(identity.configSource ? { configSource: identity.configSource } : {}),
        ...(identity.model ? { model: identity.model } : {}),
        ...(typeof input.durationMs === 'number' ? { durationMs: input.durationMs } : {}),
        ...buildAttributionContext(input.explicitMeta, input.ambientMeta),
        ...(safeCaller ? { caller: safeCaller } : {}),
    };

    const resolvedAdvice = input.advice
        ?? (input.relayErrorCode && relayNote
            ? { title: `${identity.source} 请求被拒`, action: relayNote }
            : buildIdentityErrorAdvice({ identity, failureKind: 'http-status', status: input.status }));

    return {
        ...(resolvedAdvice ? { advice: resolvedAdvice } : {}),
        ...(silent ? { silent: true } : {}),
        id,
        timestamp: ts,
        time: formatDiagnosticTimestamp(ts),
        type: 'network',
        source: identity.source,
        message: `HTTP ${input.status} (${displayHost}${modelPart}): ${shortErr}${durPart}`,
        context,
        detail: detailLines.join('\n'),
    };
};

/** A caller with known attribution can supply a safe message for the self-check and its export. */
export class ApplicationErrorReport {
    constructor(
        readonly source: string,
        readonly advice: NonNullable<SystemLog['advice']>,
        readonly context: SystemLogContext,
    ) {}
    toString() { return this.advice.title + '\n' + this.advice.action; }
}

type ErrorLike = { name: string; message: string; stack?: string; cause?: unknown };
// DOMException / 跨 realm 的报错不一定过得了 instanceof Error，按标签/堆栈/错误类名后缀收敛识别，排除带 name+message 的普通业务实体。
const isErrorLike = (value: unknown): value is ErrorLike => {
    if (value instanceof Error) return true;
    if (!value || typeof value !== 'object') return false;
    try {
        const rec = value as ErrorLike;
        if (typeof rec.name !== 'string' || typeof rec.message !== 'string') return false;
        const tag = Object.prototype.toString.call(value);
        return tag === '[object Error]'
            || tag === '[object DOMException]'
            || typeof rec.stack === 'string'
            || /(?:Error|Exception|Fault|Abort)$/i.test(rec.name.trim());
    } catch {
        return false;
    }
};

const isReactErrorInfo = (value: unknown): value is { componentStack: string } => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const rec = value as Record<string, unknown>;
    if (typeof rec.componentStack !== 'string' || !rec.componentStack.trim()) return false;
    const keys = Object.keys(rec);
    return keys.every(k => k === 'componentStack' || k === 'digest');
};

const isDomOrMediaError = (value: unknown): boolean => (
    (typeof Event !== 'undefined' && value instanceof Event)
    || (typeof MediaError !== 'undefined' && value instanceof MediaError)
    || (!!value && typeof value === 'object' && (value as { constructor?: { name?: string } }).constructor?.name === 'MediaError')
);

const WRAPPER_ERROR_KEYS = ['error', 'err', 'cause', 'stageErr', 'reputErr', 'postErr', 'handlerErr'] as const;

const isStructuredErrorObject = (value: unknown): boolean => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const rec = value as Record<string, unknown>;
    // 排除聊天消息结构（含 role + content），防止把业务消息对象误判成错误对象
    if ('role' in rec && 'content' in rec) return false;
    // 外层日志包装对象（如 `{ messageId, attempts, error }`）交给下方 wrapper 分支提取 `Type: message`
    if (WRAPPER_ERROR_KEYS.some(k => rec[k] != null && typeof rec.message !== 'string')) return false;
    const hasErrorMetaKey = 'code' in rec || 'status' in rec || 'statusCode' in rec || 'details' in rec || 'hint' in rec || 'errno' in rec;
    if (typeof rec.message === 'string' && rec.message.trim() && hasErrorMetaKey) return true;
    if (typeof rec.code === 'string' && /^[A-Z0-9_.:-]{3,64}$/i.test(rec.code) && Object.keys(rec).length <= 6) return true;
    return false;
};

const collectErrorStacks = (err: ErrorLike, out: string[], depth = 0): void => {
    if (err.stack) out.push(cleanErrorStack(err.stack));
    if (depth < 2 && err.cause && isErrorLike(err.cause)) {
        const causeStacks: string[] = [];
        collectErrorStacks(err.cause, causeStacks, depth + 1);
        if (causeStacks.length) out.push(`Caused by: ${causeStacks.join('\n')}`);
    }
};

/**
 * console.error 的参数 → 日志正文与堆栈。
 * 对象参数（如 `log.error('…', { messageId, error })`）只取出直接挂在上面的报错，其余字段不展开：
 * 这份日志所有用户都能复制外发，整个序列化会把聊天内容、配置一起带出去。
 */
export const describeConsoleErrorArgs = (args: unknown[]): { message: string; stacks: string } => {
    const stackChunks: string[] = [];
    const messageParts: string[] = [];

    for (const arg of args) {
        if (isErrorLike(arg)) {
            collectErrorStacks(arg, stackChunks);
            messageParts.push(formatUnknownError(arg, arg.name || 'Error'));
            continue;
        }
        if (isReactErrorInfo(arg)) {
            stackChunks.push(`Component Stack:\n${cleanErrorStack(arg.componentStack.trim())}`);
            continue;
        }
        if (isDomOrMediaError(arg) || isStructuredErrorObject(arg)) {
            messageParts.push(formatUnknownError(arg, '未知异常'));
            continue;
        }
        if (arg && typeof arg === 'object' && !Array.isArray(arg)) {
            const rec = arg as Record<string, unknown>;
            const explicitNested: string[] = [];
            for (const key of WRAPPER_ERROR_KEYS) {
                let candidate: unknown;
                try { candidate = rec[key]; } catch { continue; }
                if (candidate == null) continue;
                if (isErrorLike(candidate)) {
                    collectErrorStacks(candidate, stackChunks);
                    explicitNested.push(`${candidate.name}: ${formatUnknownError(candidate, candidate.message)}`);
                } else if (typeof candidate === 'string' && candidate.trim()) {
                    explicitNested.push(candidate.trim());
                } else if (isDomOrMediaError(candidate) || isStructuredErrorObject(candidate)) {
                    explicitNested.push(formatUnknownError(candidate, ''));
                } else if (typeof candidate === 'object') {
                    const sub = candidate as { name?: unknown; message?: unknown };
                    if (typeof sub.name === 'string' && typeof sub.message === 'string') {
                        explicitNested.push(`${sub.name}: ${sub.message}`);
                    }
                }
            }
            if (explicitNested.filter(Boolean).length > 0) {
                messageParts.push(explicitNested.filter(Boolean).join('; '));
                continue;
            }
        }
        let fallbackStr = '[object Object]';
        try {
            fallbackStr = String(arg);
        } catch {
            fallbackStr = arg && typeof arg === 'object' ? '[object Object]' : '[unprintable]';
        }
        messageParts.push(fallbackStr);
    }

    return {
        message: messageParts.join(' '),
        stacks: stackChunks.filter(Boolean).join('\n\n'),
    };
};

export const buildConsoleErrorSystemLog = (input: {
    id?: string;
    timestamp?: number;
    message: string;
    stacks?: string;
    caller?: string;
    ambientMeta?: ApiCallMeta;
    report?: ApplicationErrorReport;
    advice?: { title: string; action: string };
    silent?: boolean;
}): SystemLog => {
    const ts = input.timestamp ?? Date.now();
    const id = input.id || `log-${ts}-${Math.random().toString(36).slice(2, 8)}`;
    const safeCaller = input.caller ? redactRelayTokensInText(input.caller) : undefined;
    const source = input.report?.source ?? identifyApplicationErrorSource(input.message, input.ambientMeta, safeCaller);
    const detailParts: string[] = [];
    if (!input.report && input.ambientMeta && (input.ambientMeta.appName || input.ambientMeta.charName)) {
        const where = [
            input.ambientMeta.appName ? `界面=${input.ambientMeta.appName}` : '',
            input.ambientMeta.charName ? `当前角色=${input.ambientMeta.charName}` : '',
        ].filter(Boolean).join(' · ');
        detailParts.push(`当时前台状态: ${where}`);
    }
    if (safeCaller) {
        detailParts.push(`调用入口: ${safeCaller}`);
    }
    const safeMessage = redactRelayTokensInText(input.message);
    const safeStacks = input.stacks ? cleanErrorStack(redactRelayTokensInText(input.stacks)) : undefined;
    // Safari 的 Error.stack 不带错误消息首行；若直接用 safeStacks 替代 safeMessage，超过 160 字的原文会永久丢失
    const boundedMsg = safeMessage.slice(0, 2400);
    if (safeStacks) {
        detailParts.push(safeStacks.includes(boundedMsg) ? safeStacks : `${boundedMsg}\n\n${safeStacks}`);
    } else {
        detailParts.push(boundedMsg);
    }

    return {
        advice: input.report?.advice ?? input.advice,
        ...(input.silent ? { silent: true } : {}),
        id,
        timestamp: ts,
        time: formatDiagnosticTimestamp(ts),
        type: 'error',
        source,
        message: safeMessage.slice(0, 160),
        context: {
            build: readCompactBuildString(),
            failureKind: 'console-error',
            ...(input.report?.context ?? buildAttributionContext(undefined, input.ambientMeta)),
            ...(safeCaller ? { caller: safeCaller } : {}),
        },
        detail: detailParts.join('\n'),
    };
};
