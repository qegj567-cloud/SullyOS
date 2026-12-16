// SullyOS 自定义 App 审核库：发布过审名单、托管过审的包，供审核机器人通过和撤销。
// 设计见 docs/custom-apps.md「落地分期」的「第五期已定的做法」；指纹和名单格式在 utils/customApps/review.ts，客户端共用同一份。
// 请求里的文字一律当不可信输入，包里的文字（名字、作者、简介）也是。不写日志。

import { PACKAGE_MAX_BYTES } from '../../../utils/customApps/limits';
import { readCustomAppPackage } from '../../../utils/customApps/package';
import { FINGERPRINT_PATTERN, REVOKE_REASON_MAX_LENGTH, customAppFingerprint, type CustomAppReviewList } from '../../../utils/customApps/review';

// ─── 绑定（只声明用到的部分，不依赖 @cloudflare/workers-types） ───

export interface Statement {
    bind(...values: unknown[]): Statement;
    first<T>(): Promise<T | null>;
    all<T>(): Promise<{ results: T[] }>;
    run(): Promise<unknown>;
}

export interface Database {
    prepare(query: string): Statement;
    batch(statements: Statement[]): Promise<unknown[]>;
}

export interface PackageBucket {
    put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
    get(key: string): Promise<{ body: ReadableStream; size: number } | null>;
    delete(key: string): Promise<void>;
}

export interface Env {
    DB: Database;
    PACKAGES: PackageBucket;
    /** 审核机器人（中转服务器）用的管理密钥，`wrangler secret put` 设置。 */
    ADMIN_TOKEN?: string;
    /** 安装链接指向的站点。 */
    SITE_URL?: string;
}

export interface Deps {
    fetch: (url: string, init: RequestInit) => Promise<Response>;
}

// ─── 名单 ───

const EMPTY_LIST: CustomAppReviewList = { v: 1, reviewed: [], revoked: {} };

/**
 * 按登记表重拼公开名单，整份写进 review_list 那一行。总是和改登记的语句放进同一个 batch：
 * D1 的 batch 是一个事务，任何一句失败整批不生效，不会出现「登记改了、名单没跟上」。
 * 子查询的结果会丢掉 JSON 标记，要再套一层 json()，否则会被当成字符串嵌进去。
 *
 * shortcut: 整份名单放在 D1 的一行里，单行上限 2 MB。过审的指纹每条约 67 字节（约三万条），
 * 撤销的一条带原因最多约 1.6 KB（约一千二百条）。接近上限之前，改成把名单写进 R2 的一个对象（/list 仍是一次读），
 * 或者按指纹前缀拆成几行。
 */
const rebuildList = (db: Database): Statement => db.prepare(`
    INSERT INTO review_list (id, body, version)
    VALUES (1, json_object(
        'v', 1,
        'reviewed', json((SELECT json_group_array(fingerprint) FROM (SELECT fingerprint FROM apps WHERE status = 'reviewed' ORDER BY fingerprint))),
        'revoked', json((SELECT json_group_object(fingerprint, revoke_reason) FROM apps WHERE status = 'revoked'))
    ), 1)
    ON CONFLICT (id) DO UPDATE SET body = excluded.body, version = review_list.version + 1
`);

const PUBLIC_HEADERS = {
    'access-control-allow-origin': '*',
    'x-content-type-options': 'nosniff',
};

async function handleList(request: Request, env: Env): Promise<Response> {
    // 名单每次打开自定义 App 都会拉：只读预先拼好的那一行，不扫登记表
    const row = await env.DB.prepare('SELECT body, version FROM review_list WHERE id = 1').first<{ body: string; version: number }>();
    const headers: Record<string, string> = {
        ...PUBLIC_HEADERS,
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=60',
    };
    if (!row) return new Response(JSON.stringify(EMPTY_LIST), { headers });
    const etag = `"${row.version}"`;
    headers.etag = etag;
    if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
    return new Response(row.body, { headers });
}

