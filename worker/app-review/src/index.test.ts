import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync as SQLiteDatabase } from 'node:sqlite';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { handleRequest, type Database, type Env, type PackageBucket, type Statement } from './index';
import { readCustomAppPackage } from '../../../utils/customApps/package';
import { PACKAGE_MAX_BYTES } from '../../../utils/customApps/limits';
import { customAppFingerprint, parseCustomAppReviewList } from '../../../utils/customApps/review';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

const TOKEN = 'test-only-admin-token';
const ATTACHMENT = 'https://cdn.discordapp.com/attachments/1/2/demo.zip?ex=1&is=2&hm=3';
const REVIEWER = '123456789012345678';
const POST = 'https://discord.com/channels/111111111111111111/222222222222222222';
const AUTHOR = '876543210987654321';
const manifest = { id: 'demo.app', name: '小工具', version: '1.0.0', author: '小明', description: '一个小工具', api: 1, permissions: [] };

async function zipOf(code = 'document.body.textContent = "你好";\n', extra: Record<string, unknown> = {}): Promise<Uint8Array<ArrayBuffer>> {
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify({ ...manifest, ...extra }));
    zip.file('app.js', code);
    return zip.generateAsync({ type: 'uint8array' }) as Promise<Uint8Array<ArrayBuffer>>;
}

const databases: SQLiteDatabase[] = [];
afterEach(() => { databases.splice(0).forEach(db => db.close()); vi.restoreAllMocks(); });

/** 真实建表 SQL 跑在 node:sqlite 上，按 D1 的接口包一层；记下每条 prepare 的 SQL。 */
function fixture(options: { token?: string } = {}) {
    const db = new DatabaseSync(':memory:');
    databases.push(db);
    db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
    const prepared: string[] = [];
    const statement = (query: string): Statement => {
        let args: unknown[] = [];
        return {
            bind(...values) { args = values; return this; },
            async first<T>() { return (db.prepare(query).get(...(args as never[])) as T) ?? null; },
            async all<T>() { return { results: db.prepare(query).all(...(args as never[])) as T[] }; },
            async run() { return db.prepare(query).run(...(args as never[])); },
        };
    };
    const DB: Database = {
        prepare(query) { prepared.push(query); return statement(query); },
        async batch(items) {
            db.exec('BEGIN');
            try {
                const results = [];
                for (const item of items) results.push(await item.run());
                db.exec('COMMIT');
                return results;
            } catch (error) {
                db.exec('ROLLBACK');
                throw error;
            }
        },
    };
    const objects = new Map<string, Uint8Array<ArrayBuffer>>();
    const PACKAGES: PackageBucket = {
        async put(key, value) { objects.set(key, new Uint8Array(value)); },
        async get(key) {
            const bytes = objects.get(key);
            return bytes ? { body: new Response(bytes).body!, size: bytes.byteLength } : null;
        },
        async delete(key) { objects.delete(key); },
    };
    const env: Env = { DB, PACKAGES, ADMIN_TOKEN: 'token' in options ? options.token : TOKEN, SITE_URL: 'https://friedsully.com/' };
    let attachment: () => Response = () => new Response('missing', { status: 404 });
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => attachment());
    const serve = (bytes: Uint8Array<ArrayBuffer>) => { attachment = () => new Response(bytes, { status: 200 }); };
    const serveResponse = (make: () => Response) => { attachment = make; };

    const call = (path: string, init: RequestInit = {}) => handleRequest(new Request(`https://app-review.yukine.cc${path}`, init), env, { fetch });
    const admin = async (path: string, body?: unknown, token: string | null = TOKEN) => {
        const headers: Record<string, string> = { 'content-type': 'application/json' };
        if (token !== null) headers.authorization = `Bearer ${token}`;
        const res = await call(path, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
        return { res, value: await res.json() as Record<string, unknown> & { error?: string } };
    };
    const approve = (body: Record<string, unknown> = {}) => admin('/admin/approve', { attachmentUrl: ATTACHMENT, reviewerId: REVIEWER, authorId: AUTHOR, ...body });
    const revoke = (fingerprint: string, reason = '藏了按日期切换的逻辑') => admin('/admin/revoke', { fingerprint, reason, reviewerId: REVIEWER });
    const list = async () => {
        const res = await call('/list');
        return { res, value: parseCustomAppReviewList(await res.json()) };
    };
    return { db, env, objects, prepared, fetch, serve, serveResponse, call, admin, approve, revoke, list };
}

