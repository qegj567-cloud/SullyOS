// 只提取可公开的分类和数字。代理的 error、msg、raw_error 可能包含 Cookie、分享链接或正文。
const reasons = {
    timeout: '请求超时，稍后再试',
    aborted: '请求中途被中止，请保持页面在前台再试',
    network: '没有收到响应，请检查网络和服务地址',
    cookie: 'Cookie 不完整，请重新复制完整的登录 Cookie',
    login: '登录校验未通过，请在设置中重新测试登录并核对 Cookie',
    limited: '请求过于频繁，请稍后再试',
    denied: '访问被拒绝，请在小红书确认原帖能否打开、是否需要验证',
    missing: '笔记不可访问，请确认原帖仍可查看',
    server: '服务暂时异常，请稍后再试',
    invalid: '服务返回的内容格式异常，请核对服务地址',
    empty: '接口没有返回笔记内容，请确认原帖可访问',
    title: '接口只返回了标题，没有可用的笔记详情',
    link: '没有找到笔记地址，请重新复制完整的笔记分享文案',
    rejected: '接口未接受请求，请检查登录状态和原帖权限',
    unknown: '服务没有说明失败原因',
} as const;

export type XhsReason = keyof typeof reasons;
export interface XhsFailure {
    reason: XhsReason;
    http?: number;
    upstream?: number;
    code?: number;
}

function numericCode(value: unknown): number | undefined {
    return (typeof value === 'number' || typeof value === 'string') && /^-?\d{1,7}$/.test(String(value))
        ? Number(value) : undefined;
}

/** 主代理可能用 HTTP 200 包裹上游失败。保留两层状态，不能把所有失败都判成登录过期。 */
export function classifyXhsFailure(value: any, http?: number, fallback: XhsReason = 'unknown'): XhsFailure {
    const raw = value?.raw_error ?? value?.raw;
    const status = numericCode(raw?.http_status ?? value?.http_status);
    const upstream = status && status >= 100 && status <= 599 ? status : undefined;
    // DOMException.code 是设备端的异常编号（例如 AbortError 为 20），不能标作小红书接口码。
    const code = value instanceof Error || (typeof DOMException !== 'undefined' && value instanceof DOMException)
        ? undefined : numericCode(raw?.code ?? value?.code ?? value?.data?.code);
    const effective = upstream ?? http;
    const text = [value, value?.message, value?.msg, value?.error, value?.data?.msg, raw?.msg, raw?.message]
        .filter(s => typeof s === 'string').join(' ');
    const reason: XhsReason =
        value?.name === 'TimeoutError' || effective === 408 || effective === 504 || /超时|timed?\s?out/i.test(text) ? 'timeout' :
        value?.name === 'AbortError' || /\baborted\b/i.test(text) ? 'aborted' :
        effective === 429 || /频繁|限流|次数过多|too many requests/i.test(text) ? 'limited' :
        effective === 403 || /验证码|安全验证|访问受限|风控|captcha|forbidden/i.test(text) ? 'denied' :
        /cookie.{0,12}(缺少|不完整)|未配置 cookie/i.test(text) ? 'cookie' :
        effective === 401 || /未登录|登录.{0,4}(失效|过期)|重新登录|登录校验|cookie.{0,12}(过期|失效)|not logged in/i.test(text) ? 'login' :
        /笔记(已删除|不可访问|不存在|无法访问)|仅自己可见/.test(text) ? 'missing' :
        /non-JSON/i.test(text) || value?.name === 'SyntaxError' ? 'invalid' :
        effective && effective >= 500 ? 'server' :
        /failed to fetch|load failed|networkerror|network request failed|offline/i.test(text) ? 'network' :
        /未返回笔记详情/.test(text) && !raw ? 'empty' :
        (effective && effective >= 400) || value?.success === false || value?.error || (code && code !== 200) ? 'rejected' :
        fallback;
    return { reason, http, upstream, code };
}

export function describeXhsFailure(failure: XhsFailure): string {
    const details = [
        failure.http && failure.http >= 400 && `HTTP ${failure.http}`,
        failure.upstream && `上游 HTTP ${failure.upstream}`,
        failure.code && failure.code !== 200 && `接口码 ${failure.code}`,
    ].filter(Boolean);
    return reasons[failure.reason] + (details.length ? `（${details.join('，')}）` : '');
}