const PACKAGE_PATH = /^\/packages\/([0-9a-f]{64})\.zip$/;
const packageKey = (fingerprint: string) => `packages/${fingerprint}.zip`;

async function handlePackage(fingerprint: string, env: Env): Promise<Response> {
    const plain = (status: number, body: string) =>
        new Response(body, { status, headers: { ...PUBLIC_HEADERS, 'content-type': 'text/plain; charset=utf-8' } });
    // 先看登记：撤销时先改登记再删包，删包失败留下的对象也不会再被发出去
    const row = await env.DB.prepare('SELECT app_id, status FROM apps WHERE fingerprint = ?').bind(fingerprint).first<{ app_id: string; status: string }>();
    if (!row) return plain(404, 'not found');
    if (row.status !== 'reviewed') return plain(410, 'revoked');
    const object = await env.PACKAGES.get(packageKey(fingerprint));
    if (!object) return plain(404, 'not found');
    return new Response(object.body, {
        headers: {
            ...PUBLIC_HEADERS,
            'content-type': 'application/zip',
            'content-length': String(object.size),
            // 审核可以撤销，不能 immutable
            'cache-control': 'public, max-age=300',
            // app id 过了 manifest 的白名单正则（小写字母数字和 .-），可以直接放进文件名
            'content-disposition': `attachment; filename="${row.app_id}.zip"`,
        },
    });
}

// ─── 管理接口 ───

const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

/** 两边各算一次 SHA-256 再逐字节比，耗时和密钥内容、长度都无关。 */
async function tokenMatches(given: string, expected: string): Promise<boolean> {
    const encoder = new TextEncoder();
    const [a, b] = await Promise.all([given, expected].map(value => crypto.subtle.digest('SHA-256', encoder.encode(value))));
    const x = new Uint8Array(a);
    const y = new Uint8Array(b);
    let diff = 0;
    for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
    return diff === 0;
}

/** Discord 附件的地址只认这两个主机：不能把这里当成任意抓取器。 */
const ATTACHMENT_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);
const DISCORD_ID = /^[0-9]{1,20}$/;
const APP_ID = /^[a-z0-9][a-z0-9.-]{2,63}$/;
const BIDI_CONTROLS = /\p{Bidi_Control}/gu;
const REASON_FORBIDDEN = /[\p{Zl}\p{Zp}]|(?![\n\t])\p{Cc}/u;

class BadRequest extends Error {}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function discordId(value: unknown): string {
    if (typeof value !== 'string' || !DISCORD_ID.test(value)) throw new BadRequest('Discord ID 只能是数字');
    return value;
}

function attachmentUrl(value: unknown): string {
    let url: URL;
    try { url = new URL(typeof value === 'string' ? value : ''); } catch { throw new BadRequest('附件地址不合规'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !ATTACHMENT_HOSTS.has(url.hostname)) {
        throw new BadRequest('附件地址只能是 Discord 的附件');
    }
    return url.toString();
}

/** 撤销原因：去掉改变文字方向的字符和首尾空白，可以换行。长度按客户端截取的口径（UTF-16 单元）算。 */
function revokeReason(value: unknown): string {
    if (typeof value !== 'string') throw new BadRequest('缺少撤销原因');
    const reason = value.replace(BIDI_CONTROLS, '').trim();
    if (reason.length < 1 || reason.length > REVOKE_REASON_MAX_LENGTH) throw new BadRequest(`撤销原因要 1～${REVOKE_REASON_MAX_LENGTH} 字`);
    if (REASON_FORBIDDEN.test(reason)) throw new BadRequest('撤销原因里有控制字符');
    return reason;
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
    let body: unknown;
    try { body = await request.json(); } catch { throw new BadRequest('请求体不是 JSON'); }
    if (!isObject(body)) throw new BadRequest('请求体不是 JSON 对象');
    return body;
}

const PACKAGE_TOO_LARGE = `App 包最多 ${PACKAGE_MAX_BYTES / 1024 / 1024} MB`;

/** 下载附件：不跟随跳转，边读边数，超过包的上限就断开，不把任意大的文件读进内存。 */
async function download(url: string, deps: Deps): Promise<Uint8Array<ArrayBuffer> | Response> {
    let res: Response;
    try {
        res = await deps.fetch(url, { redirect: 'manual' });
    } catch {
        return json(502, { error: '附件下载失败' });
    }
    if (res.status !== 200) {
        await res.body?.cancel();
        return json(502, { error: `附件下载失败（HTTP ${res.status}）` });
    }
    if (Number(res.headers.get('content-length')) > PACKAGE_MAX_BYTES) {
        await res.body?.cancel();
        return json(413, { error: PACKAGE_TOO_LARGE });
    }
    const reader = res.body?.getReader();
    if (!reader) return new Uint8Array(0);
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            length += value.length;
            if (length > PACKAGE_MAX_BYTES) {
                await reader.cancel();
                return json(413, { error: PACKAGE_TOO_LARGE });
            }
            chunks.push(value);
        }
    } catch {
        return json(502, { error: '附件下载中断' });
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
}

