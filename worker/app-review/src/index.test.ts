import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { readCustomAppPackage } from '../../../utils/customApps/package';
import { PACKAGE_MAX_BYTES } from '../../../utils/customApps/limits';
import { parseCustomAppCatalog } from '../../../utils/customApps/catalog';
import { customAppFingerprint } from '../../../utils/customApps/review';
import {
    TOKEN, ATTACHMENT, REVIEWER, POST, AUTHOR, manifest, PNG, image, pngShot, JPEG, WEBP, GIF, shotUrl, hashOf, packedOf, zipOf, MIGRATIONS, migrate, fixture,
} from './testFixture';

describe('app-review 管理接口的鉴权', () => {
    it('没设密钥一律 503，密钥不对或没带 401，都不回 CORS 头', async () => {
        const unset = fixture({ token: undefined });
        const { res } = await unset.admin('/admin/lookup?q=demo.app');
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

describe('下载附件', () => {
    it.each([
        'http://cdn.discordapp.com/attachments/1/2/a.zip',
        'https://evil.example/a.zip',
        'https://cdn.discordapp.com.evil.example/a.zip',
        'https://user:pass@cdn.discordapp.com/a.zip',
        'https://cdn.discordapp.com:8443/a.zip',
        'not a url',
    ])('附件地址 %s 被拒，不发请求', async attachmentUrl => {
        const f = fixture();
        const { res, value } = await f.submit('package', { attachmentUrl });
        expect(res.status).toBe(400);
        expect(value.error).toBeTruthy();
        expect(f.fetch).not.toHaveBeenCalled();
    });

    it('超大包：声明的长度超限直接拒；不声明长度时边读边数，超限就断开', async () => {
        const f = fixture();
        f.serveResponse(() => new Response('x', { status: 200, headers: { 'content-length': String(PACKAGE_MAX_BYTES + 1) } }));
        expect((await f.submit('package')).res.status).toBe(413);

        let cancelled = false;
        let sent = 0;
        const chunk = new Uint8Array(1024 * 1024);
        f.serveResponse(() => new Response(new ReadableStream<Uint8Array>({
            pull(controller) { sent += chunk.length; controller.enqueue(chunk); },
            cancel() { cancelled = true; },
        }), { status: 200 }));
        const { res, value } = await f.submit('package');
        expect(res.status).toBe(413);
        expect(value.error).toBe('App 包最多 20 MB');
        expect(cancelled).toBe(true);
        expect(sent).toBeLessThanOrEqual(PACKAGE_MAX_BYTES + 2 * chunk.length);
        expect(f.objects.size).toBe(0);
    });

    it('附件下载不跟随跳转', async () => {
        const f = fixture();
        f.serveResponse(() => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } }));
        expect((await f.submit('package')).res.status).toBe(502);
        expect(f.fetch.mock.calls[0][1].redirect).toBe('manual');
    });

    it('包不合规时把中文原因原样回给机器人', async () => {
        const f = fixture();
        f.serve(new TextEncoder().encode('not a zip'));
        const { res, value } = await f.submit('package');
        expect(res.status).toBe(422);
        expect(value.error).toBe('该文件不是 App 包，App 包应为 zip 文件');
        const zip = new JSZip();
        zip.file('manifest.json', JSON.stringify(manifest));
        f.serve(await zip.generateAsync({ type: 'uint8array' }) as Uint8Array<ArrayBuffer>);
        expect((await f.submit('package')).value.error).toBe('App 包里缺少 app.js');
        expect(f.objects.size).toBe(0);
    });
});

describe('通过审核', () => {
    it.each([['审核人不是数字', { reviewerId: 'abc' }], ['审核人是数字类型', { reviewerId: 123 }]])('%s → 400', async (_name, body) => {
        const f = fixture();
        f.serve(await zipOf());
        expect((await f.approve(body)).res.status).toBe(400);
    });

    it('通过后名单里有它，/packages 取回的是规范包，指纹和客户端按原包算的一致', async () => {
        const f = fixture();
        const zip = await zipOf();
        f.serve(zip);
        const { res, value } = await f.approve();
        expect(res.status).toBe(200);
        const expected = await customAppFingerprint(await readCustomAppPackage(new Blob([zip])));
        expect(value).toEqual({
            fingerprint: expected, appId: 'demo.app', name: '小工具', version: '1.0.0', authorId: AUTHOR, postUrl: null, clearedPostUrl: null,
            publicListing: false, listed: false, unlistedReason: 'off', autoPublish: false, contentFlags: [], superseded: [], repeat: false,
        });

        const listed = await f.list();
        expect(listed.res.headers.get('cache-control')).toBe('public, max-age=60');
        expect(listed.res.headers.get('access-control-allow-origin')).toBe('*');
        expect(listed.value).toEqual({ v: 1, reviewed: [expected], restricted: {}, revoked: {} });

        const pkg = await f.call(`/packages/${expected}.zip`);
        expect(pkg.status).toBe(200);
        expect(pkg.headers.get('cache-control')).toBe('public, max-age=300');
        expect(pkg.headers.get('content-type')).toBe('application/zip');
        expect(pkg.headers.get('content-disposition')).toBe('attachment; filename="demo.app.zip"');
        expect(pkg.headers.get('access-control-allow-origin')).toBe('*');
        const hosted = new Uint8Array(await pkg.arrayBuffer());
        expect(hosted).toEqual(await packedOf(zip));
        expect(await customAppFingerprint(await readCustomAppPackage(new Blob([hosted])))).toBe(expected);

        // 登记了代码指纹（app.js 的 SHA-256），举报能按它查回来
        const codeSha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('document.body.textContent = "你好";\n')))]
            .map(byte => byte.toString(16).padStart(2, '0')).join('');
        for (const q of [expected, codeSha, 'DEMO.APP']) {
            const { value: found } = await f.admin(`/admin/lookup?q=${q}`);
            expect((found.results as Array<Record<string, unknown>>).map(row => [row.fingerprint, row.codeSha256, row.reviewerDiscordId, row.authorDiscordId, row.publicListing]))
                .toEqual([[expected, codeSha, REVIEWER, AUTHOR, 0]]);
        }
        expect((await f.admin('/admin/lookup?q=x y')).res.status).toBe(400);
    });

    it('D1 写失败时删掉刚存进 R2 的包，名单不变', async () => {
        const f = fixture();
        f.serve(await zipOf());
        vi.spyOn(f.env.DB, 'batch').mockRejectedValueOnce(new Error('D1_ERROR'));
        const { res } = await f.approve();
        expect(res.status).toBe(500);
        expect(f.hosted()).toEqual([]);
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [], restricted: {}, revoked: {} });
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
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [other], restricted: {}, revoked: { [fingerprint]: '藏了按日期切换的逻辑\n请停用' } });
        expect((await f.call(`/packages/${fingerprint}.zip`)).status).toBe(410);
        expect(f.objects.has(`packages/${fingerprint}.zip`)).toBe(false);
        expect((await f.call(`/packages/${other}.zip`)).status).toBe(200);

        // 重新通过一个已撤销的指纹：回到 reviewed，撤销信息清掉，包重新托管
        f.serve(zip);
        expect((await f.approve()).res.status).toBe(200);
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [other, fingerprint].sort(), restricted: {}, revoked: {} });
        expect(new Uint8Array(await (await f.call(`/packages/${fingerprint}.zip`)).arrayBuffer())).toEqual(await packedOf(zip));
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
    it('送审时验包算指纹、建送审记录，规范包和截图只存在凭单名下，不写登记、名单不变', async () => {
        const f = fixture();
        const zip = await zipOf();
        f.serve(zip);
        const { res, value } = await f.submit('package', { screenshotUrls: f.serveShots([JPEG]) });
        expect(res.status).toBe(200);
        const packed = await packedOf(zip);
        const uploadId = (value.submission as { uploadId: string }).uploadId;
        const expected = await customAppFingerprint(await readCustomAppPackage(new Blob([zip])));
        expect(value).toEqual({
            fingerprint: expected, appId: 'demo.app', name: '小工具', version: '1.0.0', author: '小明', description: '一个小工具',
            status: 'none', sameApp: [], submission: {
                id: expect.stringMatching(/^[0-9a-f]{32}$/), messageId: null, kind: 'package', authorId: AUTHOR, appId: 'demo.app', name: '小工具', version: '1.0.0',
                fingerprint: expected, notes: null, uploadId: expect.stringMatching(/^[0-9a-f]{32}$/), decision: null, createdAt: expect.any(Number), repeat: false,
            },
            upload: { view: expect.stringMatching(/^\/uploads\/view\/[0-9a-f]{32}$/), packageBytes: packed.byteLength, screenshots: [{ bytes: JPEG.byteLength, contentType: 'image/jpeg' }] },
            package: { manifest: (await readCustomAppPackage(new Blob([zip]))).manifest, zip: packed.byteLength, code: new TextEncoder().encode('document.body.textContent = "你好";\n').byteLength, menu: false },
        });
        expect(Object.fromEntries(f.objects)).toEqual({ [`uploads/${uploadId}/package`]: packed, [`uploads/${uploadId}/shot-1`]: JPEG });
        expect(f.db.prepare('SELECT COUNT(*) AS n FROM apps').get()).toEqual(expect.objectContaining({ n: 0 }));
        expect(f.db.prepare('SELECT COUNT(*) AS n FROM review_list').get()).toEqual(expect.objectContaining({ n: 0 }));
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [], restricted: {}, revoked: {} });
        // 主机名单和包的校验同 approve
        expect((await f.submit('package', { attachmentUrl: 'https://evil.example/a.zip' })).res.status).toBe(400);
        f.serve(new TextEncoder().encode('not a zip'));
        expect((await f.submit('package')).value.error).toBe('该文件不是 App 包，App 包应为 zip 文件');
        f.serve(await zipOf('console.log(1);\nfunction broken() {\n好的，改完了！'));
        const broken = await f.submit('package');
        expect(broken.res.status).toBe(422);
        expect(broken.value.error).toMatch(/app\.js 第 3 行.*语法错误/);
    });

    it('送审时列出同一个 app id 以前登记过的包，带作者和帖子，新的在前；已经过审、撤销过的不建记录', async () => {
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
        const { value } = await f.submit('package');
        expect(value.status).toBe('none');
        expect(value.sameApp).toEqual([
            { fingerprint: second, version: '1.1.0', status: 'reviewed', contentFlags: [], authorId: '222222', postUrl: null },
            { fingerprint: first, version: '1.0.0', status: 'revoked', contentFlags: [], authorId: '111111', postUrl: POST },
        ]);
        f.serve(await zipOf('console.log(2)', { version: '1.1.0' }));
        expect((await f.submit('package')).value).toEqual({ fingerprint: second, status: 'reviewed' });
        f.serve(await zipOf('console.log(1)', { version: '1.0.0' }));
        expect((await f.submit('package')).value).toEqual({ fingerprint: first, status: 'revoked' });
        expect(f.db.prepare('SELECT COUNT(*) AS n FROM submissions WHERE message_id IS NULL').get()).toEqual({ n: 1 });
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

describe('图标', () => {
    it('通过时存包里的图标，/icons 按原格式发出；撤销后 404，R2 里也删掉', async () => {
        const f = fixture();
        const fingerprint = await f.approveZip(await zipOf(undefined, {}, PNG));
        expect(f.objects.has(`icons/${fingerprint}`)).toBe(true);
        const res = await f.call(`/icons/${fingerprint}`);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/png');
        expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
        expect(res.headers.get('access-control-allow-origin')).toBe('*');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);

        await f.revoke(fingerprint);
        expect((await f.call(`/icons/${fingerprint}`)).status).toBe(404);
        expect(f.objects.has(`icons/${fingerprint}`)).toBe(false);
    });

    it('没有图标的包、没登记的指纹、地址不对都 404；登记失败时图标和包一起删掉', async () => {
        const f = fixture();
        const bare = await f.approveZip(await zipOf());
        expect((await f.call(`/icons/${bare}`)).status).toBe(404);
        expect((await f.call(`/icons/${'c'.repeat(64)}`)).status).toBe(404);
        expect((await f.call('/icons/ABC')).status).toBe(404);
        f.serve(await zipOf('console.log(9)', {}, PNG));
        vi.spyOn(f.env.DB, 'batch').mockRejectedValueOnce(new Error('D1_ERROR'));
        expect((await f.approve()).res.status).toBe(500);
        expect(f.hosted()).toEqual([`packages/${bare}.zip`]);
    });

    it('backfill 给上线前过审的版本补存图标，分页、跳过已有的、重复跑没有副作用', async () => {
        const f = fixture();
        const fingerprints: string[] = [];
        for (let i = 0; i < 11; i++) fingerprints.push(await f.approveZip(await zipOf(`console.log(${i})`, {}, i === 10 ? undefined : PNG)));
        await f.revoke(fingerprints[0]);
        // 模拟图标功能上线前的登记：R2 里只有包
        for (const fingerprint of fingerprints) f.objects.delete(`icons/${fingerprint}`);

        const pages: Array<Record<string, unknown>> = [];
        let after: string | null = null;
        do {
            const { res, value } = await f.admin('/admin/backfill', after ? { after } : {});
            expect(res.status).toBe(200);
            pages.push(value);
            after = value.next as string | null;
        } while (after);
        expect(pages.map(page => page.checked)).toEqual([3, 3, 3, 1]);
        expect(pages.reduce((sum, page) => sum + (page.stored as number), 0)).toBe(9);  // 撤销的和没图标的不算
        expect(pages.flatMap(page => page.failed as string[])).toEqual([]);
        for (const fingerprint of fingerprints.slice(1, 10)) expect((await f.call(`/icons/${fingerprint}`)).status).toBe(200);
        expect(f.objects.has(`icons/${fingerprints[0]}`)).toBe(false);

        const again = await f.admin('/admin/backfill', {});
        expect(again.value.stored).toBe(0);
        expect((await f.admin('/admin/backfill', { after: 'x' })).res.status).toBe(400);
    });
});

describe('目录里的更新内容、权限和作者编号', () => {
    const fingerprintOfZip = async (zip: Uint8Array<ArrayBuffer>) => customAppFingerprint(await readCustomAppPackage(new Blob([zip])));

    it('通过时把更新内容、权限写进目录；只取这条送审写的，没写就留着原来的；改变文字方向的字符去掉', async () => {
        const f = fixture();
        const zip = await zipOf('console.log(1)', { permissions: ['characters', 'user.profile'], requiredPermissions: ['characters'] });
        f.pending({ notes: '退回那次写的' });
        f.pending({ authorId: '111111', notes: '别人写的' });
        await f.approveZip(zip);
        await f.consent('demo.app', true);
        expect((await f.catalog()).value.apps[0]).toMatchObject({ updateNotes: null, permissions: ['characters', 'user.profile'], requiredPermissions: ['characters'] });
        await f.approveZip(zip, { notes: '新增\u202e夜间模式' });
        expect((await f.catalog()).value.apps[0].updateNotes).toBe('新增夜间模式');
        await f.approveZip(zip);
        expect((await f.catalog()).value.apps[0].updateNotes).toBe('新增夜间模式');
        // 作者删除 App 后不留
        await f.admin('/admin/delete-app', { appId: 'demo.app', authorId: AUTHOR });
        expect(f.db.prepare('SELECT update_notes AS n FROM apps').get()).toEqual({ n: null });
    });

    it('接口版本记进登记，查询时带给机器人；权限早就有、只缺接口版本的旧登记也能补上', async () => {
        const f = fixture();
        await f.approveZip(await zipOf('console.log(1)', { api: 4, permissions: ['status'] }));
        const api = async () => ((await f.admin('/admin/lookup?q=demo.app')).value.results as Array<Record<string, unknown>>)[0].api;
        expect(await api()).toBe(4);
        f.db.exec('UPDATE apps SET api = NULL');
        expect((await f.admin('/admin/backfill', {})).value).toMatchObject({ details: 1, failed: [] });
        expect(await api()).toBe(4);
    });

    it('按接口版本查发过帖子的 App：每个只回其中最新的一版，没发帖、已撤销和版本不够的不回', async () => {
        const f = fixture();
        const add = async (code: string, extra: Record<string, unknown>, post = true) => {
            const fingerprint = await f.approveZip(await zipOf(code, extra));
            if (post) await f.admin('/admin/set-post', { fingerprint, postUrl: POST });
            return fingerprint;
        };
        await add('console.log(1)', { api: 3 });
        const newest = await add('console.log(2)', { api: 4, version: '2.0.0' });
        await add('console.log(3)', { api: 2, id: 'old.app' });
        await add('console.log(4)', { api: 4, id: 'unposted.app' }, false);
        await f.revoke(await add('console.log(5)', { api: 4, id: 'revoked.app' }));
        f.db.exec("UPDATE apps SET approved_at = 1 WHERE app_id = 'demo.app' AND version = '1.0.0'");
        const above = async (n: string) => ((await f.admin(`/admin/lookup?apiAbove=${n}`)).value.results as Array<Record<string, unknown>>).map(row => row.fingerprint);
        expect(await above('2')).toEqual([newest]);
        expect(await above('4')).toEqual([]);
        expect((await f.admin('/admin/lookup?apiAbove=x')).res.status).toBe(400);
    });

    it('同一位作者的 App 编号相同、不同作者不同，目录里没有 Discord ID', async () => {
        const f = fixture();
        await f.approveZip(await zipOf('console.log(1)'));
        await f.approveZip(await zipOf('console.log(2)', { id: 'other.app' }));
        await f.approveZip(await zipOf('console.log(3)', { id: 'third.app' }), { authorId: '111111' });
        await f.consent('demo.app', true);
        await f.consent('other.app', true);
        await f.consent('third.app', true, '111111');
        const { value } = await f.catalog();
        expect(parseCustomAppCatalog(value)?.apps).toHaveLength(3); // 客户端照常读得进
        const [third, other, demo] = value.apps.map(app => app.authorKey);
        expect(other).toBe(demo);
        expect(third).not.toBe(demo);
        expect(JSON.stringify(value)).not.toContain(AUTHOR);
    });

    it('旧库升级：迁移给作者编号，旧的更新内容不进目录、发帖时仍取得到；backfill 从托管的包补权限并重拼目录', async () => {
        const f = fixture({ migrations: 7 });
        const zip = await zipOf('console.log(1)', { permissions: ['characters'] });
        const fingerprint = await fingerprintOfZip(zip);
        f.objects.set(`packages/${fingerprint}.zip`, zip);
        f.db.exec(`
            INSERT INTO apps (fingerprint, app_id, name, version, author, description, code_sha256, zip_bytes, status, author_discord_id, reviewer_discord_id, approved_at)
            VALUES ('${fingerprint}', 'demo.app', '小工具', '1.0.0', '小明', '', 'c', 1, 'reviewed', '${AUTHOR}', '1', 1);
            INSERT INTO app_consents VALUES ('demo.app', '${AUTHOR}', 1);
            INSERT INTO submissions (message_id, author_discord_id, app_id, fingerprint, notes, decision, created_at)
            VALUES ('1', '${AUTHOR}', 'demo.app', '${fingerprint}', '修了闪退', 'approved', 1);`);
        for (const name of MIGRATIONS.slice(7)) migrate(f.db, name);
        const { value } = await f.admin('/admin/backfill', {});
        expect(value).toMatchObject({ checked: 1, details: 1, failed: [], next: null });
        expect((await f.catalog()).value.apps[0]).toMatchObject({
            updateNotes: null, permissions: ['characters'], requiredPermissions: [], authorKey: expect.stringMatching(/^[0-9a-f]{32}$/),
        });
        expect(((await f.admin('/admin/lookup?q=demo.app')).value.results as Array<Record<string, unknown>>)[0]).toMatchObject({ updateNotes: '修了闪退', api: 1 });
        expect((await f.admin('/admin/backfill', {})).value.details).toBe(0);
        // 库里存着的旧名单没有归属编号，这一次也重拼好
        expect((await f.list()).owners).toEqual({ [fingerprint]: fingerprint });
    });
});

describe('名单里的归属编号', () => {
    const OTHER = '111111111111111111';

    it('同一标识、同一作者的各版编号相同，撤销了也还在；换了作者或换了标识就不同', async () => {
        const f = fixture();
        const v1 = await f.approveZip(await zipOf('console.log(1)'));
        const v2 = await f.approveZip(await zipOf('console.log(2)', { version: '2.0.0' }));
        const impostor = await f.approveZip(await zipOf('console.log(3)', { version: '3.0.0' }), { authorId: OTHER });
        const sibling = await f.approveZip(await zipOf('console.log(4)', { id: 'demo.other' }));
        await f.revoke(v1);
        const { owners } = await f.list();
        expect(Object.keys(owners).sort()).toEqual([v1, v2, impostor, sibling].sort());
        expect(owners[v1]).toBe(owners[v2]);
        expect(new Set([owners[v1], owners[impostor], owners[sibling]]).size).toBe(3);
    });

    it('没登记作者的版本不在里面；名单里没有 Discord ID，也没有目录用的作者编号', async () => {
        const f = fixture();
        const fingerprint = await f.approveZip(await zipOf());
        const orphan = 'e'.repeat(64);
        f.db.exec(`INSERT INTO apps (fingerprint, app_id, name, version, author, description, code_sha256, zip_bytes, status, reviewer_discord_id, approved_at)
            VALUES ('${orphan}', 'demo.app', '小工具', '0.9.0', '小明', '', 'c', 1, 'reviewed', '1', 1)`);
        await f.consent('demo.app', true);
        await f.admin('/admin/backfill', {});
        const { value, owners } = await f.list();
        expect(value.reviewed).toContain(orphan);
        expect(Object.keys(owners)).toEqual([fingerprint]);
        const body = JSON.stringify({ value, owners });
        expect(body).not.toContain(AUTHOR);
        const authorKey = (await f.catalog()).value.apps[0].authorKey as string;
        expect(authorKey).toMatch(/^[0-9a-f]{32}$/);
        expect(body).not.toContain(authorKey);
    });
});

describe('应用市场的目录与展示同意', () => {
    it('没有同意时目录是空的；同意后列最新的过审版本，新版本继承同意，格式按约定', async () => {
        const f = fixture();
        expect((await f.catalog()).value).toEqual({ v: 1, apps: [], restrictedApps: [] });
        const first = await f.approveZip(await zipOf('console.log(1)', { version: '1.0.0' }));
        expect((await f.catalog()).value.apps).toEqual([]);  // 过审不等于同意展示

        const { res, value } = await f.consent('demo.app', true);
        expect(res.status).toBe(200);
        expect(value).toEqual({ appId: 'demo.app', name: '小工具', public: true, listed: true, unlistedReason: null });
        const row = f.db.prepare('SELECT zip_bytes, approved_at FROM apps WHERE fingerprint = ?').get(first) as { zip_bytes: number; approved_at: number };
        expect((await f.catalog()).value).toEqual({ v: 1, apps: [{
            fingerprint: first, appId: 'demo.app', name: '小工具', version: '1.0.0', author: '小明', description: '一个小工具',
            zipBytes: row.zip_bytes, approvedAt: row.approved_at, screenshots: [],
            updateNotes: null, permissions: [], requiredPermissions: [], authorKey: expect.stringMatching(/^[0-9a-f]{32}$/),
        }], restrictedApps: [] });

        f.serve(await zipOf('console.log(2)', { version: '1.1.0' }));
        await new Promise(resolve => setTimeout(resolve, 2));
        const second = await f.approve();
        expect(second.value).toMatchObject({ publicListing: true, listed: true, unlistedReason: null });
        expect((await f.catalog()).value.apps.map(app => [app.fingerprint, app.version])).toEqual([[second.value.fingerprint, '1.1.0']]);
        const { value: found } = await f.admin(`/admin/lookup?q=${second.value.fingerprint}`);
        expect((found.results as Array<Record<string, unknown>>)[0].publicListing).toBe(1);

        // 最新版本被撤销：不退回去展示旧版本
        await f.revoke(second.value.fingerprint as string);
        expect((await f.catalog()).value.apps).toEqual([]);
        expect((await f.consent('demo.app', true)).value).toMatchObject({ public: true, listed: false, unlistedReason: 'revoked' });
    });

    it('同意按作者记：别人用同一个标识的版本不沾这份同意，也改不了别人的；撤回后从目录消失', async () => {
        const f = fixture();
        const mine = await f.approveZip(await zipOf('console.log(1)'));
        const other = await f.approveZip(await zipOf('console.log(2)', { version: '9.0.0' }), { authorId: '111111' });
        const another = await f.approveZip(await zipOf('console.log(3)', { id: 'other.app' }));
        await f.consent('demo.app', true);
        await f.consent('other.app', true);
        // 新通过的在前；111111 的版本比我的新，但他没同意
        expect((await f.catalog()).value.apps.map(app => app.fingerprint)).toEqual([another, mine]);
        expect(other).toBeTruthy();

        expect((await f.consent('demo.app', true, '999999')).res.status).toBe(404);
        expect((await f.consent('none.app', true)).res.status).toBe(404);
        for (const body of [{ appId: 'Demo App', authorId: AUTHOR, public: true }, { appId: 'demo.app', authorId: 'x', public: true },
            { appId: 'demo.app', authorId: AUTHOR, public: 'yes' }]) {
            expect((await f.admin('/admin/set-consent', body)).res.status).toBe(400);
        }

        expect((await f.consent('demo.app', false)).value).toEqual({ appId: 'demo.app', name: '小工具', public: false, listed: false, unlistedReason: 'off' });
        expect((await f.catalog()).value.apps.map(app => app.fingerprint)).toEqual([another]);
        expect(f.db.prepare('SELECT app_id FROM app_consents').all().map(row => (row as { app_id: string }).app_id)).toEqual(['other.app']);
    });

    it('同一个标识只列最早登记的作者：后来的作者同意了也不进目录', async () => {
        const f = fixture();
        const mine = await f.approveZip(await zipOf('console.log(1)'));
        await new Promise(resolve => setTimeout(resolve, 2));
        const theirs = await f.approveZip(await zipOf('console.log(2)', { version: '9.0.0' }), { authorId: '111111' });
        const listed = async (author: string) => ((await f.admin(`/admin/lookup?author=${author}`)).value.results as Array<Record<string, unknown>>)
            .map(row => [row.publicListing, row.listed, row.unlistedReason]);
        // 同意照记，但如实说没有列出来，不能让作者以为已经在展示
        expect((await f.consent('demo.app', true, '111111')).value).toMatchObject({ public: true, listed: false, unlistedReason: 'taken' });
        expect((await f.catalog()).value.apps).toEqual([]);
        expect(await listed('111111')).toEqual([[1, false, 'taken']]);
        expect((await f.consent('demo.app', true)).value).toMatchObject({ public: true, listed: true, unlistedReason: null });
        expect((await f.catalog()).value.apps.map(app => app.fingerprint)).toEqual([mine]);
        expect([await listed(AUTHOR), await listed('111111')]).toEqual([[[1, true, null]], [[1, false, 'taken']]]);
        f.serve(await zipOf('console.log(2)', { version: '9.0.0' }));
        expect((await f.approve({ authorId: '111111' })).value).toMatchObject({ fingerprint: theirs, publicListing: true, listed: false, unlistedReason: 'taken' });
        // 带标签的在另一栏，也算列出来了
        await f.setFlags(mine, ['adult']);
        expect(await listed(AUTHOR)).toEqual([[1, true, null]]);
    });

    it('每条登记的状态和目录对得上；目录里别处出现的指纹不算展示中', async () => {
        const f = fixture();
        const old = await f.approveZip(await zipOf('console.log(1)'));
        const latest = await f.approveZip(await zipOf('console.log(2)', { version: '1.1.0' }));
        const hidden = await f.approveZip(await zipOf('console.log(3)', { id: 'hidden.app' }));
        await f.consent('demo.app', true);
        // 简介里贴了另一个 App 的安装链接，目录的 JSON 里就有它的指纹
        await f.change('description', { description: `另见 https://friedsully.com/?install-app=${hidden}` });
        const listing = async () => Object.fromEntries(((await f.admin('/admin/lookup?q=demo.app')).value.results as Array<Record<string, string>>)
            .concat((await f.admin('/admin/lookup?q=hidden.app')).value.results as Array<Record<string, string>>).map(row => [row.fingerprint, row.listed ? '展示中' : row.unlistedReason]));
        expect((await f.catalog()).value.apps.map(app => app.fingerprint)).toEqual([latest]);
        expect(await listing()).toEqual({ [old]: 'outdated', [latest]: '展示中', [hidden]: 'off' });
        await f.revoke(latest);
        expect(await listing()).toEqual({ [old]: 'outdated', [latest]: 'revoked', [hidden]: 'off' });
        expect((await f.catalog()).value.apps).toEqual([]);
    });

    it('同一个包换个作者重新送审被拒，登记的作者和同意都不变', async () => {
        const f = fixture();
        const zip = await zipOf('console.log(1)');
        const fingerprint = await f.approveZip(zip);
        f.serve(zip);
        const { res } = await f.approve({ authorId: '111111' });
        expect(res.status).toBe(409);
        const row = f.db.prepare('SELECT author_discord_id FROM apps WHERE fingerprint = ?').get(fingerprint) as { author_discord_id: string };
        expect(row.author_discord_id).toBe(AUTHOR);
        expect((await f.consent('demo.app', true, '111111')).res.status).toBe(404);
    });

    it('/catalog 只做一次固定的读；内容变了 ETag 跟着变，对上回 304；带 CORS', async () => {
        const f = fixture();
        await f.approveZip(await zipOf());
        await f.consent('demo.app', true);
        f.prepared.length = 0;
        const res = await f.call('/catalog');
        expect(f.prepared).toEqual(['SELECT body, version FROM catalog WHERE id = 1']);
        expect(res.headers.get('access-control-allow-origin')).toBe('*');
        expect(res.headers.get('cache-control')).toBe('public, max-age=60');
        const etag = res.headers.get('etag')!;
        expect(etag).toMatch(/^"\d+"$/);
        expect((await f.call('/catalog', { headers: { 'if-none-match': etag } })).status).toBe(304);
        await f.consent('demo.app', false);
        const changed = await f.call('/catalog', { headers: { 'if-none-match': etag } });
        expect(changed.status).toBe(200);
        expect(changed.headers.get('etag')).not.toBe(etag);
        expect((await f.call('/catalog', { method: 'OPTIONS' })).status).toBe(204);
        expect((await f.call('/catalog', { method: 'POST', body: '{}' })).status).toBe(405);
    });
});

describe('按作者撤销', () => {
    it('撤销此人名下所有过审版本，别人的不动；名单、目录、R2 一起更新；再执行一次没有可撤的', async () => {
        const f = fixture();
        const v1 = await f.approveZip(await zipOf('console.log(1)', { version: '1.0.0' }, PNG));
        const v2 = await f.approveZip(await zipOf('console.log(2)', { version: '1.1.0' }, PNG));
        const app2 = await f.approveZip(await zipOf('console.log(3)', { id: 'other.app' }));
        const earlier = await f.approveZip(await zipOf('console.log(4)', { id: 'old.app' }));
        await f.revoke(earlier, '早就撤了');
        const someoneElse = await f.approveZip(await zipOf('console.log(5)', { id: 'else.app' }), { authorId: '111111' });
        await f.admin('/admin/set-post', { fingerprint: v1, postUrl: POST });
        await f.admin('/admin/set-post', { fingerprint: v2, postUrl: POST });
        await f.consent('demo.app', true);
        await f.consent('else.app', true, '111111');

        const { res, value } = await f.admin('/admin/revoke-author', { authorId: AUTHOR, reason: '滥用', reviewerId: REVIEWER });
        expect(res.status).toBe(200);
        expect(value).toEqual({ count: 3, cleanupFailed: false, revoked: [
            { fingerprint: v1, appId: 'demo.app', name: '小工具', version: '1.0.0', postUrl: POST },
            { fingerprint: v2, appId: 'demo.app', name: '小工具', version: '1.1.0', postUrl: POST },
            { fingerprint: app2, appId: 'other.app', name: '小工具', version: '1.0.0', postUrl: null },
        ] });
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [someoneElse], restricted: {}, revoked: {
            [v1]: '滥用', [v2]: '滥用', [app2]: '滥用', [earlier]: '早就撤了',
        } });
        expect((await f.catalog()).value.apps.map(app => app.fingerprint)).toEqual([someoneElse]);
        expect(f.hosted()).toEqual([`packages/${someoneElse}.zip`]);
        expect((await f.call(`/packages/${v1}.zip`)).status).toBe(410);

        const again = await f.admin('/admin/revoke-author', { authorId: AUTHOR, reason: '滥用', reviewerId: REVIEWER });
        expect(again.value).toEqual({ count: 0, cleanupFailed: false, revoked: [] });
        // 原因没被第二次覆盖
        expect({ ...f.db.prepare('SELECT revoke_reason FROM apps WHERE fingerprint = ?').get(earlier) }).toEqual({ revoke_reason: '早就撤了' });
    });

    it('删 R2 失败时照样回撤销清单并标出来，再执行一次能把留下的对象删掉', async () => {
        const f = fixture();
        const fingerprint = await f.approveZip(await zipOf(undefined, {}, PNG));
        vi.spyOn(f.env.PACKAGES, 'delete').mockRejectedValueOnce(new Error('R2'));
        const { value } = await f.admin('/admin/revoke-author', { authorId: AUTHOR, reason: '滥用', reviewerId: REVIEWER });
        expect(value).toEqual(expect.objectContaining({ count: 1, cleanupFailed: true }));
        expect(f.hosted()).toHaveLength(2);
        expect((await f.call(`/packages/${fingerprint}.zip`)).status).toBe(410);  // 先改了登记，留下的包也发不出去
        const again = await f.admin('/admin/revoke-author', { authorId: AUTHOR, reason: '滥用', reviewerId: REVIEWER });
        expect(again.value).toEqual({ count: 0, cleanupFailed: false, revoked: [] });
        expect(f.hosted()).toEqual([]);
    });

    it('参数不合规 400', async () => {
        const f = fixture();
        for (const body of [{ authorId: 'abc', reason: '滥用', reviewerId: REVIEWER }, { authorId: AUTHOR, reason: '  ', reviewerId: REVIEWER },
            { authorId: AUTHOR, reason: '滥用' }]) {
            expect((await f.admin('/admin/revoke-author', body)).res.status).toBe(400);
        }
    });
});

