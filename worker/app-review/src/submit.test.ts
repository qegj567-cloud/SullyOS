import { describe, expect, it, vi } from 'vitest';
import worker from './index';
import { SESSION_PATTERN, SUBMIT_ORIGINS } from './submit';
import { DAY_MS, SCREENSHOT_MAX_BYTES } from './common';
import { PACKAGE_MAX_BYTES } from '../../../utils/customApps/limits';
import * as packageReader from '../../../utils/customApps/package';
import { ATTACHMENT, AUTHOR, GIF, JPEG, PNG, REVIEWER, WEBP, crc32, fixture, hashOf, manifest, packedOf, pngShot, rawEntries, rawZip, zipOf } from './testFixture';

const { readCustomAppPackage } = packageReader;
const SELF = 'https://apps.atsully.to0v0.com';
const ORIGIN = 'https://friedsully.com';
const OTHER = '111222333444555666';
const ACCESS_TOKEN = 'discord-access-token';
const MINUTE_MS = 60_000;

type Bytes = Uint8Array<ArrayBuffer>;
type Json = Record<string, any>;

/** 把现在往后拨。用例结束时由夹具统一还原。 */
const later = (ms: number) => { const now = Date.now() + ms; vi.spyOn(Date, 'now').mockReturnValue(now); };

/** 在公共夹具上加：Discord 登录的配置和假的 Discord、应用发来的请求、上传和送审。 */
function submitFixture() {
    const f = fixture();
    Object.assign(f.env, { PUBLIC_URL: SELF, DISCORD_CLIENT_ID: '42', DISCORD_CLIENT_SECRET: 'client-secret' });

    /** 假的 Discord：授权码、密钥、回调地址、令牌都要对，否则照真的那样报错。 */
    const discord = { user: { id: AUTHOR, username: 'xiaoming', global_name: '小明' } as Json, revoked: [] as string[] };
    f.fetch.mockImplementation(async (url, init) => {
        const form = new URLSearchParams(String(init.body ?? ''));
        const client = form.get('client_id') === '42' && form.get('client_secret') === 'client-secret';
        if (url === 'https://discord.com/api/oauth2/token') {
            const ok = client && form.get('grant_type') === 'authorization_code' && form.get('code') === 'good' && form.get('redirect_uri') === `${SELF}/login/callback`;
            return ok ? Response.json({ access_token: ACCESS_TOKEN }) : Response.json({ error: 'invalid_grant' }, { status: 400 });
        }
        if (url === 'https://discord.com/api/users/@me') {
            const ok = new Headers(init.headers).get('authorization') === `Bearer ${ACCESS_TOKEN}`;
            return ok ? Response.json(discord.user) : new Response('{}', { status: 401 });
        }
        if (url === 'https://discord.com/api/oauth2/token/revoke' && client) {
            discord.revoked.push(form.get('token')!);
            return Response.json({});
        }
        return new Response('missing', { status: 404 });
    });

    /** 应用发来的请求，默认来自官方网址。 */
    const app = async (method: string, path: string, body?: BodyInit, headers: Record<string, string> = { origin: ORIGIN }) => {
        const res = await f.call(path, { method, headers, body, ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) } as RequestInit);
        return { res, value: await res.clone().json().catch(() => null) as Json };
    };

    const start = async () => {
        const { value } = await app('POST', '/login/start');
        return { ...value, state: new URL(value.loginUrl).searchParams.get('state')! } as { loginId: string; loginUrl: string; code: string; expiresAt: number; state: string };
    };
    const page = async (path: string, init?: RequestInit) => {
        const res = await f.call(path, init);
        return { res, html: await res.text() };
    };
    const callback = (state: string, query = 'code=good') => page(`/login/callback?${query}&state=${encodeURIComponent(state)}`);
    const confirmValue = (html: string) => /name="confirm" value="([^"]+)"/.exec(html)![1];
    const confirm = (value: string, action = 'ok') => page('/login/confirm', { method: 'POST', body: new URLSearchParams({ confirm: value, action }) });
    const result = async (loginId: string) => (await app('POST', '/login/result', JSON.stringify({ loginId }))).value;
    /** 走完一次登录，返回凭证。 */
    const login = async () => {
        const { loginId, state } = await start();
        await confirm(confirmValue((await callback(state)).html));
        return (await result(loginId)).credential as string;
    };
    /** 库里所有表的全部内容。 */
    const dump = () => JSON.stringify((f.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{ name: string }>)
        .map(({ name }) => f.db.prepare(`SELECT * FROM ${name}`).all()));

    const ticket = async (kind = 'package', screenshots = 0, authorId = AUTHOR) => {
        const { res, value } = await f.admin('/admin/uploads/create', { authorId, kind, screenshots });
        expect(res.status).toBe(200);
        return value.uploadId as string;
    };
    const put = (id: string, name: string, bytes: BodyInit, headers: Record<string, string> = {}) =>
        app('PUT', `/uploads/${id}/${name}`, bytes, { origin: ORIGIN, ...headers });
    /** 要一张凭单并传完，返回编号。 */
    const uploaded = async (zip: Bytes | null, shots: Bytes[] = [], authorId = AUTHOR) => {
        const id = await ticket(zip ? 'package' : 'screenshots', shots.length, authorId);
        if (zip) expect((await put(id, 'package', zip)).res.status).toBe(200);
        for (const [index, shot] of shots.entries()) expect((await put(id, `shot-${index + 1}`, shot)).res.status).toBe(200);
        return id;
    };
    const submitUpload = (uploadId: unknown, body: Json = {}) => f.submit('package', { attachmentUrl: undefined, uploadId, ...body });
    /** 通过用这张凭单的那条送审。 */
    const approve = async (uploadId: string) => f.admin('/admin/approve', {
        submissionId: (f.db.prepare('SELECT id FROM submissions WHERE upload_id = ?').get(uploadId) as { id: string } | undefined)?.id ?? f.pending({ uploadId }), reviewerId: REVIEWER });
    const count = (table: string) => (f.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    const uploadFiles = () => [...f.objects.keys()].filter(key => key.startsWith('uploads/')).sort();

    return {
        ...f, discord, app, start, callback, confirmValue, confirm, result, login, dump, ticket, put, uploaded, submitUpload, approveUpload: approve, count, uploadFiles,
        session: async (credential: unknown, end?: boolean) => (await f.admin('/admin/session', { credential, end })).value.authorId,
        scheduled: () => worker.scheduled(null, f.env),
    };
}

