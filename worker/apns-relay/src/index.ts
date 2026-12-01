// SullyOS APNs 转发点：按 Web Push 协议（RFC 8030 投递 + RFC 8291 aes128gcm）收密文，原样转给 APNs。
// 接口与取舍见 docs/ios-native-push.md「转发点接口」。
// 不解密、不存储、不写日志：地址里就是设备令牌，任何输出都会变成可关联的发送记录。

interface RateLimit {
    limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
    /** 生产环境（TestFlight / App Store 包）的推送密钥。 */
    APNS_KEY_ID?: string;
    APNS_TEAM_ID?: string;
    APNS_PRIVATE_KEY?: string;
    /**
     * 沙盒环境（Xcode 直装的开发包）的推送密钥，可选。只限本 App 的密钥（Topic Specific）一把只管一个环境，
     * 沙盒要另配一把；不配就沿用生产那把，适用于两个环境都能用的团队密钥。
     */
    APNS_SANDBOX_KEY_ID?: string;
    APNS_SANDBOX_PRIVATE_KEY?: string;
    APNS_TOPIC?: string;
    PER_DEVICE?: RateLimit;
}

export interface Deps {
    fetch: (url: string, init: RequestInit) => Promise<Response>;
    /** 毫秒 */
    now: () => number;
}

const ROUTE = /^\/apns\/v1\/([0-9a-f]{64,200})$/;
const MAX_BODY_BYTES = 2900;
// APNs 最多替离线设备保存 28 天。
const MAX_TTL_SECONDS = 28 * 24 * 60 * 60;
// 同一个 30 分钟段里所有 isolate 签出同一个 iat：苹果拒收超过 1 小时的令牌，也不许 20 分钟内反复换令牌。
const TOKEN_BUCKET_SECONDS = 30 * 60;
const PRODUCTION = 'https://api.push.apple.com';
const SANDBOX = 'https://api.sandbox.push.apple.com';
// 通知服务扩展解密失败时，用户看到的就是这条兜底文字。
const FALLBACK_ALERT = { title: '糯米机', body: '收到一条新消息' };

const encoder = new TextEncoder();

function reply(status: number, text?: string): Response {
    return new Response(text ?? null, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

function base64(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

const base64url = (bytes: Uint8Array) => base64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// 边读边数，超限就停：不把任意大的请求体整个读进内存。
async function readBody(request: Request): Promise<Uint8Array | null> {
    const bytes = new Uint8Array(MAX_BODY_BYTES);
    let length = 0;
    const reader = request.body?.getReader();
    if (!reader) return bytes.subarray(0, 0);
    for (;;) {
        const { value, done } = await reader.read();
        if (done) return bytes.subarray(0, length);
        if (length + value.length > MAX_BODY_BYTES) {
            await reader.cancel();
            return null;
        }
        bytes.set(value, length);
        length += value.length;
    }
}

function apnsExpiration(ttlHeader: string | null, nowSeconds: number): number {
    if (ttlHeader === null || !/^\d+$/.test(ttlHeader)) return nowSeconds + MAX_TTL_SECONDS;
    const ttl = Number(ttlHeader);
    // TTL 0 = 设备不在线就丢弃，对应 APNs 的过期时间 0。
    return ttl === 0 ? 0 : nowSeconds + Math.min(ttl, MAX_TTL_SECONDS);
}

// ─── 推送签名令牌（ES256 JWT），按密钥和 30 分钟段缓存在 isolate 里 ───

// 生产、沙盒两把密钥各占一项，交替使用时不互相顶掉。
const tokenCache = new Map<string, { key: CryptoKey; iat: number; jwt: string }>();

function importKey(pem: string): Promise<CryptoKey> {
    // 去掉 BEGIN/END 两行和所有空白；粘贴时换行变成字面 \n 的也一并去掉。
    const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\\n|\s/g, '')), c => c.charCodeAt(0));
    return crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

async function providerToken(keyId: string, teamId: string, pem: string, nowSeconds: number): Promise<string> {
    const iat = Math.floor(nowSeconds / TOKEN_BUCKET_SECONDS) * TOKEN_BUCKET_SECONDS;
    const config = `${teamId}:${keyId}:${pem}`;
    const cached = tokenCache.get(config);
    if (cached?.iat === iat) return cached.jwt;
    const key = cached?.key ?? await importKey(pem);
    const encodeJson = (value: unknown) => base64url(encoder.encode(JSON.stringify(value)));
    const unsigned = `${encodeJson({ alg: 'ES256', kid: keyId })}.${encodeJson({ iss: teamId, iat })}`;
    // WebCrypto 的 ECDSA 签名本来就是 r||s 原始拼接，正是 JWS ES256 要的格式。
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(unsigned));
    const jwt = `${unsigned}.${base64url(new Uint8Array(signature))}`;
    tokenCache.set(config, { key, iat, jwt });
    return jwt;
}

