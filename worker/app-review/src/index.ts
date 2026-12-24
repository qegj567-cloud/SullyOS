// SullyOS 自定义 App 审核库：发布过审名单和浏览页目录、托管过审的包和图标，供审核机器人通过和撤销。
// 设计见 docs/custom-apps.md「落地分期」的「第五期已定的做法」；指纹和名单格式在 utils/customApps/review.ts，客户端共用同一份。
// 请求里的文字一律当不可信输入，包里的文字（名字、作者、简介）也是。不写日志。

import { PACKAGE_MAX_BYTES } from '../../../utils/customApps/limits';
import { readCustomAppPackage, sniffImageMime } from '../../../utils/customApps/package';
import type { CustomAppPackage } from '../../../utils/customApps/types';
import {
    CUSTOM_APP_CONTENT_FLAGS, FINGERPRINT_PATTERN, REVOKE_REASON_MAX_LENGTH, customAppFingerprint, normalizeCustomAppContentFlags,
    type CustomAppContentFlag,
} from '../../../utils/customApps/review';
import {
    DAY_MS, SCREENSHOT_MAX_BYTES, SCREENSHOT_MAX_COUNT, SCREENSHOT_TYPES, readLimited, sha256Hex,
    type Database, type Deps, type Env, type Statement,
} from './common';
import { UPLOAD_TTL_MS, handleSubmitRequest, pruneSubmitData, randomId, uploadKey } from './submit';

export type { Database, Deps, Env, PackageBucket, Statement } from './common';

// ─── 名单 ───

// 格式同 utils/customApps/review.ts 的 CustomAppReviewList
const EMPTY_LIST = { v: 1, reviewed: [], restricted: {}, revoked: {} };

/**
 * 按登记表重拼公开名单，整份写进 review_list 那一行。总是和改登记的语句放进同一个 batch：
 * D1 的 batch 是一个事务，任何一句失败整批不生效，不会出现「登记改了、名单没跟上」。
 * 子查询的结果会丢掉 JSON 标记，要再套一层 json()，否则会被当成字符串嵌进去。
 *
 * 带敏感标签的过审版本不进 reviewed，单放进 restricted（指纹 → 标签数组）：旧客户端只认 reviewed，
 * 对它们来说这些版本就是没过审，已发出的 iOS 安装包也装不上、跑不起来。
 *
 * shortcut: 整份名单放在 D1 的一行里，单行上限 2 MB。过审的指纹每条约 67 字节（约三万条），
 * 撤销的一条带原因最多约 1.6 KB（约一千二百条）。接近上限之前，改成把名单写进 R2 的一个对象（/list 仍是一次读），
 * 或者按指纹前缀拆成几行。
 */
const rebuildList = (db: Database): Statement => db.prepare(`
    INSERT INTO review_list (id, body, version)
    VALUES (1, json_object(
        'v', 1,
        'reviewed', json((SELECT json_group_array(fingerprint) FROM (
            SELECT fingerprint FROM apps WHERE status = 'reviewed' AND content_flags = '[]' ORDER BY fingerprint))),
        'restricted', json((SELECT json_group_object(fingerprint, json(content_flags)) FROM (
            SELECT fingerprint, content_flags FROM apps WHERE status = 'reviewed' AND content_flags != '[]' ORDER BY fingerprint))),
        'revoked', json((SELECT json_group_object(fingerprint, revoke_reason) FROM apps WHERE status = 'revoked'))
    ), 1)
    ON CONFLICT (id) DO UPDATE SET body = excluded.body, version = review_list.version + 1
`);

/**
 * 按同意记录重拼浏览页的公开目录，整份写进 catalog 那一行；和 rebuildList 一样，总跟改登记、改同意的语句放进同一个 batch。
 * 每份同意（App 标识 + 作者）只列这个作者最新通过的那个版本，而且它得还在过审状态。最新版本被撤销，说明这个 App
 * 或作者出了问题，不退回去展示更早的版本。没登记作者的版本没有人能同意，不进目录。
 * 同一个 App 标识只列最早登记的那位作者：客户端按标识认「已安装 / 更新」，两位作者并列会让人把别人的包装到原 App 的数据上。
 *
 * 截图跟着同一份「App 标识 + 作者」走，按 position 排成哈希数组。
 *
 * 选出的条目按敏感标签分流：无标的进 apps（字段不变），带标的进 restrictedApps（多一个 contentFlags）。
 * 最新版本带标就整个进 restrictedApps，不退回去在 apps 里列更早的无标版本，和「最新版本被撤销不退回」同一条规矩：
 * 旧客户端只认 apps，这个 App 对它们就是看不到。
 *
 * shortcut: 目录也放在 D1 的一行里（单行上限 2 MB）。名字、版本、作者署名、简介在 manifest 校验里分别限 30、20、40、300 字，
 * 更新内容最多 500 字，截图最多 4 个哈希（每个约 67 字节），一条常见不到 1 KB，最坏（全是中文、截图满 4 张）约 4.5 KB，
 * 能放四百到两千个 App。接近上限时照 rebuildList 的说明拆开。
 *
 * D1 的一个函数最多收 32 个参数，这里带标的已经用了 28 个（14 组），再加两组以上要拆成 json_patch。
 * updateNotes、permissions、requiredPermissions、authorKey 可能是 null（没写更新内容，或者旧版本还没补过），旧客户端不读它们。
 */
const catalogEntry = (extra = '') => `json_object(
            'fingerprint', fingerprint, 'appId', app_id, 'name', name, 'version', version, 'author', author,
            'description', ${effectiveDescription('entry')}, 'zipBytes', zip_bytes, 'approvedAt', approved_at,
            'updateNotes', update_notes, 'permissions', json(permissions), 'requiredPermissions', json(required_permissions),
            'authorKey', (SELECT author_key FROM authors k WHERE k.author_discord_id = entry.author_discord_id),
            'screenshots', json((SELECT json_group_array(sha256) FROM (
                SELECT sha256 FROM app_screenshots s
                WHERE s.app_id = entry.app_id AND s.author_discord_id = entry.author_discord_id ORDER BY s.position)))${extra})`;

/**
 * 简介：作者在论坛帖子里改过、审核通过的（app_descriptions）优先，没有就用 manifest 里的。
 * 按「App 标识 + 作者」取，和截图、同意展示同一个口径。alias 是 apps 行在这条查询里的别名。
 */
function effectiveDescription(alias: string): string {
    return `COALESCE((SELECT d.description FROM app_descriptions d
        WHERE d.app_id = ${alias}.app_id AND d.author_discord_id = ${alias}.author_discord_id), ${alias}.description)`;
}

const rebuildCatalog = (db: Database): Statement => db.prepare(`
    WITH listed AS (
        SELECT a.* FROM app_consents c
        JOIN apps a ON a.fingerprint = (
            SELECT fingerprint FROM apps latest
            WHERE latest.app_id = c.app_id AND latest.author_discord_id = c.author_discord_id
            ORDER BY latest.approved_at DESC, latest.fingerprint LIMIT 1)
        WHERE a.status = 'reviewed'
          AND c.author_discord_id = (
            SELECT author_discord_id FROM apps first
            WHERE first.app_id = c.app_id AND first.author_discord_id IS NOT NULL
            ORDER BY first.approved_at ASC, first.fingerprint LIMIT 1)
    )
    INSERT INTO catalog (id, body, version)
    VALUES (1, json_object(
        'v', 1,
        'apps', json((SELECT json_group_array(${catalogEntry()}) FROM (
            SELECT * FROM listed WHERE content_flags = '[]' ORDER BY approved_at DESC, fingerprint) AS entry)),
        'restrictedApps', json((SELECT json_group_array(${catalogEntry(", 'contentFlags', json(content_flags)")}) FROM (
            SELECT * FROM listed WHERE content_flags != '[]' ORDER BY approved_at DESC, fingerprint) AS entry))
    ), 1)
    ON CONFLICT (id) DO UPDATE SET body = excluded.body, version = catalog.version + 1
`);

const EMPTY_CATALOG = { v: 1, apps: [], restrictedApps: [] };

const PUBLIC_HEADERS = {
    'access-control-allow-origin': '*',
    'x-content-type-options': 'nosniff',
};

const plain = (status: number, body: string) =>
    new Response(body, { status, headers: { ...PUBLIC_HEADERS, 'content-type': 'text/plain; charset=utf-8' } });

/** /list 和 /catalog：只读预先拼好的那一行，不扫登记表。名单每次打开自定义 App 都会拉。 */
async function handlePrebuilt(request: Request, env: Env, table: 'review_list' | 'catalog', empty: unknown): Promise<Response> {
    const row = await env.DB.prepare(`SELECT body, version FROM ${table} WHERE id = 1`).first<{ body: string; version: number }>();
    const headers: Record<string, string> = {
        ...PUBLIC_HEADERS,
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=60',
    };
    if (!row) return new Response(JSON.stringify(empty), { headers });
    const etag = `"${row.version}"`;
    headers.etag = etag;
    if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
    return new Response(row.body, { headers });
}

const PACKAGE_PATH = /^\/packages\/([0-9a-f]{64})\.zip$/;
const packageKey = (fingerprint: string) => `packages/${fingerprint}.zip`;
const ICON_PATH = /^\/icons\/([0-9a-f]{64})$/;
const iconKey = (fingerprint: string) => `icons/${fingerprint}`;
const SCREENSHOT_PATH = /^\/screenshots\/([0-9a-f]{64})$/;
const screenshotKey = (sha256: string) => `screenshots/${sha256}`;