describe('app-review 管理接口的鉴权', () => {
    it('没设密钥一律 503，密钥不对或没带 401，都不回 CORS 头', async () => {
        const unset = fixture({ token: undefined });
        const { res } = await unset.approve();
        expect(res.status).toBe(503);
        const f = fixture();
        for (const token of ['wrong', null, `${TOKEN}x`]) {
            const { res: denied } = await f.admin('/admin/lookup?q=demo.app', undefined, token);
            expect(denied.status).toBe(401);
            expect(denied.headers.get('access-control-allow-origin')).toBeNull();
        }
        expect(f.fetch).not.toHaveBeenCalled();
    });

    it('方法不对 405，没有的路径 404', async () => {
        const f = fixture();
        expect((await f.admin('/admin/approve')).res.status).toBe(405);
        expect((await f.admin('/admin/nope')).res.status).toBe(404);
    });
});

describe('通过审核', () => {
    it.each([
        'http://cdn.discordapp.com/attachments/1/2/a.zip',
        'https://evil.example/a.zip',
        'https://cdn.discordapp.com.evil.example/a.zip',
        'https://user:pass@cdn.discordapp.com/a.zip',
        'https://cdn.discordapp.com:8443/a.zip',
        'not a url',
    ])('附件地址 %s 被拒，不发请求', async attachmentUrl => {
        const f = fixture();
        const { res, value } = await f.approve({ attachmentUrl });
        expect(res.status).toBe(400);
        expect(value.error).toBeTruthy();
        expect(f.fetch).not.toHaveBeenCalled();
    });

    it.each([['审核人不是数字', { reviewerId: 'abc' }], ['作者 ID 带别的字符', { authorId: '123 OR 1=1' }], ['审核人是数字类型', { reviewerId: 123 }]])('%s → 400', async (_name, body) => {
        const f = fixture();
        f.serve(await zipOf());
        expect((await f.approve(body)).res.status).toBe(400);
    });

    it('超大包：声明的长度超限直接拒；不声明长度时边读边数，超限就断开', async () => {
        const f = fixture();
        f.serveResponse(() => new Response('x', { status: 200, headers: { 'content-length': String(PACKAGE_MAX_BYTES + 1) } }));
        expect((await f.approve()).res.status).toBe(413);

        let cancelled = false;
        let sent = 0;
        const chunk = new Uint8Array(1024 * 1024);
        f.serveResponse(() => new Response(new ReadableStream<Uint8Array>({
            pull(controller) { sent += chunk.length; controller.enqueue(chunk); },
            cancel() { cancelled = true; },
        }), { status: 200 }));
        const { res, value } = await f.approve();
        expect(res.status).toBe(413);
        expect(value.error).toBe('App 包最多 20 MB');
        expect(cancelled).toBe(true);
        expect(sent).toBeLessThanOrEqual(PACKAGE_MAX_BYTES + 2 * chunk.length);
        expect(f.objects.size).toBe(0);
    });

    it('附件下载不跟随跳转', async () => {
        const f = fixture();
        f.serveResponse(() => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } }));
        expect((await f.approve()).res.status).toBe(502);
        expect(f.fetch.mock.calls[0][1].redirect).toBe('manual');
    });

    it('包不合规时把中文原因原样回给机器人', async () => {
        const f = fixture();
        f.serve(new TextEncoder().encode('not a zip'));
        const { res, value } = await f.approve();
        expect(res.status).toBe(422);
        expect(value.error).toBe('这不是 App 包，App 包应该是一个 zip 文件');
        const zip = new JSZip();
        zip.file('manifest.json', JSON.stringify(manifest));
        f.serve(await zip.generateAsync({ type: 'uint8array' }) as Uint8Array<ArrayBuffer>);
        expect((await f.approve()).value.error).toBe('App 包里缺少 app.js');
        expect(f.objects.size).toBe(0);
    });

    it('通过后名单里有它，/packages 取回同一份字节，指纹和客户端算的一致', async () => {
        const f = fixture();
        const zip = await zipOf();
        f.serve(zip);
        const { res, value } = await f.approve();
        expect(res.status).toBe(200);
        const expected = await customAppFingerprint(await readCustomAppPackage(new Blob([zip])));
        expect(value).toEqual({
            fingerprint: expected, appId: 'demo.app', name: '小工具', version: '1.0.0', author: '小明', description: '一个小工具',
            authorId: AUTHOR, postUrl: null, installUrl: `https://friedsully.com/?install-app=${expected}`, already: false,
        });
        expect(f.fetch.mock.calls[0][0]).toBe(ATTACHMENT);

        const listed = await f.list();
        expect(listed.res.headers.get('cache-control')).toBe('public, max-age=60');
        expect(listed.res.headers.get('access-control-allow-origin')).toBe('*');
        expect(listed.value).toEqual({ v: 1, reviewed: [expected], revoked: {} });

        const pkg = await f.call(`/packages/${expected}.zip`);
        expect(pkg.status).toBe(200);
        expect(pkg.headers.get('cache-control')).toBe('public, max-age=300');
        expect(pkg.headers.get('content-type')).toBe('application/zip');
        expect(pkg.headers.get('content-disposition')).toBe('attachment; filename="demo.app.zip"');
        expect(pkg.headers.get('access-control-allow-origin')).toBe('*');
        expect(new Uint8Array(await pkg.arrayBuffer())).toEqual(zip);

        // 登记了代码指纹（app.js 的 SHA-256），举报能按它查回来
        const codeSha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('document.body.textContent = "你好";\n')))]
            .map(byte => byte.toString(16).padStart(2, '0')).join('');
        for (const q of [expected, codeSha, 'DEMO.APP']) {
            const { value: found } = await f.admin(`/admin/lookup?q=${q}`);
            expect((found.results as Array<Record<string, unknown>>).map(row => [row.fingerprint, row.codeSha256, row.reviewerDiscordId, row.authorDiscordId, row.publicListing]))
                .toEqual([[expected, codeSha, REVIEWER, AUTHOR, 0]]);
        }
        expect((await f.admin('/admin/lookup?q=x y')).res.status).toBe(400);

        // 再通过一次同一个指纹：already 为真
        expect((await f.approve()).value.already).toBe(true);
    });

    it('D1 写失败时删掉刚存进 R2 的包，名单不变', async () => {
        const f = fixture();
        f.serve(await zipOf());
        vi.spyOn(f.env.DB, 'batch').mockRejectedValueOnce(new Error('D1_ERROR'));
        const { res } = await f.approve();
        expect(res.status).toBe(500);
        expect(f.objects.size).toBe(0);
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [], revoked: {} });
    });

    it('已经过审的包重新通过时 D1 写失败，不删已经在用的包', async () => {
        const f = fixture();
        f.serve(await zipOf());
        const { value } = await f.approve();
        vi.spyOn(f.env.DB, 'batch').mockRejectedValueOnce(new Error('D1_ERROR'));
        expect((await f.approve()).res.status).toBe(500);
        expect((await f.call(`/packages/${value.fingerprint}.zip`)).status).toBe(200);
    });
});