// ─── 投递 ───

async function postToApns(deps: Deps, host: string, token: string, init: RequestInit): Promise<{ status: number; reason: string }> {
    try {
        const res = await deps.fetch(`${host}/3/device/${token}`, init);
        if (res.ok) return { status: res.status, reason: '' };
        const data = await res.json().catch(() => null) as { reason?: unknown } | null;
        // 只回传苹果的原因代码，上游别的文字一概不带给调用方。
        const reason = typeof data?.reason === 'string' && /^\w{1,64}$/.test(data.reason) ? data.reason : 'Unknown';
        return { status: res.status, reason };
    } catch {
        return { status: 0, reason: 'Unreachable' };
    }
}

export async function handleRequest(request: Request, env: Env, deps: Deps): Promise<Response> {
    const token = ROUTE.exec(new URL(request.url).pathname)?.[1];
    if (!token) return reply(404, 'not found');
    if (request.method !== 'POST') return reply(405, 'method not allowed');
    if (request.headers.get('content-encoding')?.toLowerCase() !== 'aes128gcm') return reply(415, 'content-encoding must be aes128gcm');

    const body = await readBody(request);
    if (!body?.length) return reply(413, `payload must be 1-${MAX_BODY_BYTES} bytes`);

    const { APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY, APNS_TOPIC } = env;
    if (!APNS_KEY_ID || !APNS_TEAM_ID || !APNS_PRIVATE_KEY || !APNS_TOPIC) return reply(503, 'relay not configured');

    if (env.PER_DEVICE && !(await env.PER_DEVICE.limit({ key: token })).success) return reply(429, 'rate limited');

    const nowSeconds = Math.floor(deps.now() / 1000);
    const sandboxKeyId = env.APNS_SANDBOX_KEY_ID || APNS_KEY_ID;
    const sandboxPem = env.APNS_SANDBOX_PRIVATE_KEY || APNS_PRIVATE_KEY;
    let productionJwt: string;
    try {
        productionJwt = await providerToken(APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY, nowSeconds);
    } catch {
        return reply(502, 'apns: bad provider key');
    }

    // 不带 apns-collapse-id / apns-id：都会把额外信息交给 APNs。
    const init = (jwt: string): RequestInit => ({
        method: 'POST',
        headers: {
            authorization: `bearer ${jwt}`,
            'apns-topic': APNS_TOPIC,
            'apns-push-type': 'alert',
            'apns-priority': '10',
            'apns-expiration': String(apnsExpiration(request.headers.get('ttl'), nowSeconds)),
            'content-type': 'application/json',
        },
        // 用标准 base64（带补位）：iOS 那侧用 Data(base64Encoded:) 解，不认 base64url。
        body: JSON.stringify({ aps: { alert: FALLBACK_ALERT, sound: 'default', 'mutable-content': 1 }, amsg: base64(body) }),
    });

    let result = await postToApns(deps, PRODUCTION, token, init(productionJwt));
    // Xcode 直接装的开发包拿的是沙盒令牌，生产环境不认，换沙盒和沙盒的密钥再试一次。
    if (result.status === 400 && result.reason === 'BadDeviceToken') {
        let sandboxJwt: string;
        try {
            sandboxJwt = await providerToken(sandboxKeyId, APNS_TEAM_ID, sandboxPem, nowSeconds);
        } catch {
            return reply(502, 'apns: bad sandbox provider key');
        }
        result = await postToApns(deps, SANDBOX, token, init(sandboxJwt));
    }

    const { status, reason } = result;
    if (status === 200) return reply(201);
    const deadToken = status === 410 || (status === 400 && (reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic'));
    if (deadToken) return reply(410, `apns: ${reason}`);
    if (status === 413 || status === 429) return reply(status, `apns: ${reason}`);
    return reply(502, `apns: ${reason}`);
}

export default {
    // fetch 要包一层：把全局 fetch 挂到对象上再调用，Workers 会报 Illegal invocation。
    fetch: (request: Request, env: Env) => handleRequest(request, env, { fetch: (url, init) => fetch(url, init), now: () => Date.now() }),
};