async function sha256Hex(text: string): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** 下载附件、校验包、算指纹。approve 和 inspect 共用；不合规时返回要回给机器人的响应。 */
async function fetchPackage(body: Record<string, unknown>, deps: Deps) {
    const url = attachmentUrl(body.attachmentUrl);
    const downloaded = await download(url, deps);
    if (downloaded instanceof Response) return downloaded;
    let pkg: Awaited<ReturnType<typeof readCustomAppPackage>>;
    try {
        pkg = await readCustomAppPackage(new Blob([downloaded]));
    } catch (error) {
        // 抛出的是给用户看的中文原因，机器人原样转给审核人
        return json(422, { error: error instanceof Error ? error.message : 'App 包不合规' });
    }
    return { downloaded, pkg, fingerprint: await customAppFingerprint(pkg) };
}

/** 只验包、算指纹，不存包也不写登记：审核人点通过之前先看这个包是什么、同一个 app id 以前谁送过。 */
async function handleInspect(request: Request, env: Env, deps: Deps): Promise<Response> {
    const fetched = await fetchPackage(await readJson(request), deps);
    if (fetched instanceof Response) return fetched;
    const { pkg: { manifest }, fingerprint } = fetched;
    const current = await env.DB.prepare('SELECT status FROM apps WHERE fingerprint = ?').bind(fingerprint).first<{ status: string }>();
    const { results: sameApp } = await env.DB.prepare(`
        SELECT fingerprint, version, status, author_discord_id AS authorId, post_url AS postUrl
        FROM apps WHERE app_id = ? ORDER BY approved_at DESC LIMIT 20
    `).bind(manifest.id).all();
    return json(200, {
        fingerprint,
        appId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        author: manifest.author,
        description: manifest.description,
        status: current?.status ?? 'none',
        sameApp,
    });
}

