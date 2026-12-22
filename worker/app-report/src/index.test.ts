import { describe, expect, it, vi } from 'vitest';
import { ATTACHMENT_MAX_BYTES, MAX_BODY_BYTES, clip, handleRequest, isAllowedOrigin, type Env } from './index';
import { PACKAGE_MANIFEST_MAX_BYTES } from '../../../utils/customApps/limits';

const ORIGIN = 'https://friedsully.com';
const SHA = 'a'.repeat(64);
const WEBHOOK = 'https://discord.com/api/webhooks/1/secret';

const baseMeta = () => ({
    app: { id: 'demo.app', name: '小工具', version: '1.0.0', source: 'file', codeSha256: SHA },
    write: { purposeId: 'send-card', label: '发卡片', target: 'chat.html', as: 'character', trigger: 'user' },
    reason: '它想发奇怪的东西',
    client: { version: 'v3.18 (Game Night)', build: 'master@abc1234' },
});

function report(options: { meta?: unknown; content?: Blob; pkg?: Blob; manifest?: Blob; origin?: string | null; method?: string; path?: string; ip?: string } = {}): Request {
    const { meta = baseMeta(), content, pkg, manifest, origin = ORIGIN, method = 'POST', path = '/report', ip = '203.0.113.7' } = options;
    const headers: Record<string, string> = { 'cf-connecting-ip': ip };
    if (origin) headers.origin = origin;
    if (method !== 'POST') return new Request(`https://report.atsully.to0v0.com${path}`, { method, headers });
    const form = new FormData();
    form.append('meta', typeof meta === 'string' ? meta : JSON.stringify(meta));
    if (content) form.append('content', content, 'whatever.txt');
    if (pkg) form.append('package', pkg, '../../evil.exe');
    if (manifest) form.append('manifest', manifest, '../evil.json');
    return new Request(`https://report.atsully.to0v0.com${path}`, { method, headers, body: form });
}

const discordOk = () => vi.fn(async (_url: string, _init: RequestInit) => new Response('{"id":"1"}', { status: 200 }));

async function send(request: Request, options: { fetch?: ReturnType<typeof discordOk>; env?: Partial<Env> } = {}) {
    const fetch = options.fetch ?? discordOk();
    const env: Env = { DISCORD_WEBHOOK_URL: WEBHOOK, ...options.env };
    const res = await handleRequest(request, env, { fetch });
    return { res, text: await res.text(), fetch };
}

/** 转给 Discord 的那份表单：payload_json 解出来，文件按名字列出。 */
async function forwarded(fetch: ReturnType<typeof discordOk>) {
    const [url, init] = fetch.mock.calls[0];
    const form = init.body as FormData;
    const payload = JSON.parse(form.get('payload_json') as string);
    const files = [...form.entries()].filter(([key]) => key.startsWith('files[')).map(([key, value]) => ({ key, file: value as File }));
    return { url, payload, files, raw: JSON.stringify(payload) };
}

