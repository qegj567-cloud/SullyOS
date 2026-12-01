import { beforeAll, describe, expect, it, vi } from 'vitest';
import { handleRequest, type Env } from './index';

const TOKEN = 'ab'.repeat(32);
const BUCKET_START = 1_800_000_000; // 正好落在 30 分钟段的起点
const NOW_MS = (BUCKET_START + 1234) * 1000;

let keyPair: CryptoKeyPair;
let env: Env;

beforeAll(async () => {
    keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey));
    const b64 = btoa(String.fromCharCode(...der)).replace(/.{64}/g, '$&\n');
    env = {
        APNS_KEY_ID: 'KEY1234567',
        APNS_TEAM_ID: 'TEAM123456',
        APNS_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`,
        APNS_TOPIC: 'com.friedsully.os',
    };
});

function push(options: { body?: Uint8Array<ArrayBuffer>; headers?: Record<string, string>; path?: string; method?: string } = {}): Request {
    const { body = new Uint8Array([1, 2, 3]), headers = {}, path = `/apns/v1/${TOKEN}`, method = 'POST' } = options;
    return new Request(`https://apns-relay.friedsully.com${path}`, {
        method,
        headers: { 'Content-Encoding': 'aes128gcm', TTL: '60', ...headers },
        body: method === 'POST' ? body : undefined,
    });
}

const apnsReject = (status: number, reason: string) => new Response(JSON.stringify({ reason }), { status });

// 按顺序回放 APNs 的响应
function apns(...responses: Array<Response | Error>) {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => {
        const next = responses.shift();
        if (!next || next instanceof Error) throw next ?? new Error('no more responses');
        return next;
    });
    return fetch;
}

async function send(request: Request, fetch = apns(new Response(null, { status: 200 })), now = NOW_MS, overrides: Partial<Env> = {}) {
    const res = await handleRequest(request, { ...env, ...overrides }, { fetch, now: () => now });
    return { res, text: await res.text(), fetch };
}

const sentHeaders = (fetch: ReturnType<typeof apns>, call = 0) => fetch.mock.calls[call][1].headers as Record<string, string>;
const sentPayload = (fetch: ReturnType<typeof apns>) => JSON.parse(fetch.mock.calls[0][1].body as string);

const fromBase64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

describe('apns-relay 转发', () => {
    it('转发到生产环境，头与负载符合约定，返回 201', async () => {
        const { res, text, fetch } = await send(push());
        expect(res.status).toBe(201);
        expect(text).toBe('');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0][0]).toBe(`https://api.push.apple.com/3/device/${TOKEN}`);
        const headers = sentHeaders(fetch);
        expect(headers).toEqual({
            authorization: expect.stringMatching(/^bearer [\w-]+\.[\w-]+\.[\w-]+$/),
            'apns-topic': 'com.friedsully.os',
            'apns-push-type': 'alert',
            'apns-priority': '10',
            'apns-expiration': String(BUCKET_START + 1234 + 60),
            'content-type': 'application/json',
        });
        expect(sentPayload(fetch)).toEqual({
            aps: { alert: { title: '糯米机', body: '收到一条新消息' }, sound: 'default', 'mutable-content': 1 },
            amsg: 'AQID',
        });
    });

    it('amsg 是请求体的标准 base64（带补位），能原样解回', async () => {
        const body = Uint8Array.from({ length: 2900 }, (_, i) => (i * 37 + 251) & 0xff);
        const { res, fetch } = await send(push({ body }));
        expect(res.status).toBe(201);
        const { amsg } = sentPayload(fetch);
        expect(amsg).toMatch(/^[A-Za-z0-9+/]+=$/);
        expect(Uint8Array.from(atob(amsg), c => c.charCodeAt(0))).toEqual(body);
    });

    it.each([
        ['60', BUCKET_START + 1234 + 60],
        ['99999999', BUCKET_START + 1234 + 2419200],
        ['0', 0],
        ['abc', BUCKET_START + 1234 + 2419200],
        [null, BUCKET_START + 1234 + 2419200],
    ])('TTL %s → apns-expiration %d', async (ttl, expected) => {
        const request = push();
        if (ttl === null) request.headers.delete('TTL');
        else request.headers.set('TTL', ttl);
        const { fetch } = await send(request);
        expect(sentHeaders(fetch)['apns-expiration']).toBe(String(expected));
    });
});