async function handleApprove(request: Request, env: Env, deps: Deps): Promise<Response> {
    const body = await readJson(request);
    const reviewerId = discordId(body.reviewerId);
    const authorId = body.authorId === undefined || body.authorId === null ? null : discordId(body.authorId);

    const fetched = await fetchPackage(body, deps);
    if (fetched instanceof Response) return fetched;
    const { downloaded, pkg, fingerprint } = fetched;
    const codeSha256 = await sha256Hex(pkg.code);
    const { manifest } = pkg;

    const previous = await env.DB.prepare('SELECT status, author_discord_id, post_url FROM apps WHERE fingerprint = ?').bind(fingerprint)
        .first<{ status: string; author_discord_id: string | null; post_url: string | null }>();
    const already = previous?.status === 'reviewed';

    // R2 和 D1 没有跨服务的事务：先存包再登记。登记失败时删掉刚存的包，免得留下没登记的对象。
    const key = packageKey(fingerprint);
    try {
        await env.PACKAGES.put(key, downloaded, { httpMetadata: { contentType: 'application/zip' } });
    } catch {
        return json(500, { error: '存包失败，请重试' });
    }
    const now = Date.now();
    try {
        await env.DB.batch([
            env.DB.prepare(`
                INSERT INTO apps (fingerprint, app_id, name, version, author, description, code_sha256, zip_bytes, status,
                                  author_discord_id, reviewer_discord_id, approved_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'reviewed', ?, ?, ?)
                ON CONFLICT (fingerprint) DO UPDATE SET
                    status = 'reviewed', revoke_reason = NULL, revoker_discord_id = NULL, revoked_at = NULL,
                    zip_bytes = excluded.zip_bytes,
                    author_discord_id = COALESCE(excluded.author_discord_id, apps.author_discord_id),
                    reviewer_discord_id = excluded.reviewer_discord_id,
                    approved_at = excluded.approved_at
            `).bind(fingerprint, manifest.id, manifest.name, manifest.version, manifest.author, manifest.description,
                codeSha256, downloaded.byteLength, authorId, reviewerId, now),
            rebuildList(env.DB),
        ]);
    } catch {
        // 之前就过审的包，旧对象已被这次的同指纹内容覆盖，仍然对得上登记，不能删
        if (!already) await env.PACKAGES.delete(key).catch(() => undefined);
        return json(500, { error: '登记失败，请重试' });
    }

    const siteUrl = (env.SITE_URL || 'https://friedsully.com').replace(/\/$/, '');
    return json(200, {
        fingerprint,
        appId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        author: manifest.author,
        description: manifest.description,
        // 和上面 upsert 的 COALESCE 同一口径
        authorId: authorId ?? previous?.author_discord_id ?? null,
        postUrl: previous?.post_url ?? null,
        installUrl: `${siteUrl}/?install-app=${fingerprint}`,
        already,
    });
}

function fingerprintOf(value: unknown): string {
    if (typeof value !== 'string' || !FINGERPRINT_PATTERN.test(value)) throw new BadRequest('指纹应是 64 位小写十六进制');
    return value;
}

async function handleRevoke(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const fingerprint = fingerprintOf(body.fingerprint);
    const reason = revokeReason(body.reason);
    const revokerId = discordId(body.reviewerId);

    const row = await env.DB.prepare('SELECT app_id, name, version, description, author_discord_id, post_url FROM apps WHERE fingerprint = ?').bind(fingerprint)
        .first<{ app_id: string; name: string; version: string; description: string; author_discord_id: string | null; post_url: string | null }>();
    if (!row) return json(404, { error: '这个指纹没有登记过' });

    // 先改登记再删包：/packages 先看登记，删包失败时旧对象也不会再被发出去，重新撤销一次就能删掉
    await env.DB.batch([
        env.DB.prepare(`UPDATE apps SET status = 'revoked', revoke_reason = ?, revoker_discord_id = ?, revoked_at = ? WHERE fingerprint = ?`)
            .bind(reason, revokerId, Date.now(), fingerprint),
        rebuildList(env.DB),
    ]);
    try {
        await env.PACKAGES.delete(packageKey(fingerprint));
    } catch {
        return json(502, { error: '已撤销，但托管的包没删掉，请再撤销一次' });
    }
    return json(200, {
        fingerprint,
        appId: row.app_id,
        name: row.name,
        version: row.version,
        description: row.description,
        authorId: row.author_discord_id,
        postUrl: row.post_url,
    });
}

/** Discord 帖子地址：服务器 ID / 频道（帖子）ID，可再带一段消息 ID。 */
const POST_URL = /^https:\/\/discord\.com\/channels\/[0-9]{1,20}\/[0-9]{1,20}(?:\/[0-9]{1,20})?$/;

/**
 * 记下这个包在 Discord 论坛开的帖子。不动 public_listing：论坛发帖是作者在社区里分享，
 * 以后 App 内浏览页的公开展示要作者另外同意，是两回事。名单里不含帖子地址，不用重拼。
 */
