/**
 * Latch（锁定 iPhone 和 iPad 的应用）的接口客户端，浏览器与主动消息 Worker 共用：只依赖 fetch。
 * 什么时候锁、本机怎么记见 docs/app-lock.md「锁手机」，接口说明见 https://api.latchmcp.cn/v1/openapi.json。
 */
import { sha256Hex } from './amsgChatBlobs';
import { cleanField } from './appLockParse';

const LATCH_API_BASE = 'https://api.latchmcp.cn/v1';

/**
 * 单个请求最多等多久，到时没有响应就重发一次。每个请求各算各的：读预设花掉的时间不占上锁重发的机会。
 * 中枢要等推送有了结果才回应上锁，可能要十来秒；重发的那次立刻拿到第一次的结果。
 */
const READ_TIMEOUT_MS = 3_000;
const WRITE_TIMEOUT_MS = 4_000;

/** base 只在本机联调时带；onInvalidKey 在服务器说密钥无效时调用，只有浏览器给。都见 latchConnection.ts。 */
export interface LatchAccess { key: string; base?: string; onInvalidKey?: () => void }

export interface LatchPreset {
    id: string;
    name: string;
    isDefault: boolean;
    allowedSites: string[];
    /** 跟随通用网站白名单，没有自己的。 */
    inheritsAllowedSites: boolean;
}

export interface LatchLock {
    id: string;
    from: string;
    until: string | null;
    note: string | null;
    presetId: string | null;
    /** 上锁的应用自己填的标识，原样返回；没填、或通过 MCP 上的锁是 null。 */
    reference: string | null;
}

// ─── 是谁的锁 ─────────────────────────────────────────────────────────────
// 手机上的锁是不是糯米机的、是哪个角色的，只看这一项（docs/app-lock.md「以 Latch 的状态为准」）。

/** AI 通过 MCP 也看得到 reference，靠它判断这是谁的锁，所以开头写明来源。 */
const REFERENCE_PREFIX = 'sullyos:';
const REFERENCE_MAX = 100;

/**
 * 糯米机给锁填的 reference，只含用户空间和角色的编号。平时整串不到 90 字；
 * 遇到超长的编号会截断，仍然每次得出同一个值，只是没法再从它反查角色。
 */
export const phoneLockReference = (spaceId: string, charId: string): string =>
    `${REFERENCE_PREFIX}${spaceId}:${charId}`.slice(0, REFERENCE_MAX);

/** 认出糯米机的锁属于哪个空间的哪个角色，别的应用和 AI 的锁是 null。 */
export const readPhoneLockReference = (reference: string | null | undefined): { spaceId: string; charId: string } | null => {
    const match = new RegExp(`^${REFERENCE_PREFIX}([^:]+):(.+)$`).exec(reference ?? '');
    return match && { spaceId: match[1], charId: match[2] };
};

/** 服务器是否把改动推给了手机。failed / partial 时服务器上已经生效，手机要等下次打开 Latch 才同步。 */
export type LatchPush = 'sent' | 'partial' | 'failed' | 'pending' | 'none';

/** code 取接口的错误码；没有收到响应时是 no_response，也没有 status。lock 只有 lock_conflict 带。 */
export class LatchError extends Error {
    readonly status?: number;
    readonly lock?: LatchLock;
    constructor(readonly code: string, { status, lock, cause }: { status?: number; lock?: LatchLock; cause?: unknown } = {}) {
        super(`Latch: ${code}`, { cause });
        this.name = 'LatchError';
        this.status = status;
        this.lock = lock;
    }
    /** 服务器没有给出明确答复：请求可能已经生效，也可能没有。 */
    get unanswered(): boolean { return this.status === undefined || this.status >= 500; }
}

/**
 * 没收到响应或服务器出错时原样重发一次：POST 带着同一个 Idempotency-Key，服务器认得出是同一次操作。
 * 服务器给了明确的拒绝（4xx）就不再发。
 */