const expectSafePage = (res: Response) => {
    const csp = res.headers.get('content-security-policy');
    for (const rule of ["default-src 'none'", "form-action 'self'", "frame-ancestors 'none'", "base-uri 'none'"]) expect(csp).toContain(rule);
    expect(csp).not.toContain('script-src');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
};

describe('Discord 登录', () => {
    it.each(['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'PUBLIC_URL'] as const)('缺 %s 时 config 说没开放，start 回 503', async key => {
        const f = submitFixture();
        expect((await f.app('GET', '/submit/config')).value).toEqual({ v: 1, discordLogin: true });
        delete f.env[key];
        const { res, value } = await f.app('GET', '/submit/config');
        expect(res.status).toBe(200);
        expect(value).toEqual({ v: 1, discordLogin: false });
        const started = await f.app('POST', '/login/start');
        expect(started.res.status).toBe(503);
        expect(started.value.error).toBe('login_unavailable');
        expect((await f.callback('1.a.b')).res.status).toBe(503);
    });

    it('走通：核对码两边一致，点确认之前一直是 pending，确认后拿到凭证', async () => {
        const f = submitFixture();
        const before = Date.now();
        const { loginId, loginUrl, code, expiresAt, state } = await f.start();
        const url = new URL(loginUrl);
        expect(url.origin + url.pathname).toBe('https://discord.com/oauth2/authorize');
        expect(Object.fromEntries(url.searchParams)).toMatchObject({ response_type: 'code', client_id: '42', scope: 'identify', redirect_uri: `${SELF}/login/callback` });
        expect(code).toMatch(/^\d{3} \d{3}$/);
        expect(expiresAt).toBeGreaterThanOrEqual(before + 10 * MINUTE_MS);
        // 登录地址会发到 Discord 和浏览器记录里，不能带着能取结果的编号
        expect(loginUrl).not.toContain(loginId);
        expect(await f.result(loginId)).toEqual({ status: 'pending' });

        const landed = await f.callback(state);
        expect(landed.res.status).toBe(200);
        expect(landed.html).toContain(`<div class="code">${code}</div>`);
        expect(landed.html).toContain('小明');
        expect(await f.result(loginId)).toEqual({ status: 'pending' });

        expect((await f.confirm(f.confirmValue(landed.html))).res.status).toBe(200);
        const done = await f.result(loginId);
        expect(done).toEqual({ status: 'done', credential: expect.stringMatching(SESSION_PATTERN), expiresAt: expect.any(Number), user: { name: '小明' } });
        expect(done.expiresAt).toBeGreaterThanOrEqual(before + 7 * DAY_MS);
        expect(await f.session(done.credential)).toBe(AUTHOR);
        expect(f.count('sessions')).toBe(1);
    });

    it('回音丢了可以再取：10 分钟内每次都是同一张凭证，不多发、不延期；账号在第一次取走时就删', async () => {
        const f = submitFixture();
        const { loginId, state } = await f.start();
        await f.confirm(f.confirmValue((await f.callback(state)).html));
        const [first, second] = await Promise.all([f.result(loginId), f.result(loginId)]);
        expect(first.status).toBe('done');
        expect([second.credential, second.expiresAt]).toEqual([first.credential, first.expiresAt]);
        later(5 * MINUTE_MS);
        // 名称不留着，再取时是空的
        expect(await f.result(loginId)).toEqual({ ...first, user: { name: '' } });
        expect(f.count('sessions')).toBe(1);
        expect(f.db.prepare('SELECT status, discord_id, name FROM logins').all()).toEqual([{ status: 'used', discord_id: null, name: null }]);
        later(5 * MINUTE_MS + 1000);
        expect(await f.result(loginId)).toEqual({ status: 'expired' });
        expect(await f.session(first.credential)).toBe(AUTHOR);
    });

    it('退出登录之后，原来的编号取不回凭证，也不会让它重新生效', async () => {
        const f = submitFixture();
        const { loginId, state } = await f.start();
        await f.confirm(f.confirmValue((await f.callback(state)).html));
        const { credential } = await f.result(loginId);
        await f.session(credential, true);
        expect(await f.result(loginId)).toEqual({ status: 'expired' });
        expect(await f.session(credential)).toBeNull();
        expect(f.count('sessions')).toBe(0);
    });

    it('凭证没写进库时登录不作废，再取一次就能拿到', async () => {
        const f = submitFixture();
        const { loginId, state } = await f.start();
        await f.confirm(f.confirmValue((await f.callback(state)).html));
        f.db.exec('ALTER TABLE sessions RENAME TO gone');
        expect((await f.app('POST', '/login/result', JSON.stringify({ loginId }))).res.status).toBe(502);
        f.db.exec('ALTER TABLE gone RENAME TO sessions');
        expect((await f.result(loginId)).status).toBe('done');
    });

    it('每次发起的编号、核对码都不同，别人的编号取不到结果', async () => {
        const f = submitFixture();
        const [mine, other] = [await f.start(), await f.start()];
        expect(mine.loginId).not.toBe(other.loginId);
        await f.confirm(f.confirmValue((await f.callback(mine.state)).html));
        expect(await f.result(other.loginId)).toEqual({ status: 'pending' });
        for (const body of ['', '{}', '{"loginId":1}', JSON.stringify({ loginId: 'x'.repeat(101) })]) {
            expect((await f.app('POST', '/login/result', body)).res.status).toBe(400);
        }
        expect((await f.result(mine.loginId)).status).toBe('done');
    });

    it('在确认页取消、在 Discord 那边拒绝，都得到 denied，回音丢了再问也一样', async () => {
        const f = submitFixture();
        const cancelled = await f.start();
        const confirm = f.confirmValue((await f.callback(cancelled.state)).html);
        expect((await f.confirm(confirm, 'cancel')).html).toContain('已取消登录');
        // 取消之后同一个按钮不能再改成确认
        expect((await f.confirm(confirm)).res.status).toBe(400);
        const refused = await f.start();
        expect((await f.callback(refused.state, 'error=access_denied')).html).toContain('已取消登录');
        for (const { loginId } of [cancelled, refused]) {
            expect(await f.result(loginId)).toEqual({ status: 'denied' });
            expect(await f.result(loginId)).toEqual({ status: 'denied' });
        }
        expect(f.count('sessions')).toBe(0);
        expect(f.dump()).not.toContain(AUTHOR); // 问过一次，账号就从登录记录里删掉
    });

    it('state 改动任何一段都 400，不去找 Discord，也不留记录', async () => {
        const f = submitFixture();
        const { state } = await f.start();
        const [time, hash, signature] = state.split('.');
        const flip = (text: string) => (text[0] === '0' ? '1' : '0') + text.slice(1);
        for (const bad of [`${Number(time) + 1}.${hash}.${signature}`, `${time}.${flip(hash)}.${signature}`, `${time}.${hash}.${flip(signature)}`, `${time}.${hash}`, `${time}.${hash}.`, '']) {
            for (const query of ['code=good', 'error=access_denied']) {
                const { res } = await f.callback(bad, query);
                expect(res.status).toBe(400);
                expectSafePage(res);
            }
        }
        expect(f.fetch).not.toHaveBeenCalled();
        expect(f.count('logins')).toBe(0);
    });

    it('过了 10 分钟：回调、确认、取结果都不算数', async () => {
        const f = submitFixture();
        const [unopened, unconfirmed, untaken] = [await f.start(), await f.start(), await f.start()];
        const confirm = f.confirmValue((await f.callback(unconfirmed.state)).html);
        await f.confirm(f.confirmValue((await f.callback(untaken.state)).html));
        f.fetch.mockClear();
        later(10 * MINUTE_MS + 1000);
        expect((await f.callback(unopened.state)).res.status).toBe(400);
        expect(f.fetch).not.toHaveBeenCalled();
        expect((await f.confirm(confirm)).res.status).toBe(400);
        expect(await f.result(unconfirmed.loginId)).toEqual({ status: 'expired' });
        expect(await f.result(untaken.loginId)).toEqual({ status: 'expired' });
        expect(f.count('sessions')).toBe(0);
    });

    it('同一个登录链接、同一个确认按钮不能用第二次，也换不掉先登录的账号', async () => {
        const f = submitFixture();
        const { loginId, state } = await f.start();
        const confirm = f.confirmValue((await f.callback(state)).html);
        f.discord.user = { id: OTHER, username: 'other' };
        const again = await f.callback(state);
        expect(again.res.status).toBe(409);
        expect(again.html).not.toContain('name="confirm"');
        expect((await f.confirm(confirm)).res.status).toBe(200);
        expect((await f.confirm(confirm)).res.status).toBe(400);
        expect((await f.callback(state)).res.status).toBe(409);
        expect(await f.session((await f.result(loginId)).credential)).toBe(AUTHOR);
    });

    it('结果取走之后，同一个登录链接仍然不能再用', async () => {
        const f = submitFixture();
        const { loginId, state } = await f.start();
        await f.confirm(f.confirmValue((await f.callback(state)).html));
        await f.result(loginId);
        expect((await f.callback(state)).res.status).toBe(409);
    });

    it('Discord 不认授权码、没给账号时回 502，不留记录', async () => {
        const f = submitFixture();
        const { loginId, state } = await f.start();
        expect((await f.callback(state, 'code=bad')).res.status).toBe(502);
        for (const user of [{}, { id: '1 OR 1' }, { id: 123 }]) {
            f.discord.user = user;
            expect((await f.callback(state)).res.status).toBe(502);
        }
        f.fetch.mockRejectedValueOnce(new Error('network'));
        expect((await f.callback(state)).res.status).toBe(502);
        expect(f.count('logins')).toBe(0);
        expect(await f.result(loginId)).toEqual({ status: 'pending' });
    });

    it('访问令牌不出现在任何响应和库里、用完作废；库里没有明文编号、确认值和凭证', async () => {
        const f = submitFixture();
        const seen: string[] = [];
        const { loginId, state, ...started } = await f.start();
        const landed = await f.callback(state);
        const confirm = f.confirmValue(landed.html);
        seen.push(f.dump());
        const confirmed = await f.confirm(confirm);
        seen.push(f.dump());
        const done = await f.result(loginId);
        seen.push(f.dump());
        expect(f.discord.revoked).toEqual([ACCESS_TOKEN]);
        // 库里确实有东西，下面的「没有」才算数
        expect(seen[1]).toContain(AUTHOR);
        for (const secret of [ACCESS_TOKEN, loginId, confirm, done.credential, 'client-secret']) for (const text of seen) expect(text).not.toContain(secret);
        const responses = [JSON.stringify(started), landed.html, ...landed.res.headers.values(), confirmed.html, JSON.stringify(done)].join('\n');
        expect(responses).not.toContain(ACCESS_TOKEN);
        expect(responses).not.toContain('client-secret');
        // 登录网页不带能取结果的编号
        expect(landed.html + confirmed.html).not.toContain(loginId);
    });

    it('作废令牌失败不影响登录', async () => {
        const f = submitFixture();
        const real = f.fetch.getMockImplementation()!;
        f.fetch.mockImplementation(async (url, init) => { if (url.endsWith('/revoke')) throw new Error('network'); return real(url, init); });
        expect(await f.login()).toMatch(SESSION_PATTERN);
    });

    it('账号名里的 HTML 转义后再放进网页；每种登录网页都带 CSP 和 no-store', async () => {
        const f = submitFixture();
        f.discord.user = { id: AUTHOR, global_name: `<img src=x onerror="a('&')">` };
        const { loginId, state } = await f.start();
        const landed = await f.callback(state);
        expect(landed.html).not.toContain('<img');
        expect(landed.html).toContain('&#60;img src=x onerror=&#34;a(&#39;&#38;&#39;)&#34;&#62;');
        const confirmed = await f.confirm(f.confirmValue(landed.html));
        for (const { res } of [landed, confirmed, await f.confirm('nope'), await f.callback(state), await f.callback((await f.start()).state, 'error=access_denied')]) expectSafePage(res);
        // 应用拿到的是原文，由它自己当纯文本显示
        expect((await f.result(loginId)).user.name).toBe(`<img src=x onerror="a('&')">`);
    });
});

