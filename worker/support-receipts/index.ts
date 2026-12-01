import { RECEIPTS_PER_PAGE, receiptMemoPrefix, type ReceiptQuery } from '../../utils/supportReceiptQuery.ts';

interface ReceiptEnv {
    DIRECTORY_VERSION: string;
    SIGNATURE_CORRECTION?: string;
    LOOKUPS: { limit(options: { key: string }): Promise<{ success: boolean }> };
    [key: `NOV_${number}`]: string;
}

const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
};
const reply = (status: number, data: unknown) => Response.json(data, { status, headers });

const maxBytes = 2048;
type StoredRow = [index: number, cents: number, beijingMinute: string, signature: string, memo: string, alias: string];

function readDirectory(env: ReceiptEnv) {
    if (!env.DIRECTORY_VERSION) throw new Error('Directory unavailable');
    const rows: StoredRow[] = [];
    for (let i = 0; i < 10; i++) rows.push(...JSON.parse(env[`NOV_${i}`]));
    rows.sort((a, b) => a[0] - b[0]);
    let version = env.DIRECTORY_VERSION;
    if (env.SIGNATURE_CORRECTION) {
        const configured = JSON.parse(env.SIGNATURE_CORRECTION);
        for (const fix of Array.isArray(configured) ? configured : [configured]) {
            if (fix.sourceVersion !== env.DIRECTORY_VERSION) continue;
            const row = rows.find(r => r[0] === fix.index);
            if (!row || row[3] || row[5] !== fix.alias || typeof fix.signature !== 'string'
                || !fix.signature.trim() || row[4].trim() !== fix.signature) throw new Error('Invalid signature correction');
            row[3] = fix.signature;
            row[5] = '';
            if (fix.moveFromMemo === true) row[4] = '';
            version += '-signature-' + row[0];
        }
    }
    return { rows, version };
}

function publicPage(rows: StoredRow[], page: number, version: string) {
    const names = rows.slice(page * RECEIPTS_PER_PAGE, (page + 1) * RECEIPTS_PER_PAGE).map(r => r[3] || r[5]);
    return { page, total: rows.length, version, names };
}

async function readLookup(request: Request): Promise<string> {
    const reader = request.body?.getReader();
    if (!reader) return '';
    const bytes = new Uint8Array(maxBytes);
    let length = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (length + value.length > bytes.length) { await reader.cancel(); return ''; }
            bytes.set(value, length);
            length += value.length;
        }
        return new TextDecoder().decode(bytes.subarray(0, length));
    } finally {
        reader.releaseLock();
    }
}

function parseQuery(body: string): { query: ReceiptQuery; clock?: Intl.DateTimeFormat } | undefined {
    try {
        const q = JSON.parse(body);
        if (!q || typeof q !== 'object' || Array.isArray(q) || Object.keys(q).some(k => !['cents', 'minute', 'zone', 'prefix', 'signature'].includes(k))) return;
        if (q.cents !== undefined && (!Number.isSafeInteger(q.cents) || q.cents <= 0)) return;
        if (q.prefix !== undefined && (typeof q.prefix !== 'string' || !q.prefix || q.prefix !== receiptMemoPrefix(q.prefix))) return;
        if (q.signature !== undefined && (typeof q.signature !== 'string' || !q.signature.trim())) return;
        if (q.signature !== undefined && !q.prefix) return;
        if (q.minute !== undefined && (typeof q.minute !== 'string' || !/^2026-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(q.minute))) return;
        if ((q.minute !== undefined) !== (q.zone !== undefined) || (q.zone !== undefined && (typeof q.zone !== 'string' || !q.zone))) return;
        if (q.prefix) {
            if (q.minute || Boolean(q.cents) === Boolean(q.signature)) return;
        } else if (!q.cents || !q.minute) return;
        // Render each known instant in the bill's zone. Even repeated DST minutes can be disambiguated.
        const clock = q.minute && q.zone !== 'Asia/Shanghai' ? new Intl.DateTimeFormat('sv-SE', {
            timeZone: q.zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }) : undefined;
        return { query: q, clock };
    } catch { return; }
}

export default {
    async fetch(request: Request, env: ReceiptEnv): Promise<Response> {
        const url = new URL(request.url);
        if (url.pathname === '/api/support/202611/names') {
            if (request.method !== 'GET') return reply(405, {});
            if (!/^\?page=(?:0|[1-9]\d{0,4})$/.test(url.search)) return reply(400, {});
            const page = Number(url.searchParams.get('page'));
            try {
                const { rows, version } = readDirectory(env);
                if (page * RECEIPTS_PER_PAGE >= rows.length && page !== 0) return reply(404, {});
                return reply(200, publicPage(rows, page, version));
            } catch { return reply(503, {}); }
        }
        if (url.pathname !== '/api/support/202611/lookup' || url.search) return reply(404, {});
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
        if (request.method !== 'POST') return reply(405, {});
        const length = request.headers.get('Content-Length');
        if (length !== null && Number(length) > maxBytes) return reply(400, {});
        try {
            const { success } = await env.LOOKUPS.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' });
            if (!success) return new Response(null, { status: 429, headers: { ...headers, 'Retry-After': '60' } });
            const input = parseQuery(await readLookup(request));
            if (!input) return reply(400, {});
            const { rows, version } = readDirectory(env);
            const { query, clock } = input;
            let found: StoredRow | undefined;
            for (const row of rows) {
                const [, cents, minute, signature, memo] = row;
                if (query.cents !== undefined && cents !== query.cents) continue;
                if (query.signature && signature.normalize('NFC') !== query.signature.trim().normalize('NFC')) continue;
                if (query.prefix && receiptMemoPrefix(memo) !== query.prefix) continue;
                if (query.minute) {
                    const local = clock ? clock.format(new Date(minute + ':00+08:00')).replace(' ', 'T') : minute;
                    if (query.minute !== local) continue;
                }
                if (found) return reply(200, { matched: false, ambiguous: true });
                found = row;
            }
            return reply(200, found
                ? { matched: true, directory: publicPage(rows, Math.floor(found[0] / RECEIPTS_PER_PAGE), version), index: found[0], memo: found[4] }
                : { matched: false });
        } catch {
            return reply(503, {});
        }
    },
};