const request = async (
    access: LatchAccess, method: string, path: string,
    post?: { identity?: string; body: Record<string, unknown> },
): Promise<any> => {
    const headers: Record<string, string> = { Authorization: `Bearer ${access.key}` };
    const body = post && JSON.stringify(post.body);
    if (post) {
        headers['Content-Type'] = 'application/json';
        // 由消息身份和请求内容推出：同一条消息重放得到同一个值，内容变了（比如改成覆盖）自然换值
        headers['Idempotency-Key'] = await sha256Hex(JSON.stringify([post.identity ?? '', path, body]));
    }
    let failure = new LatchError('no_response');
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const response = await fetch(`${access.base ?? LATCH_API_BASE}${path}`, {
                method, headers, body, signal: AbortSignal.timeout(method === 'GET' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS),
                // 失败由调用方记日志、写提示；首次超时后重发成功的不算故障，不进「查看报错」
                __sullyHandlesFailure: true,
            } as RequestInit);
            if (response.ok) return await response.json();
            const problem = await response.json().catch(() => null); // 网关的报错页不是 JSON，按状态码处理
            failure = new LatchError(problem?.code ?? `http_${response.status}`, { status: response.status, lock: problem?.lock });
            if (!failure.unanswered) break;
        } catch (cause) {
            failure = new LatchError('no_response', { cause });
        }
    }
    if (failure.code === 'invalid_key') access.onInvalidKey?.();
    throw failure;
};

export const fetchLatchPresets = async (access: LatchAccess): Promise<LatchPreset[]> =>
    (await request(access, 'GET', '/presets')).presets;

const fetchStatus = (access: LatchAccess): Promise<{ lock: LatchLock | null; allowedSites: string[] }> =>
    request(access, 'GET', '/status');

/** 手机上此刻的那把锁，没有是 null。 */
export const fetchPhoneLock = async (access: LatchAccess): Promise<LatchLock | null> => (await fetchStatus(access)).lock;

// ─── 上锁与解锁 ───────────────────────────────────────────────────────────

/**
 * 手机为什么没锁上、没解开。occupied：手机上已有别的锁；preset：白名单预设的名字对不上；
 * unknown：请求发出去了，没收到答复，也读不到状态，不能说没有锁上。
 */
export type PhoneLockFailure = 'occupied' | 'preset' | 'key' | 'network' | 'server' | 'unknown';

/**
 * 真机那一半的结果。云端生成的回复由 Worker 执行，结果原样随消息交给手机（docs/app-lock.md）。
 * until、preset 只有上锁有。解锁时手机上没有要解的锁也算成功，这时没有 lockId。
 * ended：没有锁着，也没有原因要告诉角色：重发的请求拿回了第一次的成功结果而那把锁已经结束，或上锁前回复已经停止。
 */
export type PhoneLockOutcome =
    | { ok: true; lockId?: string; push: LatchPush; until?: number; preset?: string }
    | { ok: false; reason: PhoneLockFailure | 'ended' };

const failureOf = (error: unknown): PhoneLockFailure => {
    const code = error instanceof LatchError ? error.code : '';
    if (code === 'no_response') return 'network';
    if (code === 'invalid_key') return 'key';
    if (code === 'lock_conflict') return 'occupied';
    return code === 'preset_not_found' ? 'preset' : 'server';
};

/** 上锁、解锁之后再读一次状态。读不到是 undefined，没有锁是 null。 */
const confirmPhoneLock = (access: LatchAccess): Promise<LatchLock | null | undefined> =>
    fetchPhoneLock(access).catch((error: unknown) => {
        console.warn('[latch] 未能核对手机锁定状态', error);
        return undefined;
    });

/** 预设名是用户写的，会破坏标签的字符在提示词里去掉；角色写回来的名字按同样的规则比对。 */
export const latchPresetLabel = (name: string): string => cleanField(name);
const comparable = (name: string) => latchPresetLabel(name).toLowerCase();
export const DEFAULT_PRESET_WORD = '默认';

/** 空对象是不指定，用 Latch 默认的那组；null 是对不上。 */
const resolvePreset = (presets: LatchPreset[], wanted: string): { presetId?: string } | null => {
    const match = presets.find(preset => comparable(preset.name) === comparable(wanted));
    if (match) return { presetId: match.id };
    return [DEFAULT_PRESET_WORD, 'default'].includes(comparable(wanted)) ? {} : null;
};

/**
 * 锁手机。已有的锁是这个角色自己那把（reference 相同）才覆盖，别人的不动：
 * 那把可能更久或不限时，覆盖等于提前放掉它。
 */