describe('来源限制', () => {
    const upload = `/uploads/${'a'.repeat(32)}/package`;
    const routes: Array<[string, string]> = [['GET', '/submit/config'], ['POST', '/login/start'], ['POST', '/login/result'], ['PUT', upload]];

    it.each(['https://evil.example', 'https://friedsully.com.evil.example', 'http://friedsully.com', 'null', undefined])('来源 %s 一律 403', async origin => {
        const f = submitFixture();
        const id = await f.ticket();
        for (const [method, path] of [...routes, ['PUT', `/uploads/${id}/package`]]) {
            const { res, value } = await f.app(method, path, method === 'PUT' ? await zipOf() : undefined, origin ? { origin } : {});
            expect(res.status).toBe(403);
            expect(value.error).toBe('unofficial_client');
        }
        expect(f.objects.size).toBe(0);
    });

    it('iOS 安装包能登录（问题反馈要用），不能上传送审的文件', async () => {
        const f = submitFixture();
        const headers = { origin: 'capacitor://localhost' };
        const { res } = await f.app('GET', '/submit/config', undefined, headers);
        expect([res.status, res.headers.get('access-control-allow-origin')]).toEqual([200, 'capacitor://localhost']);
        expect((await f.app('POST', '/login/start', undefined, headers)).res.status).toBe(200);
        expect((await f.app('POST', '/login/result', { loginId: 'x' }, headers)).value.error).not.toBe('unofficial_client');
        const put = await f.app('PUT', `/uploads/${await f.ticket()}/package`, await zipOf(), headers);
        expect([put.res.status, put.value.error]).toEqual([403, 'unofficial_client']);
        expect(f.objects.size).toBe(0);
    });

    it('官方网址和安卓包放行；DEV_ORIGINS 只在配了时放行，逐个完整匹配', async () => {
        const f = submitFixture();
        for (const origin of SUBMIT_ORIGINS) {
            const { res } = await f.app('GET', '/submit/config', undefined, { origin });
            expect(res.status).toBe(200);
            expect(res.headers.get('access-control-allow-origin')).toBe(origin);
            expect(res.headers.get('vary')).toBe('Origin');
        }
        const dev = (origin: string) => f.app('POST', '/login/start', undefined, { origin }).then(({ res }) => res.status);
        expect(await dev('http://127.0.0.1:5187')).toBe(403);
        f.env.DEV_ORIGINS = 'http://127.0.0.1:5187,http://127.0.0.1:5188';
        expect(await dev('http://127.0.0.1:5187')).toBe(200);
        expect(await dev('http://127.0.0.1:5188')).toBe(200);
        expect(await dev('http://127.0.0.1:518')).toBe(403);
    });

    it('预检放行各自的方法和 content-type；方法不对 405', async () => {
        const f = submitFixture();
        for (const [method, path] of routes) {
            const { res } = await f.app('OPTIONS', path);
            expect(res.status).toBe(204);
            expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
            expect(res.headers.get('access-control-allow-methods')!.split(', ')).toContain(method);
            expect(res.headers.get('access-control-allow-headers')).toContain('content-type');
            expect((await f.app('DELETE', path)).res.status).toBe(405);
        }
    });
});

