/**
 * 写在网址里的密钥：「用户:密码@」，和名字像密钥的参数（查询串和 # 后面都算）。
 * 应用支持的写法有代理和中转的 k / t、MCP 与地图的 key、微博和小红书的 *_token、签名网址的 sig 等。
 * 只改这些部分，其余逐字保留，不经 URL 对象重新拼，免得大小写和编码跟着变。
 */
const SECRET_PARAM = /(?:^|[^a-z0-9])(?:k|t|key|token|secret|password|passwd|pwd|pass|auth|authorization|sig|sign|signature|credential)$|(?:api|access|auth|app|private|secret|client|session|bearer|id)(?:key|token|secret|sig|signature)$|(?:Key|Token|Secret|Password|Auth|Sig|Signature)$/;
const isSecretParam = (name: string) => {
    let plain = name;
    try { plain = decodeURIComponent(name); } catch { /* 编码不完整，按原文认 */ }
    return SECRET_PARAM.test(plain) || SECRET_PARAM.test(plain.toLowerCase());
};
const stripParams = (text: string) => text.split('&').filter(part => !isSecretParam(part.split('=')[0]) || !part.includes('=')).join('&');

/**
 * 整个值就是一个网址才处理；夹在文字里的不算。不含密钥时原样返回。
 * 主机那段到反斜杠为止：浏览器把它当斜杠，「https://a\@b/」实际连的是 a，把 a 当成用户名去掉就成了 b。
 */
export function stripUrlSecrets(value: string): string {
    const match = /^(\s*(?:https?|wss?):\/\/)([^/\\?#\s]*)([^?#\s]*)(\?[^#\s]*)?(#\S*)?(\s*)$/i.exec(value);
    if (!match) return value;
    const [, scheme, authority, path, query = '', hash = '', tail] = match;
    const part = (mark: string, text: string) => { const next = stripParams(text); return next === text ? mark + text : next && mark + next; };
    const at = hash.indexOf('?');
    return scheme + authority.slice(authority.lastIndexOf('@') + 1) + path + (query && part('?', query.slice(1)))
        + (hash && (at < 0 ? part('#', hash.slice(1)) : hash.slice(0, at) + part('?', hash.slice(at + 1)))) + tail;
}

/** 设置里的地址读成文字。写成数组这类怪值时按发请求时的转换来：["https://a"] 会原样连到 a，不能当成没有地址。 */
export const addressText = (value: unknown): string => typeof value === 'string' ? value : value ? String(value) : '';

/** 两个网址是不是去往同一处：不看里面的密钥、末尾斜杠、主机名大小写和默认端口；协议、主机、路径或其他参数不同都算不同。 */
export function sameAddress(a: string, b: string): boolean {
    const plain = (value: string) => {
        const text = stripUrlSecrets(value).trim();
        try { const url = new URL(text); return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}${url.search}`; }
        catch { return text.replace(/\/+$/, ''); } // 不是完整网址的按原文比
    };
    return plain(a) === plain(b);
}

const isAddressField = (name: string) => /url$/i.test(name);
/**
 * 一个对象里，名叫 secret 的密钥会发到哪些地址。apiKey、password、token、cookie 这类通用名字对应对象里的地址；
 * MCP 的令牌和请求头经代理转发时代理也看得到，所以代理地址同样算。带服务名的只对应同名的地址（supabaseAnonKey 对 supabaseUrl、proxyKey 对 proxyUrl），没有同名地址的发往固定的官方地址（minimaxApiKey、githubToken）。
 * 小红书的 userXsecToken 和旧备份里的弃用密钥仍要和原服务器地址一起处理，避免恢复时串用。
 */
export function secretAddresses(holder: Record<string, unknown>, secret: string): Record<string, string> {
    const service = secret.replace(/(?:api|anon|private)?(?:key|token|secret|password|cookie|value)$/i, '').toLowerCase();
    const fields = Object.entries(holder).filter(([name]) => isAddressField(name)).map(([name, address]) => [name, addressText(address)] as const);
    return Object.fromEntries(fields.filter(([name]) => service && !/^(?:rnote|userxsec)$/.test(service)
        ? name.toLowerCase().startsWith(service) : !/^supabase/i.test(name)));
}
