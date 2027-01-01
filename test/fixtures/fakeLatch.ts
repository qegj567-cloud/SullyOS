/**
 * 内存里的 Latch 服务器，行为照接口文档：同时只有一把锁、默认拒绝覆盖、按 Idempotency-Key 重放首次的成功结果。
 * 拦在 fetch 上，别的地址交给原来的 fetch。
 */
import { vi } from 'vitest';

import type { LatchLock } from '../../utils/latch';

export function installFakeLatch({ key = 'latch-key' } = {}) {
    const real = globalThis.fetch;
    const responses = new Map<string, { fingerprint: string; body: unknown }>();
    let sequence = 0;
    const server = {
        key,
        lock: null as LatchLock | null,
        presets: [
            { id: 'p-study', name: '学习', isDefault: true, allowedSites: [] as string[], inheritsAllowedSites: true },
            { id: 'p-work', name: '工作|[办公]', isDefault: false, allowedSites: ['work.example'], inheritsAllowedSites: false },
        ],
        sites: [] as string[],
        push: 'sent',
        offline: false,
        /** 读状态的请求收不到响应。 */
        statusDown: false,
        /** 处理完之后把响应弄丢几次：客户端看到的是网络错误，服务器上已经生效。 */
        loseResponses: 0,
        requests: [] as Array<{ method: string; path: string; body: any; idempotencyKey: string | null }>,
        calls: (method: string, path: RegExp) => server.requests.filter(r => r.method === method && path.test(r.path)),
        /** 手机上换成这样一把锁：不带 reference 是别的应用或 AI 上的，带着的可以当成 Worker 或别的页面替角色上的。 */
        place: (lock: Partial<LatchLock> = {}) => server.lock = {
            id: `other-${++sequence}`, from: new Date().toISOString(), until: null, note: null, presetId: null, reference: null, ...lock,
        },
    };
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const problem = (status: number, code: string, extra = {}) => json(status, { status, code, title: code, ...extra });

    const handle = (method: string, path: string, headers: Headers, body: any): Response => {
        if (headers.get('Authorization') !== `Bearer ${server.key}`) return problem(401, 'invalid_key');
        if (path === '/presets') return json(200, { presets: server.presets });
        if (path === '/status') return json(200, { lock: server.lock, allowedSites: server.sites });
        const site = path.match(/^(?:\/presets\/([^/]+))?\/allowed-sites\/(.+)$/);
        if (method === 'PUT' && site) {
            const list = site[1] ? server.presets.find(p => p.id === site[1])!.allowedSites : server.sites;
            list.push(decodeURIComponent(site[2]));
            return json(200, { allowedSites: list, push: server.push });
        }
        const idempotencyKey = headers.get('Idempotency-Key');
        if (!idempotencyKey) return problem(400, 'idempotency_key_required');
        const fingerprint = JSON.stringify([method, path, body]);
        const earlier = responses.get(idempotencyKey);
        if (earlier) return earlier.fingerprint === fingerprint ? json(201, earlier.body) : problem(422, 'idempotency_key_reused');
        const save = (value: unknown) => { responses.set(idempotencyKey, { fingerprint, body: value }); return json(201, value); };
        if (path === '/locks') {
            if (server.lock && body.onConflict !== 'replace') return problem(409, 'lock_conflict', { lock: server.lock });
            server.lock = {
                id: `lock-${++sequence}`, from: new Date().toISOString(), until: body.until, note: body.note ?? null, reference: body.reference ?? null,
                presetId: body.presetId ?? server.presets.find(p => p.isDefault)?.id ?? null,
            };
            return save({ lock: server.lock, push: server.push });
        }
        const end = path.match(/^\/locks\/(.+)\/end$/);
        if (end) {
            if (server.lock?.id !== end[1]) return problem(404, 'lock_not_found');
            server.lock = null;
            return save({ push: server.push });
        }
        return problem(404, 'not_found');
    };

    vi.stubGlobal('fetch', vi.fn(async (input: any, init: any = {}) => {
        const url = String(input);
        if (!url.startsWith('https://api.latchmcp.cn/v1')) return real(input, init);
        const path = url.slice('https://api.latchmcp.cn/v1'.length);
        if (server.offline || (server.statusDown && path === '/status')) throw new TypeError('Failed to fetch');
        const headers = new Headers(init.headers);
        const body = init.body ? JSON.parse(init.body) : undefined;
        server.requests.push({ method: init.method, path, body, idempotencyKey: headers.get('Idempotency-Key') });
        const response = handle(init.method, path, headers, body);
        if (init.method === 'POST' && response.ok && server.loseResponses > 0) {
            server.loseResponses--;
            throw new TypeError('Failed to fetch');
        }
        return response;
    }));
    return server;
}