describe('上传文件', () => {
    it('包和截图按凭单存进 R2，同一个位置重传以后一次为准', async () => {
        const f = submitFixture();
        const id = await f.ticket('package', 3);
        const zip = await zipOf();
        expect((await f.put(id, 'package', zip)).value).toEqual({ bytes: zip.byteLength });
        for (const [index, shot] of [PNG, JPEG, WEBP].entries()) expect((await f.put(id, `shot-${index + 1}`, shot)).res.status).toBe(200);
        expect(f.uploadFiles().map(key => f.contentTypes.get(key))).toEqual(['application/zip', 'image/png', 'image/jpeg', 'image/webp']);
        const second = await zipOf('console.log(2)');
        expect((await f.put(id, 'package', second)).res.status).toBe(200);
        expect(f.objects.get(`uploads/${id}/package`)).toEqual(second);
        expect(f.objects.size).toBe(4);
    });

    it('凭单不存在、过了 2 小时回 404 upload_expired', async () => {
        const f = submitFixture();
        const id = await f.ticket();
        const zip = await zipOf();
        later(2 * 60 * MINUTE_MS - 1000);
        expect((await f.put(id, 'package', zip)).res.status).toBe(200);
        f.objects.clear();
        later(2000);
        for (const target of [id, 'a'.repeat(32)]) {
            const { res, value } = await f.put(target, 'package', zip);
            expect(res.status).toBe(404);
            expect(value.error).toBe('upload_expired');
        }
        expect(f.objects.size).toBe(0);
    });

    it('超出申请的张数、换截图的凭单传包，回 400', async () => {
        const f = submitFixture();
        const [two, onlyShots] = [await f.ticket('package', 2), await f.ticket('screenshots', 1)];
        for (const [id, name, bytes] of [[two, 'shot-3', PNG], [onlyShots, 'package', await zipOf()], [onlyShots, 'shot-2', PNG]] as const) {
            const { res, value } = await f.put(id, name, bytes);
            expect(res.status).toBe(400);
            expect(value.error).toBe('invalid_request');
        }
        for (const name of ['shot-0', 'shot-5', 'other', '../package']) expect((await f.put(two, name, PNG)).res.status).toBe(404);
        expect(f.objects.size).toBe(0);
    });

    it.each([['package', PACKAGE_MAX_BYTES], ['shot-1', SCREENSHOT_MAX_BYTES]])('%s 太大回 413：声明了长度的直接拒，没声明的边读边数', async (name, max) => {
        const f = submitFixture();
        const id = await f.ticket('package', 1);
        const declared = await f.put(id, name, PNG, { 'content-length': String(max + 1) });
        expect([declared.res.status, declared.value.error]).toEqual([413, 'too_large']);

        let sent = 0;
        let cancelled = false;
        const chunk = new Uint8Array(1024 * 1024);
        const endless = new ReadableStream<Uint8Array>({
            // 实现不停下来时到两倍就收尾，免得用例卡死
            pull(controller) { sent += chunk.length; controller.enqueue(chunk); if (sent > max * 2) controller.close(); },
            cancel() { cancelled = true; },
        });
        const streamed = await f.put(id, name, endless);
        expect([streamed.res.status, streamed.value.error]).toEqual([413, 'too_large']);
        expect(cancelled).toBe(true);
        expect(f.objects.size).toBe(0);
    });

    it('刚好等于上限的收下', async () => {
        const f = submitFixture();
        const id = await f.ticket('package', 1);
        const shot = new Uint8Array(SCREENSHOT_MAX_BYTES);
        shot.set(PNG);
        expect((await f.put(id, 'shot-1', shot, { 'content-length': String(shot.length) })).value).toEqual({ bytes: SCREENSHOT_MAX_BYTES });
    });

    it('按文件头认格式，不看声明的类型：不是图片、不是 zip 回 422', async () => {
        const f = submitFixture();
        const id = await f.ticket('package', 1);
        const text = new TextEncoder().encode('<svg></svg>');
        for (const [name, bytes, code] of [['shot-1', GIF, 'not_image'], ['shot-1', text, 'not_image'], ['shot-1', new Uint8Array(0), 'not_image'], ['package', PNG, 'not_zip'], ['package', new Uint8Array(0), 'not_zip']] as const) {
            const { res, value } = await f.put(id, name, bytes, { 'content-type': name === 'package' ? 'application/zip' : 'image/png' });
            expect([res.status, value.error]).toEqual([422, code]);
        }
        expect(f.objects.size).toBe(0);
    });

    it('传到一半断了、R2 写失败都有各自的代号，已传好的那份不动', async () => {
        const f = submitFixture();
        const zip = await zipOf();
        const id = await f.uploaded(zip);
        const broken = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(zip.slice(0, 10)); }, pull(controller) { controller.error(new Error('reset')); } });
        const interrupted = await f.put(id, 'package', broken);
        expect([interrupted.res.status, interrupted.value.error]).toEqual([400, 'interrupted']);
        vi.spyOn(f.env.PACKAGES, 'put').mockRejectedValueOnce(new Error('R2'));
        const failed = await f.put(id, 'package', await zipOf('console.log(2)'));
        expect([failed.res.status, failed.value.error]).toEqual([502, 'storage_failed']);
        expect(f.objects.get(`uploads/${id}/package`)).toEqual(zip);
    });

    it('凭单参数不合规 400；每人一天 40 张，满了 429，不影响别人，过一天恢复', async () => {
        const f = submitFixture();
        const create = (body: Json) => f.admin('/admin/uploads/create', { authorId: AUTHOR, kind: 'package', screenshots: 0, ...body });
        for (const body of [{ kind: 'other' }, { screenshots: 5 }, { screenshots: -1 }, { screenshots: 1.5 }, { screenshots: '2' }, { kind: 'screenshots' }, { authorId: 'abc' }]) {
            expect((await create(body)).res.status).toBe(400);
        }
        expect(f.count('uploads')).toBe(0);
        const first = await create({});
        // 只给上传用的编号，不带给审核人看文件的那个
        expect(first.value).toEqual({ uploadId: expect.stringMatching(/^[0-9a-f]{32}$/), expiresAt: expect.any(Number) });
        for (let i = 1; i < 40; i++) await f.ticket(i % 2 ? 'package' : 'screenshots', 1);
        expect((await create({})).res.status).toBe(429);
        expect(f.count('uploads')).toBe(40);
        expect((await create({ authorId: OTHER })).res.status).toBe(200);
        later(DAY_MS + 1000);
        expect((await create({})).res.status).toBe(200);
    });

    it('审核人的查看地址能取到文件：编号和 uploadId 无关、不带 CORS；拿 uploadId 去看是 404', async () => {
        const f = submitFixture();
        const zip = await zipOf();
        const id = await f.uploaded(zip, [JPEG]);
        const { view } = (await f.submitUpload(id)).value.upload as { view: string };
        expect(view).toMatch(/^\/uploads\/view\/[0-9a-f]{32}$/);
        expect(view).not.toContain(id);
        for (const [name, bytes, type] of [['package', await packedOf(zip), 'application/zip'], ['package.zip', await packedOf(zip), 'application/zip'], ['shot-1', JPEG, 'image/jpeg']] as const) {
            const res = await f.call(`${view}/${name}`, { headers: { origin: ORIGIN } });
            expect(res.status).toBe(200);
            expect(res.headers.get('content-type')).toBe(type);
            expect(res.headers.get('access-control-allow-origin')).toBeNull();
            expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
        }
        expect((await f.call(`${view}/shot-2`)).status).toBe(404);
        expect((await f.call(`/uploads/view/${id}/package`)).status).toBe(404);
        expect((await f.call(`${view}/package`, { method: 'PUT', body: zip })).status).toBe(405);
        expect((await f.app('GET', `/uploads/${id}/package`)).res.status).toBe(405);
        // 看文件的编号也不能拿来传
        expect((await f.put(view.split('/').pop()!, 'package', zip)).res.status).toBe(404);
    });
});