async function handlePackage(fingerprint: string, env: Env): Promise<Response> {
    // 先看登记：撤销时先改登记再删包，删包失败留下的对象也不会再被发出去
    const row = await env.DB.prepare('SELECT app_id, status FROM apps WHERE fingerprint = ?').bind(fingerprint).first<{ app_id: string; status: string }>();
    if (!row) return plain(404, 'not found');
    if (row.status !== 'reviewed') return plain(410, 'revoked');
    const object = await env.PACKAGES.get(packageKey(fingerprint));
    if (!object) return plain(404, 'not found');
    return new Response(object.body, {
        headers: {
            ...PUBLIC_HEADERS,
            'content-type': 'application/zip',
            'content-length': String(object.size),
            // 审核可以撤销，不能 immutable
            'cache-control': 'public, max-age=300',
            // app id 过了 manifest 的白名单正则（小写字母数字和 .-），可以直接放进文件名
            'content-disposition': `attachment; filename="${row.app_id}.zip"`,
        },
    });
}

/** 包里的原始图标，浏览页用。只发过审状态的：撤销时先改登记再删图标，删失败留下的也不会再发出去。 */
async function handleIcon(fingerprint: string, env: Env): Promise<Response> {
    const row = await env.DB.prepare('SELECT status FROM apps WHERE fingerprint = ?').bind(fingerprint).first<{ status: string }>();
    if (row?.status !== 'reviewed') return plain(404, 'not found');
    const object = await env.PACKAGES.get(iconKey(fingerprint));
    if (!object) return plain(404, 'not found');
    return new Response(object.body, {
        headers: {
            ...PUBLIC_HEADERS,
            // 存的时候按包里核对过文件头的格式写的，只会是 png、jpeg、webp、gif 之一
            'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
            'content-length': String(object.size),
            // 指纹算进了图标，同一个地址的内容不会变；但审核能撤销（图标本身就可能是撤销的原因），不用 immutable 和按年的缓存
            'cache-control': 'public, max-age=86400',
        },
    });
}

/**
 * 截图，浏览页和论坛帖子用。只发还有人引用、且那组（App 标识 + 作者）名下还有过审版本的：
 * 换下来、按作者撤销时先改登记再删对象，删失败留下的也不会再发出去。
 */
async function handleScreenshot(sha256: string, env: Env): Promise<Response> {
    const row = await env.DB.prepare(`
        SELECT 1 AS yes FROM app_screenshots s
        WHERE s.sha256 = ? AND EXISTS (
            SELECT 1 FROM apps a WHERE a.app_id = s.app_id AND a.author_discord_id = s.author_discord_id AND a.status = 'reviewed')
        LIMIT 1
    `).bind(sha256).first();
    if (!row) return plain(404, 'not found');
    const object = await env.PACKAGES.get(screenshotKey(sha256));
    if (!object) return plain(404, 'not found');
    return new Response(object.body, {
        headers: {
            ...PUBLIC_HEADERS,
            // 存的时候按文件头认出的格式写的，只会是 png、jpeg、webp 之一
            'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
            'content-length': String(object.size),
            // 地址就是内容的哈希，内容不会变；但截图能被换下或撤掉，不用 immutable
            'cache-control': 'public, max-age=86400',
        },
    });
}

/** 存包里的图标（readCustomAppPackage 已按文件头核对过格式，读成了 data URL）。包里没有图标返回 false。 */
async function storeIcon(env: Env, fingerprint: string, pkg: CustomAppPackage): Promise<boolean> {
    const match = /^data:(image\/[a-z]+);base64,(.+)$/.exec(pkg.icon);
    if (!match) return false;
    const bytes = Uint8Array.from(atob(match[2]), char => char.charCodeAt(0));
    await env.PACKAGES.put(iconKey(fingerprint), bytes, { httpMetadata: { contentType: match[1] } });
    return true;
}

// ─── 管理接口 ───

/** 报错的 error 是给人看的中文；机器人要按原因分情况的另带 code，代号见中转的 `_apps` 接口。 */
const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

/** 两边各算一次 SHA-256 再逐字节比，耗时和密钥内容、长度都无关。 */
async function tokenMatches(given: string, expected: string): Promise<boolean> {
    const encoder = new TextEncoder();
    const [a, b] = await Promise.all([given, expected].map(value => crypto.subtle.digest('SHA-256', encoder.encode(value))));
    const x = new Uint8Array(a);
    const y = new Uint8Array(b);
    let diff = 0;
    for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
    return diff === 0;
}

/** Discord 附件的地址只认这两个主机：不能把这里当成任意抓取器。 */
const ATTACHMENT_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);
const DISCORD_ID = /^[0-9]{1,20}$/;
const APP_ID = /^[a-z0-9][a-z0-9.-]{2,63}$/;
const BIDI_CONTROLS = /\p{Bidi_Control}/gu;
const REASON_FORBIDDEN = /[\p{Zl}\p{Zp}]|(?![\n\t])\p{Cc}/u;

class BadRequest extends Error {}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function discordId(value: unknown): string {
    if (typeof value !== 'string' || !DISCORD_ID.test(value)) throw new BadRequest('Discord ID 仅支持数字');
    return value;
}