describe('撤销审核', () => {
    it('撤销后名单把它挪到 revoked 并带原因，/packages 回 410，R2 对象没了；重新通过恢复', async () => {
        const f = fixture();
        const zip = await zipOf();
        f.serve(zip);
        const fingerprint = (await f.approve()).value.fingerprint as string;
        f.serve(await zipOf('console.log(2)'));
        const other = (await f.approve()).value.fingerprint as string;
        expect((await f.admin('/admin/set-post', { fingerprint, postUrl: POST })).res.status).toBe(200);

        const { res, value } = await f.revoke(fingerprint, '  藏了按日期切换的逻辑\n请停用  ');
        expect(res.status).toBe(200);
        expect(value).toEqual({ fingerprint, appId: 'demo.app', name: '小工具', version: '1.0.0', description: '一个小工具', authorId: AUTHOR, postUrl: POST });
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [other], revoked: { [fingerprint]: '藏了按日期切换的逻辑\n请停用' } });
        expect((await f.call(`/packages/${fingerprint}.zip`)).status).toBe(410);
        expect(f.objects.has(`packages/${fingerprint}.zip`)).toBe(false);
        expect((await f.call(`/packages/${other}.zip`)).status).toBe(200);

        // 重新通过一个已撤销的指纹：回到 reviewed，撤销信息清掉，包重新托管
        f.serve(zip);
        const again = await f.approve();
        expect(again.value.already).toBe(false);
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [other, fingerprint].sort(), revoked: {} });
        expect(new Uint8Array(await (await f.call(`/packages/${fingerprint}.zip`)).arrayBuffer())).toEqual(zip);
        const row = f.db.prepare('SELECT status, revoke_reason, revoker_discord_id, revoked_at FROM apps WHERE fingerprint = ?').get(fingerprint);
        expect({ ...row }).toEqual({ status: 'reviewed', revoke_reason: null, revoker_discord_id: null, revoked_at: null });
    });

    it('没登记过的指纹 404；原因为空、太长或带控制字符 400', async () => {
        const f = fixture();
        expect((await f.revoke('a'.repeat(64))).res.status).toBe(404);
        f.serve(await zipOf());
        const fingerprint = (await f.approve()).value.fingerprint as string;
        for (const reason of ['   ', '字'.repeat(501), '有\u0000控制字符']) {
            expect((await f.revoke(fingerprint, reason)).res.status).toBe(400);
        }
        expect((await f.revoke('A'.repeat(64))).res.status).toBe(400);
        expect((await f.revoke(fingerprint, '字'.repeat(500))).res.status).toBe(200);
    });
});