describe('用上传的文件送审', () => {
    it('结果和走 Discord 附件的一样，带规范包的大小和查看地址；不托管', async () => {
        const f = submitFixture();
        const zip = await zipOf('parent.sullyMenu()\n');
        const id = await f.uploaded(zip, [PNG, JPEG]);
        const { res, value } = await f.submitUpload(id);
        expect(res.status).toBe(200);
        const { upload, package: pkg, submission, ...rest } = value as Json;
        const packed = await packedOf(zip);
        expect(upload).toEqual({ view: expect.any(String), packageBytes: packed.byteLength, screenshots: [{ bytes: PNG.byteLength, contentType: 'image/png' }, { bytes: JPEG.byteLength, contentType: 'image/jpeg' }] });
        expect(pkg).toEqual({ manifest: expect.objectContaining({ id: 'demo.app', version: '1.0.0' }), zip: packed.byteLength, code: 'parent.sullyMenu()\n'.length, menu: true });
        expect(submission).toMatchObject({ uploadId: id, repeat: false });
        expect(f.uploadFiles()).toHaveLength(f.objects.size);

        f.fetch.mockImplementation(async () => new Response(zip, { status: 200 }));
        const { submission: _submission, upload: discordUpload, package: discordPackage, ...discord } = (await f.submit('package')).value;
        expect([discord, discordPackage]).toEqual([rest, pkg]);
        expect(discordUpload).toMatchObject({ packageBytes: packed.byteLength, screenshots: [] });
    });

    it('别人的、种类不符的、不存在的编号 404，不会被锁定；没带作者 400', async () => {
        const f = submitFixture();
        const id = await f.uploaded(await zipOf());
        const shots = await f.uploaded(null, [PNG]);
        for (const [uploadId, author] of [[id, OTHER], [shots, AUTHOR], ['a'.repeat(32), AUTHOR]]) {
            expect((await f.submitUpload(uploadId, { authorId: author })).res.status).toBe(404);
        }
        expect((await f.submitUpload(5)).res.status).toBe(404);
        expect((await f.submitUpload(id, { authorId: undefined })).res.status).toBe(400);
        expect((await f.put(id, 'package', await zipOf('console.log(2)'))).res.status).toBe(200);
        expect(f.count('apps')).toBe(0);
    });

    it('少传一张 404，没有锁定，补传后能继续；验过之后不能再传', async () => {
        const f = submitFixture();
        const id = await f.ticket('package', 2);
        await f.put(id, 'shot-1', PNG);
        const noPackage = await f.submitUpload(id);
        expect([noPackage.res.status, noPackage.value.error]).toEqual([404, 'App 包尚未上传完成']);
        const zip = await zipOf();
        await f.put(id, 'package', zip);
        const noShot = await f.submitUpload(id);
        expect([noShot.res.status, noShot.value.error]).toEqual([404, '第 2 张截图尚未上传完成']);
        expect((await f.put(id, 'shot-2', JPEG)).res.status).toBe(200);
        expect((await f.submitUpload(id)).res.status).toBe(200);
        for (const [name, bytes] of [['package', await zipOf('console.log(2)')], ['shot-1', WEBP]] as const) {
            const { res, value } = await f.put(id, name, bytes);
            expect([res.status, value.error]).toEqual([409, 'upload_locked']);
        }
        expect(f.objects.get(`uploads/${id}/package`)).toEqual(await packedOf(zip));
        expect(f.objects.get(`uploads/${id}/shot-1`)).toEqual(PNG);
    });

    it('发到审核频道的凭单一直能重试，没提交过的过了 2 小时就不行', async () => {
        const f = submitFixture();
        const [submitted, fresh] = [await f.uploaded(await zipOf()), await f.uploaded(await zipOf('console.log(2)'))];
        const first = ((await f.submitUpload(submitted)).value.submission as Json).id;
        await f.admin('/admin/submissions/posted', { submissionId: first, messageId: '1' });
        later(30 * 60 * MINUTE_MS);
        await f.scheduled();
        expect((await f.submitUpload(submitted)).value.submission).toMatchObject({ id: first, repeat: true });
        expect((await f.submitUpload(fresh)).value.code).toBe('upload_expired');
    });

    it('包不合规时回原因，不锁定，可以改了重传', async () => {
        const f = submitFixture();
        const id = await f.uploaded(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]));
        expect((await f.submitUpload(id)).res.status).toBe(422);
        expect((await f.put(id, 'package', await zipOf())).res.status).toBe(200);
        expect((await f.submitUpload(id)).res.status).toBe(200);
    });

    it.each([['包', 'package'], ['第二张截图', 'shot-2']])('验过之后%s被换掉：通过回 409，什么都不登记；换回原样才放行', async (_what, name) => {
        const f = submitFixture();
        const id = await f.uploaded(await zipOf(), [pngShot(1), pngShot(2)]);
        expect((await f.submitUpload(id)).res.status).toBe(200);
        const key = `uploads/${id}/${name}`;
        const original = f.objects.get(key)!;
        f.objects.set(key, name === 'package' ? await zipOf('console.log("换过")') : pngShot(3));
        expect((await f.approveUpload(id)).res.status).toBe(409);
        expect((await f.submitUpload(id)).res.status).toBe(409);
        expect(f.count('apps') + f.count('app_screenshots')).toBe(0);
        expect(f.uploadFiles()).toHaveLength(f.objects.size);
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [], restricted: {}, revoked: {} });
        f.objects.set(key, original);
        expect((await f.approveUpload(id)).res.status).toBe(200);
    });

    it('没验过的直接通过回 409', async () => {
        const f = submitFixture();
        const id = await f.uploaded(await zipOf());
        expect((await f.approveUpload(id)).res.status).toBe(409);
        expect(f.count('apps')).toBe(0);
    });

    it('锁定之前开始、锁定之后才传完的，不能换掉审核人看到的文件', async () => {
        const f = submitFixture();
        const zip = await zipOf();
        const id = await f.uploaded(zip);
        let finish!: () => void;
        let reading!: () => void;
        const started = new Promise<void>(resolve => { reading = resolve; });
        const slow = f.put(id, 'package', new ReadableStream<Uint8Array>({
            async pull(controller) {
                reading();
                await new Promise<void>(resolve => { finish = resolve; });
                controller.enqueue(await zipOf('console.log("给审核人看的")'));
                controller.close();
            },
        }, { highWaterMark: 0 }));
        await started;
        const { view } = (await f.submitUpload(id)).value.upload as { view: string };
        finish();
        await slow;
        expect(new Uint8Array(await (await f.call(`${view}/package`)).arrayBuffer())).toEqual(await packedOf(zip));
        // 正好卡在再查一次和写入之间换进来的：和验过的对不上，不发给审核人
        f.objects.set(`uploads/${id}/package`, await zipOf('console.log("给审核人看的")'));
        expect((await f.call(`${view}/package`)).status).toBe(404);
    });

    it('通过后包、截图、名单、目录都对，更新内容跟着进目录；有送审记录的过了 2 小时照样能通过', async () => {
        const f = submitFixture();
        const zip = await zipOf();
        const shots = [pngShot(2), pngShot(1)];
        const id = await f.uploaded(zip, shots);
        const { fingerprint } = (await f.submitUpload(id, { notes: '新增夜间模式' })).value;
        later(3 * DAY_MS);

        const { res, value } = await f.approveUpload(id);
        expect(res.status).toBe(200);
        const hashes = await Promise.all(shots.map(hashOf));
        expect(value).toMatchObject({ fingerprint, appId: 'demo.app', authorId: AUTHOR, repeat: false });
        expect(new Uint8Array(await (await f.call(`/packages/${fingerprint}.zip`)).arrayBuffer())).toEqual(await packedOf(zip));
        for (const [index, hash] of hashes.entries()) expect(new Uint8Array(await (await f.call(`/screenshots/${hash}`)).arrayBuffer())).toEqual(shots[index]);
        expect((await f.list()).value).toMatchObject({ reviewed: [fingerprint] });
        await f.consent('demo.app', true);
        expect((await f.catalog()).value.apps).toEqual([expect.objectContaining({ fingerprint, screenshots: hashes, updateNotes: '新增夜间模式' })]);
    });

    it('单独换截图：送审时不生效并锁定，通过才换；被换掉、没验过、别人的都不行', async () => {
        const f = submitFixture();
        const packageId = await f.uploaded(await zipOf(), [pngShot(1)]);
        await f.submitUpload(packageId);
        await f.approveUpload(packageId);
        const id = await f.uploaded(null, [pngShot(2), JPEG]);
        const change = async (uploadId: string, apply: boolean, authorId = AUTHOR) => (apply ? f.approveUpload(uploadId) : f.submit('screenshots', { authorId, uploadId }));
        const current = async () => ((await f.admin('/admin/lookup?q=demo.app')).value.results as Json[])[0].screenshots;
        const old = [await hashOf(pngShot(1))];

        expect((await change(id, false, OTHER)).res.status).toBe(404);
        expect((await change(packageId, false)).res.status).toBe(404);
        const checked = await change(id, false);
        expect(checked.value).toEqual({ appId: 'demo.app', name: '小工具', submission: expect.objectContaining({ kind: 'screenshots', uploadId: id, repeat: false }), upload: {
            view: expect.stringMatching(/^\/uploads\/view\//), packageBytes: null,
            screenshots: [{ bytes: pngShot(2).byteLength, contentType: 'image/png' }, { bytes: JPEG.byteLength, contentType: 'image/jpeg' }],
        } });
        expect((await f.put(id, 'shot-1', PNG)).value.error).toBe('upload_locked');

        f.objects.set(`uploads/${id}/shot-2`, WEBP);
        expect((await change(id, true)).res.status).toBe(409);
        expect(await current()).toEqual(old);
        f.objects.set(`uploads/${id}/shot-2`, JPEG);
        const applied = await change(id, true);
        expect(applied.res.status).toBe(200);
        const now = [await hashOf(pngShot(2)), await hashOf(JPEG)];
        expect(applied.value.screenshots).toEqual(now);
        expect(await current()).toEqual(now);
        expect((await f.call(`/screenshots/${old[0]}`)).status).toBe(404);

        const missing = await f.ticket('screenshots', 2);
        await f.put(missing, 'shot-1', PNG);
        expect((await change(missing, false)).res.status).toBe(404);
    });
});