async function handleSetPost(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const fingerprint = fingerprintOf(body.fingerprint);
    if (typeof body.postUrl !== 'string' || !POST_URL.test(body.postUrl)) throw new BadRequest('帖子地址应是 https://discord.com/channels/ 开头的链接');
    const postUrl = body.postUrl;
    const row = await env.DB.prepare('SELECT status FROM apps WHERE fingerprint = ?').bind(fingerprint).first<{ status: string }>();
    if (!row) return json(404, { error: '这个指纹没有登记过' });
    await env.DB.prepare('UPDATE apps SET post_url = ? WHERE fingerprint = ?').bind(postUrl, fingerprint).run();
    return json(200, { fingerprint, postUrl, status: row.status });
}

async function handleLookup(url: URL, env: Env): Promise<Response> {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    // 指纹和代码 SHA-256 都是 64 位十六进制，app id 另有格式；别的一律不查
    if (!FINGERPRINT_PATTERN.test(q) && !APP_ID.test(q)) throw new BadRequest('q 应是指纹、代码 SHA-256 或 app id');
    const { results } = await env.DB.prepare(`
        SELECT fingerprint, app_id AS appId, name, version, author, description, code_sha256 AS codeSha256, zip_bytes AS zipBytes,
               status, revoke_reason AS revokeReason, post_url AS postUrl, author_discord_id AS authorDiscordId,
               reviewer_discord_id AS reviewerDiscordId, revoker_discord_id AS revokerDiscordId, public_listing AS publicListing,
               approved_at AS approvedAt, revoked_at AS revokedAt
        FROM apps WHERE fingerprint = ?1 OR code_sha256 = ?1 OR app_id = ?1
        ORDER BY approved_at DESC LIMIT 20
    `).bind(q).all();
    return json(200, { results });
}

async function handleAdmin(request: Request, url: URL, env: Env, deps: Deps): Promise<Response> {
    if (!env.ADMIN_TOKEN) return json(503, { error: 'not configured' });
    const given = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
    if (!(await tokenMatches(given, env.ADMIN_TOKEN))) return json(401, { error: 'unauthorized' });

    const routes: Record<string, [string, () => Promise<Response>]> = {
        '/admin/inspect': ['POST', () => handleInspect(request, env, deps)],
        '/admin/approve': ['POST', () => handleApprove(request, env, deps)],
        '/admin/revoke': ['POST', () => handleRevoke(request, env)],
        '/admin/set-post': ['POST', () => handleSetPost(request, env)],
        '/admin/lookup': ['GET', () => handleLookup(url, env)],
    };
    const route = routes[url.pathname];
    if (!route) return json(404, { error: 'not found' });
    if (request.method !== route[0]) return json(405, { error: 'method not allowed' });
    try {
        return await route[1]();
    } catch (error) {
        if (error instanceof BadRequest) return json(400, { error: error.message });
        // 机器人只认 JSON 的 error，存储出错也照这个形状回
        return json(500, { error: '存储出错，请重试' });
    }
}

// ─── 入口 ───

export async function handleRequest(request: Request, env: Env, deps: Deps): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/admin/')) return handleAdmin(request, url, env, deps);

    const packageMatch = PACKAGE_PATH.exec(url.pathname);
    if (url.pathname !== '/list' && !packageMatch) return new Response('not found', { status: 404, headers: PUBLIC_HEADERS });
    if (request.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: { ...PUBLIC_HEADERS, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400' },
        });
    }
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405, headers: { ...PUBLIC_HEADERS, allow: 'GET, OPTIONS' } });
    return packageMatch ? handlePackage(packageMatch[1], env) : handleList(request, env);
}

export default {
    // fetch 要包一层：把全局 fetch 挂到对象上再调用，Workers 会报 Illegal invocation。
    fetch: (request: Request, env: Env) => handleRequest(request, env, { fetch: (url, init) => fetch(url, init) }),
};
