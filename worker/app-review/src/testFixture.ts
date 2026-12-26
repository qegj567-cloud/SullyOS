// 审核 Worker 测试共用的夹具：真实建表 SQL 跑在 node:sqlite 上的 D1、内存里的 R2、假的附件下载，和调接口的几个快捷函数。

import { afterEach, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { handleRequest, type Database, type Env, type PackageBucket, type Statement } from './index';
import { parseCustomAppReviewList } from '../../../utils/customApps/review';

// 仓库里的 @types/node 还没有 node:sqlite，只声明用到的部分
interface SQLiteDatabase {
    exec(sql: string): void;
    prepare(sql: string): { get(...args: unknown[]): unknown; all(...args: unknown[]): unknown[]; run(...args: unknown[]): unknown };
    close(): void;
}
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: new (path: string) => SQLiteDatabase };

export const TOKEN = 'test-only-admin-token';
export const ATTACHMENT = 'https://cdn.discordapp.com/attachments/1/2/demo.zip?ex=1&is=2&hm=3';
export const REVIEWER = '123456789012345678';
export const POST = 'https://discord.com/channels/111111111111111111/222222222222222222';
export const AUTHOR = '876543210987654321';
export const manifest = { id: 'demo.app', name: '小工具', version: '1.0.0', author: '小明', description: '一个小工具', api: 1, permissions: [] };

// 最小的 PNG 文件头加几个字节：包的读取只核对文件头
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
// 截图同样只核对文件头；尾巴不同，哈希就不同
export const image = (head: number[] | string, tail: number) =>
    new Uint8Array([...(typeof head === 'string' ? [...head].map(char => char.charCodeAt(0)) : head), tail, tail, tail]);
export const pngShot = (tail: number) => image([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], tail);
export const JPEG = image([0xff, 0xd8, 0xff, 0xe0], 7);
export const WEBP = image('RIFF\0\0\0\0WEBP', 7);
export const GIF = image('GIF89a', 7);
export const shotUrl = (index: number) => `https://media.discordapp.net/attachments/1/3/shot-${index + 1}.png?ex=1`;
export const hashOf = async (bytes: Uint8Array<ArrayBuffer>) =>
    [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');

export async function zipOf(code = 'document.body.textContent = "你好";\n', extra: Record<string, unknown> = {}, icon?: Uint8Array, comment?: string): Promise<Uint8Array<ArrayBuffer>> {
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify({ ...manifest, ...extra }));
    zip.file('app.js', code);
    if (icon) zip.file('icon.png', icon);
    return zip.generateAsync({ type: 'uint8array', comment }) as Promise<Uint8Array<ArrayBuffer>>;
}

const databases: SQLiteDatabase[] = [];
afterEach(() => { databases.splice(0).forEach(db => db.close()); vi.restoreAllMocks(); });

export const MIGRATIONS = readdirSync(new URL('../migrations/', import.meta.url)).filter(name => name.endsWith('.sql')).sort();
export const migrate = (db: SQLiteDatabase, name: string) => db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));