describe('审核人看到的、机器人读到的、用户装到的是同一份', () => {
    const [shown, hidden] = ['console.log("给审核人看的");\n', 'console.log("用户装到的");\n'];
    const describeApp = (permissions: string[]) => JSON.stringify({ ...manifest, permissions });
    /** Info-ZIP 的 Unicode Path 扩展字段：JSZip 用里面的名字，unzip 和 Python zipfile 看的是原名。 */
    const unicodePath = (original: string, name: string) => {
        const field = Buffer.alloc(9);
        field.writeUInt16LE(0x7075, 0);
        field.writeUInt16LE(5 + name.length, 2);
        field.writeUInt8(1, 4);
        field.writeUInt32LE(crc32(original), 5);
        return Buffer.concat([field, Buffer.from(name)]);
    };
    const tricks: Array<[string, () => Bytes]> = [
        ['条目名带 ../', () => rawZip([
            { name: 'manifest.json', data: describeApp([]) }, { name: 'app.js', data: shown },
            { name: 'assets/../manifest.json', data: describeApp(['characters']) }, { name: 'assets/../app.js', data: hidden },
        ])],
        ['用扩展字段改名', () => rawZip([
            { name: 'manifest.json', data: describeApp([]) }, { name: 'app.js', data: shown },
            { name: 'yy.json', data: describeApp(['characters']), extra: unicodePath('yy.json', 'manifest.json') },
            { name: 'zz.js', data: hidden, extra: unicodePath('zz.js', 'app.js') },
        ])],
        ['两个同名的 app.js', () => rawZip([
            { name: 'manifest.json', data: describeApp(['characters']) }, { name: 'app.js', data: shown }, { name: 'app.js', data: hidden },
        ])],
    ];

    it.each(tricks.flatMap(([name, make]) => [[name, 'Discord', make], [name, '应用内', make]] as const))('%s，从%s送审', async (_name, from, make) => {
        const f = submitFixture();
        const zip = make();
        // 前提：用户端读到的和按原名看到的确实不同
        expect((await readCustomAppPackage(new Blob([zip]))).code).toBe(hidden);
        expect(rawEntries(zip)).toContainEqual(['app.js', shown]);

        f.fetch.mockImplementation(async () => new Response(zip, { status: 200 }));
        const { res, value } = from === 'Discord' ? await f.submit('package') : await f.submitUpload(await f.uploaded(zip));
        expect(res.status).toBe(200);
        const { upload, package: pkg, submission, fingerprint } = value as Json;
        const viewed = new Uint8Array(await (await f.call(`${upload.view}/package.zip`)).arrayBuffer());
        expect(rawEntries(viewed)).toEqual([['manifest.json', expect.any(String)], ['app.js', hidden]]);
        expect(JSON.parse(rawEntries(viewed)[0][1]).permissions).toEqual(['characters']);
        expect(pkg.manifest.permissions).toEqual(['characters']);
        expect(viewed.byteLength).toBe(upload.packageBytes);

        const passed = await f.admin('/admin/approve', { submissionId: submission.id, reviewerId: REVIEWER });
        expect([passed.res.status, passed.value.fingerprint]).toEqual([200, fingerprint]);
        expect(new Uint8Array(await (await f.call(`/packages/${fingerprint}.zip`)).arrayBuffer())).toEqual(viewed);
    });

    it('存着作者原包的旧送审（应用内）不能通过；同一个包重新送审是新的一条，旧的作废', async () => {
        const f = submitFixture();
        const zip = await zipOf();
        const id = await f.uploaded(zip);
        f.db.prepare('UPDATE uploads SET files = ? WHERE id = ?').run(JSON.stringify([await hashOf(zip)]), id);
        const submissionId = f.pending({ uploadId: id });
        const refused = await f.admin('/admin/approve', { submissionId, reviewerId: REVIEWER });
        expect([refused.res.status, refused.value.error]).toEqual([409, '无法确认存放的文件与审核时一致，请退回并联系作者重新送审']);
        expect(f.hosted()).toEqual([]);

        // 用原来那张凭单重试：请作者重新上传，换一张凭单就是新的一条
        expect((await f.submitUpload(id)).value.code).toBe('upload_changed');
        const again = (await f.submitUpload(await f.uploaded(zip))).value.submission as Json;
        expect(again).toMatchObject({ messageId: null, repeat: false });
        expect((await f.admin('/admin/submissions/posted', { submissionId: again.id, messageId: '900' })).value.superseded).toHaveLength(1);
        expect((await f.admin('/admin/approve', { submissionId: again.id, reviewerId: REVIEWER })).res.status).toBe(200);
    });

    it('通过时不解包，托管的就是送审时存着的那份，图标也在；存着的被换掉就不放行', async () => {
        const f = submitFixture();
        const open = vi.spyOn(packageReader, 'openCustomAppPackage');
        const id = await f.uploaded(await zipOf(undefined, {}, PNG));
        const { submission: { id: submissionId }, fingerprint } = (await f.submitUpload(id)).value as Json;
        // 送审时确实经过这个函数，下面的「没调用」才说明问题
        expect(open).toHaveBeenCalledTimes(1);
        const key = `uploads/${id}/package`;
        const stored = f.objects.get(key)!;

        f.objects.set(key, await packedOf(await zipOf('console.log("换掉的")', {}, PNG)));
        open.mockClear();
        const refused = await f.admin('/admin/approve', { submissionId, reviewerId: REVIEWER });
        expect([refused.res.status, refused.value.code]).toEqual([409, 'upload_changed']);
        expect(f.hosted()).toEqual([]);

        f.objects.set(key, stored);
        expect((await f.admin('/admin/approve', { submissionId, reviewerId: REVIEWER })).res.status).toBe(200);
        expect(f.objects.get(`packages/${fingerprint}.zip`)).toEqual(stored);
        expect(f.objects.get(`icons/${fingerprint}`)).toEqual(PNG);
        expect(open).not.toHaveBeenCalled();
    });

    it('从 Discord 送审也占凭单的次数，当天开满了回 429', async () => {
        const f = submitFixture();
        for (let i = 0; i < 40; i++) await f.ticket();
        const zip = await zipOf();
        f.fetch.mockImplementation(async () => new Response(zip, { status: 200 }));
        expect((await f.submit('package')).res.status).toBe(429);
        expect([f.count('submissions'), f.objects.size]).toEqual([0, 0]);
    });
});