describe('公开接口', () => {
    it('库是空的时 /list 回空名单', async () => {
        const f = fixture();
        const { res, value } = await f.list();
        expect(res.status).toBe(200);
        expect(value).toEqual({ v: 1, reviewed: [], restricted: {}, revoked: {} });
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

describe('截图', () => {
    const shotRows = (f: ReturnType<typeof fixture>) => f.db.prepare('SELECT app_id, author_discord_id, position, sha256 FROM app_screenshots ORDER BY app_id, position').all()
        .map(row => ({ ...row }));
    const update = (f: ReturnType<typeof fixture>, body: Record<string, unknown>) => f.change('screenshots', body);

    it('送审时附图：按顺序存进 R2 和登记，目录、查询、/screenshots 都按顺序列出', async () => {
        const f = fixture();
        const images = [pngShot(1), JPEG, WEBP];
        const hashes = await Promise.all(images.map(hashOf));
        const urls = f.serveShots(images);
        const fingerprint = await f.approveZip(await zipOf(), { screenshotUrls: urls });
        await f.approve();
        expect(shotRows(f).map(row => row.sha256)).toEqual(hashes);  // 再通过一次不附图：照旧
        expect(['image/png', 'image/jpeg', 'image/webp']).toEqual(hashes.map(hash => f.contentTypes.get(`screenshots/${hash}`)));

        await f.consent('demo.app', true);
        expect((await f.catalog()).value.apps.map(app => [app.fingerprint, app.screenshots])).toEqual([[fingerprint, hashes]]);
        const { value: found } = await f.admin('/admin/lookup?q=demo.app');
        expect((found.results as Array<Record<string, unknown>>)[0].screenshots).toEqual(hashes);

        const res = await f.call(`/screenshots/${hashes[1]}`);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/jpeg');
        expect(res.headers.get('content-length')).toBe(String(JPEG.byteLength));
        expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
        expect(res.headers.get('access-control-allow-origin')).toBe('*');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
        expect((await f.call(`/screenshots/${hashes[1]}`, { method: 'OPTIONS' })).status).toBe(204);
    });

    it('新版本不附图沿用旧的，附了图整组替换；换下来没人用的从 R2 删掉，别人还在用的留着', async () => {
        const f = fixture();
        const [a, b, c] = [pngShot(1), pngShot(2), pngShot(3)];
        const [hashA, hashB, hashC] = await Promise.all([a, b, c].map(hashOf));
        await f.approveZip(await zipOf('console.log(1)'), { screenshotUrls: f.serveShots([a, b]) });
        // 另一个 App 也用了 b
        await f.approveZip(await zipOf('console.log(1)', { id: 'other.app' }), { appId: 'other.app', screenshotUrls: f.serveShots([b]) });

        const v2 = await f.approveZip(await zipOf('console.log(2)', { version: '1.1.0' }));
        await f.consent('demo.app', true);
        expect((await f.catalog()).value.apps.find(app => app.fingerprint === v2)?.screenshots).toEqual([hashA, hashB]);

        const v3 = await f.approveZip(await zipOf('console.log(3)', { version: '1.2.0' }), { screenshotUrls: f.serveShots([c]) });
        expect((await f.catalog()).value.apps.find(app => app.fingerprint === v3)?.screenshots).toEqual([hashC]);
        expect(f.objects.has(`screenshots/${hashA}`)).toBe(false);
        expect(f.objects.has(`screenshots/${hashB}`)).toBe(true);
        expect((await f.call(`/screenshots/${hashA}`)).status).toBe(404);
        expect((await f.call(`/screenshots/${hashB}`)).status).toBe(200);
    });

    it('图不合规整次送审回 422、写明第几张，什么都不登记不存', async () => {
        const f = fixture();
        const zip = await zipOf();
        const cases: Array<[Uint8Array<ArrayBuffer>[] | (() => void), string]> = [
            [[pngShot(1), GIF], '第 2 张截图不是 PNG、JPEG 或 WebP 图片'],
            [[new TextEncoder().encode('<svg/>') as Uint8Array<ArrayBuffer>], '第 1 张截图不是 PNG、JPEG 或 WebP 图片'],
            [[new Uint8Array(0)], '第 1 张截图不是 PNG、JPEG 或 WebP 图片'],
            [[pngShot(1), image([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(5 * 1024 * 1024).fill(0)], 1)], '第 2 张截图超过 5 MB'],
            [[pngShot(1), JPEG, GIF], '第 3 张截图不是 PNG、JPEG 或 WebP 图片'],
            [[1, 2, 3, 4, 5].map(pngShot), '截图最多 4 张，本次有 5 张'],
        ];
        for (const [images, error] of cases) {
            f.served.clear();
            f.serve(zip);
            const { res, value } = await f.submit('package', { screenshotUrls: f.serveShots(images as Uint8Array<ArrayBuffer>[]) });
            expect(res.status, error).toBe(422);
            expect(value.error).toBe(error);
        }
        expect(f.fetch.mock.calls.every(call => call[1].redirect === 'manual')).toBe(true);
        // 声明的长度超限时不读正文
        f.served.set(shotUrl(0), () => new Response('x', { status: 200, headers: { 'content-length': String(5 * 1024 * 1024 + 1) } }));
        f.serve(zip);
        expect((await f.submit('package', { screenshotUrls: [shotUrl(0)] })).value.error).toBe('第 1 张截图超过 5 MB');
        f.served.set(shotUrl(0), () => new Response('gone', { status: 404 }));
        expect((await f.submit('package', { screenshotUrls: [shotUrl(0)] })).value.error).toBe('第 1 张截图下载失败（HTTP 404）');

        expect(f.objects.size).toBe(0);
        expect(f.db.prepare('SELECT COUNT(*) AS n FROM apps').get()).toEqual(expect.objectContaining({ n: 0 }));
        expect(shotRows(f)).toEqual([]);
        // 地址不是 Discord 附件、不是数组：400，不发请求
        f.fetch.mockClear();
        for (const screenshotUrls of [['https://evil.example/a.png'], 'https://cdn.discordapp.com/a.png', [42]]) {
            expect((await f.submit('package', { screenshotUrls })).res.status).toBe(400);
        }
        expect(f.fetch).not.toHaveBeenCalled();
    });

    it('单独更新截图：送审时校验不存，通过才替换；只认自己登记过的、最新没撤销的', async () => {
        const f = fixture();
        const old = pngShot(1);
        const fingerprint = await f.approveZip(await zipOf(), { screenshotUrls: f.serveShots([old]) });
        await f.admin('/admin/set-post', { fingerprint, postUrl: POST });
        f.served.clear();
        const images = [JPEG, WEBP];
        const hashes = await Promise.all(images.map(hashOf));
        const screenshotUrls = f.serveShots(images);

        const dry = await f.submit('screenshots', { screenshotUrls });
        expect(dry.res.status).toBe(200);
        expect(dry.value).toEqual({ appId: 'demo.app', name: '小工具', submission: expect.objectContaining({ kind: 'screenshots', appId: 'demo.app', name: '小工具' }) });
        expect(shotRows(f).map(row => row.sha256)).toEqual([await hashOf(old)]);
        expect(f.objects.has(`screenshots/${hashes[0]}`)).toBe(false);

        await f.consent('demo.app', true);
        const { res, value } = await update(f, { screenshotUrls });
        expect(res.status).toBe(200);
        expect(value).toEqual({
            appId: 'demo.app', name: '小工具', version: '1.0.0', author: '小明', description: '一个小工具', fingerprint,
            contentFlags: [], authorDiscordId: AUTHOR, postUrl: POST, screenshots: hashes, repeat: false, superseded: [],
        });
        expect((await f.catalog()).value.apps[0].screenshots).toEqual(hashes);
        expect(f.objects.has(`screenshots/${await hashOf(old)}`)).toBe(false);

        // 别人、没登记过的标识：404；参数不合规：400
        expect((await update(f, { authorId: '111111', screenshotUrls })).res.status).toBe(404);
        expect((await update(f, { appId: 'none.app', screenshotUrls })).value.error).toBe('该作者名下未登记此 App');
        for (const body of [{ screenshotUrls: [] }, { screenshotUrls, authorId: 'x' }, { screenshotUrls, appId: 'Demo App' }]) {
            expect((await update(f, body)).res.status, JSON.stringify(body)).toBe(400);
        }
        // 5 张：422
        f.served.clear();
        expect((await update(f, { screenshotUrls: f.serveShots([1, 2, 3, 4, 5].map(pngShot)) })).res.status).toBe(422);
        expect((await f.catalog()).value.apps[0].screenshots).toEqual(hashes);

        // 最新版本撤销了：409，已经在审核频道里等着的也不能通过；截图不再发
        f.served.clear();
        f.serveShots(images);
        const waiting = f.pending({ kind: 'screenshots' });
        await f.revoke(fingerprint);
        expect((await f.admin('/admin/approve', { submissionId: waiting, reviewerId: REVIEWER, screenshotUrls })).value.code).toBe('app_revoked');
        const revoked = await update(f, { screenshotUrls });
        expect(revoked.res.status).toBe(409);
        expect(revoked.value.error).toBe('该 App 最新版本的审核已撤销，无法更新截图');
        expect((await f.call(`/screenshots/${hashes[0]}`)).status).toBe(404);
    });

    it('/screenshots 只发有人引用、且那组名下还有过审版本的；地址不对 404', async () => {
        const f = fixture();
        const shot = pngShot(1);
        const hash = await hashOf(shot);
        const v1 = await f.approveZip(await zipOf('console.log(1)'), { screenshotUrls: f.serveShots([shot]) });
        const v2 = await f.approveZip(await zipOf('console.log(2)', { version: '1.1.0' }));
        expect((await f.call(`/screenshots/${hash}`)).status).toBe(200);
        // 撤掉最新的，旧版本还过审：照发
        await f.revoke(v2);
        expect((await f.call(`/screenshots/${hash}`)).status).toBe(200);
        await f.revoke(v1);
        expect((await f.call(`/screenshots/${hash}`)).status).toBe(404);
        expect(f.objects.has(`screenshots/${hash}`)).toBe(true);  // 单个撤销不动截图

        // R2 里有对象但没有行引用：不发
        f.objects.set(`screenshots/${'d'.repeat(64)}`, shot);
        expect((await f.call(`/screenshots/${'d'.repeat(64)}`)).status).toBe(404);
        expect((await f.call(`/screenshots/${hash.toUpperCase()}`)).status).toBe(404);
        expect((await f.call(`/screenshots/${hash}.png`)).status).toBe(404);
        expect((await f.call(`/screenshots/${hash}`, { method: 'POST', body: '{}' })).status).toBe(405);
    });

    it('按作者撤销删掉此人名下的截图行和没人再用的对象，别人引用的留着', async () => {
        const f = fixture();
        const [mine, shared] = [pngShot(1), pngShot(2)];
        const [mineHash, sharedHash] = await Promise.all([mine, shared].map(hashOf));
        await f.approveZip(await zipOf('console.log(1)'), { screenshotUrls: f.serveShots([mine, shared]) });
        await f.approveZip(await zipOf('console.log(2)', { id: 'else.app' }), { appId: 'else.app', authorId: '111111', screenshotUrls: f.serveShots([shared]) });

        const { value } = await f.admin('/admin/revoke-author', { authorId: AUTHOR, reason: '滥用', reviewerId: REVIEWER });
        expect(value).toEqual(expect.objectContaining({ count: 1, cleanupFailed: false }));
        expect(shotRows(f)).toEqual([{ app_id: 'else.app', author_discord_id: '111111', position: 0, sha256: sharedHash }]);
        expect(f.objects.has(`screenshots/${mineHash}`)).toBe(false);
        expect(f.objects.has(`screenshots/${sharedHash}`)).toBe(true);
        expect((await f.call(`/screenshots/${sharedHash}`)).status).toBe(200);
    });
});

describe('敏感内容标签', () => {
    const lookup = async (f: ReturnType<typeof fixture>, q: string) =>
        ((await f.admin(`/admin/lookup?q=${q}`)).value.results as Array<Record<string, unknown>>);

    it('通过时可带标签：去重并按固定顺序存，响应带回；不带就是空数组；有不认识的代号 400，不下载包', async () => {
        const f = fixture();
        const plainApp = await f.approveZip(await zipOf('console.log(1)'));
        f.serve(await zipOf('console.log(2)', { id: 'mature.app' }));
        const { res, value } = await f.approve({ contentFlags: ['sensitive', 'adult', 'sensitive'] });
        expect(res.status).toBe(200);
        expect(value.contentFlags).toEqual(['adult', 'sensitive']);
        const flagged = value.fingerprint as string;
        expect({ ...f.db.prepare('SELECT content_flags FROM apps WHERE fingerprint = ?').get(flagged) }).toEqual({ content_flags: '["adult","sensitive"]' });

        // /list：无标的在 reviewed，带标的只在 restricted
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [plainApp], restricted: { [flagged]: ['adult', 'sensitive'] }, revoked: {} });

        // 查询和验包都带标签
        expect((await lookup(f, flagged))[0].contentFlags).toEqual(['adult', 'sensitive']);
        expect((await lookup(f, plainApp))[0].contentFlags).toEqual([]);
        const current = await zipOf('console.log(2)', { id: 'mature.app' });
        f.serve(await zipOf('console.log(3)', { id: 'mature.app', version: '1.1.0' }));
        expect(((await f.submit('package')).value.sameApp as Array<Record<string, unknown>>)[0].contentFlags).toEqual(['adult', 'sensitive']);
        f.serve(current);

        f.fetch.mockClear();
        for (const contentFlags of [['adult', 'nsfw'], 'adult', [1], {}]) {
            expect((await f.approve({ contentFlags })).res.status, JSON.stringify(contentFlags)).toBe(400);
        }
        expect(f.fetch).not.toHaveBeenCalled();
        // 重新通过时按这次给的整组覆盖
        expect((await f.approve()).value.contentFlags).toEqual([]);
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [plainApp, flagged].sort(), restricted: {}, revoked: {} });
    });

    it('/catalog：带标的只在 restrictedApps 并带 contentFlags；最新版本带标不退回去在 apps 列旧的无标版本', async () => {
        const f = fixture();
        const other = await f.approveZip(await zipOf('console.log(9)', { id: 'other.app' }));
        await f.approveZip(await zipOf('console.log(1)', { version: '1.0.0' }));
        const v2 = await f.approveZip(await zipOf('console.log(2)', { version: '2.0.0' }), { contentFlags: ['gore'] });
        await f.consent('demo.app', true);
        await f.consent('other.app', true);

        const { value } = await f.catalog();
        expect(value.apps.map(app => app.fingerprint)).toEqual([other]);
        expect(value.apps[0]).not.toHaveProperty('contentFlags');
        expect(value.restrictedApps.map(app => [app.fingerprint, app.version, app.contentFlags])).toEqual([[v2, '2.0.0', ['gore']]]);
        const row = f.db.prepare('SELECT zip_bytes, approved_at FROM apps WHERE fingerprint = ?').get(v2) as { zip_bytes: number; approved_at: number };
        expect(value.restrictedApps[0]).toEqual({
            fingerprint: v2, appId: 'demo.app', name: '小工具', version: '2.0.0', author: '小明', description: '一个小工具',
            zipBytes: row.zip_bytes, approvedAt: row.approved_at, screenshots: [], contentFlags: ['gore'],
            updateNotes: null, permissions: [], requiredPermissions: [], authorKey: value.apps[0].authorKey,
        });

        // 去掉标签：回到 apps
        await f.setFlags(v2, []);
        const after = (await f.catalog()).value;
        expect(after.apps.map(app => app.fingerprint)).toEqual([v2, other]);
        expect(after.restrictedApps).toEqual([]);
    });

    it('set-flags 整组替换并重拼名单和目录；没登记 404，撤销了 409，参数不合规 400', async () => {
        const f = fixture();
        expect((await f.setFlags('a'.repeat(64), ['adult'])).res.status).toBe(404);
        const fingerprint = await f.approveZip(await zipOf());
        await f.consent('demo.app', true);

        const { res, value } = await f.setFlags(fingerprint, ['gore', 'adult']);
        expect(res.status).toBe(200);
        expect(value).toEqual({
            fingerprint, appId: 'demo.app', name: '小工具', version: '1.0.0', authorId: AUTHOR,
            previousContentFlags: [], contentFlags: ['adult', 'gore'], postUrl: null, clearedPostUrl: null,
        });
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [], restricted: { [fingerprint]: ['adult', 'gore'] }, revoked: {} });
        expect((await f.catalog()).value.restrictedApps.map(app => app.contentFlags)).toEqual([['adult', 'gore']]);
        expect((await lookup(f, fingerprint))[0].contentFlags).toEqual(['adult', 'gore']);

        for (const body of [
            { fingerprint, contentFlags: ['nsfw'], reviewerId: REVIEWER },
            { fingerprint, reviewerId: REVIEWER },
            { fingerprint, contentFlags: ['adult'] },
            { fingerprint: 'x', contentFlags: ['adult'], reviewerId: REVIEWER },
        ]) {
            expect((await f.admin('/admin/set-flags', body)).res.status, JSON.stringify(body)).toBe(400);
        }
        expect((await f.admin('/admin/set-flags')).res.status).toBe(405);

        // 撤销后从 restricted 撤下，进 revoked；不能再改标签
        await f.revoke(fingerprint, '有暗门');
        expect((await f.list()).value).toEqual({ v: 1, reviewed: [], restricted: {}, revoked: { [fingerprint]: '有暗门' } });
        expect((await f.catalog()).value.restrictedApps).toEqual([]);
        const revoked = await f.setFlags(fingerprint, []);
        expect(revoked.res.status).toBe(409);
        expect(revoked.value.error).toBe('该版本的审核已撤销，无法修改标签');
    });

    it('set-flags 在「无标 ↔ 带标」之间改动时清掉帖子地址并带回，同一边里改帖子照旧', async () => {
        const f = fixture();
        const fingerprint = await f.approveZip(await zipOf());
        const postOf = () => (f.db.prepare('SELECT post_url FROM apps WHERE fingerprint = ?').get(fingerprint) as { post_url: string | null }).post_url;

        // 无标 → 无标：不算跨越
        await f.admin('/admin/set-post', { fingerprint, postUrl: POST });
        expect((await f.setFlags(fingerprint, [])).value).toEqual(expect.objectContaining({ postUrl: POST, clearedPostUrl: null }));
        expect(postOf()).toBe(POST);

        // 无标 → 带标：清掉
        expect((await f.setFlags(fingerprint, ['adult'])).value).toEqual(expect.objectContaining({ postUrl: null, clearedPostUrl: POST }));
        expect(postOf()).toBeNull();

        // 带标里改（单标改双标）：帖子照旧
        const maturePost = `${POST}/333333333333333333`;
        await f.admin('/admin/set-post', { fingerprint, postUrl: maturePost });
        expect((await f.setFlags(fingerprint, ['adult', 'sensitive'])).value).toEqual(expect.objectContaining({
            previousContentFlags: ['adult'], contentFlags: ['adult', 'sensitive'], postUrl: maturePost, clearedPostUrl: null,
        }));
        expect(postOf()).toBe(maturePost);

        // 带标 → 无标：清掉
        expect((await f.setFlags(fingerprint, [])).value).toEqual(expect.objectContaining({ postUrl: null, clearedPostUrl: maturePost }));
        expect(postOf()).toBeNull();
        // 跨越但原来就没帖子：clearedPostUrl 为 null
        expect((await f.setFlags(fingerprint, ['gore'])).value).toEqual(expect.objectContaining({ postUrl: null, clearedPostUrl: null }));
    });

    it('重新通过同一个包时，标签跨越「无标 ↔ 带标」就清掉帖子地址并带回，同一边里不清', async () => {
        const f = fixture();
        const zip = await zipOf();
        const fingerprint = await f.approveZip(zip);
        const postOf = () => (f.db.prepare('SELECT post_url FROM apps WHERE fingerprint = ?').get(fingerprint) as { post_url: string | null }).post_url;
        const reapprove = async (contentFlags?: string[]) => { f.serve(zip); return (await f.approve(contentFlags ? { contentFlags } : {})).value; };

        // 原来没帖子：跨越也是 null
        expect(await reapprove(['adult'])).toEqual(expect.objectContaining({ postUrl: null, clearedPostUrl: null }));

        // 带标 → 带标：不清
        await f.admin('/admin/set-post', { fingerprint, postUrl: POST });
        expect(await reapprove(['adult', 'gore'])).toEqual(expect.objectContaining({ postUrl: POST, clearedPostUrl: null }));
        expect(postOf()).toBe(POST);

        // 带标 → 无标（不带 contentFlags 就是无标）：清
        expect(await reapprove()).toEqual(expect.objectContaining({ contentFlags: [], postUrl: null, clearedPostUrl: POST }));
        expect(postOf()).toBeNull();

        // 无标 → 无标：不清
        await f.admin('/admin/set-post', { fingerprint, postUrl: POST });
        expect(await reapprove([])).toEqual(expect.objectContaining({ postUrl: POST, clearedPostUrl: null }));

        // 无标 → 带标：清
        expect(await reapprove(['sensitive'])).toEqual(expect.objectContaining({ postUrl: null, clearedPostUrl: POST }));
        expect(postOf()).toBeNull();
    });

    it('单独更新截图时带回最新版本的标签', async () => {
        const f = fixture();
        await f.approveZip(await zipOf(), { contentFlags: ['adult'] });
        const { res, value } = await f.change('screenshots', { screenshotUrls: f.serveShots([pngShot(1)]) });
        expect(res.status).toBe(200);
        expect(value.contentFlags).toEqual(['adult']);
    });
});