describe('验包与帖子地址', () => {
    it('inspect 只验包算指纹，不存包、不写登记、名单不变', async () => {
        const f = fixture();
        const zip = await zipOf();
        f.serve(zip);
        const { res, value } = await f.admin('/admin/inspect', { attachmentUrl: ATTACHMENT });
        expect(res.status).toBe(200);
        const expected = await customAppFingerprint(await readCustomAppPackage(new Blob([zip])));
        expect(value).toEqual({
            fingerprint: expected, appId: 'demo.app', name: '小工具', version: '1.0.0', author: '小明', description: '一个小工具',
            status: 'none', sameApp: [],
        });
        expect(f.objects.size).toBe(0);
        expect(f.db.prepare('SELECT COUNT(*) AS n FROM apps').get()).toEqual(expect.objectContaining({ n: 0 }));
        expect(f.db.prepare('SELECT COUNT(*) AS n FROM review_list').get()).toEqual(expect.objectContaining({ n: 0 }));
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [], revoked: {} });
        // 主机名单和包的校验同 approve
        expect((await f.admin('/admin/inspect', { attachmentUrl: 'https://evil.example/a.zip' })).res.status).toBe(400);
        f.serve(new TextEncoder().encode('not a zip'));
        expect((await f.admin('/admin/inspect', { attachmentUrl: ATTACHMENT })).value.error).toBe('这不是 App 包，App 包应该是一个 zip 文件');
    });

    it('inspect 列出同一个 app id 以前登记过的包，带作者和帖子，新的在前', async () => {
        const f = fixture();
        f.serve(await zipOf('console.log(1)', { version: '1.0.0' }));
        const first = (await f.approve({ authorId: '111111' })).value.fingerprint as string;
        await f.admin('/admin/set-post', { fingerprint: first, postUrl: POST });
        await f.revoke(first, '有暗门');
        await new Promise(resolve => setTimeout(resolve, 2));
        f.serve(await zipOf('console.log(2)', { version: '1.1.0' }));
        const second = (await f.approve({ authorId: '222222' })).value.fingerprint as string;
        f.serve(await zipOf('console.log(1)', { id: 'other.app' }));
        await f.approve();

        f.serve(await zipOf('console.log(3)', { version: '2.0.0' }));
        const { value } = await f.admin('/admin/inspect', { attachmentUrl: ATTACHMENT });
        expect(value.status).toBe('none');
        expect(value.sameApp).toEqual([
            { fingerprint: second, version: '1.1.0', status: 'reviewed', authorId: '222222', postUrl: null },
            { fingerprint: first, version: '1.0.0', status: 'revoked', authorId: '111111', postUrl: POST },
        ]);
        f.serve(await zipOf('console.log(2)', { version: '1.1.0' }));
        expect((await f.admin('/admin/inspect', { attachmentUrl: ATTACHMENT })).value.status).toBe('reviewed');
    });

    it('set-post 只收 Discord 频道链接；没登记 404；撤销过的也能写；不动公开展示', async () => {
        const f = fixture();
        expect((await f.admin('/admin/set-post', { fingerprint: 'a'.repeat(64), postUrl: POST })).res.status).toBe(404);
        f.serve(await zipOf());
        const fingerprint = (await f.approve()).value.fingerprint as string;
        for (const postUrl of [
            'http://discord.com/channels/1/2',
            'https://discord.com/channels/1',
            'https://discord.com/channels/1/2/3/4',
            'https://discord.com/channels/@me/2',
            'https://discord.com.evil.example/channels/1/2',
            'https://evil.example/https://discord.com/channels/1/2',
            'https://discord.com/channels/1/2?x=1',
            `${POST}\n`,
            42,
        ]) {
            expect((await f.admin('/admin/set-post', { fingerprint, postUrl })).res.status, String(postUrl)).toBe(400);
        }
        const withMessage = `${POST}/333333333333333333`;
        const { res, value } = await f.admin('/admin/set-post', { fingerprint, postUrl: withMessage });
        expect(res.status).toBe(200);
        expect(value).toEqual({ fingerprint, postUrl: withMessage, status: 'reviewed' });
        await f.revoke(fingerprint);
        expect((await f.admin('/admin/set-post', { fingerprint, postUrl: POST })).value).toEqual({ fingerprint, postUrl: POST, status: 'revoked' });
        expect({ ...f.db.prepare('SELECT post_url, public_listing FROM apps').get() }).toEqual({ post_url: POST, public_listing: 0 });
        // 重新通过时带回已记下的帖子
        expect((await f.approve()).value.postUrl).toBe(POST);
    });
});