describe('送审凭证', () => {
    it('30 天没用就失效；退出登录后立刻失效，只影响这一张', async () => {
        const f = submitFixture();
        const [mine, other] = [await f.login(), await f.login()];
        expect(await f.session(mine)).toBe(AUTHOR);
        for (const bad of ['', undefined, 5, `${mine}x`, mine.slice(4)]) expect(await f.session(bad)).toBeNull();
        expect(await f.session(mine, true)).toBe(AUTHOR);
        expect(await f.session(mine)).toBeNull();
        expect(await f.session(mine, true)).toBeNull();
        expect(await f.session(other)).toBe(AUTHOR);
        later(30 * DAY_MS + 1000);
        expect(await f.session(other)).toBeNull();
        // 过期后再用不会复活
        expect(await f.session(other)).toBeNull();
        expect(await f.session(other, true)).toBeNull();
    });

    it('每次使用顺延到 30 天后，能延长的不足一天不写库；只动用到的那一张', async () => {
        const f = submitFixture();
        later(0);
        const [mine, other] = [await f.login(), await f.login()];
        const expiry = async (credential: string) => (f.db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
            .get(await hashOf(new TextEncoder().encode(credential))) as { expires_at: number }).expires_at;
        const issued = Date.now() + 30 * DAY_MS;
        expect(await expiry(mine)).toBe(issued);
        later(DAY_MS - 1);
        expect(await f.session(mine)).toBe(AUTHOR);
        expect(await expiry(mine)).toBe(issued);
        later(1);
        expect(await f.session(mine)).toBe(AUTHOR);
        expect([await expiry(mine), await expiry(other)]).toEqual([issued + DAY_MS, issued]);
        later(29 * DAY_MS);
        expect([await f.session(mine), await f.session(other)]).toEqual([AUTHOR, null]);
        expect(await expiry(mine)).toBe(Date.now() + 30 * DAY_MS);
    });

    it('到了该顺延的时候同时退出登录，无论先后都以退出为准', async () => {
        const f = submitFixture();
        for (const ends of [[false, true], [true, false]]) {
            const credential = await f.login();
            later(2 * DAY_MS);
            await Promise.all(ends.map(end => f.session(credential, end)));
            expect(await f.session(credential)).toBeNull();
            expect(f.count('sessions')).toBe(0);
        }
    });
});

