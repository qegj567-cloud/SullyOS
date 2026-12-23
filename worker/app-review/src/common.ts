// 审核 Worker 各部分共用的绑定类型和小工具。
// 绑定只声明用到的部分，不依赖 @cloudflare/workers-types。

export interface Statement {
    bind(...values: unknown[]): Statement;
    first<T>(): Promise<T | null>;
    all<T>(): Promise<{ results: T[] }>;
    run(): Promise<unknown>;
}

export interface Database {
    prepare(query: string): Statement;
    /** 每条语句一个结果，带 RETURNING 或 SELECT 的语句行在 results 里。 */
    batch(statements: Statement[]): Promise<Array<{ results?: unknown[] }>>;
}

export interface PackageBucket {
    put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
    get(key: string): Promise<{ body: ReadableStream; size: number; httpMetadata?: { contentType?: string } } | null>;
    head(key: string): Promise<unknown | null>;
    /** R2 一次最多删 1000 个键。 */
    delete(keys: string | string[]): Promise<void>;
}

export interface Env {
    DB: Database;
    PACKAGES: PackageBucket;
    /** 审核机器人（中转服务器）用的管理密钥，`wrangler secret put` 设置。 */
    ADMIN_TOKEN?: string;
    /** 安装链接指向的站点。 */
    SITE_URL?: string;
    /** 这个 Worker 自己的地址，Discord 登录的回调地址从它拼。 */
    PUBLIC_URL?: string;
    /** Discord 应用的编号和密钥，两项都有才开放 Discord 登录，`wrangler secret put` 设置。 */
    DISCORD_CLIENT_ID?: string;
    DISCORD_CLIENT_SECRET?: string;
    /** 只在本机联调时配：假的 Discord 地址，和额外放行的前端来源（逗号分隔）。 */
    DISCORD_URL?: string;
    DEV_ORIGINS?: string;
}

export interface Deps {
    fetch: (url: string, init: RequestInit) => Promise<Response>;
}

export const DAY_MS = 86_400_000;
/** 单张截图的上限，和收哪几种格式。 */
export const SCREENSHOT_MAX_COUNT = 4;
export const SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;
export const SCREENSHOT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export async function sha256Hex(data: string | Uint8Array<ArrayBuffer>): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data));
    return hex(digest);
}

export const hex = (bytes: Uint8Array): string => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');

/** 边读边数，超过上限就断开，不把任意大的内容读进内存；声明的长度超了直接不读。读到一半断了会抛出。 */
export async function readLimited(source: { headers: Headers; body: ReadableStream<Uint8Array> | null }, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | 'too_large'> {
    if (Number(source.headers.get('content-length')) > maxBytes) {
        await source.body?.cancel();
        return 'too_large';
    }
    const reader = source.body?.getReader();
    if (!reader) return new Uint8Array(0);
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > maxBytes) {
            await reader.cancel();
            return 'too_large';
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
}
