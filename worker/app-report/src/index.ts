// SullyOS 自定义 App 举报转发：收举报 → 限速 → 转给 Discord 私密频道的 webhook。
// 说明见 docs/data-flows.md「自定义 App 举报」，客户端在 utils/customApps/report.ts。
// 不存任何东西、不写日志。来源 IP 只拿来限速，不进转发内容。请求里的文字一律当不可信输入。

import { PACKAGE_MANIFEST_MAX_BYTES } from '../../../utils/customApps/limits';

interface RateLimit {
    limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
    /** Discord 频道 webhook 的完整地址，`wrangler secret put` 设置。 */
    DISCORD_WEBHOOK_URL?: string;
    PER_IP?: RateLimit;
}

export interface Deps {
    fetch: (url: string, init: RequestInit) => Promise<Response>;
}

// 官方网页版的域名、安卓包（Capacitor，androidScheme=https）和 iOS 包（capacitor://localhost）的来源，
// 口径同 infra/amsg-relay/relay.py 的 ALLOWED_ORIGINS。iOS 包运行过审的 App，审核指南 4.7.1 要求能举报。
// Origin 是浏览器填的，网页脚本改不了，但命令行脚本可以随便伪造：这道闸只挡路过的垃圾，挡不住专门来刷的，那个靠限速。
const ALLOWED_ORIGINS = new Set([
    'https://qegj567-cloud.github.io',
    'https://sully-os-nu.vercel.app',
    'https://friedsully.com',
    'https://localhost',
    'capacitor://localhost',
]);
// 官方测试站点（Netlify）和它的分支、别名、预览部署（<别名>--站点.netlify.app）。整串锚定：
// 前面只能是一段不含点的别名加 --，后面不能再接任何东西，evil-站点.netlify.app、站点.netlify.app.attacker.com 都不算。
const TEST_SITE_ORIGIN = /^https:\/\/(?:[a-z0-9-]+--)?12ur1090vh2h3x\.netlify\.app$/;

export const isAllowedOrigin = (origin: string | null): origin is string =>
    !!origin && (ALLOWED_ORIGINS.has(origin) || TEST_SITE_ORIGIN.test(origin));

/**
 * 每个附件的上限，客户端 utils/customApps/report.ts 用同一个数。
 * Discord 文档写的默认上限是每个文件 20 MiB（2026-09 从 10 MiB 调上来，2025-01 刚从 25 MiB 降到 10 MiB），
 * 两年里变了两次，按 10 MiB 留余量。
 */
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const META_MAX_BYTES = 16 * 1024;
// 被拒的内容、代码两个大附件，加 manifest、元数据和分段头。Cloudflare 免费账号本身的请求体上限是 100 MB。
export const MAX_BODY_BYTES = 2 * ATTACHMENT_MAX_BYTES + PACKAGE_MANIFEST_MAX_BYTES + 64 * 1024;

const WRITE_TARGETS = [
    'chat.text', 'chat.html', 'worldbook.entry', 'memory.daily', 'bank.transaction', 'life.record', 'calendar.anniversary', 'feed.post',
] as const;
// 和 utils/customApps/manifest.ts 的校验一致
const APP_ID = /^[a-z0-9][a-z0-9.-]{2,63}$/;
const PURPOSE_ID = /^[a-z0-9-]{1,32}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const SINGLE_LINE_FORBIDDEN = /[\p{Cc}\p{Zl}\p{Zp}]/u;
const MULTI_LINE_FORBIDDEN = /[\p{Zl}\p{Zp}]|(?![\n\t])\p{Cc}/u;
// 改变文字方向的字符会把 Discord 里的整行排版搅乱，直接剥掉
const BIDI_CONTROLS = /\p{Bidi_Control}/gu;

export interface ReportMeta {
    app: { id: string; name: string; version: string; source: 'file' | 'reviewed'; codeSha256: string };
    /** 从拒绝一次写入进来的才有。 */
    write?: { purposeId: string; label: string; target: (typeof WRITE_TARGETS)[number]; as?: 'user' | 'character'; trigger: 'user' | 'auto' };
    reason?: string;
    client: { version: string; build: string };
}

class Invalid extends Error {}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function text(value: unknown, max: number, multiLine = false): string {
    if (typeof value !== 'string') throw new Invalid();
    const cleaned = value.replace(BIDI_CONTROLS, '').trim();
    const length = [...cleaned].length;
    if (length < 1 || length > max) throw new Invalid();
    if ((multiLine ? MULTI_LINE_FORBIDDEN : SINGLE_LINE_FORBIDDEN).test(cleaned)) throw new Invalid();
    return cleaned;
}

function match(value: unknown, pattern: RegExp): string {
    if (typeof value !== 'string' || !pattern.test(value)) throw new Invalid();
    return value;
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
    if (!options.includes(value as T)) throw new Invalid();
    return value as T;
}