describe('定时清理', () => {
    it('没提交的上传放满一天删对象和行；提交过的跟着送审记录走，记录还在就不删', async () => {
        const f = submitFixture();
        const [abandoned, pending, decided] = [await f.uploaded(await zipOf(), [PNG]), await f.uploaded(await zipOf(), [PNG]), await f.uploaded(null, [PNG, JPEG])];
        f.pending({ uploadId: pending });
        await f.admin('/admin/submissions/reject', { submissionId: f.pending({ kind: 'screenshots', uploadId: decided }), note: '重拍' });
        const ids = () => (f.db.prepare('SELECT id FROM uploads').all() as Array<{ id: string }>).map(row => row.id).sort();
        const filesOf = (...uploads: string[]) => f.uploadFiles().filter(key => uploads.some(id => key.startsWith(`uploads/${id}/`)));

        later(DAY_MS - MINUTE_MS);
        await f.scheduled();
        expect(ids()).toEqual([abandoned, pending, decided].sort());
        expect(f.uploadFiles()).toHaveLength(6);

        later(2 * MINUTE_MS);
        const recent = await f.uploaded(await zipOf());
        await f.scheduled();
        expect(ids()).toEqual([pending, decided, recent].sort());
        expect(filesOf(abandoned)).toEqual([]);
        expect(filesOf(pending, decided, recent)).toHaveLength(5);

        // 处理过的记录 90 天后清掉，同一次任务里文件也删掉；没处理的一直留着
        later(90 * DAY_MS);
        await f.scheduled();
        expect(ids()).toEqual([pending]);
        expect(f.uploadFiles()).toEqual([`uploads/${pending}/package`, `uploads/${pending}/shot-1`]);
        expect((await f.approveUpload(pending)).res.status).toBe(409); // 没验过，但还认得
    });

    it('一次删不完的下次接着删，R2 一次不超过 1000 个键；删对象失败时行留着下次再删', async () => {
        const f = submitFixture();
        const insert = f.db.prepare('INSERT INTO uploads (id, view_key, author_discord_id, kind, screenshots, created_at) VALUES (?, ?, ?, ?, 4, 0)');
        for (let i = 0; i < 201; i++) insert.run(`old-${i}`, `view-${i}`, AUTHOR, 'package');
        const remove = vi.spyOn(f.env.PACKAGES, 'delete');
        remove.mockRejectedValueOnce(new Error('R2'));
        await expect(f.scheduled()).rejects.toThrow('R2');
        expect(f.count('uploads')).toBe(201);
        await f.scheduled();
        await f.scheduled();
        expect(f.count('uploads')).toBe(0);
        const sizes = remove.mock.calls.map(([keys]) => keys.length);
        expect(Math.max(...sizes)).toBeLessThanOrEqual(1000);
        expect(new Set(remove.mock.calls.flatMap(([keys]) => keys)).size).toBe(201 * 6);
    });

    it('过期的登录和凭证清掉，没过期的留着', async () => {
        const f = submitFixture();
        const old = await f.login();
        await f.callback((await f.start()).state);
        later(9 * MINUTE_MS);
        await f.scheduled();
        // 取走结果的那行也留到过期，占住登录地址
        expect([f.count('logins'), f.count('sessions')]).toEqual([2, 1]);
        later(2 * MINUTE_MS);
        await f.scheduled();
        expect([f.count('logins'), f.count('sessions')]).toEqual([0, 1]);
        later(29 * DAY_MS);
        const recent = await f.login();
        later(DAY_MS);
        await f.scheduled();
        expect(f.count('sessions')).toBe(1);
        expect([await f.session(old), await f.session(recent)]).toEqual([null, AUTHOR]);
    });
});
