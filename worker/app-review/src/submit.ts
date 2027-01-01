// 应用内送审里直接对着用户的部分：Discord 登录和收上传的文件。认人之后的下单、转到审核频道都在中转（infra/amsg-relay/relay.py），
// 它带管理令牌来调 /admin/*。设计见 docs/custom-apps.md「在应用里送审」。
// 线上关着 Workers Logs，console 只在 `wrangler tail` 排查时看得到；写失败原因，不写编号、凭证和账号。

import { sniffImageMime } from '../../../utils/customApps/package';
import { PACKAGE_MAX_BYTES } from '../../../utils/customApps/limits';
import {
    DAY_MS, SCREENSHOT_MAX_BYTES, SCREENSHOT_TYPES, hex, readLimited, sha256Hex, type Deps, type Env,
} from './common';

/**
 * 先只对官方网址和官方安卓包开放：送审凭证交给任意网址有被冒用的风险。iOS 包没有送审入口，不在里面，另见 IOS_ORIGIN。
 * 和 infra/amsg-relay/relay.py 的 ALLOWED_ORIGINS 除 iOS 那条外一致，utils/amsgRelay.test.ts 对照两边。
 */
export const SUBMIT_ORIGINS = ['https://qegj567-cloud.github.io', 'https://sully-os-nu.vercel.app', 'https://friedsully.com', 'https://localhost'];

/** iOS 安装包。Discord 登录和问题反馈共用，所以登录的几个接口放行它，传文件的不放行。 */
const IOS_ORIGIN = 'capacitor://localhost';

const allowedOrigin = (request: Request, env: Env, login: boolean): string | null => {
    const origin = request.headers.get('origin');
    return origin && [...SUBMIT_ORIGINS, ...(login ? [IOS_ORIGIN] : []), ...(env.DEV_ORIGINS ?? '').split(',').filter(Boolean)].includes(origin) ? origin : null;
};

const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
export const randomId = () => hex(crypto.getRandomValues(new Uint8Array(16)));

class Failure extends Error {
    constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

// ─── Discord 登录 ───
//
// iOS 主屏幕网页版和 Safari 的存储是分开的，安卓包也要跳到外部浏览器，登录结果不能靠跳回原页面带回去：
// 应用先要一个登录编号，用户在外部浏览器登录、确认，应用再凭编号来取。
// 登录地址谁都能发给别人，所以应用和登录页显示同一个核对码，登录页上再点一次确认才算数。

const LOGIN_TTL_MS = 10 * 60_000;
/** 连续这么久没用才过期：签发时给满，之后每次使用由 index.ts 的 handleSession 顺延。 */
export const SESSION_TTL_MS = 30 * DAY_MS;
/** 凭证的样子：前缀加 43 个字符。中转按前缀和长度把它和中转令牌分开。 */
export const SESSION_PATTERN = /^aps_[A-Za-z0-9_-]{43}$/;

const loginConfigured = (env: Env) => Boolean(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET && env.PUBLIC_URL);
const discordUrl = (env: Env) => env.DISCORD_URL || 'https://discord.com';
const callbackUrl = (env: Env) => `${env.PUBLIC_URL}/login/callback`;

async function hmac(env: Env, text: string): Promise<Uint8Array> {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.DISCORD_CLIENT_SECRET!), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}

const sign = async (env: Env, text: string) => hex(await hmac(env, text)).slice(0, 32);

/** 应用和登录页各自显示的核对码，从登录编号的哈希算，两边不用另外对。 */
const codeOf = (loginHash: string) => {
    const digits = String(parseInt(loginHash.slice(0, 12), 16) % 1_000_000).padStart(6, '0');
    return `${digits.slice(0, 3)} ${digits.slice(3)}`;
};

/** 开始时不落库（谁都能调）：编号的哈希和时间签名后放进 state，从 Discord 回来时再验。 */
async function startLogin(env: Env): Promise<unknown> {
    if (!loginConfigured(env)) throw new Failure(503, 'login_unavailable', 'Discord 登录尚未开放');
    const loginId = randomToken();
    const loginHash = await sha256Hex(loginId);
    const now = Date.now();
    const state = `${now}.${loginHash}`;
    const query = new URLSearchParams({
        response_type: 'code', client_id: env.DISCORD_CLIENT_ID!, scope: 'identify', redirect_uri: callbackUrl(env),
        state: `${state}.${await sign(env, state)}`, prompt: 'consent',
    });
    return { loginId, loginUrl: `${discordUrl(env)}/oauth2/authorize?${query}`, code: codeOf(loginHash), expiresAt: now + LOGIN_TTL_MS };
}

