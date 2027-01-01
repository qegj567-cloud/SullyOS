// SullyOS 自定义 App 审核库：发布过审名单和应用市场的目录、托管过审的包和图标，供审核机器人通过和撤销。
// 设计见 docs/custom-apps.md「审核后端」；指纹和名单格式在 utils/customApps/review.ts，客户端共用同一份。
// 请求里的文字一律当不可信输入，包里的文字（名字、作者、简介）也是。
// 线上关着 Workers Logs，console 只在 `wrangler tail` 排查时看得到；只写做什么时失败和原因，不写账号、文字内容和凭据。

import { PACKAGE_MAX_BYTES } from '../../../utils/customApps/limits';
import { readCustomAppPackage, sniffImageMime } from '../../../utils/customApps/package';
import { iconFile } from '../../../utils/customApps/packageExport';
import type { CustomAppPackage } from '../../../utils/customApps/types';
import {
    CUSTOM_APP_CONTENT_FLAGS, FINGERPRINT_PATTERN, REVOKE_REASON_MAX_LENGTH, customAppFingerprint, normalizeCustomAppContentFlags,
    type CustomAppContentFlag,
} from '../../../utils/customApps/review';
import {
    DAY_MS, SCREENSHOT_MAX_BYTES, SCREENSHOT_MAX_COUNT, SCREENSHOT_TYPES, readLimited, sha256Hex,
    type Database, type Deps, type Env, type Statement,
} from './common';
import { canonicalPackage } from './canonical';
import { SESSION_TTL_MS, UPLOAD_TTL_MS, handleSubmitRequest, pruneSubmitData, randomId, uploadKey } from './submit';

// ─── 名单 ───

// 格式同 utils/customApps/review.ts 的 CustomAppReviewList
const EMPTY_LIST = { v: 1, reviewed: [], restricted: {}, revoked: {}, owners: {} };

/**
 * 按登记表重拼公开名单，整份写进 review_list 那一行。总是和改登记的语句放进同一个 batch：
 * D1 的 batch 是一个事务，任何一句失败整批不生效，不会出现「登记改了、名单没跟上」。
 * 子查询的结果会丢掉 JSON 标记，要再套一层 json()，否则会被当成字符串嵌进去。
 *
 * 带敏感标签的过审版本不进 reviewed，单放进 restricted（指纹 → 标签数组）：旧客户端只认 reviewed，
 * 对它们来说这些版本就是没过审，已发出的 iOS 安装包也装不上、跑不起来。
 *
 * owners 是指纹 → 归属编号，客户端更新 App 时用它认新旧两版是不是同一位作者的，决定授权能不能自动沿用。
 * 编号取这个「App 标识 + 作者」名下最小的指纹，不用目录里的 authorKey：名单含没同意展示的版本，还写着敏感标签，
 * 用全局的作者编号，别人就能看出应用市场里的某位作者还有哪些没公开的 App。已撤销的也列，换了作者的包才认得出来。
 *
 * shortcut: 整份名单放在 D1 的一行里，单行上限 2 MB。过审的指纹连同归属每条约 200 字节（约一万条），
 * 撤销的一条带原因最多约 1.7 KB（约一千一百条）。接近上限之前，改成把名单写进 R2 的一个对象（/list 仍是一次读），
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
        'revoked', json((SELECT json_group_object(fingerprint, revoke_reason) FROM apps WHERE status = 'revoked')),
        'owners', json((SELECT json_group_object(fingerprint, owner) FROM (
            SELECT fingerprint, MIN(fingerprint) OVER (PARTITION BY app_id, author_discord_id) AS owner
            FROM apps WHERE author_discord_id IS NOT NULL ORDER BY fingerprint)))
    ), 1)
    ON CONFLICT (id) DO UPDATE SET body = excluded.body, version = review_list.version + 1
`);

/**
 * 一条过审登记现在为什么没列在应用市场里，列着的是 NULL。拼目录、回给作者和机器人的都是它，「列什么」的条件只写这一处：
 *   revoked  审核已撤销
 *   off      作者没有开启展示（没登记作者的版本没有人能开启，也是它）
 *   taken    标识由别的作者先登记。同一个标识只列最早登记的那位：客户端按标识认「已安装 / 更新」，
 *            两位作者并列会让人把别人的包装到原 App 的数据上
 *   outdated 同一位作者有更新的版本。每份同意只列最新通过的那个；它被撤销，说明这个 App 或作者出了问题，不退回去展示更早的
 * alias 是 apps 行在这条查询里的别名。
 */
const unlistedReason = (alias: string) => `(CASE
    WHEN ${alias}.status != 'reviewed' THEN 'revoked'
    WHEN NOT EXISTS (SELECT 1 FROM app_consents c WHERE c.app_id = ${alias}.app_id AND c.author_discord_id = ${alias}.author_discord_id) THEN 'off'
    WHEN ${alias}.author_discord_id != (
        SELECT first.author_discord_id FROM apps first WHERE first.app_id = ${alias}.app_id AND first.author_discord_id IS NOT NULL
        ORDER BY first.approved_at ASC, first.fingerprint LIMIT 1) THEN 'taken'
    WHEN ${alias}.fingerprint != (
        SELECT latest.fingerprint FROM apps latest WHERE latest.app_id = ${alias}.app_id AND latest.author_discord_id = ${alias}.author_discord_id
        ORDER BY latest.approved_at DESC, latest.fingerprint LIMIT 1) THEN 'outdated'
    END)`;

/**
 * 重拼应用市场的目录，整份写进 catalog 那一行；和 rebuildList 一样，总跟改登记、改同意的语句放进同一个 batch。
 * 列哪些见 unlistedReason。截图跟着「App 标识 + 作者」走，按 position 排成哈希数组。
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
    WITH listed AS (SELECT a.* FROM apps a WHERE ${unlistedReason('a')} IS NULL)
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

/** 包里的原始图标，应用市场用。只发过审状态的：撤销时先改登记再删图标，删失败留下的也不会再发出去。 */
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
 * 截图，应用市场和论坛帖子用。只发还有人引用、且那组（App 标识 + 作者）名下还有过审版本的：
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

