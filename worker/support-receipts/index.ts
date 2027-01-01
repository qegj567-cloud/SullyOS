import { RECEIPTS_PER_PAGE, claimStamp, receiptMemoPrefix, type ReceiptMonth, type ReceiptQuery } from '../../utils/supportReceiptQuery.ts';

interface ReceiptEnv {
    DIRECTORY_VERSION: string;
    SIGNATURE_CORRECTION?: string;
    LOOKUPS: { limit(options: { key: string }): Promise<{ success: boolean }> };
    [key: `NOV_${number}`]: string;
    [key: `DEC_${number}`]: string;
}

const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
};
const reply = (status: number, data: unknown) => Response.json(data, { status, headers });

const maxBytes = 2048;
type StoredRow = [index: number, cents: number, beijingTime: string, signature: string, memo: string, alias: string, prefix?: string];

function readDecember(env: ReceiptEnv) {
    const rows: StoredRow[] = [];
    const first = JSON.parse(env.DEC_0);
    const [version, count] = first;
    if (typeof version !== 'string' || !version.startsWith('202612-') || !Number.isInteger(count) || count < 1 || count > 10) throw Error();
    for (let i = 0; i < count; i++) {
        const [v, n, records] = i ? JSON.parse(env[`DEC_${i}`]) : first;
        if (version !== v || count !== n || !Array.isArray(records) || !records.length) throw Error();
        for (const [stamp, cents, name, note, prefix, alias] of records) {
            const minute = typeof stamp === 'string' && claimStamp('2026-12-' + stamp);
            if (!minute || !Number.isSafeInteger(cents) || cents <= 0
                || typeof name !== 'string' || !name || typeof note !== 'string' || typeof prefix !== 'string' || ![0, 1].includes(alias)) throw Error();
            rows.push([rows.length, cents, minute, alias ? '' : name, note, alias ? name : '', prefix]);
        }
    }
    return { rows, version };
}

function readDirectory(env: ReceiptEnv, month: ReceiptMonth) {
    if (month === '202612') return readDecember(env);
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

function billClock(zone: string) {
    if (zone === 'Asia/Shanghai') return;
    return new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

function wallTime(minute: string, clock?: Intl.DateTimeFormat) {
    if (!clock) return minute;
    return clock.format(new Date(minute + ':00+08:00')).replace(' ', 'T');
}

function parseClaim(body: string) {
    try {
        const q = JSON.parse(body);
        if (!q || typeof q.zone !== 'string' || !q.zone || typeof q.stamp !== 'string') return;
        const stamp = claimStamp(q.stamp);
        if (!stamp || !Number.isSafeInteger(q.cents) || q.cents <= 0) return;
        const keys = Object.keys(q).sort().join(',');
        const clues = { stamp, clock: billClock(q.zone), cents: q.cents as number };
        if (q.unsigned === true && keys === 'cents,stamp,unsigned,zone') return { ...clues, unsigned: true as const };
        if (keys !== 'cents,index,stamp,version,zone' || !Number.isSafeInteger(q.index) || q.index < 0
            || typeof q.version !== 'string' || !q.version) return;
        return { ...clues, unsigned: false as const, index: q.index as number, version: q.version as string };
    } catch { return; }
}

function parseQuery(body: string): { query: ReceiptQuery; clock?: Intl.DateTimeFormat } | undefined {
    try {
        const q = JSON.parse(body);
        if (!q || typeof q !== 'object' || Array.isArray(q) || Object.keys(q).some(k => !['cents', 'minute', 'zone', 'prefix', 'signature'].includes(k))) return;
        if (q.cents !== undefined && (!Number.isSafeInteger(q.cents) || q.cents <= 0)) return;
        if (q.prefix !== undefined && (typeof q.prefix !== 'string' || !q.prefix || q.prefix !== receiptMemoPrefix(q.prefix))) return;
        if (q.signature !== undefined && (typeof q.signature !== 'string' || !q.signature.trim())) return;
        if (q.signature !== undefined && !q.prefix) return;
        if (q.minute !== undefined && (typeof q.minute !== 'string' || claimStamp(q.minute) !== q.minute)) return;
        if ((q.minute !== undefined) !== (q.zone !== undefined) || (q.zone !== undefined && (typeof q.zone !== 'string' || !q.zone))) return;
        if (q.prefix) {
            if (q.minute || Boolean(q.cents) === Boolean(q.signature)) return;
        } else if (!q.cents || !q.minute) return;
        // Render each known instant in the bill's zone. Even repeated DST minutes can be disambiguated.
        const clock = q.minute ? billClock(q.zone) : undefined;
        return { query: q, clock };
    } catch { return; }
}

export default {
    async fetch(request: Request, env: ReceiptEnv): Promise<Response> {
        const url = new URL(request.url);
        const route = /^\/api\/support\/(202611|202612)\/(names|lookup|claim)$/.exec(url.pathname);
        if (!route) return reply(404, {});
        const month = route[1] as ReceiptMonth;
        if (route[2] === 'names') {
            if (request.method !== 'GET') return reply(405, {});
            if (!/^\?page=(?:0|[1-9]\d{0,4})$/.test(url.search)) return reply(400, {});
            const page = Number(url.searchParams.get('page'));
            try {
                const { rows, version } = readDirectory(env, month);
                if (page * RECEIPTS_PER_PAGE >= rows.length && page !== 0) return reply(404, {});
                return reply(200, publicPage(rows, page, version));
            } catch { return reply(503, {}); }
        }
        if (url.search) return reply(404, {});
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
        if (request.method !== 'POST') return reply(405, {});
        const length = request.headers.get('Content-Length');
        if (length !== null && Number(length) > maxBytes) return reply(400, {});
        try {
            const { success } = await env.LOOKUPS.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' });
            if (!success) return new Response(null, { status: 429, headers: { ...headers, 'Retry-After': '60' } });
            const body = await readLookup(request);
            if (route[2] === 'claim') {
                const claim = parseClaim(body);
                if (!claim) return reply(400, {});
                const { rows, version } = readDirectory(env, month);
                if (!claim.unsigned && version !== claim.version) return reply(409, {});
                let row: StoredRow | undefined;
                for (const candidate of rows) {
                    // Select the pool after applying November's signature corrections.
                    if (claim.unsigned ? !!candidate[3] || !candidate[5] : candidate[0] !== claim.index) continue;
                    if (claim.cents !== candidate[1]) continue;
                    if (claim.stamp !== wallTime(candidate[2], claim.clock)) continue;
                    if (row) return reply(200, { matched: false, ambiguous: true });
                    row = candidate;
                }
                if (!row) return reply(200, { matched: false });
                return reply(200, { matched: true, index: row[0], memo: row[4],
                    directory: publicPage(rows, Math.floor(row[0] / RECEIPTS_PER_PAGE), version) });
            }
            const input = parseQuery(body);
            if (!input) return reply(400, {});
            const { rows, version } = readDirectory(env, month);
            const { query, clock } = input;
            let found: StoredRow | undefined;
            for (const row of rows) {
                const [, cents, minute, signature, memo] = row;
                if (query.cents !== undefined && cents !== query.cents) continue;
                if (query.signature && signature.normalize('NFC') !== query.signature.trim().normalize('NFC')) continue;
                if (query.prefix && (row[6] ?? receiptMemoPrefix(memo)) !== query.prefix) continue;
                if (query.minute) {
                    const local = wallTime(minute, clock);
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