/** 逐项挑出认识的字段，别的一律丢掉。不合规就抛。 */
export function parseMeta(raw: unknown): ReportMeta {
    if (!isObject(raw) || !isObject(raw.app) || !isObject(raw.client)) throw new Invalid();
    const { app, client, write, reason } = raw;
    const meta: ReportMeta = {
        app: {
            id: match(app.id, APP_ID),
            name: text(app.name, 30),
            version: text(app.version, 20),
            source: oneOf(app.source, ['file', 'reviewed'] as const),
            codeSha256: match(app.codeSha256, SHA256),
        },
        client: { version: text(client.version, 40), build: text(client.build, 120) },
    };
    if (write !== undefined) {
        if (!isObject(write)) throw new Invalid();
        meta.write = {
            purposeId: match(write.purposeId, PURPOSE_ID),
            label: text(write.label, 40),
            target: oneOf(write.target, WRITE_TARGETS),
            trigger: oneOf(write.trigger, ['user', 'auto'] as const),
        };
        if (write.as !== undefined) meta.write.as = oneOf(write.as, ['user', 'character'] as const);
    }
    if (reason !== undefined && reason !== '') meta.reason = text(reason, 500, true);
    return meta;
}

// ─── 拼给 Discord 的消息 ───

// Discord 的转义规则：反斜杠后面跟任何非字母数字的符号都按字面显示。
// 把能拼出强调、引用、标题、列表、遮罩链接、提及、自定义表情和自动链接（`https://` 里的冒号）的符号全转义掉。
const MARKDOWN = /[\\*_~`|>#\-[\]()<@:!]/g;
export const escapeMarkdown = (value: string): string => value.replace(MARKDOWN, '\\$&');

/** 截到 Discord 的字数上限以内，不切开代理对。 */
export function clip(value: string, max: number): string {
    if (value.length <= max) return value;
    let cut = value.slice(0, max - 1);
    if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
    return `${cut}…`;
}

// Discord 文档的嵌入块上限：标题 256、字段名 256、字段值 1024、页脚 2048，所有文字合计 6000。
const field = (name: string, value: string, inline = false) => ({ name, value: clip(value, 1024), inline });

const SOURCE_TEXT = { file: '文件导入（未经审核）', reviewed: '已审核' } as const;
const AS_TEXT = { user: '用户', character: '角色' } as const;
const TRIGGER_TEXT = { user: '用户点按', auto: '自动' } as const;

type AttachmentState = 'attached' | 'absent' | 'too-large';
const ATTACHMENT_TEXT: Record<AttachmentState, string> = { attached: '已附上', absent: '未附上', 'too-large': '超过上限，未附上' };

export function buildEmbed(meta: ReportMeta, attachments: { content: AttachmentState; code: AttachmentState; manifest: AttachmentState }) {
    const { app, write, reason, client } = meta;
    // id、指纹、入口 id、目标都过了白名单正则，只含字母数字和 .-，放进行内代码是安全的
    const fields = [
        field('App', `${escapeMarkdown(app.name)}\n\`${app.id}\``),
        field('版本', escapeMarkdown(app.version), true),
        field('来源', SOURCE_TEXT[app.source], true),
        field('代码指纹（SHA-256）', `\`${app.codeSha256}\``),
        field('被拒的写入', write
            ? [
                `${escapeMarkdown(write.label)}（\`${write.purposeId}\`）`,
                `目标 \`${write.target}\`${write.as ? ` · 以${AS_TEXT[write.as]}名义` : ''} · ${TRIGGER_TEXT[write.trigger]}`,
            ].join('\n')
            : '无（从应用管理举报）'),
        field('原因', reason ? escapeMarkdown(reason) : '未填'),
        field('附件', [
            `被拒的内容：${write ? ATTACHMENT_TEXT[attachments.content] : '不适用'}`,
            `安装包代码：${ATTACHMENT_TEXT[attachments.code]}`,
            `安装包 manifest：${ATTACHMENT_TEXT[attachments.manifest]}`,
        ].join('\n')),
    ];
    return {
        title: clip(`举报：${escapeMarkdown(app.name)}`, 256),
        color: 0xe5484d,
        fields,
        // 页脚不渲染 Markdown，原样放
        footer: { text: clip(`SullyOS ${client.version} · ${client.build}`, 2048) },
    };
}

// ─── 请求处理 ───

function reply(status: number, origin: string | null, body?: string, extra: Record<string, string> = {}): Response {
    const headers: Record<string, string> = { 'content-type': 'text/plain; charset=utf-8', ...extra };
    if (isAllowedOrigin(origin)) {
        headers['access-control-allow-origin'] = origin;
        headers.vary = 'Origin';
    }
    return new Response(body ?? null, { status, headers });
}

// 边读边数，超限就停：不把任意大的请求体整个读进内存。
async function readBody(request: Request): Promise<Uint8Array<ArrayBuffer> | null> {
    const reader = request.body?.getReader();
    if (!reader) return new Uint8Array(0);
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > MAX_BODY_BYTES) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
}