/** 存包里的图标（readCustomAppPackage 已按文件头核对过格式，读成了 data URL），返回格式；包里没有图标返回 null。 */
async function storeIcon(env: Env, key: string, pkg: CustomAppPackage): Promise<string | null> {
    const icon = iconFile(pkg.icon);
    if (!icon) return null;
    const contentType = /^data:([^;]+)/.exec(pkg.icon)![1];
    await env.PACKAGES.put(key, icon.bytes, { httpMetadata: { contentType } });
    return contentType;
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

/** 一次送审的文件：Discord 的附件，或存在上传凭单名下的一组。 */
interface Files {
    package: () => Promise<Bytes | Response>;
    /** 排第 index 张的截图。 */
    screenshot: (index: number, limit: DownloadLimit) => Promise<Bytes | Response>;
    screenshots: number;
    upload: Upload | null;
}

interface Upload { id: string; screenshots: number }

/**
 * 带 uploadId 的取凭单名下的那组，要求是这个作者自己的；否则取 attachmentUrl、screenshotUrls 两处 Discord 附件。
 * 待审的文件最多放到送审记录清掉为止，取不到回 404，机器人据此让作者重新上传。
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
        SELECT id, screenshots FROM uploads u
        WHERE id = ? AND author_discord_id = ? AND kind = ? AND (created_at >= ? OR EXISTS (SELECT 1 FROM submissions s WHERE s.upload_id = u.id))
    `).bind(body.uploadId, discordId(body.authorId), kind, Date.now() - UPLOAD_TTL_MS).first<Upload>() : null;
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

const UPLOAD_CHANGED = '提交的内容与上次不一致，请重新上传';

const NOT_REVIEWED_FILES = '无法确认存放的文件与审核时一致，请退回并联系作者重新送审';

/**
 * 核对凭单名下的这组文件就是审过的那组。提交时（lock）记下各文件的哈希（包按规范包算，见 canonical.ts），从此不能再传；
 * 审核人点通过时重算一遍，对不上就不放行：作者可能赶在锁定的瞬间又传了一份。
 * 单独换截图走 Discord 附件的没有凭单，附件不会变，不用核对。
 */
async function settleUpload(env: Env, uploadId: string | null, hashes: string[], lock: boolean): Promise<Response | null> {
    if (!uploadId) return null;
    const text = JSON.stringify(hashes);
    if (lock) await env.DB.prepare('UPDATE uploads SET files = ? WHERE id = ? AND files IS NULL').bind(text, uploadId).run();
    const row = await env.DB.prepare('SELECT files FROM uploads WHERE id = ?').bind(uploadId).first<{ files: string | null }>();
    return row?.files === text ? null : json(409, { code: 'upload_changed', error: lock ? UPLOAD_CHANGED : NOT_REVIEWED_FILES });
}

/** 给机器人转到审核频道用的：文件在哪看、多大。地址里的编号不给作者。取的是送审记录认的那组：同一份内容重新传过的，认第一次那组。 */
const uploadInfo = async (env: Env, submission: Submission, packageBytes: number | null, shots: Screenshot[]) => ({
    view: `/uploads/view/${(await env.DB.prepare('SELECT view_key FROM uploads WHERE id = ?').bind(submission.uploadId).first<{ view_key: string }>())!.view_key}`,
    packageBytes,
    screenshots: shots.map(shot => ({ bytes: shot.bytes.byteLength, contentType: shot.contentType })),
});

/**
 * 取作者送审的包，校验、算指纹，打成规范包。不合规时返回要回给机器人的响应。
 *
 * 之后只用规范包：审核频道里的附件和下载地址、过审后托管的都是它，作者交来的 zip 不往外发。zip 里可以放几个名字不同、
 * 规整后相同的条目（app.js 和 assets/../app.js，或者用扩展字段改名），各种解压工具取到的不是同一个，
 * 转发原包的话，审核人解压看到的和用户装到的可以是两份代码。
 */
async function fetchPackage(files: Files) {
    const downloaded = await files.package();
    if (downloaded instanceof Response) return downloaded;
    let canonical: Awaited<ReturnType<typeof canonicalPackage>>;
    try {
        canonical = await canonicalPackage(downloaded);
    } catch (error) {
        // 抛出的是给用户看的中文原因，机器人原样转给审核人
        return json(422, { error: error instanceof Error ? error.message : 'App 包不合规' });
    }
    // 图标在规范包里不压缩，可能比原包大一点；超过上限的话用户那边读不回来
    if (canonical.packed.byteLength > PACKAGE_MAX_BYTES) return json(413, { error: PACKAGE_DOWNLOAD.tooLarge });
    return { ...canonical, fingerprint: await customAppFingerprint(canonical.pkg) };
}

/** 送审时从包里读出来、通过时要用的，记在上传凭单上。icon 是图标的格式，本体和规范包放在一起。 */
interface PackageInfo { fingerprint: string; manifest: CustomAppPackage['manifest']; codeSha256: string; icon: string | null }

/**
 * 把规范包和读出来的内容存在凭单名下。通过时只核对规范包的哈希、照着这份登记，不再解包：
 * 审核人常常一次通过一批，每个都重新解包会把 Workers 免费版的 CPU 额度用完，后面的连小包也回 503。
 */
export async function stagePackage(env: Env, uploadId: string, { packed, pkg, fingerprint }: { packed: Bytes; pkg: CustomAppPackage; fingerprint: string }): Promise<void> {
    await env.PACKAGES.put(uploadKey(uploadId, 'package'), packed, { httpMetadata: { contentType: 'application/zip' } });
    const info: PackageInfo = {
        fingerprint, manifest: pkg.manifest, codeSha256: await sha256Hex(pkg.code), icon: await storeIcon(env, uploadKey(uploadId, 'icon'), pkg),
    };
    await env.DB.prepare('UPDATE uploads SET package_info = ? WHERE id = ?').bind(JSON.stringify(info), uploadId).run();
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
 * 作者在这条送审之后又交过、而且已经通过的那一种修改（占三个参数：作者、App、这条的送审时间）。
 * 写进让送审生效的那个批次里判断，不先查再写：处理到一半时别的审核人可能刚好通过了更晚的那条。
 */
const laterApproved = (kind: SubmissionKind) => `EXISTS (SELECT 1 FROM submissions later
    WHERE later.author_discord_id = ? AND later.app_id = ? AND later.created_at > ? AND later.kind = '${kind}' AND later.decision = 'approved')`;
const laterThan = ({ authorId, appId, createdAt }: Submission) => [authorId, appId, createdAt] as const;

/**
 * 整组替换某个 App + 作者的截图：删旧行（RETURNING 带回换下来的哈希）再按顺序插新行。作者之后换过图、已经通过的不动。
 * 返回的语句要放进调用方的 batch，排在 rebuildCatalog 前面，目录和登记同一个事务。
 */
function replaceScreenshots(db: Database, submission: Submission, shots: Screenshot[]): Statement[] {
    const { appId, authorId } = submission;
    const now = Date.now();
    return [
        db.prepare(`DELETE FROM app_screenshots WHERE app_id = ? AND author_discord_id = ? AND NOT ${laterApproved('screenshots')} RETURNING sha256`)
            .bind(appId, authorId, ...laterThan(submission)),
        ...shots.map((shot, position) => db.prepare(`
            INSERT INTO app_screenshots (app_id, author_discord_id, position, sha256, content_type, bytes, updated_at)
            SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT ${laterApproved('screenshots')}
        `).bind(appId, authorId, position, shot.sha256, shot.contentType, shot.bytes.byteLength, now, ...laterThan(submission))),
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
async function currentScreenshots(env: Env, appId: string, authorId: string): Promise<string[]> {
    const { results } = await env.DB.prepare('SELECT sha256 FROM app_screenshots WHERE app_id = ? AND author_discord_id = ? ORDER BY position')
        .bind(appId, authorId).all<{ sha256: string }>();
    return results.map(row => row.sha256);
}

// ─── 审核 ───

/**
 * 作者送审一个包：验包、算指纹，把规范包和截图存在上传凭单名下，建送审记录。登记等审核人点通过才写。
 * 从 Discord 送的没有凭单，这里替它开一张：之后两种来路完全一样，机器人转发的、通过时登记的都从凭单名下取。
 * 已经过审或被撤销过的包不建记录，机器人直接告诉作者。
 */
async function handleSubmitPackage(request: Request, env: Env, deps: Deps): Promise<Response> {
    const body = await readJson(request);
    const authorId = discordId(body.authorId);
    const notes = optionalText(body.notes, NOTES_MAX_LENGTH);
    const files = await filesOf(body, 'package', env, deps);
    if (files instanceof Response) return files;
    const fetched = await fetchPackage(files);
    if (fetched instanceof Response) return fetched;
    const shots = await fetchScreenshots(files);
    if (shots instanceof Response) return shots;
    const { packed, pkg: { manifest, code }, fingerprint } = fetched;
    const shotHashes = shots.map(shot => shot.sha256);
    const current = await env.DB.prepare('SELECT status FROM apps WHERE fingerprint = ?').bind(fingerprint).first<{ status: string }>();
    if (current) return json(200, { fingerprint, status: current.status });

    const uploadId = files.upload?.id ?? await createUpload(env, authorId, 'package', shots.length);
    if (!uploadId) return tooManyUploads();
    const changed = await settleUpload(env, uploadId, [await sha256Hex(packed), ...shotHashes], true);
    if (changed) return changed;
    // 锁定之后才换成规范包；作者的上传赶在锁定的瞬间写进来盖掉它，查看和通过时哈希都对不上
    await stagePackage(env, uploadId, fetched);
    if (!files.upload) {
        for (const [index, shot] of shots.entries()) {
            await env.PACKAGES.put(uploadKey(uploadId, `shot-${index + 1}`), shot.bytes, { httpMetadata: { contentType: shot.contentType } });
        }
    }

    const submission = await openSubmission(env, {
        kind: 'package', authorId, appId: manifest.id, name: manifest.name, version: manifest.version, fingerprint, notes, uploadId,
        // 按指纹认，不按规范包的字节：同样的内容重新压一次，压出来的数据可以不同
        hashes: [fingerprint, ...shotHashes],
    });
    if (submission instanceof Response) return submission;
    const { results: sameApp } = await env.DB.prepare(`
        SELECT fingerprint, version, status, content_flags AS contentFlags, author_discord_id AS authorId, post_url AS postUrl
        FROM apps WHERE app_id = ? ORDER BY approved_at DESC LIMIT 20
    `).bind(manifest.id).all<{ contentFlags: string }>();
    return json(200, {
        fingerprint,
        status: 'none',
        submission,
        appId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        author: manifest.author,
        description: manifest.description,
        sameApp: sameApp.map(row => ({ ...row, contentFlags: parseFlags(row.contentFlags) })),
        upload: await uploadInfo(env, submission, packed.byteLength, shots),
        // 审核消息里的 manifest 明细，机器人照它拼，自己不解包。menu：自绘菜单入口能让过审 App 收起全屏的系统按钮，审核人要确认它每页都点得到
        package: { manifest, zip: packed.byteLength, code: new TextEncoder().encode(code).byteLength, menu: /sully-menu|sullyMenu/.test(code) },
    });
}

/** 给还没有公开编号的作者发一个，后面接范围和 GROUP BY。编号是随机数，见 0008_catalog_details.sql。 */
const ADD_AUTHORS = `INSERT OR IGNORE INTO authors (author_discord_id, author_key)
                SELECT author_discord_id, lower(hex(randomblob(16))) FROM apps`;

/**
 * 审核人点了「通过」：按送审记录让它生效，生效和「已通过」在同一个批次里写下。
 * 已经通过的再来一次（机器人没等到上次的回音）不重做，直接回现在的登记，repeat 为真。
 */
async function handleApprove(request: Request, env: Env, deps: Deps): Promise<Response> {
    const body = await readJson(request);
    const reviewerId = discordId(body.reviewerId);
    const submission = await submissionOf(env, body);
    if (submission instanceof Response) return submission;
    // 早先有一种只按审核消息认领、没有登记作者和 App 的，也是处理完的
    if (submission.decision && (submission.decision !== 'approved' || !submission.authorId)) return alreadyDecided();
    const review: Review = { submission, reviewerId, note: optionalText(body.note, REVIEW_NOTE_MAX_LENGTH) };
    const repeat = submission.decision === 'approved';
    if (submission.kind !== 'package') {
        if (repeat) return editedAppInfo(env, submission, { repeat });
        return submission.kind === 'screenshots' ? applyScreenshots(body, review, env, deps) : applyDescription(review, env);
    }
    if (repeat) return approvedInfo(env, submission.fingerprint!, { repeat });
    // 缺省是普通全平台过审；重新通过同一个包时按这次给的整组覆盖
    const flags = body.contentFlags === undefined || body.contentFlags === null ? [] : contentFlagsOf(body.contentFlags);
    return approvePackage(review, flags, env, deps);
}

async function approvePackage(review: Review, flags: CustomAppContentFlag[], env: Env, deps: Deps): Promise<Response> {
    const { submission, reviewerId } = review;
    const { authorId, uploadId } = submission;
    // 没有存下规范包的送审，审核人看的是作者原来那个 zip
    if (!uploadId) return json(409, { code: 'upload_changed', error: NOT_REVIEWED_FILES });
    const files = await filesOf({ authorId, uploadId }, 'package', env, deps);
    if (files instanceof Response) return files;
    const staged = await env.DB.prepare('SELECT package_info AS info FROM uploads WHERE id = ?').bind(uploadId).first<{ info: string | null }>();
    if (!staged?.info) return json(409, { code: 'upload_changed', error: NOT_REVIEWED_FILES });
    const { fingerprint, manifest, codeSha256, icon } = JSON.parse(staged.info) as PackageInfo;
    const packed = await files.package();
    if (packed instanceof Response) return packed;

    const previous = await env.DB.prepare('SELECT status, author_discord_id, post_url, content_flags FROM apps WHERE fingerprint = ?').bind(fingerprint)
        .first<{ status: string; author_discord_id: string | null; post_url: string | null; content_flags: string }>();
    // 规则同 set-flags：这次的标签跨越了「无标 ↔ 带标」，原来的帖子在另一个论坛频道，同一批里清掉
    const crossed = Boolean(previous) && crossesFlagBoundary(previous!.content_flags, flags);
    // 同一个包登记的作者以先来的为准：别人拿到 zip 抢先或跟着送审，不能把作者换成自己，再替原作者同意展示
    if (previous?.author_discord_id && authorId !== previous.author_discord_id) {
        return json(409, { error: '该 App 包已登记在另一位作者名下' });
    }

    // 先校验完，不合规整次不登记
    const shots = await fetchScreenshots(files);
    if (shots instanceof Response) return shots;
    const changed = await settleUpload(env, uploadId, [await sha256Hex(packed), ...shots.map(shot => shot.sha256)], false);
    if (changed) return changed;
    // R2 和 D1 没有跨服务的事务：先存包、图标和截图再登记。登记失败时删掉刚存的，免得留下没登记的对象。
    // 已经过审的包，旧对象已被这次的同指纹内容覆盖，仍然对得上登记，不能删；截图可能别的组也在用，只删没人引用的
    const discard = async () => {
        try {
            const row = await env.DB.prepare('SELECT status FROM apps WHERE fingerprint = ?').bind(fingerprint).first<{ status: string }>();
            if (row?.status !== 'reviewed') await env.PACKAGES.delete([packageKey(fingerprint), iconKey(fingerprint)]);
            await pruneScreenshots(env, shots.map(shot => shot.sha256));
        } catch (error) { leftover(error); }
    };
    try {
        await env.PACKAGES.put(packageKey(fingerprint), packed, { httpMetadata: { contentType: 'application/zip' } });
        if (icon) {
            const object = await env.PACKAGES.get(uploadKey(uploadId, 'icon'));
            if (!object) throw new Error('missing icon');
            await env.PACKAGES.put(iconKey(fingerprint), new Uint8Array(await new Response(object.body).arrayBuffer()), { httpMetadata: { contentType: icon } });
        }
        await storeScreenshots(env, shots);
    } catch (error) {
        console.error('approve: storing files failed:', error);
        await discard();
        return json(500, { error: 'App 包保存失败，请重试' });
    }
    const statements = [
        env.DB.prepare(`
            INSERT INTO apps (fingerprint, app_id, name, version, author, description, code_sha256, zip_bytes, status,
                              author_discord_id, reviewer_discord_id, approved_at, content_flags, permissions, required_permissions, update_notes, api)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'reviewed', ?, ?, ?, ?, ?, ?, ?, ?)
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
                update_notes = COALESCE(excluded.update_notes, apps.update_notes),
                api = excluded.api
        `).bind(fingerprint, manifest.id, manifest.name, manifest.version, manifest.author, manifest.description,
            codeSha256, packed.byteLength, authorId, reviewerId, Date.now(), JSON.stringify(flags),
            JSON.stringify(manifest.permissions), JSON.stringify(manifest.requiredPermissions ?? []),
            submission.notes?.replace(BIDI_CONTROLS, '') || null, manifest.api, crossed ? 1 : 0),
        // 没附图就沿用这组原有的
        ...(shots.length > 0 ? replaceScreenshots(env.DB, submission, shots) : []),
        env.DB.prepare(`${ADD_AUTHORS} WHERE fingerprint = ? GROUP BY author_discord_id`).bind(fingerprint),
        // 第一次登记的新版本通过：简介回到新 manifest 写的那段，作者之前改的作废（见 0005_descriptions.sql）。
        // 送审这一版之后又改过、已经通过的留着；撤销过的旧版本重新通过不算新版本，改过的简介也留着
        ...(previous ? [] : [env.DB.prepare(`DELETE FROM app_descriptions WHERE app_id = ? AND author_discord_id = ? AND NOT ${laterApproved('description')}`)
            .bind(manifest.id, authorId, ...laterThan(submission))]),
        markApproved(env.DB, review),
        rebuildList(env.DB),
        rebuildCatalog(env.DB),
        // 这一版换掉了简介（和截图），比它早的改简介、换图不能再通过，否则又被换回旧的
        supersedeOlder(env.DB, submission, ['package', ...(previous ? [] : ['description' as const]), ...(shots.length > 0 ? ['screenshots' as const] : [])]),
    ];
    const results = await settle(env, submission, statements, discard);
    if (results instanceof Response) return results;
    if (results === 'approved') return approvedInfo(env, fingerprint, { repeat: true });
    // 换下来的，和送审之后又换过图、这次没用上的
    if (shots.length > 0) await pruneScreenshots(env, [...returnedHashes(results[1]), ...shots.map(shot => shot.sha256)]).catch(leftover);
    return approvedInfo(env, fingerprint, {
        repeat: false, clearedPostUrl: crossed ? previous!.post_url : null, superseded: returnedMessages(results[results.length - 1]),
    });
}

const alreadyDecided = () => json(409, { code: 'already_decided', error: '此送审已被处理' });

/**
 * 执行让一条送审生效的批次。批次里的 markApproved 遇到已经不是待审的会让整批作废：处理到一半时被作者更晚交的顶掉、
 * 被另一处退回的，都不生效。
 * 抛了错不等于没生效：数据库可能已经提交、只是没回话，所以回头看这条记录的结果，已通过的回 'approved'，
 * 确认没生效才用 discard 清掉刚存的文件；连结果都查不到时什么都不删，留着的对象没有登记引用，不会发出去。
 */
async function settle(env: Env, submission: Submission, statements: Statement[], discard: () => Promise<void>): Promise<Awaited<ReturnType<Database['batch']>> | 'approved' | Response> {
    try {
        return await env.DB.batch(statements);
    } catch (error) {
        const row = await env.DB.prepare('SELECT decision FROM submissions WHERE id = ?').bind(submission.id).first<Pick<Submission, 'decision'>>();
        if (row?.decision === 'approved') return 'approved';
        await discard();
        if (row?.decision) return alreadyDecided();
        console.error('approve: registering failed:', error);
        return json(500, { error: '登记失败，请重试' });
    }
}

/** 清理失败不影响结果，留下的对象没有登记引用，公开接口不会发。 */
const leftover = (error: unknown) => console.warn('cleanup failed:', error);

/** 通过之后回给机器人的：这一版现在的登记和作者的几项设置。 */
async function approvedInfo(env: Env, fingerprint: string, extra: Record<string, unknown>): Promise<Response> {
    const row = (await env.DB.prepare(`
        SELECT fingerprint, app_id AS appId, name, version, author_discord_id AS authorId, post_url AS postUrl, content_flags AS contentFlags,
               ${PUBLIC_LISTING} AS publicListing, ${unlistedReason('apps')} AS unlistedReason, ${AUTO_PUBLISH} AS autoPublish
        FROM apps WHERE fingerprint = ?
    `).bind(fingerprint).first<{ contentFlags: string; publicListing: number; autoPublish: number; unlistedReason: string | null }>())!;
    return json(200, {
        ...row, publicListing: Boolean(row.publicListing), listed: row.unlistedReason === null, autoPublish: Boolean(row.autoPublish), contentFlags: parseFlags(row.contentFlags),
        clearedPostUrl: null, superseded: [], ...extra,
    });
}

/** 作者开没开展示、开没开过审后自动发布，按「App 标识 + 作者」取；用在查 apps 的语句里。 */
const PUBLIC_LISTING = 'EXISTS (SELECT 1 FROM app_consents c WHERE c.app_id = apps.app_id AND c.author_discord_id = apps.author_discord_id)';
const AUTO_PUBLISH = 'EXISTS (SELECT 1 FROM app_auto_publish p WHERE p.app_id = apps.app_id AND p.author_discord_id = apps.author_discord_id)';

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
 * 作者同意或撤回在应用市场展示，按 App 标识 + 作者记，之后的新版本跟着算。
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
    if (!latest) return json(404, { code: 'app_not_found', error: '该作者名下未登记此 App' });
    await env.DB.batch([
        body.public
            ? env.DB.prepare('INSERT INTO app_consents (app_id, author_discord_id, consented_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
                .bind(appId, authorId, Date.now())
            : env.DB.prepare('DELETE FROM app_consents WHERE app_id = ? AND author_discord_id = ?').bind(appId, authorId),
        rebuildCatalog(env.DB),
    ]);
    // 同意了也可能没列出来，原因见 unlistedReason
    const { reason } = (await env.DB.prepare(`SELECT ${unlistedReason('apps')} AS reason FROM apps WHERE fingerprint = ?`).bind(latest.fingerprint).first<{ reason: string | null }>())!;
    return json(200, { appId, name: latest.name, public: body.public, listed: reason === null, unlistedReason: reason });
}

/** 作者开关「过审后自动发布到论坛」。这里只记设置，发帖由机器人在通过之后做；目录和名单里没有它，不用重拼。 */
async function handleSetAutoPublish(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const { appId, authorId } = ownerOf(body);
    if (typeof body.autoPublish !== 'boolean') throw new BadRequest('autoPublish 应是 true 或 false');
    const latest = await latestVersion(env, appId, authorId);
    if (!latest) return json(404, { code: 'app_not_found', error: '该作者名下未登记此 App' });
    await env.DB.prepare(body.autoPublish
        ? 'INSERT INTO app_auto_publish (app_id, author_discord_id) VALUES (?, ?) ON CONFLICT DO NOTHING'
        : 'DELETE FROM app_auto_publish WHERE app_id = ? AND author_discord_id = ?').bind(appId, authorId).run();
    return json(200, { appId, name: latest.name, autoPublish: body.autoPublish });
}

// 每个包都要整个解开校验，一次少看几个，免得碰到 Worker 的 CPU 上限
const BACKFILL_PAGE = 3;

/**
 * 给旧版本补上后来才开始存的东西：图标、接口版本，和目录里的权限清单、作者编号。一次看几个过审版本，
 * 都有的跳过；回 next 时带着它再调一次，next 为 null 就扫完了。
 * 每次都重拼名单和目录：给它们加了新字段的版本部署之后，跑一次这个接口，新字段就在里面了，不用等下一次审核。
 * 重复跑没有副作用。
 */
async function handleBackfill(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const after = body.after === undefined || body.after === null ? '' : fingerprintOf(body.after);
    const { results } = await env.DB.prepare(`
        SELECT fingerprint, permissions, api FROM apps WHERE status = 'reviewed' AND fingerprint > ? ORDER BY fingerprint LIMIT ${BACKFILL_PAGE}
    `).bind(after).all<{ fingerprint: string; permissions: string | null; api: number | null }>();
    let stored = 0;
    let details = 0;
    const failed: string[] = [];
    for (const row of results) {
        const { fingerprint } = row;
        const hasIcon = Boolean(await env.PACKAGES.head(iconKey(fingerprint)));
        if (hasIcon && row.permissions !== null && row.api !== null) continue;
        const object = await env.PACKAGES.get(packageKey(fingerprint));
        try {
            if (!object) throw new Error('missing package');
            const pkg = await readCustomAppPackage(await new Response(object.body).blob());
            if (!hasIcon && await storeIcon(env, iconKey(fingerprint), pkg)) stored++;
            if (row.permissions === null || row.api === null) {
                await env.DB.prepare('UPDATE apps SET permissions = ?, required_permissions = ?, api = ? WHERE fingerprint = ?')
                    .bind(JSON.stringify(pkg.manifest.permissions), JSON.stringify(pkg.manifest.requiredPermissions ?? []), pkg.manifest.api, fingerprint).run();
                details++;
            }
        } catch {
            failed.push(fingerprint);
        }
    }
    const next = results.length === BACKFILL_PAGE ? results[results.length - 1].fingerprint : null;
    await env.DB.batch([env.DB.prepare(`${ADD_AUTHORS} WHERE author_discord_id IS NOT NULL GROUP BY author_discord_id`), rebuildList(env.DB), rebuildCatalog(env.DB)]);
    return json(200, { checked: results.length, stored, details, failed, next });
}

/** Discord 帖子地址：服务器 ID / 频道（帖子）ID，可再带一段消息 ID。 */
const POST_URL = /^https:\/\/discord\.com\/channels\/[0-9]{1,20}\/[0-9]{1,20}(?:\/[0-9]{1,20})?$/;

/**
 * 记下这个包在 Discord 论坛开的帖子。不动 public_listing：论坛发帖是作者在社区里分享，
 * 在应用市场展示要作者另外同意，是两回事。名单里不含帖子地址，不用重拼。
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
    if (!latest) return json(404, { code: 'app_not_found', error: '该作者名下未登记此 App' });
    if (latest.status !== 'reviewed') return json(409, { code: 'app_revoked', error: `该 App 最新版本的审核已撤销，无法${what}` });
    return latest;
}

/** 截图、简介生效后回给机器人的：最新版本和当前生效的简介、截图、标签、帖子，机器人按它重拼论坛首楼。 */
async function editedAppInfo(env: Env, { appId, authorId }: Submission, extra: { repeat: boolean; superseded?: string[] }): Promise<Response> {
    const latest = (await latestVersion(env, appId, authorId))!;
    const post = await env.DB.prepare(`
        SELECT post_url FROM apps WHERE app_id = ? AND author_discord_id = ? AND post_url IS NOT NULL ORDER BY approved_at DESC LIMIT 1
    `).bind(appId, authorId).first<{ post_url: string }>();
    return json(200, {
        superseded: [],
        ...extra,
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

/** 作者在送审之外单独换截图：核对归属、验图、建送审记录，审核人点通过才换。 */
async function handleSubmitScreenshots(request: Request, env: Env, deps: Deps): Promise<Response> {
    const body = await readJson(request);
    const { appId, authorId } = ownerOf(body);
    const files = await filesOf(body, 'screenshots', env, deps);
    if (files instanceof Response) return files;
    if (files.screenshots === 0) throw new BadRequest('至少需要一张截图');
    const latest = await editableVersion(env, appId, authorId, '更新截图');
    if (latest instanceof Response) return latest;
    const shots = await fetchScreenshots(files);
    if (shots instanceof Response) return shots;
    const hashes = shots.map(shot => shot.sha256);
    const changed = await settleUpload(env, files.upload?.id ?? null, hashes, true);
    if (changed) return changed;
    const submission = await openSubmission(env, { kind: 'screenshots', authorId, appId, name: latest.name, hashes, uploadId: files.upload?.id ?? null });
    if (submission instanceof Response) return submission;
    return json(200, { appId, name: latest.name, submission, ...(files.upload ? { upload: await uploadInfo(env, submission, null, shots) } : {}) });
}

/** 换截图通过：整组替换。归属取送审记录里的，最新版本这时已被撤销的不换。 */
async function applyScreenshots(body: Record<string, unknown>, review: Review, env: Env, deps: Deps): Promise<Response> {
    const { appId, authorId, uploadId } = review.submission;
    const files = await filesOf({ ...body, authorId, uploadId }, 'screenshots', env, deps);
    if (files instanceof Response) return files;
    if (files.screenshots === 0) throw new BadRequest('至少需要一张截图');
    const latest = await editableVersion(env, appId, authorId, '更新截图');
    if (latest instanceof Response) return latest;
    const shots = await fetchScreenshots(files);
    if (shots instanceof Response) return shots;
    const hashes = shots.map(shot => shot.sha256);
    const changed = await settleUpload(env, uploadId, hashes, false);
    if (changed) return changed;

    const discard = () => pruneScreenshots(env, hashes).catch(leftover);
    try {
        await storeScreenshots(env, shots);
    } catch (error) {
        console.error('screenshots: storing files failed:', error);
        await discard();
        return json(500, { error: '截图保存失败，请重试' });
    }
    const results = await settle(env, review.submission, [
        ...replaceScreenshots(env.DB, review.submission, shots), markApproved(env.DB, review), rebuildCatalog(env.DB), supersedeOlder(env.DB, review.submission, ['screenshots']),
    ], discard);
    if (results instanceof Response) return results;
    if (results === 'approved') return editedAppInfo(env, review.submission, { repeat: true });
    await pruneScreenshots(env, returnedHashes(results[0])).catch(leftover);
    return editedAppInfo(env, review.submission, { repeat: false, superseded: returnedMessages(results[results.length - 1]) });
}

/** 作者改简介，和换截图同一套：核对、建送审记录，回现在生效的简介给审核消息做新旧对照。 */
async function handleSubmitDescription(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const { appId, authorId } = ownerOf(body);
    const description = descriptionOf(body.description);
    const latest = await editableVersion(env, appId, authorId, '修改简介');
    if (latest instanceof Response) return latest;
    const submission = await openSubmission(env, { kind: 'description', authorId, appId, name: latest.name, notes: description, hashes: [], uploadId: null });
    if (submission instanceof Response) return submission;
    return json(200, { appId, name: latest.name, submission, description: latest.description });
}

/** 改简介通过：写进 app_descriptions 并重拼目录。新版本通过时这一行删掉，见 0005_descriptions.sql。 */
async function applyDescription(review: Review, env: Env): Promise<Response> {
    const { appId, authorId, notes } = review.submission;
    const latest = await editableVersion(env, appId, authorId, '修改简介');
    if (latest instanceof Response) return latest;
    const results = await settle(env, review.submission, [
        env.DB.prepare(`
            INSERT INTO app_descriptions (app_id, author_discord_id, description, updated_at) VALUES (?, ?, ?, ?)
            ON CONFLICT (app_id, author_discord_id) DO UPDATE SET description = excluded.description, updated_at = excluded.updated_at
        `).bind(appId, authorId, notes, Date.now()),
        markApproved(env.DB, review),
        rebuildCatalog(env.DB),
        supersedeOlder(env.DB, review.submission, ['description']),
    ], async () => undefined);
    if (results instanceof Response) return results;
    if (results === 'approved') return editedAppInfo(env, review.submission, { repeat: true });
    return editedAppInfo(env, review.submission, { repeat: false, superseded: returnedMessages(results[results.length - 1]) });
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
    if (versions.length === 0) return json(404, { code: 'app_not_found', error: '该作者名下未登记此 App' });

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
 * 或者列一个作者名下的 App（author，管理面板用）：每个只回最新版本，作者自己删掉的不列，最多 25 个（Discord 下拉框的上限）；
 * 或者列接口版本高于某个数、发过论坛帖子的 App（apiAbove，机器人刷新帖子上的版本要求用）：每个 App 只回其中最新的一版。
 */
async function handleLookup(url: URL, env: Env): Promise<Response> {
    const post = url.searchParams.get('post');
    const author = url.searchParams.get('author');
    const apiAbove = url.searchParams.get('apiAbove');
    let limit = 20;
    let where = 'fingerprint = ?1 OR code_sha256 = ?1 OR app_id = ?1';
    let arg: string;
    if (post !== null) {
        if (!POST_URL.test(post)) throw new BadRequest('post 应是 https://discord.com/channels/ 开头的帖子地址');
        where = 'post_url = ?1';
        arg = post;
    } else if (author !== null) {
        where = `author_discord_id = ?1 AND deleted_at IS NULL AND fingerprint = (
            SELECT latest.fingerprint FROM apps latest WHERE latest.app_id = apps.app_id AND latest.author_discord_id = ?1
            ORDER BY latest.approved_at DESC, latest.fingerprint LIMIT 1)`;
        arg = discordId(author);
        limit = 25;
    } else if (apiAbove !== null) {
        if (!/^[0-9]{1,6}$/.test(apiAbove)) throw new BadRequest('apiAbove 应是整数');
        // 参数是文本，要转成整数再比
        const affected = (alias: string) => `${alias}.api > CAST(?1 AS INTEGER) AND ${alias}.status = 'reviewed' AND ${alias}.post_url IS NOT NULL`;
        where = `${affected('apps')} AND fingerprint = (
            SELECT latest.fingerprint FROM apps latest
            WHERE latest.app_id = apps.app_id AND latest.author_discord_id = apps.author_discord_id AND ${affected('latest')}
            ORDER BY latest.approved_at DESC, latest.fingerprint LIMIT 1)`;
        arg = apiAbove;
        limit = 1000;
    } else {
        arg = (url.searchParams.get('q') ?? '').trim().toLowerCase();
        // 指纹和代码 SHA-256 都是 64 位十六进制，app id 另有格式；别的一律不查
        if (!FINGERPRINT_PATTERN.test(arg) && !APP_ID.test(arg)) throw new BadRequest('q 应是指纹、代码 SHA-256 或 app id');
    }
    const { results } = await env.DB.prepare(`
        SELECT fingerprint, app_id AS appId, name, version, author, ${effectiveDescription('apps')} AS description, code_sha256 AS codeSha256, zip_bytes AS zipBytes, api,
               status, content_flags AS contentFlags, revoke_reason AS revokeReason, post_url AS postUrl, author_discord_id AS authorDiscordId,
               reviewer_discord_id AS reviewerDiscordId, revoker_discord_id AS revokerDiscordId,
               ${PUBLIC_LISTING} AS publicListing, ${unlistedReason('apps')} AS unlistedReason, ${AUTO_PUBLISH} AS autoPublish,
               approved_at AS approvedAt, revoked_at AS revokedAt,
               COALESCE(update_notes, (SELECT s.notes FROM submissions s
                WHERE s.fingerprint = apps.fingerprint AND s.author_discord_id = apps.author_discord_id AND s.decision = 'approved' AND s.notes IS NOT NULL
                ORDER BY s.created_at DESC LIMIT 1)) AS updateNotes,
               (SELECT json_group_array(sha256) FROM (
                   SELECT sha256 FROM app_screenshots s
                   WHERE s.app_id = apps.app_id AND s.author_discord_id = apps.author_discord_id ORDER BY s.position)) AS screenshots
        FROM apps WHERE ${where}
        ORDER BY approved_at DESC LIMIT ${limit}
    `).bind(arg).all<{ screenshots: string; contentFlags: string; unlistedReason: string | null }>();
    // 子查询和 content_flags 出来的都是 JSON 文本
    return json(200, { results: results.map(row => ({
        ...row, listed: row.unlistedReason === null, contentFlags: parseFlags(row.contentFlags), screenshots: JSON.parse(row.screenshots) as string[],
    })) });
}

// ─── 送审记录 ───

//
// 送审、换截图、改简介都是一条记录，编号是自己的：先建记录，机器人再把它发到审核频道，发出去之后把消息 ID 填回来。
// 所以消息发没发成、作者重试几次，都有同一条记录可查；没发成的不算次数，也不给作者看。
// 按钮里带着编号；加编号之前发出去的审核消息，按钮里没有，按消息 ID 认。

type SubmissionKind = 'package' | 'screenshots' | 'description';
interface Submission {
    id: string; messageId: string | null; kind: SubmissionKind; authorId: string; appId: string; name: string | null; version: string | null;
    fingerprint: string | null;
    /** 送包时是更新内容，改简介时是新简介。 */
    notes: string | null;
    uploadId: string | null; decision: 'approved' | 'rejected' | 'superseded' | null; createdAt: number;
}
/** 审核人的一次通过：哪条、谁点的、给作者的附言。 */
interface Review { submission: Submission; reviewerId: string; note: string | null }

const SUBMISSION_COLUMNS = `id, message_id AS messageId, kind, author_discord_id AS authorId, app_id AS appId, name, version, fingerprint, notes,
    upload_id AS uploadId, decision, created_at AS createdAt`;
const SUBMISSION_KEEP_DAYS = 90;
const NOTES_MAX_LENGTH = 500;
/** 退回原因、通过时的附言。中转的 REVIEW_NOTE_MAX 同值。 */
const REVIEW_NOTE_MAX_LENGTH = 1000;
/** 每天的送审次数按北京时间切日。 */
const BEIJING_OFFSET_MS = 8 * 3_600_000;

/** 可空的短文字：更新内容、退回原因、附言。都是人写的，只当文本存。 */
function optionalText(value: unknown, maxLength: number): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || [...value].length > maxLength) throw new BadRequest('送审记录中的文字不合规');
    return value;
}

function submissionId(value: unknown): string {
    if (typeof value !== 'string' || !/^(?:[0-9a-f]{32}|[0-9]{1,20})$/.test(value)) throw new BadRequest('送审编号不合规');
    return value;
}

/** 机器人说的是哪条送审：给了 submissionId 按编号找，否则按审核消息找。 */
async function submissionOf(env: Env, body: Record<string, unknown>): Promise<Submission | Response> {
    const byId = body.submissionId !== undefined;
    const row = await env.DB.prepare(`SELECT ${SUBMISSION_COLUMNS} FROM submissions WHERE ${byId ? 'id' : 'message_id'} = ?`)
        .bind(byId ? submissionId(body.submissionId) : discordId(body.messageId)).first<Submission>();
    return row ?? json(404, { code: 'submission_not_found', error: '此送审没有登记记录，请联系作者重新提交' });
}

/**
 * 建一条送审记录，或者认出这是上一次的重试，回原来那条（repeat 为真）：
 *   - 同一张上传凭单只有一条，审核人处理过了也认；
 *   - 同一份内容还没审完时又交一次，不管是重新上传的还是从 Discord 交的，也是那一条。
 * 凭单相同、内容却换了的拒掉：审核人看到的和通过后公开的必须是同一份。
 */
async function openSubmission(env: Env, input: {
    kind: SubmissionKind; authorId: string; appId: string; name: string; version?: string; fingerprint?: string; notes?: string | null;
    hashes: string[]; uploadId: string | null;
}): Promise<Submission & { repeat: boolean } | Response> {
    const { kind, authorId, appId, uploadId } = input;
    const content = await sha256Hex(JSON.stringify([appId, input.notes ?? null, ...input.hashes]));
    const found = await env.DB.prepare(`
        SELECT ${SUBMISSION_COLUMNS}, content_sha256 AS content FROM submissions
        WHERE author_discord_id = ?1 AND kind = ?2 AND (upload_id = ?3 OR (decision IS NULL AND content_sha256 = ?4))
        ORDER BY upload_id IS ?3 DESC, created_at DESC LIMIT 1
    `).bind(authorId, kind, uploadId, content).first<Submission & { content?: string | null }>();
    if (found) {
        // 加 content_sha256 之前登记的没有这个值，凭单对得上就算
        if (found.content && found.content !== content) return json(409, { code: 'upload_changed', error: UPLOAD_CHANGED });
        delete found.content;
        if (!found.uploadId && uploadId) await env.DB.prepare('UPDATE submissions SET upload_id = ? WHERE id = ?').bind(uploadId, found.id).run();
        return { ...found, uploadId: found.uploadId ?? uploadId, repeat: true };
    }
    const created = await env.DB.prepare(`
        INSERT INTO submissions (id, kind, author_discord_id, app_id, name, version, fingerprint, notes, upload_id, content_sha256, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${SUBMISSION_COLUMNS}
    `).bind(randomId(), kind, authorId, appId, input.name, input.version ?? null, input.fingerprint ?? null, input.notes ?? null,
        uploadId, content, Date.now()).first<Submission>();
    return { ...created!, repeat: false };
}

/**
 * 以作者更晚交的为准：同一个作者、同一个 App，比这条早、还没审的那几种标成失效，消息 ID 用 returnedMessages 取。
 * 新的一条发到审核频道时顶掉同一种；通过时再顶一次，发到频道那次可能没登记上；新版本通过时另外顶掉被它换掉内容的那几种。
 */
const supersedeOlder = (db: Database, newer: Submission, kinds: SubmissionKind[]): Statement => db.prepare(`
    UPDATE submissions SET decision = 'superseded', decided_at = ?
    WHERE author_discord_id = ? AND app_id = ? AND kind IN (SELECT value FROM json_each(?)) AND decision IS NULL AND created_at <= ? AND id != ?
    RETURNING message_id AS messageId
`).bind(Date.now(), newer.authorId, newer.appId, JSON.stringify(kinds), newer.createdAt, newer.id);
const returnedMessages = (result: { results?: unknown[] }) => ((result.results ?? []) as Array<{ messageId: string | null }>).flatMap(row => row.messageId ?? []);

/**
 * 记下已通过，放进让它生效的那个批次。已经有结果的写成 'conflict'：decision 一列的约束不收它，整批跟着作废，
 * 不用给批次里每一句都带上「还在待审」的条件。
 */
const markApproved = (db: Database, { submission, note }: Review): Statement =>
    db.prepare(`UPDATE submissions SET decision = CASE WHEN decision IS NULL THEN 'approved' ELSE 'conflict' END, decided_at = ?, review_note = ? WHERE id = ?`)
        .bind(Date.now(), note, submission.id);

/** submission：按审核消息或上传凭单找到的那条，没有是 null。today：这个人今天（北京时间）送了几个包，没发到审核频道的、换截图和改简介不算。 */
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
            SELECT COUNT(*) AS n FROM submissions WHERE author_discord_id = ? AND created_at >= ? AND kind = 'package' AND message_id IS NOT NULL
        `).bind(discordId(author), dayStart).first<{ n: number }>())!.n,
    });
}

/** 审核消息发出去了：填上消息 ID，比它早的同一种待审标成失效，它们的消息 ID 在 superseded 带回。 */
async function handleSubmissionPosted(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const messageId = discordId(body.messageId);
    const submission = await submissionOf(env, { submissionId: body.submissionId ?? null });
    if (submission instanceof Response) return submission;
    const [, superseded] = await env.DB.batch([
        env.DB.prepare('UPDATE submissions SET message_id = ? WHERE id = ? AND message_id IS NULL').bind(messageId, submission.id),
        supersedeOlder(env.DB, submission, [submission.kind]),
    ]);
    return json(200, { superseded: returnedMessages(superseded) });
}

/** 退回，原因给作者看。同一条只有第一次生效，已经处理过的回 409。 */
async function handleSubmissionReject(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const note = optionalText(body.note, REVIEW_NOTE_MAX_LENGTH);
    const submission = await submissionOf(env, body);
    if (submission instanceof Response) return submission;
    const done = await env.DB.prepare(`UPDATE submissions SET decision = 'rejected', decided_at = ?, review_note = ? WHERE id = ? AND decision IS NULL RETURNING id`)
        .bind(Date.now(), note, submission.id).first();
    return done ? json(200, { submission }) : alreadyDecided();
}

/**
 * 一个作者最近的送审，新的在前，应用里「我的送审」用。没发到审核频道的不列：审核人看不到，对作者来说就是没送成。
 * versionStatus 是送的这一版自己现在的登记（reviewed / revoked），没登记过是 null：给不给安装链接看它，不看同一个 App 别的版本。
 */
async function handleSubmissionHistory(url: URL, env: Env): Promise<Response> {
    const { results } = await env.DB.prepare(`
        SELECT id, kind, app_id AS appId, name, version, fingerprint, COALESCE(decision, 'pending') AS status,
               review_note AS note, notes AS text, created_at AS createdAt, decided_at AS decidedAt,
               (SELECT a.status FROM apps a WHERE a.fingerprint = submissions.fingerprint) AS versionStatus
        FROM submissions WHERE author_discord_id = ? AND (message_id IS NOT NULL OR decision IN ('approved', 'rejected')) ORDER BY created_at DESC LIMIT 20
    `).bind(discordId(url.searchParams.get('author'))).all();
    return json(200, { submissions: results });
}

/** 一个人一天最多要多少张上传凭单：送审另有次数限制，这个只防有人拿它往存储里堆东西。 */
const UPLOADS_PER_DAY = 40;

/** 开一张上传凭单，返回编号；这个人今天开满了返回 null。 */
async function createUpload(env: Env, authorId: string, kind: 'package' | 'screenshots', screenshots: number): Promise<string | null> {
    const now = Date.now();
    // 查次数和发凭单放在一条语句里，同时来的请求不会一起越过上限
    const row = await env.DB.prepare(`
        INSERT INTO uploads (id, view_key, author_discord_id, kind, screenshots, created_at)
        SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM uploads WHERE author_discord_id = ? AND created_at >= ?) < ${UPLOADS_PER_DAY}
        RETURNING id
    `).bind(randomId(), randomId(), authorId, kind, screenshots, now, authorId, now - DAY_MS).first<{ id: string }>();
    return row?.id ?? null;
}
const tooManyUploads = () => json(429, { code: 'rate_limited', error: '上传次数过多，请明天再试' });

/** 发一张上传凭单，作者凭它把文件直接传到这个 Worker，不经过中转机。 */
async function handleUploadCreate(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const authorId = discordId(body.authorId);
    const { kind, screenshots } = body;
    if (kind !== 'package' && kind !== 'screenshots') throw new BadRequest('kind 不合规');
    if (!Number.isInteger(screenshots) || (screenshots as number) < (kind === 'package' ? 0 : 1) || (screenshots as number) > SCREENSHOT_MAX_COUNT) {
        throw new BadRequest(`截图最多 ${SCREENSHOT_MAX_COUNT} 张`);
    }
    const expiresAt = Date.now() + UPLOAD_TTL_MS;
    const uploadId = await createUpload(env, authorId, kind, screenshots as number);
    return uploadId ? json(200, { uploadId, expiresAt }) : tooManyUploads();
}

/**
 * 送审凭证是谁的；失效、过期都是 null。end 为 true 时顺便作废（退出登录）。
 * 有效的顺延到现在起 30 天，能延长的不足一天就不写库。只用带条件的 UPDATE：已过期的不复活，同时退出登录的那行删了就没得改。
 */
async function handleSession(request: Request, env: Env): Promise<Response> {
    const body = await readJson(request);
    const hash = await sha256Hex(typeof body.credential === 'string' ? body.credential : '');
    const now = Date.now();
    const results = await env.DB.batch(body.end === true
        ? [env.DB.prepare('DELETE FROM sessions WHERE token_hash = ? RETURNING discord_id, expires_at').bind(hash)]
        : [
            env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at > ? AND expires_at <= ?')
                .bind(now + SESSION_TTL_MS, hash, now, now + SESSION_TTL_MS - DAY_MS),
            env.DB.prepare('SELECT discord_id, expires_at FROM sessions WHERE token_hash = ?').bind(hash),
        ]);
    const row = results.at(-1)?.results?.[0] as { discord_id: string; expires_at: number } | undefined;
    return json(200, { authorId: row && row.expires_at > now ? row.discord_id : null });
}

/**
 * 定时任务：处理过的送审记录从处理那天起留 90 天；一直没发到审核频道的对作者来说就是没送成，和没提交的上传一样只放一天。
 * 在审核频道里等着的留着，审核人隔多久点按钮都要认得出来。
 * 加处理时间这一列之前处理的没有记时间，按送审时间算。
 */
export async function pruneSubmissions(env: Env): Promise<void> {
    const now = Date.now();
    await env.DB.prepare(`
        DELETE FROM submissions WHERE (decision IS NOT NULL AND COALESCE(decided_at, created_at) < ?)
            OR (message_id IS NULL AND (decision IS NULL OR decision = 'superseded') AND created_at < ?)
    `).bind(now - SUBMISSION_KEEP_DAYS * DAY_MS, now - DAY_MS).run();
}

async function handleAdmin(request: Request, url: URL, env: Env, deps: Deps): Promise<Response> {
    if (!env.ADMIN_TOKEN) return json(503, { error: 'not configured' });
    const given = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
    if (!(await tokenMatches(given, env.ADMIN_TOKEN))) return json(401, { error: 'unauthorized' });

    const routes: Record<string, [string, () => Promise<Response>]> = {
        '/admin/approve': ['POST', () => handleApprove(request, env, deps)],
        '/admin/revoke': ['POST', () => handleRevoke(request, env)],
        '/admin/revoke-author': ['POST', () => handleRevokeAuthor(request, env)],
        '/admin/set-consent': ['POST', () => handleSetConsent(request, env)],
        '/admin/set-auto-publish': ['POST', () => handleSetAutoPublish(request, env)],
        '/admin/backfill': ['POST', () => handleBackfill(request, env)],
        '/admin/set-post': ['POST', () => handleSetPost(request, env)],
        '/admin/set-flags': ['POST', () => handleSetFlags(request, env)],
        '/admin/delete-app': ['POST', () => handleDeleteApp(request, env)],
        '/admin/submissions': ['GET', () => handleSubmissionState(url, env)],
        '/admin/submissions/history': ['GET', () => handleSubmissionHistory(url, env)],
        '/admin/uploads/create': ['POST', () => handleUploadCreate(request, env)],
        '/admin/session': ['POST', () => handleSession(request, env)],
        '/admin/submissions/package': ['POST', () => handleSubmitPackage(request, env, deps)],
        '/admin/submissions/screenshots': ['POST', () => handleSubmitScreenshots(request, env, deps)],
        '/admin/submissions/description': ['POST', () => handleSubmitDescription(request, env)],
        '/admin/submissions/posted': ['POST', () => handleSubmissionPosted(request, env)],
        '/admin/submissions/reject': ['POST', () => handleSubmissionReject(request, env)],
        '/admin/lookup': ['GET', () => handleLookup(url, env)],
    };
    const route = routes[url.pathname];
    if (!route) return json(404, { error: 'not found' });
    if (request.method !== route[0]) return json(405, { error: 'method not allowed' });
    try {
        return await route[1]();
    } catch (error) {
        if (error instanceof BadRequest) return json(400, { error: error.message });
        console.error(`${url.pathname} failed:`, error);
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