/**
 * 取登录结果。没有记录的一律当还没登录完：应用自己按 expiresAt 停。
 * 回音可能在路上丢掉，所以登录过期前拿同一个编号再取，得到的是同一张凭证：凭证由编号和密钥算出来，库里仍然只存哈希。
 * 退出登录后凭证那行没了，再取是 expired，不会重新发。
 * 取走后留一行 used 占着：删掉的话，同一个登录地址再授权一次又能换个账号登录。发凭证和改状态在一个批次里，不会只做一半。
 */
async function loginResult(request: Request, env: Env): Promise<unknown> {
    if (!loginConfigured(env)) throw new Failure(503, 'login_unavailable', 'Discord 登录尚未开放');
    const body = await request.json().catch(() => null) as { loginId?: unknown } | null;
    if (typeof body?.loginId !== 'string' || body.loginId.length > 100) throw new Failure(400, 'invalid_request', '登录编号有误');
    const loginHash = await sha256Hex(body.loginId);
    const credential = `aps_${base64Url(await hmac(env, `session:${body.loginId}`))}`;
    const tokenHash = await sha256Hex(credential);
    const now = Date.now();
    const [found, , , session] = await env.DB.batch([
        env.DB.prepare('SELECT status, name, created_at FROM logins WHERE login_hash = ?').bind(loginHash),
        env.DB.prepare(`
            INSERT INTO sessions (token_hash, discord_id, expires_at)
            SELECT ?, discord_id, ? FROM logins WHERE login_hash = ? AND status = 'confirmed' AND created_at >= ?
        `).bind(tokenHash, now + SESSION_TTL_MS, loginHash, now - LOGIN_TTL_MS),
        env.DB.prepare(`
            UPDATE logins SET status = CASE status WHEN 'confirmed' THEN 'used' ELSE status END, discord_id = NULL, name = NULL
            WHERE login_hash = ? AND status IN ('confirmed', 'denied')
        `).bind(loginHash),
        env.DB.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').bind(tokenHash),
    ]);
    const row = found.results?.[0] as { status: string; name: string | null; created_at: number } | undefined;
    if (!row) return { status: 'pending' };
    if (row.status === 'denied') return { status: 'denied' };
    if (row.created_at < now - LOGIN_TTL_MS) return { status: 'expired' };
    if (row.status === 'waiting') return { status: 'pending' };
    const issued = session.results?.[0] as { expires_at: number } | undefined;
    if (!issued) return { status: 'expired' };
    // 账号名第一次取走时就删了，再取时是空的，应用只写「已登录」
    return { status: 'done', credential, expiresAt: issued.expires_at, user: { name: row.name ?? '' } };
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

/** 登录过程中给用户看的网页。没有脚本，也不能被别的网页套进框里骗点。 */
function page(status: number, title: string, body: string): Response {
    return new Response(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:16px/1.7 system-ui,sans-serif;background:#f5f5f7;color:#1d1d1f}
main{box-sizing:border-box;width:100%;max-width:26rem;margin:1rem;padding:2rem 1.5rem;border-radius:1.25rem;background:#fff;text-align:center}
h1{margin:0 0 .75rem;font-size:1.25rem}p{margin:.5rem 0}.code{margin:1rem 0;font-size:2.25rem;font-weight:700;letter-spacing:.08em;font-variant-numeric:tabular-nums}
button{width:100%;min-height:3rem;margin-top:.75rem;border:0;border-radius:.875rem;font:inherit;font-weight:600;background:#e8e8ed;color:inherit}button.main{background:#4752c4;color:#fff}
@media (prefers-color-scheme:dark){body{background:#000;color:#f5f5f7}main{background:#1c1c1e}button{background:#2c2c2e}}
</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`, {
        status,
        headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        },
    });
}

const RETRY = '<p>请返回应用，重新发起登录。</p>';

/** 用授权码换出账号，换不出时抛出原因（Discord 的错误代号和状态码）。访问令牌只在这里用一次，用完就作废，不落库也不给应用。 */
async function discordUser(code: string, env: Env, deps: Deps): Promise<{ id: string; name: string }> {
    const agent = { 'user-agent': 'DiscordBot (https://friedsully.com, 1.0)' };
    const form = (fields: Record<string, string>) => ({
        method: 'POST',
        headers: { ...agent, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID!, client_secret: env.DISCORD_CLIENT_SECRET!, ...fields }).toString(),
    });
    const tokenRes = await deps.fetch(`${discordUrl(env)}/api/oauth2/token`, form({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl(env) }));
    const { access_token: token, error } = await tokenRes.json().catch(() => ({})) as { access_token?: string; error?: unknown };
    if (!tokenRes.ok || !token) throw new Error(`token ${typeof error === 'string' ? error.slice(0, 40) : ''} HTTP ${tokenRes.status}`);
    const userRes = await deps.fetch(`${discordUrl(env)}/api/users/@me`, { headers: { ...agent, authorization: `Bearer ${token}` } });
    const user = userRes.ok ? await userRes.json() as { id?: unknown; username?: unknown; global_name?: unknown } : null;
    // 作废失败不影响登录：这个令牌只能读账号名，几天后也会自己过期
    await deps.fetch(`${discordUrl(env)}/api/oauth2/token/revoke`, form({ token })).catch(() => undefined);
    if (typeof user?.id !== 'string' || !/^[0-9]{1,20}$/.test(user.id)) throw new Error(`user HTTP ${userRes.status}`);
    return { id: user.id, name: String(user.global_name || user.username || user.id).slice(0, 50) };
}

/** Discord 授权后落到这里：验 state，换出账号，显示核对码等本人确认。 */
async function loginCallback(url: URL, env: Env, deps: Deps): Promise<Response> {
    if (!loginConfigured(env)) return page(503, 'Discord 登录尚未开放', '');
    const [time, loginHash, signature] = (url.searchParams.get('state') ?? '').split('.');
    if (!signature || signature !== await sign(env, `${time}.${loginHash}`)) return page(400, '登录链接有误', RETRY);
    if (Number(time) < Date.now() - LOGIN_TTL_MS) return page(400, '登录已过期', RETRY);
    const code = url.searchParams.get('code');
    const save = (status: string, confirmHash: string | null, user: { id: string; name: string } | null) => env.DB.prepare(`
        INSERT INTO logins (login_hash, status, confirm_hash, discord_id, name, created_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT DO NOTHING RETURNING login_hash
    `).bind(loginHash, status, confirmHash, user?.id ?? null, user?.name ?? null, Number(time)).first();
    const refused = url.searchParams.get('error');
    if (refused === 'access_denied') {
        await save('denied', null, null);
        return page(200, '已取消登录', '<p>可关闭此页面并返回应用。</p>');
    }
    const failed = (reason: string) => {
        console.error('discord login failed:', reason);
        return page(502, '无法完成登录', `<p>Discord 未返回账号信息（${escapeHtml(reason)}）。</p>${RETRY}`);
    };
    if (!code) return failed((refused ?? 'no code').slice(0, 40));
    let user: { id: string; name: string };
    try { user = await discordUser(code, env, deps); } catch (error) { return failed(error instanceof Error ? error.message : 'unknown'); }
    const confirm = randomToken();
    if (!await save('waiting', await sha256Hex(confirm), user)) return page(409, '此登录链接已使用', RETRY);
    return page(200, '确认登录', `<p>Discord 账号：${escapeHtml(user.name)}</p>
<p>登录后可在应用内送审和管理自己的 App，以及浏览和发布社区反馈。</p>
<div class="code">${codeOf(loginHash)}</div>
<p>请核对应用中显示的数字。如不一致，或并非由你本人在应用中发起登录，请选择取消。</p>
<form method="post" action="/login/confirm"><input type="hidden" name="confirm" value="${confirm}">
<button class="main" name="action" value="ok">数字一致，确认登录</button><button name="action" value="cancel">取消</button></form>`);
}

async function loginConfirm(request: Request, env: Env): Promise<Response> {
    const body = await readLimited(request, 4096);
    const form = new URLSearchParams(body === 'too_large' ? '' : new TextDecoder().decode(body));
    const ok = form.get('action') === 'ok';
    const row = await env.DB.prepare(`UPDATE logins SET status = ?, confirm_hash = NULL WHERE confirm_hash = ? AND status = 'waiting' AND created_at >= ? RETURNING login_hash`)
        .bind(ok ? 'confirmed' : 'denied', await sha256Hex(form.get('confirm') ?? ''), Date.now() - LOGIN_TTL_MS).first();
    if (!row) return page(400, '登录已过期', RETRY);
    return ok ? page(200, '登录完成', '<p>请返回应用继续操作，此页面可以关闭。</p>') : page(200, '已取消登录', '<p>可关闭此页面并返回应用。</p>');
}

// ─── 收上传的文件 ───

/** 一张凭单从申请到提交最多这么久。 */
export const UPLOAD_TTL_MS = 2 * 3_600_000;
export const uploadKey = (id: string, name: string) => `uploads/${id}/${name}`;
const UPLOAD_PATH = /^\/uploads\/([0-9a-f]{32})\/(package|shot-([1-4]))$/;
const VIEW_PATH = /^\/uploads\/view\/([0-9a-f]{32})\/(package|shot-[1-4])(?:\.zip)?$/;

/** 收一个文件。这里只看大小和文件头，包合不合规在提交时由 /admin/submissions/package 整个验，验过就换成规范包。 */
async function receiveFile(request: Request, id: string, name: string, shot: string | undefined, env: Env): Promise<unknown> {
    const upload = await env.DB.prepare('SELECT kind, screenshots, files, created_at FROM uploads WHERE id = ?').bind(id)
        .first<{ kind: string; screenshots: number; files: string | null; created_at: number }>();
    if (!upload || upload.created_at < Date.now() - UPLOAD_TTL_MS) throw new Failure(404, 'upload_expired', '上传已过期，请重新提交');
    if (upload.files !== null) throw new Failure(409, 'upload_locked', '此次送审已提交，无法再更换文件');
    if (shot ? Number(shot) > upload.screenshots : upload.kind !== 'package') throw new Failure(400, 'invalid_request', '不在此次上传的文件范围内');
    const maxBytes = shot ? SCREENSHOT_MAX_BYTES : PACKAGE_MAX_BYTES;
    let bytes: Awaited<ReturnType<typeof readLimited>>;
    try {
        bytes = await readLimited(request, maxBytes);
    } catch (error) {
        console.warn('upload interrupted:', error);
        throw new Failure(400, 'interrupted', '上传中断，请重试');
    }
    if (bytes === 'too_large') throw new Failure(413, 'too_large', `${shot ? '每张截图' : 'App 包'}最多 ${maxBytes / 1024 / 1024} MB`);
    const image = shot ? sniffImageMime(bytes) : null;
    if (shot && (!image || !SCREENSHOT_TYPES.has(image))) throw new Failure(422, 'not_image', '截图仅支持 PNG、JPEG、WebP 格式');
    if (!shot && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new Failure(422, 'not_zip', '仅支持 .zip 格式的 App 包');
    // 内容可能传了很久，写进去之前再看一次锁没锁。剩下的一点空隙由取用的地方核对哈希兜住，见 viewFile 和 settleUpload
    if (!await env.DB.prepare('SELECT 1 AS yes FROM uploads WHERE id = ? AND files IS NULL').bind(id).first()) {
        throw new Failure(409, 'upload_locked', '此次送审已提交，无法再更换文件');
    }
    try {
        await env.PACKAGES.put(uploadKey(id, name), bytes, { httpMetadata: { contentType: image ?? 'application/zip' } });
    } catch (error) {
        console.error('upload put failed:', error);
        throw new Failure(502, 'storage_failed', '文件保存失败，请重试');
    }
    return { bytes: bytes.byteLength };
}

/**
 * 审核人（和替他把小文件转成附件的机器人）看待审的文件。地址里的编号只写进私密的审核频道；不带 CORS，图片由 Discord 自己来取。
 * 只发已经提交、内容和提交时记下的哈希一致的：否则作者可以让审核人看到一份、通过时放出另一份。
 */
async function viewFile(viewKey: string, name: string, env: Env): Promise<Response> {
    const notFound = () => new Response('not found', { status: 404 });
    const upload = await env.DB.prepare('SELECT id, kind, files FROM uploads WHERE view_key = ?').bind(viewKey)
        .first<{ id: string; kind: string; files: string | null }>();
    const object = upload?.files && await env.PACKAGES.get(uploadKey(upload.id, name));
    if (!object) return notFound();
    // files 按「包（送包时才有）、第 1 张、第 2 张…」排
    const index = (name === 'package' ? 0 : Number(name.slice(5))) - (upload.kind === 'package' ? 0 : 1);
    const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
    if (await sha256Hex(bytes) !== (JSON.parse(upload.files!) as string[])[index]) return notFound();
    return new Response(bytes, {
        headers: {
            'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
            'content-length': String(object.size),
            'x-content-type-options': 'nosniff',
            'x-robots-tag': 'noindex',
            'cache-control': 'private, max-age=3600',
            ...(name === 'package' ? { 'content-disposition': 'attachment; filename="package.zip"' } : {}),
        },
    });
}

/**
 * 定时任务：没提交的上传放一天删掉；提交过的跟着送审记录走，记录清掉（处理后 90 天）文件就删。
 * 一次最多 150 组：每组最多 6 个对象，R2 一次最多删 1000 个键。没删完的下次接着删。
 */
export async function pruneSubmitData(env: Env): Promise<void> {
    const now = Date.now();
    await env.DB.batch([
        env.DB.prepare('DELETE FROM logins WHERE created_at < ?').bind(now - LOGIN_TTL_MS),
        env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    ]);
    const { results } = await env.DB.prepare(`
        SELECT id FROM uploads WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.upload_id = uploads.id) LIMIT 150
    `).bind(now - DAY_MS).all<{ id: string }>();
    if (results.length === 0) return;
    await env.PACKAGES.delete(results.flatMap(({ id }) => ['package', 'icon', 'shot-1', 'shot-2', 'shot-3', 'shot-4'].map(name => uploadKey(id, name))));
    await env.DB.prepare('DELETE FROM uploads WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(results.map(row => row.id))).run();
}

// ─── 路由 ───

/** 不是这部分的地址返回 null。 */
export async function handleSubmitRequest(request: Request, url: URL, env: Env, deps: Deps): Promise<Response | null> {
    const view = VIEW_PATH.exec(url.pathname);
    if (view) return request.method === 'GET' ? viewFile(view[1], view[2], env) : new Response('method not allowed', { status: 405 });
    if (url.pathname === '/login/callback' && request.method === 'GET') return loginCallback(url, env, deps);
    if (url.pathname === '/login/confirm' && request.method === 'POST') return loginConfirm(request, env);

    const file = UPLOAD_PATH.exec(url.pathname);
    const [method, run]: [string, () => Promise<unknown>] | [null, null] = url.pathname === '/submit/config'
        ? ['GET', async () => ({ v: 1, discordLogin: loginConfigured(env) })]
        : url.pathname === '/login/start' ? ['POST', () => startLogin(env)]
        : url.pathname === '/login/result' ? ['POST', () => loginResult(request, env)]
        : file ? ['PUT', () => receiveFile(request, file[1], file[2], file[3], env)]
        : [null, null];
    if (!method) return null;

    const origin = allowedOrigin(request, env, !file);
    const headers: Record<string, string> = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', vary: 'Origin' };
    // 来源不在名单里也要让页面读得到原因；这几个接口不认 Cookie，放行读取不多给什么
    headers['access-control-allow-origin'] = origin ?? '*';
    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: {
            ...headers, 'access-control-allow-methods': `${method}, OPTIONS`, 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400',
        } });
    }
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } });
    if (request.method !== method) return reply(405, { error: 'invalid_request', message: '请求方式有误' });
    if (!origin) return reply(403, { error: 'unofficial_client', message: '应用内送审仅限官方网页版与官方安卓版使用，请前往官方 Discord 社区送审' });
    try {
        return reply(200, await run());
    } catch (error) {
        if (error instanceof Failure) return reply(error.status, { error: error.code, message: error.message });
        console.error('submit request failed:', error);
        return reply(502, { error: 'storage_failed', message: '服务出错，请重试' });
    }
}