describe('公开接口', () => {
    it('库是空的时 /list 回空名单', async () => {
        const f = fixture();
        const { res, value } = await f.list();
        expect(res.status).toBe(200);
        expect(value).toEqual({ v: 1, reviewed: [], revoked: {} });
    });

    it('/list 只做一次固定的读，不碰登记表；ETag 对上回 304', async () => {
        const f = fixture();
        f.serve(await zipOf());
        await f.approve();
        f.prepared.length = 0;
        const res = await f.call('/list');
        expect(f.prepared).toEqual(['SELECT body, version FROM review_list WHERE id = 1']);
        const etag = res.headers.get('etag')!;
        expect(etag).toMatch(/^"\d+"$/);
        const cached = await f.call('/list', { headers: { 'if-none-match': etag } });
        expect(cached.status).toBe(304);
    });

    it('/packages：没有的 404，地址不对 404，只认 GET 和 OPTIONS', async () => {
        const f = fixture();
        expect((await f.call(`/packages/${'b'.repeat(64)}.zip`)).status).toBe(404);
        expect((await f.call('/packages/ABC.zip')).status).toBe(404);
        const preflight = await f.call('/list', { method: 'OPTIONS' });
        expect(preflight.status).toBe(204);
        expect(preflight.headers.get('access-control-allow-origin')).toBe('*');
        expect(preflight.headers.get('access-control-allow-methods')).toBe('GET, OPTIONS');
        expect((await f.call('/list', { method: 'POST', body: '{}' })).status).toBe(405);
    });
});