function attachmentUrl(value: unknown): string {
    let url: URL;
    try { url = new URL(typeof value === 'string' ? value : ''); } catch { throw new BadRequest('附件地址不合规'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !ATTACHMENT_HOSTS.has(url.hostname)) {
        throw new BadRequest('附件地址仅支持 Discord 附件');
    }
    return url.toString();
}

/** 撤销原因：去掉改变文字方向的字符和首尾空白，可以换行。长度按客户端截取的口径（UTF-16 单元）算。 */
function revokeReason(value: unknown): string {
    if (typeof value !== 'string') throw new BadRequest('缺少撤销原因');
    const reason = value.replace(BIDI_CONTROLS, '').trim();
    if (reason.length < 1 || reason.length > REVOKE_REASON_MAX_LENGTH) throw new BadRequest(`撤销原因需为 1～${REVOKE_REASON_MAX_LENGTH} 字`);
    if (REASON_FORBIDDEN.test(reason)) throw new BadRequest('撤销原因中含有控制字符');
    return reason;
}

const DESCRIPTION_MAX_LENGTH = 300;

/** 作者改的简介：上限和 manifest 的简介相同（按字符数算），可以换行；规整方式同撤销原因。 */
function descriptionOf(value: unknown): string {
    if (typeof value !== 'string') throw new BadRequest('缺少简介');
    const text = value.replace(BIDI_CONTROLS, '').trim();
    const length = [...text].length;
    if (length < 1 || length > DESCRIPTION_MAX_LENGTH) throw new BadRequest(`简介需为 1～${DESCRIPTION_MAX_LENGTH} 字`);
    if (REASON_FORBIDDEN.test(text)) throw new BadRequest('简介中含有控制字符');
    return text;
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
    let body: unknown;
    try { body = await request.json(); } catch { throw new BadRequest('请求体不是 JSON'); }
    if (!isObject(body)) throw new BadRequest('请求体不是 JSON 对象');
    return body;
}

/** 敏感标签：只收固定代号，有不认识的整次拒掉（不悄悄丢掉，免得审核人以为打上了）；去重并按固定顺序排好。 */
function contentFlagsOf(value: unknown): CustomAppContentFlag[] {
    const known: readonly unknown[] = CUSTOM_APP_CONTENT_FLAGS;
    if (!Array.isArray(value) || value.some(flag => !known.includes(flag))) {
        throw new BadRequest(`contentFlags 应是数组，代号仅支持 ${CUSTOM_APP_CONTENT_FLAGS.join('、')}`);
    }
    return normalizeCustomAppContentFlags(value)!;
}

/**
 * 库里原有的标签和新的一组是否跨越了「无标 ↔ 带标」：两边发帖在不同的论坛频道，跨越时原来的帖子地址不再对应。
 * approve 和 set-flags 共用这一个口径。
 */
const crossesFlagBoundary = (storedFlags: string, flags: CustomAppContentFlag[]) => (storedFlags !== '[]') !== (flags.length > 0);

/** 库里存的标签文本转回数组。 */
const parseFlags = (text: string): CustomAppContentFlag[] => JSON.parse(text);

/** 下载的是什么（报错里的称呼）、最多多少字节、超了回什么。 */
interface DownloadLimit { what: string; maxBytes: number; tooLargeStatus: number; tooLarge: string }

const PACKAGE_DOWNLOAD: DownloadLimit = { what: '附件', maxBytes: PACKAGE_MAX_BYTES, tooLargeStatus: 413, tooLarge: `App 包最多 ${PACKAGE_MAX_BYTES / 1024 / 1024} MB` };

/** 下载附件：不跟随跳转，边读边数，超过上限就断开，不把任意大的文件读进内存。 */
async function download(url: string, deps: Deps, limit = PACKAGE_DOWNLOAD): Promise<Uint8Array<ArrayBuffer> | Response> {
    const tooLarge = () => json(limit.tooLargeStatus, { error: limit.tooLarge });
    let res: Response;
    try {
        res = await deps.fetch(url, { redirect: 'manual' });
    } catch {
        return json(502, { error: `${limit.what}下载失败` });
    }
    if (res.status !== 200) {
        await res.body?.cancel();
        return json(502, { error: `${limit.what}下载失败（HTTP ${res.status}）` });
    }
    try {
        const bytes = await readLimited(res, limit.maxBytes);
        return bytes === 'too_large' ? tooLarge() : bytes;
    } catch {
        return json(502, { error: `${limit.what}下载中断` });
    }
}

// ─── 送审的文件从哪取 ───

type Bytes = Uint8Array<ArrayBuffer>;

/** 一次送审的文件：Discord 消息上的附件，或作者在应用里直接上传的一组。 */
interface Files {
    package: () => Promise<Bytes | Response>;
    /** 排第 index 张的截图。 */
    screenshot: (index: number, limit: DownloadLimit) => Promise<Bytes | Response>;
    screenshots: number;
    upload: Upload | null;
}

interface Upload { id: string; view_key: string; kind: string; screenshots: number; files: string | null; created_at: number }

/**
 * 请求里带 uploadId 的取应用里上传的那组，要求是这个作者自己的；否则取 attachmentUrl、screenshotUrls 两处 Discord 附件。
 * 待审的文件最多放到送审记录清掉为止，取不到回 404，机器人据此让作者重新上传。
 * 提交过的（已锁定）放宽到 22 小时，比定时清理的一天早一点，免得刚登记就被清掉：隔得久了才重试的也要认得出上一次，否则作者重新上传会多出一条审核消息。
 */
async function filesOf(body: Record<string, unknown>, kind: 'package' | 'screenshots', env: Env, deps: Deps): Promise<Files | Response> {
    if (body.uploadId === undefined || body.uploadId === null) {
        const urls = screenshotUrls(body.screenshotUrls);
        const packageUrl = kind === 'package' ? attachmentUrl(body.attachmentUrl) : '';
        return {
            package: () => download(packageUrl, deps),
            screenshot: (index, limit) => download(urls[index], deps, limit),
            screenshots: urls.length,
            upload: null,
        };
    }
    const upload = typeof body.uploadId === 'string' ? await env.DB.prepare(`
        SELECT id, view_key, kind, screenshots, files, created_at FROM uploads u
        WHERE id = ? AND author_discord_id = ? AND kind = ? AND (created_at >= CASE WHEN files IS NULL THEN ? ELSE ? END OR EXISTS (SELECT 1 FROM submissions s WHERE s.upload_id = u.id))
    `).bind(body.uploadId, discordId(body.authorId), kind, Date.now() - UPLOAD_TTL_MS, Date.now() - DAY_MS + UPLOAD_TTL_MS).first<Upload>() : null;
    if (!upload) return json(404, { code: 'upload_expired', error: '上传已过期，请重新提交' });
    const load = async (name: string, what: string) => {
        const object = await env.PACKAGES.get(uploadKey(upload.id, name));
        return object ? new Uint8Array(await new Response(object.body).arrayBuffer()) : json(404, { code: 'upload_expired', error: `${what}尚未上传完成` });
    };
    return {
        package: () => load('package', 'App 包'),
        screenshot: (index, limit) => load(`shot-${index + 1}`, limit.what),
        screenshots: upload.screenshots,
        upload,
    };
}

/**
 * 核对应用里上传的这组文件就是审过的那组。提交时（lock）记下各文件的哈希，从此不能再传；
 * 审核人点通过时重算一遍，对不上就不放行：作者可能赶在锁定的瞬间又传了一份。Discord 附件不会变，不用核对。
 */
async function settleUpload(env: Env, files: Files, hashes: string[], lock: boolean): Promise<Response | null> {
    if (!files.upload) return null;
    const text = JSON.stringify(hashes);
    if (lock) await env.DB.prepare('UPDATE uploads SET files = ? WHERE id = ? AND files IS NULL').bind(text, files.upload.id).run();
    const row = await env.DB.prepare('SELECT files FROM uploads WHERE id = ?').bind(files.upload.id).first<{ files: string | null }>();
    return row?.files === text ? null : json(409, { code: 'upload_changed', error: '文件与送审时的不一致，请重新上传' });
}

/**
 * 给机器人转到审核频道用的：文件在哪看、多大。地址里的编号不给作者。
 * retrySince：这组文件以前就提交过（已经锁定）时是凭单的时间，否则 null。上一次的审核消息可能已经发出、只是没登记上，
 * 机器人要先从这个时间往后找一遍，找不到才发新的。
 */
const uploadInfo = (upload: Upload, packageBytes: number | null, shots: Screenshot[]) => ({
    view: `/uploads/view/${upload.view_key}`,
    packageBytes,
    screenshots: shots.map(shot => ({ bytes: shot.bytes.byteLength, contentType: shot.contentType })),
    retrySince: upload.files === null ? null : upload.created_at,
});

/** 取包、校验、算指纹。approve 和 inspect 共用；不合规时返回要回给机器人的响应。 */
async function fetchPackage(files: Files) {
    const downloaded = await files.package();
    if (downloaded instanceof Response) return downloaded;
    let pkg: Awaited<ReturnType<typeof readCustomAppPackage>>;
    try {
        pkg = await readCustomAppPackage(new Blob([downloaded]));
    } catch (error) {
        // 抛出的是给用户看的中文原因，机器人原样转给审核人
        return json(422, { error: error instanceof Error ? error.message : 'App 包不合规' });
    }
    return { downloaded, pkg, fingerprint: await customAppFingerprint(pkg) };
}

// ─── 截图 ───

interface Screenshot { sha256: string; contentType: string; bytes: Uint8Array<ArrayBuffer> }

/** 请求里的截图地址，缺省当没传；每个都只认 Discord 附件。张数在下载前另查，和图片本身的问题一样回 422。 */
function screenshotUrls(value: unknown): string[] {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) throw new BadRequest('screenshotUrls 应是数组');
    return value.map(attachmentUrl);
}

/** 逐张取来并按文件头核对格式（不看扩展名和对方给的 content-type）。不合规时返回要回给机器人的响应，报错写明第几张。 */
async function fetchScreenshots(files: Files): Promise<Screenshot[] | Response> {
    if (files.screenshots > SCREENSHOT_MAX_COUNT) return json(422, { error: `截图最多 ${SCREENSHOT_MAX_COUNT} 张，本次有 ${files.screenshots} 张` });
    const shots: Screenshot[] = [];
    for (let index = 0; index < files.screenshots; index++) {
        const what = `第 ${index + 1} 张截图`;
        const bytes = await files.screenshot(index, {
            what, maxBytes: SCREENSHOT_MAX_BYTES, tooLargeStatus: 422, tooLarge: `${what}超过 ${SCREENSHOT_MAX_BYTES / 1024 / 1024} MB`,
        });
        if (bytes instanceof Response) return bytes;
        const contentType = sniffImageMime(bytes);
        if (!contentType || !SCREENSHOT_TYPES.has(contentType)) return json(422, { error: `${what}不是 PNG、JPEG 或 WebP 图片` });
        shots.push({ sha256: await sha256Hex(bytes), contentType, bytes });
    }
    return shots;
}

/** 按内容哈希存，同一张图只存一份；已有的同键对象内容相同，覆盖无妨。 */
async function storeScreenshots(env: Env, shots: Screenshot[]): Promise<void> {
    for (const shot of shots) await env.PACKAGES.put(screenshotKey(shot.sha256), shot.bytes, { httpMetadata: { contentType: shot.contentType } });
}

/**
 * 整组替换某个 App + 作者的截图：删旧行（RETURNING 带回换下来的哈希）再按顺序插新行。
 * 返回的语句要放进调用方的 batch，排在 rebuildCatalog 前面，目录和登记同一个事务。
 */