describe('apns-relay 生产 / 沙盒与返回码', () => {
    it('生产环境 BadDeviceToken → 换沙盒重试，成功返回 201', async () => {
        const fetch = apns(apnsReject(400, 'BadDeviceToken'), new Response(null, { status: 200 }));
        const { res } = await send(push(), fetch);
        expect(res.status).toBe(201);
        expect(fetch.mock.calls.map(c => c[0])).toEqual([
            `https://api.push.apple.com/3/device/${TOKEN}`,
            `https://api.sandbox.push.apple.com/3/device/${TOKEN}`,
        ]);
        expect(fetch.mock.calls[1][1]).toEqual(fetch.mock.calls[0][1]);
    });

    it('配了沙盒密钥时，沙盒重试用沙盒那把签名，生产仍用生产那把', async () => {
        const sandbox = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
        const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', sandbox.privateKey));
        const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`;
        const fetch = apns(apnsReject(400, 'BadDeviceToken'), new Response(null, { status: 200 }));
        const { res } = await send(push(), fetch, NOW_MS, { APNS_SANDBOX_KEY_ID: 'SANDBOX123', APNS_SANDBOX_PRIVATE_KEY: pem });
        expect(res.status).toBe(201);
        const jwtOf = (call: number) => sentHeaders(fetch, call).authorization.slice('bearer '.length);
        const kid = (jwt: string) => JSON.parse(new TextDecoder().decode(fromBase64url(jwt.split('.')[0]))).kid;
        expect(kid(jwtOf(0))).toBe('KEY1234567');
        expect(kid(jwtOf(1))).toBe('SANDBOX123');
        const [header, claims, signature] = jwtOf(1).split('.');
        const publicKey = await crypto.subtle.exportKey('jwk', sandbox.publicKey);
        const verifier = await crypto.subtle.importKey('jwk', publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifier, fromBase64url(signature), new TextEncoder().encode(`${header}.${claims}`));
        expect(valid).toBe(true);
    });

    it('两边都 BadDeviceToken → 410', async () => {
        const fetch = apns(apnsReject(400, 'BadDeviceToken'), apnsReject(400, 'BadDeviceToken'));
        const { res } = await send(push(), fetch);
        expect(res.status).toBe(410);
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it.each([
        [apnsReject(400, 'DeviceTokenNotForTopic'), 410],
        [apnsReject(410, 'Unregistered'), 410],
        [apnsReject(413, 'PayloadTooLarge'), 413],
        [apnsReject(429, 'TooManyRequests'), 429],
        [apnsReject(403, 'InvalidProviderToken'), 502],
        [apnsReject(400, 'BadTopic'), 502],
        [apnsReject(500, 'InternalServerError'), 502],
        [new Response('<html>oops</html>', { status: 503 }), 502],
        [new Error('network down'), 502],
    ])('APNs %# → %d，只试一次', async (upstream, expected) => {
        const fetch = apns(upstream);
        const { res } = await send(push(), fetch);
        expect(res.status).toBe(expected);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('任何返回里都不带设备令牌', async () => {
        const cases: Array<() => Promise<{ text: string }>> = [
            () => send(push()),
            () => send(push(), apns(apnsReject(400, 'BadDeviceToken'), apnsReject(400, 'BadDeviceToken'))),
            () => send(push(), apns(apnsReject(403, 'InvalidProviderToken'))),
            () => send(push(), apns(new Response(`device ${TOKEN} gone`, { status: 400 }))),
            () => send(push(), apns(new Error(TOKEN))),
            () => send(push({ method: 'GET' })),
            () => send(push({ headers: { 'Content-Encoding': 'aesgcm' } })),
            () => send(push({ body: new Uint8Array(2901) })),
            () => send(push(), undefined, NOW_MS, { APNS_TOPIC: '' }),
        ];
        for (const run of cases) expect((await run()).text).not.toContain(TOKEN);
    });
});

describe('apns-relay 拒收', () => {
    it.each([
        ['/apns/v1/' + 'AB'.repeat(32), 404],
        ['/apns/v1/' + 'ab'.repeat(31), 404],
        ['/apns/v1/' + 'a'.repeat(201), 404],
        ['/apns/v1/' + TOKEN + '/x', 404],
        ['/', 404],
    ])('路径 %s → %d', async (path, expected) => {
        const { res, fetch } = await send(push({ path }));
        expect(res.status).toBe(expected);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('非 POST → 405', async () => {
        const { res } = await send(push({ method: 'GET' }));
        expect(res.status).toBe(405);
    });

    it.each([
        [{ 'Content-Encoding': 'aesgcm' }, 415],
        [{ 'Content-Encoding': '' }, 415],
        [{ 'Content-Encoding': 'AES128GCM' }, 201],
    ])('编码 %o → %d', async (headers, expected) => {
        const { res } = await send(push({ headers }));
        expect(res.status).toBe(expected);
    });

    it.each([
        [0, 413],
        [2901, 413],
        [2900, 201],
        [1, 201],
    ])('请求体 %d 字节 → %d', async (size, expected) => {
        const { res } = await send(push({ body: new Uint8Array(size) }));
        expect(res.status).toBe(expected);
    });

    it.each(['APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_PRIVATE_KEY', 'APNS_TOPIC'] as const)('缺 %s → 503', async (name) => {
        const { res, text, fetch } = await send(push(), undefined, NOW_MS, { [name]: undefined });
        expect(res.status).toBe(503);
        expect(text).toBe('relay not configured');
        expect(fetch).not.toHaveBeenCalled();
    });

    it('私钥解不开 → 502，不去请求 APNs', async () => {
        const { res, fetch } = await send(push(), undefined, NOW_MS, { APNS_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\nnot a key\n-----END PRIVATE KEY-----' });
        expect(res.status).toBe(502);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('限流不放行 → 429，按设备令牌计数', async () => {
        const limit = vi.fn(async () => ({ success: false }));
        const { res, fetch } = await send(push(), undefined, NOW_MS, { PER_DEVICE: { limit } });
        expect(res.status).toBe(429);
        expect(limit).toHaveBeenCalledWith({ key: TOKEN });
        expect(fetch).not.toHaveBeenCalled();
    });

    it('限流放行 → 照常转发', async () => {
        const limit = vi.fn(async () => ({ success: true }));
        const { res } = await send(push(), undefined, NOW_MS, { PER_DEVICE: { limit } });
        expect(res.status).toBe(201);
    });
});

describe('apns-relay 签名令牌', () => {
    it('ES256 JWT 能用对应公钥验过，iat 取 30 分钟段起点，带 kid', async () => {
        const { fetch } = await send(push());
        const jwt = sentHeaders(fetch).authorization.slice('bearer '.length);
        const [header, claims, signature] = jwt.split('.');
        expect(JSON.parse(new TextDecoder().decode(fromBase64url(header)))).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
        expect(JSON.parse(new TextDecoder().decode(fromBase64url(claims)))).toEqual({ iss: 'TEAM123456', iat: BUCKET_START });
        const valid = await crypto.subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' },
            keyPair.publicKey,
            fromBase64url(signature),
            new TextEncoder().encode(`${header}.${claims}`),
        );
        expect(valid).toBe(true);
    });

    it('同一段内复用令牌，跨段换新', async () => {
        // ECDSA 签名带随机数，两次现签一定不同；相同就说明是缓存的。
        const base = (BUCKET_START + 1800 * 10) * 1000;
        const first = sentHeaders((await send(push(), undefined, base + 1000)).fetch).authorization;
        const second = sentHeaders((await send(push(), undefined, base + 1799_000)).fetch).authorization;
        const next = sentHeaders((await send(push(), undefined, base + 1800_000)).fetch).authorization;
        expect(second).toBe(first);
        expect(next).not.toBe(first);
        const iat = (auth: string) => JSON.parse(new TextDecoder().decode(fromBase64url(auth.split('.')[1]))).iat;
        expect(iat(next) - iat(first)).toBe(1800);
    });
});