export const lockPhone = async (access: LatchAccess, { preset, until, note, reference, identity, onPresets, signal }: {
    preset: string;
    until: number;
    note?: string;
    reference: string;
    identity: string;
    onPresets?: (presets: LatchPreset[]) => void;
    /** 停止之后不再发新的上锁；已经发出的等它有结果，由调用方解开。 */
    signal?: AbortSignal;
}): Promise<PhoneLockOutcome> => {
    try {
        const presets = await fetchLatchPresets(access);
        onPresets?.(presets);
        const chosen = resolvePreset(presets, preset);
        if (!chosen) return { ok: false, reason: 'preset' };
        const post = async (onConflict: 'reject' | 'replace'): Promise<{ lock: LatchLock; push: LatchPush }> => {
            signal?.throwIfAborted();
            return request(access, 'POST', '/locks', {
                identity,
                body: { until: new Date(until).toISOString(), ...(note ? { note } : {}), ...chosen, reference, onConflict },
            });
        };
        let unanswered: LatchError | null = null;
        const answer = await post('reject').catch((error: unknown) => {
            if (error instanceof LatchError && error.lock?.reference === reference) return post('replace');
            throw error;
        }).catch((error: unknown) => {
            if (!(error instanceof LatchError && error.unanswered)) throw error;
            unanswered = error;
            return null;
        });
        // 有答复时核对编号：同一条消息重放拿到的是第一次的结果，那把锁可能早就结束了。
        // 没有答复时认 reference 和到期时刻：同一个角色更早那把的到期时刻不同。
        const current = await confirmPhoneLock(access);
        const lock = current === undefined ? answer?.lock
            : answer ? (current?.id === answer.lock.id ? current : null)
            : current?.reference === reference && Date.parse(current.until ?? '') === until ? current : null;
        if (lock) {
            const name = presets.find(item => item.id === lock.presetId)?.name;
            return { ok: true, lockId: lock.id, until: Date.parse(lock.until!), ...(name ? { preset: name } : {}), push: answer?.push ?? 'pending' };
        }
        if (answer) return { ok: false, reason: 'ended' };
        console.warn('[latch] 锁定手机未收到答复', unanswered);
        return { ok: false, reason: current === undefined ? 'unknown' : failureOf(unanswered) };
    } catch (error) {
        if (signal?.aborted && !(error instanceof LatchError)) return { ok: false, reason: 'ended' };
        const reason = failureOf(error);
        if (reason !== 'occupied') console.warn('[latch] 锁定手机失败', error);
        return { ok: false, reason };
    }
};

/** 手机上此刻那把锁是 owns 认的，就结束它；别的锁不动。 */
export const unlockPhone = async (access: LatchAccess, owns: (lock: LatchLock) => boolean): Promise<PhoneLockOutcome> => {
    let lock: LatchLock | null = null;
    try {
        lock = await fetchPhoneLock(access);
        if (!lock || !owns(lock)) return { ok: true, push: 'none' };
        // 编号在路径里，同一把锁重复结束得到同一个结果，不用另给身份
        const { push } = await request(access, 'POST', `/locks/${encodeURIComponent(lock.id)}/end`, { body: { reason: '由糯米机解除' } });
        return { ok: true, lockId: lock.id, push };
    } catch (error) {
        // 结束之前已经在别处结束或被覆盖
        if (lock && error instanceof LatchError && error.code === 'lock_not_found') return { ok: true, lockId: lock.id, push: 'none' };
        console.warn('[latch] 解除手机锁定失败', error);
        if (!lock || !(error instanceof LatchError && error.unanswered)) return { ok: false, reason: failureOf(error) };
        const current = await confirmPhoneLock(access);
        if (current === undefined) return { ok: false, reason: 'unknown' };
        return current?.id === lock.id ? { ok: false, reason: failureOf(error) } : { ok: true, lockId: lock.id, push: 'pending' };
    }
};

// ─── 网站白名单 ───────────────────────────────────────────────────────────

/** 父域名在名单里就算放行，Latch 连子域名一起放。 */
const covers = (sites: string[], host: string) => sites.some(site => host === site || host.endsWith(`.${site}`));

/** 还没放行这个域名的名单：'' 是通用名单，其余是有自己名单的预设编号。跟随通用的预设不用单独改。 */
export const fetchMissingSiteLists = async (access: LatchAccess, presets: LatchPreset[], host: string): Promise<string[]> => [
    ...(covers((await fetchStatus(access)).allowedSites, host) ? [] : ['']),
    ...presets.filter(preset => !preset.inheritsAllowedSites && !covers(preset.allowedSites, host)).map(preset => preset.id),
];

export const allowLatchSite = async (access: LatchAccess, lists: string[], host: string): Promise<void> => {
    for (const id of lists) {
        const scope = id ? `/presets/${encodeURIComponent(id)}` : '';
        await request(access, 'PUT', `${scope}/allowed-sites/${encodeURIComponent(host)}`);
    }
};