describe('app-report 转发', () => {
    it('合规的举报转给 Discord，回 204，带 CORS 头', async () => {
        const { res, fetch } = await send(report());
        expect(res.status).toBe(204);
        expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
        expect(fetch).toHaveBeenCalledTimes(1);
        const { url, payload } = await forwarded(fetch);
        expect(url).toBe(`${WEBHOOK}?wait=true`);
        expect(payload.allowed_mentions).toEqual({ parse: [] });
        expect(payload.embeds).toHaveLength(1);
        const values = payload.embeds[0].fields.map((f: { value: string }) => f.value).join('\n');
        expect(values).toContain('demo.app');
        expect(values).toContain(SHA);
        expect(values).toContain('chat.html');
        expect(payload.embeds[0].footer.text).toBe('SullyOS v3.18 (Game Night) · master@abc1234');
    });

    it('多余的字段被丢掉，不带 IP', async () => {
        const meta = { ...baseMeta(), userName: '小明', characterName: '角色甲', extra: 'x'.repeat(10) } as Record<string, unknown>;
        (meta.app as Record<string, unknown>).device = 'iPhone';
        const { res, fetch } = await send(report({ meta, ip: '198.51.100.23' }));
        expect(res.status).toBe(204);
        const { raw, url } = await forwarded(fetch);
        expect(raw).not.toContain('小明');
        expect(raw).not.toContain('角色甲');
        expect(raw).not.toContain('iPhone');
        expect(raw).not.toContain('198.51.100.23');
        expect(url).not.toContain('198.51.100.23');
    });

    it.each([
        ['app id 不合规', (m: ReturnType<typeof baseMeta>) => { m.app.id = 'Bad ID'; }],
        ['名字太长', (m: ReturnType<typeof baseMeta>) => { m.app.name = '字'.repeat(31); }],
        ['名字带换行', (m: ReturnType<typeof baseMeta>) => { m.app.name = '一\n二'; }],
        ['来源不认识', (m: ReturnType<typeof baseMeta>) => { (m.app as { source: string }).source = 'web'; }],
        ['指纹不是 64 位十六进制', (m: ReturnType<typeof baseMeta>) => { m.app.codeSha256 = 'xyz'; }],
        ['目标不是八个之一', (m: ReturnType<typeof baseMeta>) => { m.write.target = 'notify'; }],
        ['名义不认识', (m: ReturnType<typeof baseMeta>) => { m.write.as = 'admin'; }],
        ['触发方式不认识', (m: ReturnType<typeof baseMeta>) => { m.write.trigger = 'cron'; }],
        ['原因太长', (m: ReturnType<typeof baseMeta>) => { m.reason = '字'.repeat(501); }],
        ['原因不是文字', (m: ReturnType<typeof baseMeta>) => { (m as Record<string, unknown>).reason = 42; }],
        ['缺应用版本', (m: ReturnType<typeof baseMeta>) => { delete (m as Partial<typeof m>).client; }],
    ])('%s → 400，不转发', async (_name, mutate) => {
        const meta = baseMeta();
        mutate(meta);
        const { res, fetch } = await send(report({ meta }));
        expect(res.status).toBe(400);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('元数据不是 JSON → 400', async () => {
        const { res } = await send(report({ meta: '{not json' }));
        expect(res.status).toBe(400);
    });

    it('没有写入的举报（从应用管理进来）照常转发', async () => {
        const meta = baseMeta() as Partial<ReturnType<typeof baseMeta>>;
        delete meta.write;
        delete meta.reason;
        const { res, fetch } = await send(report({ meta, content: new Blob(['不该带上']) }));
        expect(res.status).toBe(204);
        const { files, raw } = await forwarded(fetch);
        // 没有被拒的写入，就不收「被拒的内容」
        expect(files).toHaveLength(0);
        expect(raw).toContain('从应用管理举报');
    });

    it('附件用固定的文件名原样转发', async () => {
        const { fetch } = await send(report({ content: new Blob(['被拒的原文']), pkg: new Blob(['console.log(1)']) }));
        const { files, payload } = await forwarded(fetch);
        expect(files.map(({ key, file }) => [key, file.name])).toEqual([['files[0]', 'rejected-content.txt'], ['files[1]', 'app.js']]);
        expect(await files[0].file.text()).toBe('被拒的原文');
        expect(await files[1].file.text()).toBe('console.log(1)');
        expect(payload.attachments).toEqual([{ id: 0, filename: 'rejected-content.txt' }, { id: 1, filename: 'app.js' }]);
    });

    it('安装包的 manifest 是第三个附件：固定文件名，原样转发，消息里写明', async () => {
        const manifest = JSON.stringify({ id: 'demo.app', writePurposes: [{ id: 'send-card', target: 'chat.html' }], imageUrls: ['https://cdn.example/a.png'] }, null, 2);
        const { res, fetch } = await send(report({ content: new Blob(['被拒的原文']), pkg: new Blob(['console.log(1)']), manifest: new Blob([manifest]) }));
        expect(res.status).toBe(204);
        const { files, payload, raw } = await forwarded(fetch);
        expect(files.map(({ key, file }) => [key, file.name])).toEqual([['files[0]', 'rejected-content.txt'], ['files[1]', 'app.js'], ['files[2]', 'manifest.json']]);
        expect(await files[2].file.text()).toBe(manifest);
        expect(files[2].file.type).toBe('application/json; charset=utf-8');
        expect(payload.attachments.at(-1)).toEqual({ id: 2, filename: 'manifest.json' });
        expect(raw).toContain('安装包 manifest：已附上');
        // 代码太大时 manifest 照样带
        const big = await send(report({ pkg: new Blob([new Uint8Array(ATTACHMENT_MAX_BYTES + 1)]), manifest: new Blob(['{}']) }));
        expect((await forwarded(big.fetch)).files.map(({ file }) => file.name)).toEqual(['manifest.json']);
    });

    it('manifest 不是 JSON 对象 → 400；超过上限不带，消息里写明', async () => {
        for (const bad of ['{"id":', '[1, 2]', '"text"', new Uint8Array([0xff, 0xfe])]) {
            const { res, fetch } = await send(report({ manifest: new Blob([bad]) }));
            expect(res.status, String(bad)).toBe(400);
            expect(fetch).not.toHaveBeenCalled();
        }
        const huge = `{"pad":"${'x'.repeat(PACKAGE_MANIFEST_MAX_BYTES)}"}`;
        const { res, fetch } = await send(report({ manifest: new Blob([huge]) }));
        expect(res.status).toBe(204);
        const { files, raw } = await forwarded(fetch);
        expect(files).toHaveLength(0);
        expect(raw).toContain('安装包 manifest：超过上限，未附上');
        // 三个附件都到上限时，请求体总上限放得下
        expect(MAX_BODY_BYTES).toBeGreaterThan(2 * ATTACHMENT_MAX_BYTES + PACKAGE_MANIFEST_MAX_BYTES);
    });

    it('附件超过上限时不带，消息里写明', async () => {
        const big = new Blob([new Uint8Array(ATTACHMENT_MAX_BYTES + 1)]);
        const { res, fetch } = await send(report({ pkg: big }));
        expect(res.status).toBe(204);
        const { files, raw } = await forwarded(fetch);
        expect(files).toHaveLength(0);
        expect(raw).toContain('超过上限，未附上');
    });

    it('@everyone、伪造的提及和 Markdown 链接都被转义，提及一律不解析', async () => {
        const meta = baseMeta();
        meta.app.name = '@everyone';
        meta.reason = '[官方通知](https://evil.example) <@123456> @here **粗体**';
        const { fetch } = await send(report({ meta }));
        const { payload } = await forwarded(fetch);
        expect(payload.allowed_mentions).toEqual({ parse: [] });
        const embed = payload.embeds[0];
        expect(embed.title).toBe('举报：\\@everyone');
        const reason = embed.fields.find((f: { name: string }) => f.name === '原因').value;
        expect(reason).toBe('\\[官方通知\\]\\(https\\://evil.example\\) \\<\\@123456\\> \\@here \\*\\*粗体\\*\\*');
        // 用户内容不进链接类字段
        expect(embed.url).toBeUndefined();
        expect(embed.author).toBeUndefined();
        expect(payload.content).toBeUndefined();
        expect(payload.username).toBeUndefined();
    });

    it('转义后变长的文字截在 Discord 的上限以内', async () => {
        const meta = baseMeta();
        meta.reason = '*'.repeat(500); // 转义后 1000 字，还在 1024 以内
        const { fetch } = await send(report({ meta }));
        const { payload } = await forwarded(fetch);
        for (const f of payload.embeds[0].fields) expect(f.value.length).toBeLessThanOrEqual(1024);
        expect(payload.embeds[0].title.length).toBeLessThanOrEqual(256);
        expect(clip('字'.repeat(2000), 1024)).toHaveLength(1024);
        // 不切开代理对
        expect(clip('😀'.repeat(10), 4)).toBe('😀…');
    });

    it('来源不在名单里 → 403，不转发', async () => {
        for (const origin of ['https://evil.example', 'capacitor://evil', null]) {
            const { res, fetch } = await send(report({ origin }));
            expect(res.status).toBe(403);
            expect(res.headers.get('access-control-allow-origin')).toBeNull();
            expect(fetch).not.toHaveBeenCalled();
        }
    });

    it('iOS 安装包的来源放行：iOS 包运行过审的 App，要能举报', () => {
        expect(isAllowedOrigin('capacitor://localhost')).toBe(true);
    });

    it('官方测试站点和它的分支、别名、预览部署放行；只认精确的后缀', async () => {
        for (const origin of [
            'https://12ur1090vh2h3x.netlify.app',
            'https://dev--12ur1090vh2h3x.netlify.app',
            'https://deploy-preview-42--12ur1090vh2h3x.netlify.app',
            'https://year-review--12ur1090vh2h3x.netlify.app',
        ]) {
            expect(isAllowedOrigin(origin), origin).toBe(true);
            const { res } = await send(report({ origin }));
            expect(res.status, origin).toBe(204);
            expect(res.headers.get('access-control-allow-origin')).toBe(origin);
        }
        for (const origin of [
            'https://evil-12ur1090vh2h3x.netlify.app',
            'https://evil12ur1090vh2h3x.netlify.app',
            'https://12ur1090vh2h3x.netlify.app.attacker.com',
            'https://evil--12ur1090vh2h3x.netlify.app.attacker.com',
            'https://evil-12ur1090vh2h3x.netlify.app.attacker.com',
            'https://a.b--12ur1090vh2h3x.netlify.app',
            'https://--12ur1090vh2h3x.netlify.app.evil',
            'http://12ur1090vh2h3x.netlify.app',
            'https://12ur1090vh2h3x.netlify.app:8443',
            'https://12ur1090vh2h3x.netlify.app/',
            'https://12ur1090vh2h3xxnetlifyxapp',
            'https://other.netlify.app',
        ]) {
            expect(isAllowedOrigin(origin), origin).toBe(false);
            const { res, fetch } = await send(report({ origin }));
            expect(res.status, origin).toBe(403);
            expect(fetch).not.toHaveBeenCalled();
        }
    });

    it('安卓包的来源放行', async () => {
        const { res } = await send(report({ origin: 'https://localhost' }));
        expect(res.status).toBe(204);
    });

    it('预检：名单内 204 带允许头，名单外 403', async () => {
        const ok = await send(report({ method: 'OPTIONS' }));
        expect(ok.res.status).toBe(204);
        expect(ok.res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
        expect(ok.res.headers.get('access-control-allow-methods')).toBe('POST');
        const bad = await send(report({ method: 'OPTIONS', origin: 'https://evil.example' }));
        expect(bad.res.status).toBe(403);
    });

    it('别的路径 404，别的方法 405', async () => {
        expect((await send(report({ path: '/' }))).res.status).toBe(404);
        expect((await send(report({ path: '/report/x' }))).res.status).toBe(404);
        expect((await send(report({ method: 'GET' }))).res.status).toBe(405);
    });

    it('超过限速 → 429，按来源 IP 计数，不转发', async () => {
        const limit = vi.fn(async () => ({ success: false }));
        const { res, fetch } = await send(report({ ip: '192.0.2.1' }), { env: { PER_IP: { limit } } });
        expect(res.status).toBe(429);
        expect(limit).toHaveBeenCalledWith({ key: '192.0.2.1' });
        expect(fetch).not.toHaveBeenCalled();
    });

    it('没配 webhook → 503', async () => {
        const { res, fetch } = await send(report(), { env: { DISCORD_WEBHOOK_URL: undefined } });
        expect(res.status).toBe(503);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('Discord 回错或连不上 → 笼统的 502，不透传响应体', async () => {
        const rejected = vi.fn(async () => new Response('{"message":"Invalid Form Body","secret":"leak"}', { status: 400 }));
        const first = await send(report(), { fetch: rejected });
        expect(first.res.status).toBe(502);
        expect(first.text).not.toContain('leak');
        expect(first.text).not.toContain('Invalid');
        const down = vi.fn(async () => { throw new Error('network'); });
        expect((await send(report(), { fetch: down as never })).res.status).toBe(502);
    });

    it('请求体声明超过总上限 → 413，不读不转发', async () => {
        const request = new Request('https://report.atsully.to0v0.com/report', {
            method: 'POST',
            headers: { origin: ORIGIN, 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(2 * ATTACHMENT_MAX_BYTES + 1024 * 1024) },
            body: 'x',
        });
        const { res, fetch } = await send(request);
        expect(res.status).toBe(413);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('不是 multipart → 415', async () => {
        const request = new Request('https://report.atsully.to0v0.com/report', { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: '{}' });
        expect((await send(request)).res.status).toBe(415);
    });
});