function replaceScreenshots(db: Database, appId: string, authorId: string, shots: Screenshot[]): Statement[] {
    const now = Date.now();
    return [
        db.prepare('DELETE FROM app_screenshots WHERE app_id = ? AND author_discord_id = ? RETURNING sha256').bind(appId, authorId),
        ...shots.map((shot, position) => db.prepare(`
            INSERT INTO app_screenshots (app_id, author_discord_id, position, sha256, content_type, bytes, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(appId, authorId, position, shot.sha256, shot.contentType, shot.bytes.byteLength, now)),
    ];
}

const returnedHashes = (result: { results?: unknown[] } | undefined) => ((result?.results ?? []) as Array<{ sha256: string }>).map(row => row.sha256);

/**
 * 从 R2 删掉库里已经没有任何行引用的截图。同一张图可能被别的组引用，所以要先按哈希查一遍。
 * 按 100 个一批查：D1 一条语句最多绑 100 个参数。失败会抛出，由调用方决定要不要管。
 *
 * shortcut: 查完到删之间，另一个请求恰好登记了同一张图的话，它的对象会被删掉（GET 回 404，重新上传即可）。
 * 截图量大、并发高了再改成带引用计数或延迟清理。
 */
async function pruneScreenshots(env: Env, hashes: string[]): Promise<void> {
    const unique = [...new Set(hashes)];
    const stale: string[] = [];
    for (let i = 0; i < unique.length; i += 100) {
        const chunk = unique.slice(i, i + 100);
        const { results } = await env.DB.prepare(`SELECT DISTINCT sha256 FROM app_screenshots WHERE sha256 IN (${chunk.map(() => '?').join(', ')})`)
            .bind(...chunk).all<{ sha256: string }>();
        const used = new Set(results.map(row => row.sha256));
        stale.push(...chunk.filter(hash => !used.has(hash)));
    }
    for (let i = 0; i < stale.length; i += 1000) await env.PACKAGES.delete(stale.slice(i, i + 1000).map(screenshotKey));
}

/** 某个 App + 作者当前生效的截图哈希，按 position。 */
async function currentScreenshots(env: Env, appId: string, authorId: string | null): Promise<string[]> {
    if (!authorId) return [];
    const { results } = await env.DB.prepare('SELECT sha256 FROM app_screenshots WHERE app_id = ? AND author_discord_id = ? ORDER BY position')
        .bind(appId, authorId).all<{ sha256: string }>();
    return results.map(row => row.sha256);
}

// ─── 审核 ───

/** 只验包、算指纹，不存包也不写登记：审核人点通过之前先看这个包是什么、同一个 app id 以前谁送过。 */
async function handleInspect(request: Request, env: Env, deps: Deps): Promise<Response> {
    const body = await readJson(request);
    const files = await filesOf(body, 'package', env, deps);
    if (files instanceof Response) return files;
    const fetched = await fetchPackage(files);
    if (fetched instanceof Response) return fetched;
    // 截图只校验不存：待审的图留在审核频道的消息上（或上传的那组里），通过时再取一次
    const shots = await fetchScreenshots(files);
    if (shots instanceof Response) return shots;
    const { downloaded, pkg: { manifest, code }, fingerprint } = fetched;
    const changed = await settleUpload(env, files, [await sha256Hex(downloaded), ...shots.map(shot => shot.sha256)], true);
    if (changed) return changed;
    const current = await env.DB.prepare('SELECT status, content_flags FROM apps WHERE fingerprint = ?').bind(fingerprint)
        .first<{ status: string; content_flags: string }>();
    const { results: sameApp } = await env.DB.prepare(`
        SELECT fingerprint, version, status, content_flags AS contentFlags, author_discord_id AS authorId, post_url AS postUrl
        FROM apps WHERE app_id = ? ORDER BY approved_at DESC LIMIT 20
    `).bind(manifest.id).all<{ contentFlags: string }>();
    return json(200, {
        fingerprint,
        appId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        author: manifest.author,
        description: manifest.description,
        status: current?.status ?? 'none',
        // 这个包已登记时的标签，没登记过是空数组
        contentFlags: current ? parseFlags(current.content_flags) : [],
        sameApp: sameApp.map(row => ({ ...row, contentFlags: parseFlags(row.contentFlags) })),
        ...(files.upload ? {
            upload: uploadInfo(files.upload, downloaded.byteLength, shots),
            // Discord 附件由机器人自己读包拼审核消息；应用里上传的不经过它，这里读好给它
            package: { manifest, zip: downloaded.byteLength, code: new TextEncoder().encode(code).byteLength, menu: /sully-menu|sullyMenu/.test(code) },
        } : {}),
    });
}

/**
 * 这个作者这次送审这个包时写的更新内容。机器人先调 approve、生效后才把送审记成已通过，所以还没处理的也算；
 * messageId 是审核人点的那条送审消息，只取它登记的：同一个包另有一条带别的文字的，审核人没看过，不能跟着公开。
 * 没带 messageId 的只看最近那条：同一个包退回后重新送审、这次没写的，不翻出退回那次写的。
 */
async function submittedNotes(env: Env, fingerprint: string, authorId: string | null, messageId: string | null): Promise<string | null> {
    const row = await env.DB.prepare(`
        SELECT notes FROM submissions
        WHERE fingerprint = ? AND author_discord_id = ? AND kind = 'package' AND (decision IS NULL OR decision = 'approved')
          AND message_id = COALESCE(?, message_id)
        ORDER BY created_at DESC LIMIT 1
    `).bind(fingerprint, authorId, messageId).first<{ notes: string | null }>();
    return row?.notes?.replace(BIDI_CONTROLS, '') ?? null;
}

/** 给还没有公开编号的作者发一个，后面接范围和 GROUP BY。编号是随机数，见 0008_catalog_details.sql。 */
const ADD_AUTHORS = `INSERT OR IGNORE INTO authors (author_discord_id, author_key)
                SELECT author_discord_id, lower(hex(randomblob(16))) FROM apps`;

async function handleApprove(request: Request, env: Env, deps: Deps): Promise<Response> {
    const body = await readJson(request);
    const reviewerId = discordId(body.reviewerId);
    const authorId = body.authorId === undefined || body.authorId === null ? null : discordId(body.authorId);
    const messageId = body.messageId === undefined || body.messageId === null ? null : discordId(body.messageId);
    const files = await filesOf(body, 'package', env, deps);
    if (files instanceof Response) return files;
    // 缺省是普通全平台过审；重新通过同一个包时按这次给的整组覆盖
    const flags = body.contentFlags === undefined || body.contentFlags === null ? [] : contentFlagsOf(body.contentFlags);

    const fetched = await fetchPackage(files);
    if (fetched instanceof Response) return fetched;
    const { downloaded, pkg, fingerprint } = fetched;
    const codeSha256 = await sha256Hex(pkg.code);
    const { manifest } = pkg;

    const previous = await env.DB.prepare('SELECT status, author_discord_id, post_url, content_flags FROM apps WHERE fingerprint = ?').bind(fingerprint)
        .first<{ status: string; author_discord_id: string | null; post_url: string | null; content_flags: string }>();
    const already = previous?.status === 'reviewed';
    // 规则同 set-flags：这次的标签跨越了「无标 ↔ 带标」，原来的帖子在另一个论坛频道，同一批里清掉
    const crossed = Boolean(previous) && crossesFlagBoundary(previous!.content_flags, flags);
    const clearedPostUrl = crossed ? previous!.post_url : null;
    // 同一个包登记的作者以先来的为准：别人拿到 zip 抢先或跟着送审，不能把作者换成自己，再替原作者同意展示
    if (previous?.author_discord_id && authorId && authorId !== previous.author_discord_id) {
        return json(409, { error: '该 App 包已登记在另一位作者名下' });
    }
    // 和下面 upsert 的 COALESCE 同一口径
    const effectiveAuthor = previous?.author_discord_id ?? authorId ?? null;

    // 截图按 App 标识 + 作者归属，没有作者就没处挂，忽略；没附图就沿用这组原有的。先校验完，不合规整次不登记
    const shots = effectiveAuthor && files.screenshots > 0 ? await fetchScreenshots(files) : [];
    if (shots instanceof Response) return shots;
    const changed = await settleUpload(env, files, [await sha256Hex(downloaded), ...shots.map(shot => shot.sha256)], false);
    if (changed) return changed;

    // R2 和 D1 没有跨服务的事务：先存包、图标和截图再登记。登记失败时删掉刚存的，免得留下没登记的对象。
    // 之前就过审的包，旧对象已被这次的同指纹内容覆盖，仍然对得上登记，不能删；截图可能别的组也在用，只删没人引用的
    const discard = () => Promise.all([
        already ? undefined : env.PACKAGES.delete([packageKey(fingerprint), iconKey(fingerprint)]).catch(() => undefined),
        pruneScreenshots(env, shots.map(shot => shot.sha256)).catch(() => undefined),
    ]);
    try {
        await env.PACKAGES.put(packageKey(fingerprint), downloaded, { httpMetadata: { contentType: 'application/zip' } });
        await storeIcon(env, fingerprint, pkg);
        await storeScreenshots(env, shots);
    } catch {
        await discard();
        return json(500, { error: 'App 包保存失败，请重试' });
    }
    const now = Date.now();
    const updateNotes = await submittedNotes(env, fingerprint, effectiveAuthor, messageId);
    let replaced: string[] = [];
    try {
        const results = await env.DB.batch([
            env.DB.prepare(`
                INSERT INTO apps (fingerprint, app_id, name, version, author, description, code_sha256, zip_bytes, status,
                                  author_discord_id, reviewer_discord_id, approved_at, content_flags, permissions, required_permissions, update_notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'reviewed', ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (fingerprint) DO UPDATE SET
                    status = 'reviewed', revoke_reason = NULL, revoker_discord_id = NULL, revoked_at = NULL, deleted_at = NULL,
                    zip_bytes = excluded.zip_bytes,
                    content_flags = excluded.content_flags,
                    post_url = CASE WHEN ? THEN NULL ELSE apps.post_url END,
                    author_discord_id = COALESCE(apps.author_discord_id, excluded.author_discord_id),
                    reviewer_discord_id = excluded.reviewer_discord_id,
                    approved_at = excluded.approved_at,
                    permissions = excluded.permissions,
                    required_permissions = excluded.required_permissions,
                    update_notes = COALESCE(excluded.update_notes, apps.update_notes)
            `).bind(fingerprint, manifest.id, manifest.name, manifest.version, manifest.author, manifest.description,
                codeSha256, downloaded.byteLength, authorId, reviewerId, now, JSON.stringify(flags),
                JSON.stringify(manifest.permissions), JSON.stringify(manifest.requiredPermissions ?? []), updateNotes, crossed ? 1 : 0),
            ...(effectiveAuthor && shots.length > 0 ? replaceScreenshots(env.DB, manifest.id, effectiveAuthor, shots) : []),
            ...(effectiveAuthor ? [env.DB.prepare(`${ADD_AUTHORS} WHERE fingerprint = ? GROUP BY author_discord_id`).bind(fingerprint)] : []),
            // 第一次登记的新版本通过：简介回到新 manifest 写的那段，作者之前在帖子里改的作废（见 0005_descriptions.sql）。
            // 撤销过的旧版本重新通过不算新版本，改过的简介留着
            ...(effectiveAuthor && !previous ? [env.DB.prepare('DELETE FROM app_descriptions WHERE app_id = ? AND author_discord_id = ?')
                .bind(manifest.id, effectiveAuthor)] : []),
            rebuildList(env.DB),
            rebuildCatalog(env.DB),
        ]);
        if (shots.length > 0) replaced = returnedHashes(results[1]);
    } catch {
        await discard();
        return json(500, { error: '登记失败，请重试' });
    }
    await pruneScreenshots(env, replaced).catch(() => undefined);
    const consent = effectiveAuthor && await env.DB.prepare('SELECT 1 AS yes FROM app_consents WHERE app_id = ? AND author_discord_id = ?')
        .bind(manifest.id, effectiveAuthor).first();
    const autoPublish = effectiveAuthor && await env.DB.prepare('SELECT 1 AS yes FROM app_auto_publish WHERE app_id = ? AND author_discord_id = ?')
        .bind(manifest.id, effectiveAuthor).first();

    const siteUrl = (env.SITE_URL || 'https://friedsully.com').replace(/\/$/, '');
    return json(200, {
        fingerprint,
        appId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        author: manifest.author,
        description: manifest.description,
        authorId: effectiveAuthor,
        postUrl: crossed ? null : previous?.post_url ?? null,
        clearedPostUrl,
        // 作者是否已同意这个 App 在浏览页展示（同一标识的旧版本同意过的，新版本跟着算）
        public: Boolean(consent),
        // 现在目录里有没有这一版。同意了但标识由别人先登记的，不会列出来
        listed: await isListed(env, fingerprint),
        // 作者开了自动发布的，机器人接着就发到论坛
        autoPublish: Boolean(autoPublish),
        installUrl: `${siteUrl}/?install-app=${fingerprint}`,
        already,
        contentFlags: flags,
        screenshots: await currentScreenshots(env, manifest.id, effectiveAuthor),
    });
}

/** 这一版现在在不在应用市场的目录里。直接看拼好的目录，和用户看到的一致，不把「列什么」的规则再写一遍。 */
const LISTED = '(SELECT instr(body, ?1) > 0 FROM catalog WHERE id = 1)';
const isListed = async (env: Env, fingerprint: string) =>
    Boolean((await env.DB.prepare(`SELECT ${LISTED} AS listed`).bind(fingerprint).first<{ listed: number | null }>())?.listed);

function fingerprintOf(value: unknown): string {
    if (typeof value !== 'string' || !FINGERPRINT_PATTERN.test(value)) throw new BadRequest('指纹应是 64 位小写十六进制');
    return value;
}

async function handleRevoke(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const fingerprint = fingerprintOf(body.fingerprint);
    const reason = revokeReason(body.reason);
    const revokerId = discordId(body.reviewerId);

    const row = await env.DB.prepare('SELECT app_id, name, version, description, author_discord_id, post_url FROM apps WHERE fingerprint = ?').bind(fingerprint)
        .first<{ app_id: string; name: string; version: string; description: string; author_discord_id: string | null; post_url: string | null }>();
    if (!row) return json(404, { error: '该指纹未登记' });

    // 先改登记再删包：/packages 先看登记，删包失败时旧对象也不会再被发出去，重新撤销一次就能删掉
    await env.DB.batch([
        env.DB.prepare(`UPDATE apps SET status = 'revoked', revoke_reason = ?, revoker_discord_id = ?, revoked_at = ? WHERE fingerprint = ?`)
            .bind(reason, revokerId, Date.now(), fingerprint),
        rebuildList(env.DB),
        rebuildCatalog(env.DB),
    ]);
    try {
        await env.PACKAGES.delete([packageKey(fingerprint), iconKey(fingerprint)]);
    } catch {
        return json(502, { error: '已撤销，但托管的 App 包删除失败，请再次撤销' });
    }
    return json(200, {
        fingerprint,
        appId: row.app_id,
        name: row.name,
        version: row.version,
        description: row.description,
        authorId: row.author_discord_id,
        postUrl: row.post_url,
    });
}

/**
 * 撤销一个作者名下所有还在过审状态的版本，封禁滥用的作者时用。
 * 一条 UPDATE 按作者改完、RETURNING 带回改了哪些，不先查指纹再拼 IN (...)：D1 一条语句最多绑 100 个参数。
 */
async function handleRevokeAuthor(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const authorId = discordId(body.authorId);
    const reason = revokeReason(body.reason);
    const revokerId = discordId(body.reviewerId);

    const [updated, removedShots] = await env.DB.batch([
        env.DB.prepare(`
            UPDATE apps SET status = 'revoked', revoke_reason = ?, revoker_discord_id = ?, revoked_at = ?
            WHERE author_discord_id = ? AND status = 'reviewed'
            RETURNING fingerprint, app_id AS appId, name, version, post_url AS postUrl
        `).bind(reason, revokerId, Date.now(), authorId),
        // 截图按作者整批删掉，别人引用的同一张图留着
        env.DB.prepare('DELETE FROM app_screenshots WHERE author_discord_id = ? RETURNING sha256').bind(authorId),
        rebuildList(env.DB),
        rebuildCatalog(env.DB),
    ]);
    const revoked = (updated?.results ?? []) as Array<{ fingerprint: string; appId: string; name: string; version: string; postUrl: string | null }>;
    revoked.sort((a, b) => a.appId.localeCompare(b.appId) || a.version.localeCompare(b.version));

    // 按「此人名下所有已撤销的版本」删托管文件，不只这次改到的：上次删失败留下的对象，再执行一次就能清掉
    const { results: stale } = await env.DB.prepare(`SELECT fingerprint FROM apps WHERE author_discord_id = ? AND status = 'revoked'`)
        .bind(authorId).all<{ fingerprint: string }>();
    const keys = stale.flatMap(row => [packageKey(row.fingerprint), iconKey(row.fingerprint)]);
    let cleanupFailed = false;
    try {
        for (let i = 0; i < keys.length; i += 1000) await env.PACKAGES.delete(keys.slice(i, i + 1000));
        // 截图的行这次已经删了，删对象失败时再执行一次找不回这些哈希；留下的对象没有行引用，/screenshots 也不会发
        await pruneScreenshots(env, returnedHashes(removedShots));
    } catch {
        cleanupFailed = true;
    }
    return json(200, { count: revoked.length, revoked, cleanupFailed });
}

/**
 * 作者同意或撤回在浏览页展示，按 App 标识 + 作者记，之后的新版本跟着算。
 * 机器人传来的 authorId 是点按钮或用命令的那个人；这个人没登记过这个标识就回 404，改不了别人的 App。
 * 在论坛发帖不算同意，两者分开记。
 */
async function handleSetConsent(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    if (typeof body.appId !== 'string' || !APP_ID.test(body.appId)) throw new BadRequest('appId 不合规');
    const appId = body.appId;
    const authorId = discordId(body.authorId);
    if (typeof body.public !== 'boolean') throw new BadRequest('public 应是 true 或 false');

    const latest = await latestVersion(env, appId, authorId);
    if (!latest) return json(404, { code: 'app_not_found', error: '未找到该作者登记的此 App' });
    await env.DB.batch([
        body.public
            ? env.DB.prepare('INSERT INTO app_consents (app_id, author_discord_id, consented_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
                .bind(appId, authorId, Date.now())
            : env.DB.prepare('DELETE FROM app_consents WHERE app_id = ? AND author_discord_id = ?').bind(appId, authorId),
        rebuildCatalog(env.DB),
    ]);
    // listed：现在目录里有没有它。同意了也可能没有：最新版本已被撤销（revoked），或者标识由别人先登记
    return json(200, { appId, name: latest.name, public: body.public, listed: await isListed(env, latest.fingerprint), revoked: latest.status !== 'reviewed' });
}

/** 作者开关「过审后自动发布到论坛」。这里只记设置，发帖由机器人在通过之后做；目录和名单里没有它，不用重拼。 */
async function handleSetAutoPublish(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const { appId, authorId } = ownerOf(body);
    if (typeof body.autoPublish !== 'boolean') throw new BadRequest('autoPublish 应是 true 或 false');
    const latest = await latestVersion(env, appId, authorId);
    if (!latest) return json(404, { code: 'app_not_found', error: '未找到该作者登记的此 App' });
    await env.DB.prepare(body.autoPublish
        ? 'INSERT INTO app_auto_publish (app_id, author_discord_id) VALUES (?, ?) ON CONFLICT DO NOTHING'
        : 'DELETE FROM app_auto_publish WHERE app_id = ? AND author_discord_id = ?').bind(appId, authorId).run();
    return json(200, { appId, name: latest.name, autoPublish: body.autoPublish });
}

// 每个包都要整个解开校验，一次少看几个，免得碰到 Worker 的 CPU 上限
const BACKFILL_PAGE = 3;

/**
 * 给旧版本补上后来才开始存的东西：图标，和目录里的权限清单、作者编号。一次看几个过审版本，
 * 都有的跳过；回 next 时带着它再调一次，next 为 null 就扫完了。
 * 重复跑没有副作用。
 */
async function handleBackfill(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const after = body.after === undefined || body.after === null ? '' : fingerprintOf(body.after);
    const { results } = await env.DB.prepare(`
        SELECT fingerprint, permissions FROM apps WHERE status = 'reviewed' AND fingerprint > ? ORDER BY fingerprint LIMIT ${BACKFILL_PAGE}
    `).bind(after).all<{ fingerprint: string; permissions: string | null }>();
    let stored = 0;
    let permissions = 0;
    const failed: string[] = [];
    for (const row of results) {
        const { fingerprint } = row;
        const hasIcon = Boolean(await env.PACKAGES.head(iconKey(fingerprint)));
        if (hasIcon && row.permissions !== null) continue;
        const object = await env.PACKAGES.get(packageKey(fingerprint));
        try {
            if (!object) throw new Error('missing package');
            const pkg = await readCustomAppPackage(await new Response(object.body).blob());
            if (!hasIcon && await storeIcon(env, fingerprint, pkg)) stored++;
            if (row.permissions === null) {
                await env.DB.prepare('UPDATE apps SET permissions = ?, required_permissions = ? WHERE fingerprint = ?')
                    .bind(JSON.stringify(pkg.manifest.permissions), JSON.stringify(pkg.manifest.requiredPermissions ?? []), fingerprint).run();
                permissions++;
            }
        } catch {
            failed.push(fingerprint);
        }
    }
    const next = results.length === BACKFILL_PAGE ? results[results.length - 1].fingerprint : null;
    await env.DB.batch([env.DB.prepare(`${ADD_AUTHORS} WHERE author_discord_id IS NOT NULL GROUP BY author_discord_id`), rebuildCatalog(env.DB)]);
    return json(200, { checked: results.length, stored, permissions, failed, next });
}

/** Discord 帖子地址：服务器 ID / 频道（帖子）ID，可再带一段消息 ID。 */
const POST_URL = /^https:\/\/discord\.com\/channels\/[0-9]{1,20}\/[0-9]{1,20}(?:\/[0-9]{1,20})?$/;

/**
 * 记下这个包在 Discord 论坛开的帖子。不动 public_listing：论坛发帖是作者在社区里分享，
 * 以后 App 内浏览页的公开展示要作者另外同意，是两回事。名单里不含帖子地址，不用重拼。
 */
async function handleSetPost(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const fingerprint = fingerprintOf(body.fingerprint);
    if (typeof body.postUrl !== 'string' || !POST_URL.test(body.postUrl)) throw new BadRequest('帖子地址应是 https://discord.com/channels/ 开头的链接');
    const postUrl = body.postUrl;
    const row = await env.DB.prepare('SELECT status FROM apps WHERE fingerprint = ?').bind(fingerprint).first<{ status: string }>();
    if (!row) return json(404, { error: '该指纹未登记' });
    await env.DB.prepare('UPDATE apps SET post_url = ? WHERE fingerprint = ?').bind(postUrl, fingerprint).run();
    return json(200, { fingerprint, postUrl, status: row.status });
}

/**
 * 事后改一个过审版本的敏感标签，整组替换。撤销了的不改：重新通过时会按那次给的标签重新登记。
 * 「无标 ↔ 带标」之间改动时，这个版本要换到另一个论坛频道发帖，原来的帖子地址不再对应，
 * 一并清空并在 clearedPostUrl 带回，机器人提示审核人去处理旧帖；同一边里改（如单标改双标）帖子照旧。
 */
async function handleSetFlags(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const fingerprint = fingerprintOf(body.fingerprint);
    const flags = contentFlagsOf(body.contentFlags);
    discordId(body.reviewerId);

    const row = await env.DB.prepare('SELECT app_id, name, version, status, content_flags, author_discord_id, post_url FROM apps WHERE fingerprint = ?')
        .bind(fingerprint).first<{ app_id: string; name: string; version: string; status: string; content_flags: string; author_discord_id: string | null; post_url: string | null }>();
    if (!row) return json(404, { error: '该指纹未登记' });
    if (row.status !== 'reviewed') return json(409, { error: '该版本的审核已撤销，无法修改标签' });

    const crossed = crossesFlagBoundary(row.content_flags, flags);
    const clearedPostUrl = crossed ? row.post_url : null;
    await env.DB.batch([
        env.DB.prepare(`UPDATE apps SET content_flags = ?, post_url = CASE WHEN ? THEN NULL ELSE post_url END WHERE fingerprint = ?`)
            .bind(JSON.stringify(flags), crossed ? 1 : 0, fingerprint),
        rebuildList(env.DB),
        rebuildCatalog(env.DB),
    ]);
    return json(200, {
        fingerprint,
        appId: row.app_id,
        name: row.name,
        version: row.version,
        authorId: row.author_discord_id,
        previousContentFlags: parseFlags(row.content_flags),
        contentFlags: flags,
        postUrl: crossed ? null : row.post_url,
        clearedPostUrl,
    });
}

// ─── 作者自己改截图、简介，删除 App ───

/** 作者自己操作时的 App 标识和作者：机器人传来的 authorId 是用命令、点按钮的那个人。 */
function ownerOf(body: Record<string, unknown>): { appId: string; authorId: string } {
    if (typeof body.appId !== 'string' || !APP_ID.test(body.appId)) throw new BadRequest('appId 不合规');
    return { appId: body.appId, authorId: discordId(body.authorId) };
}

interface LatestVersion {
    fingerprint: string; name: string; version: string; author: string; description: string; status: string; content_flags: string;
}

/** 这个作者登记过的这个 App 的最新版本，简介按作者改过的算。 */
const latestVersion = (env: Env, appId: string, authorId: string) => env.DB.prepare(`
    SELECT fingerprint, name, version, author, ${effectiveDescription('apps')} AS description, status, content_flags FROM apps
    WHERE app_id = ? AND author_discord_id = ? ORDER BY approved_at DESC, fingerprint LIMIT 1
`).bind(appId, authorId).first<LatestVersion>();

/** 改截图、简介的前提：这个人登记过这个标识（别人改不了），最新版本没被撤销。不满足时返回要回给机器人的响应。 */
async function editableVersion(env: Env, appId: string, authorId: string, what: string): Promise<LatestVersion | Response> {
    const latest = await latestVersion(env, appId, authorId);
    if (!latest) return json(404, { code: 'app_not_found', error: '未找到该作者登记的此 App' });
    if (latest.status !== 'reviewed') return json(409, { code: 'app_revoked', error: `该 App 最新版本的审核已撤销，无法${what}` });
    return latest;
}

/** 截图、简介生效后回给机器人的：最新版本和当前生效的简介、截图、标签、帖子，机器人按它重拼论坛首楼。 */
async function editedAppInfo(env: Env, appId: string, authorId: string): Promise<Response> {
    const latest = (await latestVersion(env, appId, authorId))!;
    const post = await env.DB.prepare(`
        SELECT post_url FROM apps WHERE app_id = ? AND author_discord_id = ? AND post_url IS NOT NULL ORDER BY approved_at DESC LIMIT 1
    `).bind(appId, authorId).first<{ post_url: string }>();
    return json(200, {
        appId,
        name: latest.name,
        version: latest.version,
        author: latest.author,
        description: latest.description,
        fingerprint: latest.fingerprint,
        // 机器人重拼论坛首楼时要带上内容提示
        contentFlags: parseFlags(latest.content_flags),
        authorDiscordId: authorId,
        postUrl: post?.post_url ?? null,
        screenshots: await currentScreenshots(env, appId, authorId),
    });
}

/**
 * 作者在送审之外单独更新截图：整组替换，归属取这个作者登记过的这个 App 的最新版本。
 * apply 为 false 只校验（机器人先校验，再把图贴进审核频道等人点通过）；为 true 才存 R2、写登记。
 * 审核人只校验格式不落库，表里没有这一列。
 */
async function handleScreenshots(request: Request, env: Env, deps: Deps): Promise<Response> {
    const body = await readJson(request);
    const { appId, authorId } = ownerOf(body);
    const files = await filesOf(body, 'screenshots', env, deps);
    if (files instanceof Response) return files;
    if (files.screenshots === 0) throw new BadRequest('至少需要一张截图');
    if (typeof body.apply !== 'boolean') throw new BadRequest('apply 应是 true 或 false');
    if (body.apply) discordId(body.reviewerId);

    const latest = await editableVersion(env, appId, authorId, '更新截图');
    if (latest instanceof Response) return latest;

    const shots = await fetchScreenshots(files);
    if (shots instanceof Response) return shots;
    const changed = await settleUpload(env, files, shots.map(shot => shot.sha256), !body.apply);
    if (changed) return changed;
    if (!body.apply) {
        return json(200, { appId, name: latest.name, count: shots.length, ...(files.upload ? { upload: uploadInfo(files.upload, null, shots) } : {}) });
    }

    try {
        await storeScreenshots(env, shots);
    } catch {
        await pruneScreenshots(env, shots.map(shot => shot.sha256)).catch(() => undefined);
        return json(500, { error: '截图保存失败，请重试' });
    }
    let results: Awaited<ReturnType<Database['batch']>>;
    try {
        results = await env.DB.batch([...replaceScreenshots(env.DB, appId, authorId, shots), rebuildCatalog(env.DB)]);
    } catch {
        await pruneScreenshots(env, shots.map(shot => shot.sha256)).catch(() => undefined);
        return json(500, { error: '登记失败，请重试' });
    }
    await pruneScreenshots(env, returnedHashes(results[0])).catch(() => undefined);
    return editedAppInfo(env, appId, authorId);
}

/**
 * 作者在论坛帖子里改简介，和单独更新截图同一套：apply 为 false 只校验，回现在生效的简介给审核消息做新旧对照；
 * 审核人点通过时 apply 为 true，写进 app_descriptions 并重拼目录。新版本通过时这一行删掉，见 0005_descriptions.sql。
 */
async function handleDescription(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const { appId, authorId } = ownerOf(body);
    const description = descriptionOf(body.description);
    if (typeof body.apply !== 'boolean') throw new BadRequest('apply 应是 true 或 false');
    if (body.apply) discordId(body.reviewerId);

    const latest = await editableVersion(env, appId, authorId, '修改简介');
    if (latest instanceof Response) return latest;
    if (!body.apply) return json(200, { appId, name: latest.name, description: latest.description });

    await env.DB.batch([
        env.DB.prepare(`
            INSERT INTO app_descriptions (app_id, author_discord_id, description, updated_at) VALUES (?, ?, ?, ?)
            ON CONFLICT (app_id, author_discord_id) DO UPDATE SET description = excluded.description, updated_at = excluded.updated_at
        `).bind(appId, authorId, description, Date.now()),
        rebuildCatalog(env.DB),
    ]);
    return editedAppInfo(env, appId, authorId);
}

const AUTHOR_DELETED_REASON = '作者已删除此应用';

/**
 * 作者删除自己的 App：这个作者名下这个标识所有还在过审状态的版本改成撤销（原因写「作者已删除此应用」，
 * 装了的人打开时看到撤销提示，可以导出数据），同时删掉截图、同意展示、改过的简介和更新内容，重拼名单和目录；
 * 再删托管的包、图标和没人再用的截图。登记行留着（名字、版本、代码指纹），举报和查询还对得上。
 * 之前已被审核人撤销的版本保留原来的撤销原因，所以另记 deleted_at，作者的列表按它判断删没删。删文件按这个 App 名下所有版本删，上次没删干净的再删一次就清掉。
 */
async function handleDeleteApp(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const { appId, authorId } = ownerOf(body);

    const { results: versions } = await env.DB.prepare(`
        SELECT fingerprint, name, post_url FROM apps WHERE app_id = ? AND author_discord_id = ? ORDER BY approved_at DESC, fingerprint
    `).bind(appId, authorId).all<{ fingerprint: string; name: string; post_url: string | null }>();
    if (versions.length === 0) return json(404, { code: 'app_not_found', error: '未找到该作者登记的此 App' });

    const owned = (query: string) => env.DB.prepare(query).bind(appId, authorId);
    const [updated, removedShots] = await env.DB.batch([
        env.DB.prepare(`
            UPDATE apps SET status = 'revoked', revoke_reason = ?, revoker_discord_id = ?, revoked_at = ?
            WHERE app_id = ? AND author_discord_id = ? AND status = 'reviewed' RETURNING fingerprint
        `).bind(AUTHOR_DELETED_REASON, authorId, Date.now(), appId, authorId),
        owned('DELETE FROM app_screenshots WHERE app_id = ? AND author_discord_id = ? RETURNING sha256'),
        owned('DELETE FROM app_consents WHERE app_id = ? AND author_discord_id = ?'),
        owned('DELETE FROM app_descriptions WHERE app_id = ? AND author_discord_id = ?'),
        owned('DELETE FROM app_auto_publish WHERE app_id = ? AND author_discord_id = ?'),
        env.DB.prepare('UPDATE apps SET update_notes = NULL, deleted_at = ? WHERE app_id = ? AND author_discord_id = ?').bind(Date.now(), appId, authorId),
        rebuildList(env.DB),
        rebuildCatalog(env.DB),
    ]);

    const keys = versions.flatMap(row => [packageKey(row.fingerprint), iconKey(row.fingerprint)]);
    let cleanupFailed = false;
    try {
        for (let i = 0; i < keys.length; i += 1000) await env.PACKAGES.delete(keys.slice(i, i + 1000));
        await pruneScreenshots(env, returnedHashes(removedShots));
    } catch {
        cleanupFailed = true;
    }
    return json(200, {
        appId,
        name: versions[0].name,
        count: (updated?.results ?? []).length,
        // 这个 App 在论坛开过的帖子（两个论坛各可能有一个），机器人把它们的首楼换成删除说明
        postUrls: [...new Set(versions.map(row => row.post_url).filter((url): url is string => url !== null))],
        cleanupFailed,
    });
}

/**
 * 按指纹、代码指纹或 app id 查（q）；按论坛帖子地址查（post，作者在帖子里用命令时找是哪个 App）；
 * 或者列一个作者名下的 App（author，管理面板用）：每个只回最新版本，作者自己删掉的不列，最多 25 个（Discord 下拉框的上限）。
 */
async function handleLookup(url: URL, env: Env): Promise<Response> {
    const post = url.searchParams.get('post');
    const author = url.searchParams.get('author');
    let limit = 20;
    let where = 'fingerprint = ?1 OR code_sha256 = ?1 OR app_id = ?1';
    let arg: string;
    if (post !== null) {
        if (!POST_URL.test(post)) throw new BadRequest('post 应是 https://discord.com/channels/ 开头的帖子地址');
        where = 'post_url = ?1';
        arg = post;
    } else if (author !== null) {
        // 有 deleted_at 之前删掉的，只能按撤销原因认
        where = `author_discord_id = ?1 AND deleted_at IS NULL AND revoke_reason IS NOT '${AUTHOR_DELETED_REASON}' AND fingerprint = (
            SELECT latest.fingerprint FROM apps latest WHERE latest.app_id = apps.app_id AND latest.author_discord_id = ?1
            ORDER BY latest.approved_at DESC, latest.fingerprint LIMIT 1)`;
        arg = discordId(author);
        limit = 25;
    } else {
        arg = (url.searchParams.get('q') ?? '').trim().toLowerCase();
        // 指纹和代码 SHA-256 都是 64 位十六进制，app id 另有格式；别的一律不查
        if (!FINGERPRINT_PATTERN.test(arg) && !APP_ID.test(arg)) throw new BadRequest('q 应是指纹、代码 SHA-256 或 app id');
    }
    const { results } = await env.DB.prepare(`
        SELECT fingerprint, app_id AS appId, name, version, author, ${effectiveDescription('apps')} AS description, code_sha256 AS codeSha256, zip_bytes AS zipBytes,
               status, content_flags AS contentFlags, revoke_reason AS revokeReason, post_url AS postUrl, author_discord_id AS authorDiscordId,
               reviewer_discord_id AS reviewerDiscordId, revoker_discord_id AS revokerDiscordId,
               EXISTS (SELECT 1 FROM app_consents c WHERE c.app_id = apps.app_id AND c.author_discord_id = apps.author_discord_id) AS publicListing,
               ${LISTED.replace('?1', 'apps.fingerprint')} AS listed,
               EXISTS (SELECT 1 FROM app_auto_publish p WHERE p.app_id = apps.app_id AND p.author_discord_id = apps.author_discord_id) AS autoPublish,
               approved_at AS approvedAt, revoked_at AS revokedAt,
               COALESCE(update_notes, (SELECT s.notes FROM submissions s
                WHERE s.fingerprint = apps.fingerprint AND s.author_discord_id = apps.author_discord_id AND s.decision = 'approved' AND s.notes IS NOT NULL
                ORDER BY s.created_at DESC LIMIT 1)) AS updateNotes,
               (SELECT json_group_array(sha256) FROM (
                   SELECT sha256 FROM app_screenshots s
                   WHERE s.app_id = apps.app_id AND s.author_discord_id = apps.author_discord_id ORDER BY s.position)) AS screenshots
        FROM apps WHERE ${where}
        ORDER BY approved_at DESC LIMIT ${limit}
    `).bind(arg).all<{ screenshots: string; contentFlags: string }>();
    // 子查询和 content_flags 出来的都是 JSON 文本
    return json(200, { results: results.map(row => ({
        ...row, contentFlags: parseFlags(row.contentFlags), screenshots: JSON.parse(row.screenshots) as string[],
    })) });
}

// ─── 送审记录 ───

const SUBMISSION_KINDS = ['package', 'screenshots', 'description'];
const SUBMISSION_DECISIONS = ['approved', 'rejected'];
const SUBMISSION_KEEP_DAYS = 90;
/** 每天的送审次数按北京时间切日。 */
const BEIJING_OFFSET_MS = 8 * 3_600_000;

const SUBMISSION_COLUMNS = 'kind, app_id AS appId, name, version, notes, decision, upload_id AS uploadId';

/** 可空的短文字：名字、版本、更新内容。都是作者写的，只当文本存。 */
function optionalText(value: unknown, maxLength: number): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || [...value].length > maxLength) throw new BadRequest('送审记录中的文字不合规');
    return value;
}

/** message、upload：这条送审的记录（按审核消息或上传凭单找），没有是 null。author：这个人今天（北京时间）送了几个包，更新截图、改简介不算。 */
async function handleSubmissionState(url: URL, env: Env): Promise<Response> {
    const message = url.searchParams.get('message');
    const upload = url.searchParams.get('upload');
    const author = url.searchParams.get('author');
    const dayStart = Math.floor((Date.now() + BEIJING_OFFSET_MS) / DAY_MS) * DAY_MS - BEIJING_OFFSET_MS;
    return json(200, {
        submission: message !== null
            ? await env.DB.prepare(`SELECT ${SUBMISSION_COLUMNS} FROM submissions WHERE message_id = ?`).bind(discordId(message)).first()
            : upload !== null ? await env.DB.prepare(`SELECT ${SUBMISSION_COLUMNS} FROM submissions WHERE upload_id = ? AND author_discord_id = ?`).bind(upload, author).first() : null,
        today: author === null ? 0 : (await env.DB.prepare(`
            SELECT COUNT(*) AS n FROM submissions WHERE author_discord_id = ? AND created_at >= ? AND kind = 'package'
        `).bind(discordId(author), dayStart).first<{ n: number }>())!.n,
    });
}

/**
 * 记一条已经转到审核频道的送审。送的是包时，这个作者同一个 App 还没审的旧包一并标成失效，消息 ID 在 superseded 带回。
 * keep 是机器人正在处理的消息（审核人刚点了通过），不标。
 * 消息发出后没登记上、审核人先处理了的，那条只有结果没有作者：补登记时把作者等填上，结果不动。
 */
async function handleSubmissionAdd(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const messageId = discordId(body.messageId);
    const { appId, authorId } = ownerOf(body);
    if (typeof body.kind !== 'string' || !SUBMISSION_KINDS.includes(body.kind)) throw new BadRequest('kind 不合规');
    const fingerprint = body.fingerprint === undefined || body.fingerprint === null ? null : fingerprintOf(body.fingerprint);
    const keep = Array.isArray(body.keep) ? body.keep.map(discordId) : [];
    const [, superseded] = await env.DB.batch([
        env.DB.prepare(`
            INSERT INTO submissions (message_id, kind, author_discord_id, app_id, name, version, fingerprint, notes, created_at, upload_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (message_id) DO UPDATE SET kind = excluded.kind, author_discord_id = excluded.author_discord_id, app_id = excluded.app_id,
                name = excluded.name, version = excluded.version, fingerprint = excluded.fingerprint, notes = excluded.notes, upload_id = excluded.upload_id
                WHERE submissions.author_discord_id IS NULL
        `).bind(messageId, body.kind, authorId, appId, optionalText(body.name, 100), optionalText(body.version, 100), fingerprint,
            optionalText(body.notes, 500), Date.now(), optionalText(body.uploadId, 32)),
        ...(body.kind === 'package' ? [env.DB.prepare(`
            UPDATE submissions SET decision = 'superseded', decided_at = ?
            WHERE author_discord_id = ? AND app_id = ? AND kind = 'package' AND decision IS NULL
              AND message_id NOT IN (SELECT value FROM json_each(?))
            RETURNING message_id AS messageId
        `).bind(Date.now(), authorId, appId, JSON.stringify([...keep, messageId]))] : []),
    ]);
    return json(200, { superseded: ((superseded?.results ?? []) as Array<{ messageId: string }>).map(row => row.messageId) });
}

/** 记下处理结果，和给作者看的话（note：退回原因或通过时的附言）。同一条只有第一次生效，claimed 说明是不是这一次；没有记录的消息也能认领。 */
async function handleSubmissionDecide(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const messageId = discordId(body.messageId);
    if (typeof body.decision !== 'string' || !SUBMISSION_DECISIONS.includes(body.decision)) throw new BadRequest('decision 不合规');
    const now = Date.now();
    const submission = await env.DB.prepare(`
        INSERT INTO submissions (message_id, decision, created_at, decided_at, review_note) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (message_id) DO UPDATE SET decision = excluded.decision, decided_at = excluded.decided_at, review_note = excluded.review_note
            WHERE submissions.decision IS NULL
        RETURNING ${SUBMISSION_COLUMNS}
    `).bind(messageId, body.decision, now, now, optionalText(body.note, 500)).first();
    return json(200, { claimed: submission !== null, submission });
}

/** 一个作者最近的送审，新的在前，应用里「我的送审」用。 */
async function handleSubmissionHistory(url: URL, env: Env): Promise<Response> {
    const { results } = await env.DB.prepare(`
        SELECT message_id AS id, kind, app_id AS appId, name, version, fingerprint, COALESCE(decision, 'pending') AS status,
               review_note AS note, notes AS text, created_at AS createdAt, decided_at AS decidedAt
        FROM submissions WHERE author_discord_id = ? ORDER BY created_at DESC LIMIT 20
    `).bind(discordId(url.searchParams.get('author'))).all();
    return json(200, { submissions: results });
}

/** 一个人一天最多要多少张上传凭单：送审另有次数限制，这个只防有人拿它往存储里堆东西。 */
const UPLOADS_PER_DAY = 40;

/** 发一张上传凭单，作者凭它把文件直接传到这个 Worker，不经过中转机。 */
async function handleUploadCreate(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const authorId = discordId(body.authorId);
    const { kind, screenshots } = body;
    if (kind !== 'package' && kind !== 'screenshots') throw new BadRequest('kind 不合规');
    if (!Number.isInteger(screenshots) || (screenshots as number) < (kind === 'package' ? 0 : 1) || (screenshots as number) > SCREENSHOT_MAX_COUNT) {
        throw new BadRequest(`截图最多 ${SCREENSHOT_MAX_COUNT} 张`);
    }
    const now = Date.now();
    const id = randomId();
    // 查次数和发凭单放在一条语句里，同时来的请求不会一起越过上限
    const row = await env.DB.prepare(`
        INSERT INTO uploads (id, view_key, author_discord_id, kind, screenshots, created_at)
        SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM uploads WHERE author_discord_id = ? AND created_at >= ?) < ${UPLOADS_PER_DAY}
        RETURNING id
    `).bind(id, randomId(), authorId, kind, screenshots, now, authorId, now - DAY_MS).first();
    if (!row) return json(429, { code: 'rate_limited', error: '上传次数过多，请明天再试' });
    return json(200, { uploadId: id, expiresAt: now + UPLOAD_TTL_MS });
}

/** 送审凭证是谁的；失效、过期都是 null。end 为 true 时顺便作废（退出登录）。 */
async function handleSession(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const hash = await sha256Hex(typeof body.credential === 'string' ? body.credential : '');
    const row = await env.DB.prepare(body.end === true
        ? 'DELETE FROM sessions WHERE token_hash = ? RETURNING discord_id, expires_at'
        : 'SELECT discord_id, expires_at FROM sessions WHERE token_hash = ?').bind(hash).first<{ discord_id: string; expires_at: number }>();
    return json(200, { authorId: row && row.expires_at > Date.now() ? row.discord_id : null });
}

/** 定时任务：处理过的送审记录到期删掉。没处理的留着，审核人隔多久点按钮都要认得出来。 */
export async function pruneSubmissions(env: Env): Promise<void> {
    await env.DB.prepare('DELETE FROM submissions WHERE decision IS NOT NULL AND created_at < ?')
        .bind(Date.now() - SUBMISSION_KEEP_DAYS * DAY_MS).run();
}

async function handleAdmin(request: Request, url: URL, env: Env, deps: Deps): Promise<Response> {
    if (!env.ADMIN_TOKEN) return json(503, { error: 'not configured' });
    const given = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
    if (!(await tokenMatches(given, env.ADMIN_TOKEN))) return json(401, { error: 'unauthorized' });

    const routes: Record<string, [string, () => Promise<Response>]> = {
        '/admin/inspect': ['POST', () => handleInspect(request, env, deps)],
        '/admin/approve': ['POST', () => handleApprove(request, env, deps)],
        '/admin/revoke': ['POST', () => handleRevoke(request, env)],
        '/admin/revoke-author': ['POST', () => handleRevokeAuthor(request, env)],
        '/admin/set-consent': ['POST', () => handleSetConsent(request, env)],
        '/admin/set-auto-publish': ['POST', () => handleSetAutoPublish(request, env)],
        '/admin/backfill': ['POST', () => handleBackfill(request, env)],
        '/admin/set-post': ['POST', () => handleSetPost(request, env)],
        '/admin/set-flags': ['POST', () => handleSetFlags(request, env)],
        '/admin/screenshots': ['POST', () => handleScreenshots(request, env, deps)],
        '/admin/description': ['POST', () => handleDescription(request, env)],
        '/admin/delete-app': ['POST', () => handleDeleteApp(request, env)],
        '/admin/submissions': ['GET', () => handleSubmissionState(url, env)],
        '/admin/submissions/history': ['GET', () => handleSubmissionHistory(url, env)],
        '/admin/uploads/create': ['POST', () => handleUploadCreate(request, env)],
        '/admin/session': ['POST', () => handleSession(request, env)],
        '/admin/submissions/add': ['POST', () => handleSubmissionAdd(request, env)],
        '/admin/submissions/decide': ['POST', () => handleSubmissionDecide(request, env)],
        '/admin/lookup': ['GET', () => handleLookup(url, env)],
    };
    const route = routes[url.pathname];
    if (!route) return json(404, { error: 'not found' });
    if (request.method !== route[0]) return json(405, { error: 'method not allowed' });
    try {
        return await route[1]();
    } catch (error) {
        if (error instanceof BadRequest) return json(400, { error: error.message });
        // 机器人只认 JSON 的 error，存储出错也照这个形状回
        return json(500, { error: '存储出错，请重试' });
    }
}

// ─── 入口 ───

export async function handleRequest(request: Request, env: Env, deps: Deps): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/admin/')) return handleAdmin(request, url, env, deps);
    const submit = await handleSubmitRequest(request, url, env, deps);
    if (submit) return submit;

    const packageMatch = PACKAGE_PATH.exec(url.pathname);
    const iconMatch = ICON_PATH.exec(url.pathname);
    const screenshotMatch = SCREENSHOT_PATH.exec(url.pathname);
    if (url.pathname !== '/list' && url.pathname !== '/catalog' && !packageMatch && !iconMatch && !screenshotMatch) {
        return new Response('not found', { status: 404, headers: PUBLIC_HEADERS });
    }
    if (request.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: { ...PUBLIC_HEADERS, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400' },
        });
    }
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405, headers: { ...PUBLIC_HEADERS, allow: 'GET, OPTIONS' } });
    if (packageMatch) return handlePackage(packageMatch[1], env);
    if (iconMatch) return handleIcon(iconMatch[1], env);
    if (screenshotMatch) return handleScreenshot(screenshotMatch[1], env);
    return url.pathname === '/catalog' ? handlePrebuilt(request, env, 'catalog', EMPTY_CATALOG) : handlePrebuilt(request, env, 'review_list', EMPTY_LIST);
}

export default {
    // fetch 要包一层：把全局 fetch 挂到对象上再调用，Workers 会报 Illegal invocation。
    fetch: (request: Request, env: Env) => handleRequest(request, env, { fetch: (url, init) => fetch(url, init) }),
    scheduled: async (_event: unknown, env: Env) => {
        await pruneSubmissions(env);
        await pruneSubmitData(env); // 上传的文件跟着送审记录走，要排在后面
    },
};