describe('作者在帖子里改简介', () => {
    const edit = (f: ReturnType<typeof fixture>, body: Record<string, unknown>) => f.change('description', { description: '新的简介\n第二行', ...body });

    it('送审时不改，通过才生效：目录、查询、按帖子查都换成新简介；新版本通过后回到 manifest 的简介', async () => {
        const f = fixture();
        const fingerprint = await f.approveZip(await zipOf());
        await f.admin('/admin/set-post', { fingerprint, postUrl: POST });
        await f.consent('demo.app', true);

        const dry = await f.submit('description', { description: '还没审' });
        expect(dry.value).toEqual({ appId: 'demo.app', name: '小工具', description: '一个小工具', submission: expect.objectContaining({ kind: 'description', notes: '还没审' }) });
        expect((await f.catalog()).value.apps[0].description).toBe('一个小工具');

        const { res, value } = await edit(f, { description: '  新的简介\n第二行‮  ' });
        expect(res.status).toBe(200);
        expect(value).toMatchObject({ appId: 'demo.app', fingerprint, description: '新的简介\n第二行', postUrl: POST, authorDiscordId: AUTHOR });
        expect((await f.catalog()).value.apps[0].description).toBe('新的简介\n第二行');
        const { value: byPost } = await f.admin(`/admin/lookup?post=${encodeURIComponent(POST)}`);
        expect((byPost.results as Array<Record<string, unknown>>).map(row => [row.fingerprint, row.description])).toEqual([[fingerprint, '新的简介\n第二行']]);
        // 登记表里 manifest 的那段不动
        expect(f.db.prepare('SELECT description FROM apps').get()).toEqual({ description: '一个小工具' });

        // 同一个包重新通过、撤销后恢复都不算新版本，改过的留着；新版本通过后作废
        await f.approve();
        expect((await f.catalog()).value.apps[0].description).toBe('新的简介\n第二行');
        await f.revoke(fingerprint);
        await f.approve();
        expect((await f.catalog()).value.apps[0].description).toBe('新的简介\n第二行');
        await f.approveZip(await zipOf('console.log(2)', { version: '1.1.0', description: '第二版' }));
        expect((await f.catalog()).value.apps[0].description).toBe('第二版');
        expect(f.db.prepare('SELECT COUNT(*) AS n FROM app_descriptions').get()).toEqual({ n: 0 });
    });

    it('按作者列 App：每个只回最新版本，别人的和作者自己删掉的不列，审核人撤销的照列', async () => {
        const f = fixture();
        await f.approveZip(await zipOf());
        const latest = await f.approveZip(await zipOf('console.log(2)', { version: '1.1.0' }));
        const other = await f.approveZip(await zipOf('console.log(3)', { id: 'other.app' }));
        await f.approveZip(await zipOf('console.log(4)', { version: '9.0.0' }), { authorId: '111111' });
        const mine = async () => ((await f.admin(`/admin/lookup?author=${AUTHOR}`)).value.results as Array<Record<string, unknown>>)
            .map(row => [row.appId, row.fingerprint, row.status]);
        expect(await mine()).toEqual([['other.app', other, 'reviewed'], ['demo.app', latest, 'reviewed']]);
        await f.revoke(latest);
        await f.admin('/admin/delete-app', { appId: 'other.app', authorId: AUTHOR });
        expect(await mine()).toEqual([['demo.app', latest, 'revoked']]);
        expect((await f.admin("/admin/lookup?author=1' OR 1")).res.status).toBe(400);
    });

    it('自动发布按 App + 作者记：新版本跟着算，别人改不了，作者删除 App 时清掉', async () => {
        const f = fixture();
        const set = (autoPublish: unknown, authorId = AUTHOR) => f.admin('/admin/set-auto-publish', { appId: 'demo.app', authorId, autoPublish });
        expect((await set(true)).res.status).toBe(404); // 还没有过审的版本
        const fingerprint = await f.approveZip(await zipOf());
        const shown = async () => ((await f.admin(`/admin/lookup?q=${fingerprint}`)).value.results as Array<Record<string, unknown>>)[0].autoPublish;
        expect(await shown()).toBe(0);
        expect((await set(true, '111111')).res.status).toBe(404);
        expect((await set('on')).res.status).toBe(400);
        await set(true);
        expect((await set(true)).value).toEqual({ appId: 'demo.app', name: '小工具', autoPublish: true });
        expect(await shown()).toBe(1);
        f.serve(await zipOf('console.log(2)', { version: '1.1.0' }));
        expect((await f.approve()).value.autoPublish).toBe(true);
        f.serve(await zipOf('console.log(3)', { version: '1.2.0' }));
        expect((await f.approve({ authorId: '111111' })).value.autoPublish).toBe(false);
        await set(false);
        expect(await shown()).toBe(0);
        await set(true);
        await f.admin('/admin/delete-app', { appId: 'demo.app', authorId: AUTHOR });
        expect(f.db.prepare('SELECT COUNT(*) AS n FROM app_auto_publish').get()).toEqual({ n: 0 });
    });

    it('只认自己登记过的、最新没撤销的；简介为空、超长、带控制字符 400', async () => {
        const f = fixture();
        const fingerprint = await f.approveZip(await zipOf());
        expect((await edit(f, { authorId: '111111' })).res.status).toBe(404);
        for (const description of ['   ', 'x'.repeat(301), '有\u0007响铃', 42]) {
            expect((await edit(f, { description })).res.status, String(description)).toBe(400);
        }
        expect((await edit(f, { description: '字'.repeat(300) })).res.status).toBe(200);
        expect((await f.admin('/admin/lookup?post=https://evil.test/1')).res.status).toBe(400);
        await f.revoke(fingerprint);
        const revoked = await edit(f, {});
        expect(revoked.res.status).toBe(409);
        expect(revoked.value.error).toBe('该 App 最新版本的审核已撤销，无法修改简介');
    });
});