/** 真实建表 SQL 跑在 node:sqlite 上，按 D1 的接口包一层；记下每条 prepare 的 SQL。 */
export function fixture(options: { token?: string; migrations?: number } = {}) {
    const db = new DatabaseSync(':memory:');
    databases.push(db);
    for (const name of MIGRATIONS.slice(0, options.migrations)) migrate(db, name);
    const prepared: string[] = [];
    const statement = (query: string): Statement => {
        let args: unknown[] = [];
        return {
            bind(...values) { args = values; return this; },
            async first<T>() { return (db.prepare(query).get(...args) as T) ?? null; },
            async all<T>() { return { results: db.prepare(query).all(...args) as T[] }; },
            async run() { return db.prepare(query).run(...args); },
        };
    };
    const DB: Database = {
        prepare(query) { prepared.push(query); return statement(query); },
        async batch(items) {
            db.exec('BEGIN');
            try {
                const results = [];
                // 和 D1 一样每条回 { results }，RETURNING 的行在里面
                for (const item of items) results.push(await item.all());
                db.exec('COMMIT');
                return results;
            } catch (error) {
                db.exec('ROLLBACK');
                throw error;
            }
        },
    };
    const objects = new Map<string, Uint8Array<ArrayBuffer>>();
    const contentTypes = new Map<string, string | undefined>();
    const PACKAGES: PackageBucket = {
        async put(key, value, options) { objects.set(key, new Uint8Array(value)); contentTypes.set(key, options?.httpMetadata?.contentType); },
        async get(key) {
            const bytes = objects.get(key);
            return bytes ? { body: new Response(bytes).body!, size: bytes.byteLength, httpMetadata: { contentType: contentTypes.get(key) } } : null;
        },
        async head(key) { return objects.has(key) ? {} : null; },
        async delete(keys) { for (const key of [keys].flat()) objects.delete(key); },
    };
    const env: Env = { DB, PACKAGES, ADMIN_TOKEN: 'token' in options ? options.token : TOKEN };
    let attachment: () => Response = () => new Response('missing', { status: 404 });
    // 截图按地址各发各的，没登记的地址走 attachment（包）
    const served = new Map<string, () => Response>();
    const fetch = vi.fn(async (url: string, _init: RequestInit) => (served.get(url) ?? attachment)());
    const serve = (bytes: Uint8Array<ArrayBuffer>) => { attachment = () => new Response(bytes, { status: 200 }); };
    /** 按顺序把图挂到 shot-1… 的地址上，返回 screenshotUrls。 */
    const serveShots = (images: Uint8Array<ArrayBuffer>[]) => images.map((bytes, index) => {
        const url = shotUrl(index);
        served.set(url, () => new Response(bytes, { status: 200 }));
        return url;
    });
    const serveResponse = (make: () => Response) => { attachment = make; };

    const call = (path: string, init: RequestInit = {}) => handleRequest(new Request(`https://apps.atsully.to0v0.com${path}`, init), env, { fetch });
    const admin = async (path: string, body?: unknown, token: string | null = TOKEN) => {
        const headers: Record<string, string> = { 'content-type': 'application/json' };
        if (token !== null) headers.authorization = `Bearer ${token}`;
        const res = await call(path, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
        return { res, value: await res.json() as Record<string, unknown> & { error?: string } };
    };
    let messages = 0;
    /** 直接在库里放一条已经发到审核频道的送审，不经送审接口（那条路在 submissions.test.ts 里整条走）。 */
    const pending = (fields: Partial<Record<'kind' | 'authorId' | 'appId' | 'notes' | 'uploadId', unknown>> = {}) => {
        const id = (++messages).toString(16).padStart(32, '0');
        db.prepare(`INSERT INTO submissions (id, message_id, kind, author_discord_id, app_id, notes, upload_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
            .run(id, String(messages), fields.kind ?? 'package', fields.authorId ?? AUTHOR, fields.appId ?? 'demo.app', fields.notes ?? null, fields.uploadId ?? null, Date.now());
        return id;
    };
    /** 送审再通过。authorId、notes 这些记在送审记录上，其余交给通过接口。 */
    const approve = ({ kind, authorId, appId, notes, uploadId, ...body }: Record<string, unknown> = {}) =>
        admin('/admin/approve', { submissionId: pending({ kind, authorId, appId, notes, uploadId }), attachmentUrl: ATTACHMENT, reviewerId: REVIEWER, ...body });
    /** 走送审接口：kind 是 package、screenshots、description。 */
    const submit = (kind: string, body: Record<string, unknown> = {}) =>
        admin(`/admin/submissions/${kind}`, { authorId: AUTHOR, ...(kind === 'package' ? { attachmentUrl: ATTACHMENT } : { appId: 'demo.app' }), ...body });
    /** 换截图、改简介：送审再通过。没送成的直接回那次的结果。 */
    const change = async (kind: 'screenshots' | 'description', body: Record<string, unknown>) => {
        const opened = await submit(kind, body);
        if (opened.res.status !== 200) return opened;
        return admin('/admin/approve', { submissionId: (opened.value.submission as { id: string }).id, reviewerId: REVIEWER, screenshotUrls: body.screenshotUrls });
    };
    const revoke = (fingerprint: string, reason = '藏了按日期切换的逻辑') => admin('/admin/revoke', { fingerprint, reason, reviewerId: REVIEWER });
    /** 断言原样的 JSON；同时确认客户端的解析器认得这份名单。归属编号（owners）单独给。 */
    const list = async () => {
        const res = await call('/list');
        const body = await res.json() as Record<string, unknown>;
        expect(parseCustomAppReviewList(body)).toEqual(body);
        const { owners, ...value } = body;
        return { res, value, owners: owners as Record<string, string> };
    };
    const catalog = async () => {
        const res = await call('/catalog');
        return { res, value: await res.json() as { v: number; apps: Array<Record<string, unknown>>; restrictedApps: Array<Record<string, unknown>> } };
    };
    const setFlags = (fingerprint: string, contentFlags: unknown) => admin('/admin/set-flags', { fingerprint, contentFlags, reviewerId: REVIEWER });
    const consent = (appId: string, isPublic: boolean, authorId = AUTHOR) => admin('/admin/set-consent', { appId, authorId, public: isPublic });
    /** 送一个包过审，返回指纹。approved_at 是毫秒时间戳，先等一下，保证后通过的排在后面。 */
    const approveZip = async (zip: Uint8Array<ArrayBuffer>, body: Record<string, unknown> = {}) => {
        await new Promise(resolve => setTimeout(resolve, 2));
        serve(zip);
        const { res, value } = await approve(body);
        expect(res.status).toBe(200);
        return value.fingerprint as string;
    };
    return { db, env, objects, contentTypes, served, prepared, fetch, serve, serveShots, serveResponse, call, admin, pending, approve, submit, change, revoke, list, catalog, setFlags, consent, approveZip };
}