const isFile = (value: FormDataEntryValue | null): value is File => typeof value === 'object' && value !== null;

function attachment(value: FormDataEntryValue | null, allowed: boolean): { state: AttachmentState; file?: File } {
    if (!allowed || !isFile(value) || value.size === 0) return { state: 'absent' };
    if (value.size > ATTACHMENT_MAX_BYTES) return { state: 'too-large' };
    return { state: 'attached', file: value };
}

/** 安装包的 manifest：不超过安装时的上限，必须是一个 JSON 对象，不是就整份举报按不合规处理（客户端发的总是合规的）。 */
async function manifestAttachment(value: FormDataEntryValue | null): Promise<{ state: AttachmentState; file?: File }> {
    if (!isFile(value) || value.size === 0) return { state: 'absent' };
    if (value.size > PACKAGE_MANIFEST_MAX_BYTES) return { state: 'too-large' };
    let parsed: unknown;
    try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await value.arrayBuffer())); } catch { throw new Invalid(); }
    if (!isObject(parsed)) throw new Invalid();
    return { state: 'attached', file: value };
}

export async function handleRequest(request: Request, env: Env, deps: Deps): Promise<Response> {
    const origin = request.headers.get('origin');
    if (new URL(request.url).pathname !== '/report') return reply(404, origin, 'not found');

    const allowedOrigin = isAllowedOrigin(origin);
    if (request.method === 'OPTIONS') {
        if (!allowedOrigin) return reply(403, origin, 'forbidden');
        return reply(204, origin, undefined, {
            'access-control-allow-methods': 'POST',
            'access-control-allow-headers': 'content-type',
            'access-control-max-age': '86400',
        });
    }
    if (request.method !== 'POST') return reply(405, origin, 'method not allowed');
    if (!allowedOrigin) return reply(403, origin, 'forbidden');

    let webhook: URL;
    try {
        webhook = new URL(env.DISCORD_WEBHOOK_URL ?? '');
    } catch {
        return reply(503, origin, 'not configured');
    }

    // 限速放在读请求体之前，刷的人传大包也白传
    if (env.PER_IP && !(await env.PER_IP.limit({ key: request.headers.get('cf-connecting-ip') ?? '' })).success) {
        return reply(429, origin, 'rate limited');
    }

    if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) return reply(413, origin, 'too large');
    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) return reply(415, origin, 'multipart/form-data only');
    const body = await readBody(request);
    if (!body) return reply(413, origin, 'too large');

    let form: FormData;
    let meta: ReportMeta;
    let manifest: { state: AttachmentState; file?: File };
    try {
        form = await new Response(body, { headers: { 'content-type': contentType } }).formData();
        const rawMeta = form.get('meta');
        if (typeof rawMeta !== 'string' || rawMeta.length > META_MAX_BYTES) throw new Invalid();
        meta = parseMeta(JSON.parse(rawMeta));
        manifest = await manifestAttachment(form.get('manifest'));
    } catch {
        return reply(400, origin, 'invalid report');
    }

    // 被拒的内容只在「从拒绝进来」时才有意义
    const content = attachment(form.get('content'), !!meta.write);
    const code = attachment(form.get('package'), true);

    const files: Array<{ file: File; filename: string; type: string }> = [];
    if (content.file) files.push({ file: content.file, filename: 'rejected-content.txt', type: 'text/plain; charset=utf-8' });
    if (code.file) files.push({ file: code.file, filename: 'app.js', type: 'text/javascript; charset=utf-8' });
    if (manifest.file) files.push({ file: manifest.file, filename: 'manifest.json', type: 'application/json; charset=utf-8' });

    const outgoing = new FormData();
    outgoing.append('payload_json', JSON.stringify({
        embeds: [buildEmbed(meta, { content: content.state, code: code.state, manifest: manifest.state })],
        // 什么提及都不解析：webhook 默认会解析用户提及
        allowed_mentions: { parse: [] },
        attachments: files.map(({ filename }, id) => ({ id, filename })),
    }));
    // 文件名和类型都由这里定，不用请求里给的
    files.forEach(({ file, filename, type }, index) => outgoing.append(`files[${index}]`, new Blob([file], { type }), filename));

    // wait=true：Discord 没存下消息时也回错，不然默认不报
    webhook.searchParams.set('wait', 'true');
    try {
        const res = await deps.fetch(webhook.toString(), { method: 'POST', body: outgoing });
        // Discord 的响应体不透传
        if (!res.ok) return reply(502, origin, 'upstream failed');
    } catch {
        return reply(502, origin, 'upstream failed');
    }
    return reply(204, origin);
}

export default {
    // fetch 要包一层：把全局 fetch 挂到对象上再调用，Workers 会报 Illegal invocation。
    fetch: (request: Request, env: Env) => handleRequest(request, env, { fetch: (url, init) => fetch(url, init) }),
};