describe('作者删除 App', () => {
    const remove = (f: ReturnType<typeof fixture>, authorId = AUTHOR) => f.admin('/admin/delete-app', { appId: 'demo.app', authorId });

    it('名下各版本进撤销名单（原因是作者已删除），目录、截图、同意、改过的简介、托管文件都清掉；别人的不动，登记行留着', async () => {
        const f = fixture();
        const shot = pngShot(1);
        const v1 = await f.approveZip(await zipOf('console.log(1)', {}, PNG), { screenshotUrls: f.serveShots([shot]) });
        await f.admin('/admin/set-post', { fingerprint: v1, postUrl: POST });
        const v2 = await f.approveZip(await zipOf('console.log(2)', { version: '1.1.0' }, PNG));
        await f.admin('/admin/set-post', { fingerprint: v2, postUrl: POST });
        const v0 = await f.approveZip(await zipOf('console.log(0)', { version: '0.9.0' }));
        await f.revoke(v0, '旧版本有暗门');
        const other = await f.approveZip(await zipOf('console.log(9)', { id: 'other.app' }));
        await f.consent('demo.app', true);
        await f.consent('other.app', true);
        await f.change('description', { description: '改过' });

        expect((await remove(f, '111111')).res.status).toBe(404);
        const { res, value } = await remove(f);
        expect(res.status).toBe(200);
        expect(value).toEqual({ appId: 'demo.app', name: '小工具', count: 2, postUrls: [POST], cleanupFailed: false });

        const { value: list } = await f.list();
        expect(list.reviewed).toEqual([other]);
        expect(list.revoked).toEqual({ [v0]: '旧版本有暗门', [v1]: '作者已删除此应用', [v2]: '作者已删除此应用' });
        expect((await f.catalog()).value.apps.map(app => app.appId)).toEqual(['other.app']);
        for (const fingerprint of [v1, v2]) {
            expect(f.objects.has(`packages/${fingerprint}.zip`) || f.objects.has(`icons/${fingerprint}`)).toBe(false);
            expect((await f.call(`/packages/${fingerprint}.zip`)).status).toBe(410);
        }
        expect(f.objects.has(`screenshots/${await hashOf(shot)}`)).toBe(false);
        expect(f.objects.has(`packages/${other}.zip`)).toBe(true);
        for (const table of ['app_screenshots', 'app_consents', 'app_descriptions']) {
            expect(f.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE app_id = 'demo.app'`).get(), table).toEqual({ n: 0 });
        }
        expect(f.db.prepare(`SELECT COUNT(*) AS n FROM apps WHERE app_id = 'demo.app'`).get()).toEqual({ n: 3 });

        // 再删一次：没有可撤的，照样回帖子让机器人重试改首楼
        expect((await remove(f)).value).toMatchObject({ count: 0, postUrls: [POST] });
    });

    it('最新版本已被审核人撤销的，删除后也不再列给作者；登记和撤销原因照旧，之后有版本过审就重新列出', async () => {
        const f = fixture();
        const mine = async () => ((await f.admin(`/admin/lookup?author=${AUTHOR}`)).value.results as Array<Record<string, unknown>>).map(row => row.fingerprint);
        const old = await f.approveZip(await zipOf('console.log(1)'));
        const latest = await f.approveZip(await zipOf('console.log(2)', { version: '1.1.0' }));
        await f.revoke(latest, '有暗门');
        expect(await mine()).toEqual([latest]);
        expect((await remove(f)).value).toMatchObject({ count: 1 });
        expect(await mine()).toEqual([]);
        expect((await f.list()).value.revoked).toEqual({ [old]: '作者已删除此应用', [latest]: '有暗门' });
        expect((await f.admin('/admin/lookup?q=demo.app')).value.results).toHaveLength(2); // 审核人照样查得到
        await f.revoke(old, '审核人补写的原因');
        expect(await mine()).toEqual([]);
        // 同一个包重新通过、或者新版本通过
        await f.approveZip(await zipOf('console.log(2)', { version: '1.1.0' }));
        expect(await mine()).toEqual([latest]);
        await remove(f);
        const next = await f.approveZip(await zipOf('console.log(3)', { version: '1.2.0' }));
        expect(await mine()).toEqual([next]);
    });

    it('加删除时间这一列之前删掉的，升级后仍然不列', async () => {
        const upgrade = MIGRATIONS.indexOf('0010_app_deleted.sql');
        const f = fixture({ migrations: upgrade });
        const insert = f.db.prepare(`INSERT INTO apps (fingerprint, app_id, name, version, author, description, code_sha256, zip_bytes, status, revoke_reason, author_discord_id, reviewer_discord_id, approved_at)
            VALUES (?, ?, '小工具', '1.0.0', '小明', '', '', 1, 'revoked', ?, ?, '1', 1)`);
        insert.run('a'.repeat(64), 'gone.app', '作者已删除此应用', AUTHOR);
        insert.run('b'.repeat(64), 'kept.app', '有暗门', AUTHOR);
        // 删除之前最新版本已被审核人撤销的，也算删了
        insert.run('c'.repeat(64), 'both.app', '有暗门', AUTHOR);
        insert.run('d'.repeat(64), 'both.app', '作者已删除此应用', AUTHOR);
        f.db.exec(`UPDATE apps SET approved_at = CASE WHEN fingerprint LIKE 'c%' THEN 5 ELSE 1 END, revoked_at = CASE WHEN fingerprint LIKE 'd%' THEN 9 ELSE 7 END`);
        for (const name of MIGRATIONS.slice(upgrade)) migrate(f.db, name);
        expect(((await f.admin(`/admin/lookup?author=${AUTHOR}`)).value.results as Array<Record<string, unknown>>).map(row => row.appId)).toEqual(['kept.app']);
    });

    it('删 R2 失败时照样完成撤销并标出来', async () => {
        const f = fixture();
        await f.approveZip(await zipOf());
        f.env.PACKAGES.delete = async () => { throw new Error('r2 down'); };
        const { value } = await remove(f);
        expect(value).toMatchObject({ count: 1, cleanupFailed: true });
        expect(Object.values((await f.list()).value.revoked as Record<string, string>)).toEqual(['作者已删除此应用']);
    });
});
