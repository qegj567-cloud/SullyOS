/**
 * SullyOS 只恢复自身备份。
 *
 * v1 SullyOS 备份仍是宽松的单根 data.json，不能仅靠扩展名或 ZIP 布局识别来源；
 * 这里拦截已经明确属于旧第三方迁移格式的顶层字段。检查必须在任何数据库写入前完成。
 */
import { trackEvent } from './analytics';
import type { BackupMissingAsset } from './backupMissingAssets';
import { RELEASE_CHANNEL, RELEASE_CHANNEL_STORAGE_KEY, type ReleaseChannel } from './releaseChannel';
import { EMOTION_API_MIGRATED_KEY } from './apiSlots';
import { readBackupField } from './backupFormat';
import { TRACE_INTERVAL_MS, formatTraceBytes, traceFooter, type TaskTraceReport } from './taskTrace';
import { flushLocalDocuments } from './localDocuments';

/**
 * 当 canary 分支引入正式版无法安全读取的同表破坏性数据格式变更时，在 canary 分支将其设为 true：
 * 此时 canary 导出的备份会写入 `canaryOnly: true`，正式版在写第一行数据库前直接拒绝导入。
 * 普通向后兼容改动保持 false（正式版仅在写库前弹窗提示确认）；随改动合入正式版前改回 false。
 */
export const CANARY_BREAKING_BACKUP = false;

/** 用户在写库前的二次确认弹窗里主动点取消，不算导入失败。 */
export class BackupImportCancelledError extends Error {
    constructor(message = '已取消备份恢复') {
        super(message);
        this.name = 'BackupImportCancelledError';
    }
}

/** 能归类的恢复失败。原因码给使用统计用，文案会改、外面还会再包一层，不能拿来判断。 */
export type RestoreFailureReason = 'media_mismatch';
export class BackupRestoreError extends Error {
    /** logText 是同一句话的日志写法，点名用户的换成编号；提示里没有点名时不用给。 */
    constructor(readonly reason: RestoreFailureReason, message: string, readonly logText = message) { super(message); }
}
function findRestoreError(error: unknown): BackupRestoreError | undefined {
    for (let current = error; current instanceof Error; current = current.cause) if (current instanceof BackupRestoreError) return current;
    return undefined;
}
/** 沿着 cause 找原因码，没有时为 undefined。 */
export const restoreFailureReason = (error: unknown): RestoreFailureReason | undefined => findRestoreError(error)?.reason;
/** 报错写进日志时用的文字：点名用户的换成编号，其余原样。error 可以是外面又包了一层的。 */
export function backupErrorForLog(error: unknown, text: string): string {
    const found = findRestoreError(error);
    return found ? text.replaceAll(found.message, found.logText) : text;
}

export function isBackupImportCancelled(error: unknown): error is BackupImportCancelledError {
    return error instanceof BackupImportCancelledError
        || (!!error && typeof error === 'object' && (error as { name?: unknown }).name === 'BackupImportCancelledError');
}

export function buildBackupChannelMeta(
    channel: ReleaseChannel = RELEASE_CHANNEL,
    breaking: boolean = CANARY_BREAKING_BACKUP,
): { releaseChannel: ReleaseChannel; canaryOnly?: true } {
    return channel === 'canary' && breaking
        ? { releaseChannel: channel, canaryOnly: true }
        : { releaseChannel: channel };
}

export interface CanaryBackupProbeTarget {
    releaseChannel?: unknown;
    canaryOnly?: unknown;
    settings?: Record<string, unknown>;
    spaces?: Array<{ local?: Record<string, unknown> }>;
    eventNotifFlags?: Record<string, unknown>;
}

/** 识别备份是否导出自 canary（同时兼容未写顶层 releaseChannel、但保留了旧通道键的存量备份包）。 */
export function detectCanaryBackupOrigin(source: CanaryBackupProbeTarget | null | undefined): {
    fromCanary: boolean;
    canaryOnly: boolean;
} {
    if (!source || typeof source !== 'object') return { fromCanary: false, canaryOnly: false };
    const canaryOnly = source.canaryOnly === true;
    if (canaryOnly || source.releaseChannel === 'canary') {
        return { fromCanary: true, canaryOnly };
    }
    if (source.releaseChannel === 'stable') {
        return { fromCanary: false, canaryOnly: false };
    }
    const legacyInSettings = source.settings?.[RELEASE_CHANNEL_STORAGE_KEY] === 'canary';
    const legacyInFlags = source.eventNotifFlags?.[RELEASE_CHANNEL_STORAGE_KEY] === 'canary';
    const legacyInSpaces = Array.isArray(source.spaces)
        && source.spaces.some(space => space?.local?.[RELEASE_CHANNEL_STORAGE_KEY] === 'canary');
    return {
        fromCanary: legacyInSettings || legacyInFlags || legacyInSpaces,
        canaryOnly: false,
    };
}

/**
 * 正式版导入 canary 备份时的写库前门禁：
 * - 当前运行在 canary 时直接放行；
 * - 备份标了 `canaryOnly: true` 时在正式版一律硬拦抛错，不写一行数据库；
 * - 普通 canary 备份在正式版触发二次确认回调，用户取消则抛 `BackupImportCancelledError` 安静中止。
 */
export async function enforceCanaryBackupGate(
    source: CanaryBackupProbeTarget | null | undefined,
    options?: {
        currentChannel?: ReleaseChannel;
        confirmCanaryRestore?: () => boolean | Promise<boolean>;
    },
): Promise<void> {
    const currentChannel = options?.currentChannel ?? RELEASE_CHANNEL;
    if (currentChannel === 'canary') return;
    const { fromCanary, canaryOnly } = detectCanaryBackupOrigin(source);
    if (!fromCanary) return;
    if (canaryOnly) {
        throw new Error('此备份来自包含不兼容数据改动的 canary 测试版，当前正式版无法安全导入；请先切换到 canary 通道，或在该改动合并至正式版后再恢复。');
    }
    if (options?.confirmCanaryRestore) {
        const confirmed = await options.confirmCanaryRestore();
        if (!confirmed) throw new BackupImportCancelledError();
    }
}

/**
 * 情绪 API 收成全局设置的版本进正式版的时间。之前导出的备份里，情绪 API 按角色各存一份（emotionConfig.api），
 * 现在运行时只认全局设置，这些旧字段恢复后不再生效。导入前只提醒用户重新配置，不把旧字段收进全局。
 */
export const GLOBAL_EMOTION_API_SINCE = Date.parse('2026-11-30T00:00:00+08:00');

const carriesLegacyEmotionApi = (rows: unknown): boolean => Array.isArray(rows) && rows.some(row => {
    const baseUrl = (row as { emotionConfig?: { api?: { baseUrl?: unknown } } } | null)?.emotionConfig?.api?.baseUrl;
    return typeof baseUrl === 'string' && !!baseUrl.trim();
});

/** 旧的单用户备份（v1/v2/v3）：没有全局情绪 API、导出时间早于全局版本，且有角色带着旧的情绪 API。 */
export async function backupHasLegacyEmotionApi(data: { timestamp?: unknown; apiConfig?: { emotionApi?: unknown } | null; characters?: unknown }): Promise<boolean> {
    // 缺导出时间的按旧备份处理
    if (data.apiConfig?.emotionApi || Number(data.timestamp) >= GLOBAL_EMOTION_API_SINCE) return false;
    return carriesLegacyEmotionApi(await readBackupField(data.characters));
}

/** 多用户备份的旧包没有导出时间：没带一次性迁移标记、也没有全局情绪 API 的，再逐页查角色。 */
export async function spaceArchiveHasLegacyEmotionApi(
    manifest: { settings?: Record<string, unknown>; spaces?: Array<{ stores?: Record<string, unknown> }> } | null | undefined,
    readText: (path: string) => Promise<string | null | undefined>,
): Promise<boolean> {
    const settings = manifest?.settings || {};
    if (settings[EMOTION_API_MIGRATED_KEY]) return false;
    try {
        if (JSON.parse(String(settings.os_api_config ?? 'null'))?.emotionApi) return false;
    } catch { /* 设置坏了交给导入本身的校验 */ }
    for (const space of manifest?.spaces || []) {
        const paths = space?.stores?.characters;
        for (const path of Array.isArray(paths) ? paths : []) {
            const text = typeof path === 'string' ? await readText(path) : null;
            if (!text) continue;
            try {
                if (carriesLegacyEmotionApi(JSON.parse(text))) return true;
            } catch { /* 分片坏了交给导入本身的校验 */ }
        }
    }
    return false;
}

const UNSUPPORTED_THIRD_PARTY_FIELDS = [
    'vectorMemories',
    'extraLocalStorageConfig',
] as const;

export function assertSupportedSullyBackup(input: unknown): asserts input is Record<string, unknown> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        trackEvent('拒绝导入第三方备份', { reason: 'invalid_shape' });
        throw new Error('备份内容无效：只支持 SullyOS·糯米机 导出的 ZIP 或 JSON 备份。');
    }

    const record = input as Record<string, unknown>;
    if (UNSUPPORTED_THIRD_PARTY_FIELDS.some(field => Object.prototype.hasOwnProperty.call(record, field))) {
        trackEvent('拒绝导入第三方备份', { reason: 'third_party_field' });
        throw new Error('不支持导入第三方系统备份，请选择由 SullyOS·糯米机 导出的 ZIP 或 JSON 文件。');
    }
}

export const IMPORT_IN_PROGRESS_KEY = 'sullyos_import_in_progress_v1';

/**
 * 「导入中」标记：启动时据此提示重新导入，同时写进系统调试终端（describeImportMarker），恢复后的云端清理也据此停手。
 * 存在本机文档库（localDocumentKeys.ts），只有这一份。
 *
 * 读包、校验阶段的进度更新不落盘，beginWrite（即将写库）写下第一笔并等它提交，所以写库前失败不会留下标记，
 * 第一张表动之前标记一定已经在磁盘上，整个浏览器被结束也不会丢。写不进去就抛错、不开始恢复：
 * 这时本机数据还原样，而标记都存不下的设备，接下来的表和设置多半也写不完。
 * 之后的进度换了步骤就写，同一步里按 TRACE_INTERVAL_MS 节流：阶段、步骤（多用户恢复的「正在写入」）、用户 · 表或板块、第几页或第几条。
 * 报错结束时不删，改记 error：库已经写了一半，要靠它提示重新导入。只有成功或迁入失败已回滚干净时才删，
 * 删除同样等提交，之后才能刷新页面。
 */
export function createImportProgressMarker(source: string, storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage, flush: () => Promise<void> = flushLocalDocuments) {
    let startedAt: number | null = null, lastStep: string | undefined, lastWrite = 0;
    const build = (globalThis as { __APP_BUILD_ID__?: unknown }).__APP_BUILD_ID__;
    const update = (phase: string, fields: Record<string, unknown> = {}) => {
        if (startedAt === null) return;
        const step = JSON.stringify([phase, fields.stage, fields.current]), now = performance.now();
        if (step === lastStep && now - lastWrite < TRACE_INTERVAL_MS) return;
        lastStep = step; lastWrite = now;
        try {
            storage.setItem(IMPORT_IN_PROGRESS_KEY, JSON.stringify({ startedAt, updatedAt: Date.now(), phase, source, ...(typeof build === 'string' && build ? { build } : {}), ...fields }));
        } catch { /* 进度少记一笔不影响恢复，第一笔已经在磁盘上 */ }
    };
    return {
        get writingStarted() { return startedAt !== null; },
        beginWrite: async (phase = 'database') => {
            if (startedAt !== null) return;
            startedAt = Date.now();
            update(phase);
            try { await flush(); }
            catch (error) {
                startedAt = null; // 没提交的那一笔由文档库退回，上一次恢复留下的标记还在
                throw new Error('无法保存恢复进度，恢复尚未开始，本机数据未改动。请检查可用空间后重试。', { cause: error });
            }
        },
        update,
        clear: async () => {
            startedAt = null;
            try { storage.removeItem(IMPORT_IN_PROGRESS_KEY); await flush(); }
            catch (error) { console.warn('[backup] 「导入中」标记没有清除，下次启动会再提示一次', error); }
        },
    };
}

export interface ImportProgressMarker {
    startedAt?: number; updatedAt?: number; phase?: string; source?: string; sourceSize?: number; build?: string;
    /** 多用户恢复的步骤，如「正在清空」「正在写入」「正在写入图片」「正在收尾」 */
    stage?: string;
    current?: string; currentFile?: string; currentFileSize?: number;
    assetDone?: number; assetTotal?: number; itemDone?: number; itemTotal?: number;
    error?: string;
}

export const importPhaseLabel = (phase?: string) => {
    switch (phase) {
        case 'parsing': return '解析备份文件';
        case 'assets': return '恢复备份素材';
        case 'database': return '写入数据库';
        case 'settings': return '恢复系统设置';
        case 'error': return '导入报错';
        default: return '导入流程';
    }
};

/** 标记写成日志文本。备份文件名不写进去，只写大小。 */
export function describeImportMarker(marker: ImportProgressMarker): string {
    const lines = [`停在：${importPhaseLabel(marker.phase)}${marker.stage ? ` · ${marker.stage}` : ''}`];
    if (marker.current) lines.push(`当前部分：${marker.current}`);
    if (typeof marker.itemTotal === 'number' && marker.itemTotal > 0) lines.push(`进度：${marker.itemDone || 0} / ${marker.itemTotal}`);
    if (typeof marker.assetTotal === 'number' && marker.assetTotal > 0) lines.push(`素材：${marker.assetDone || 0} / ${marker.assetTotal}`);
    if (marker.currentFile) lines.push(`当前文件：${marker.currentFile}${typeof marker.currentFileSize === 'number' ? ` · ${formatTraceBytes(marker.currentFileSize)}` : ''}`);
    if (typeof marker.sourceSize === 'number') lines.push(`备份文件大小：${formatTraceBytes(marker.sourceSize)}`);
    if (marker.error) lines.push(`报错：${marker.error}`);
    if (typeof marker.startedAt === 'number') lines.push(...traceFooter({ version: 1, startedAt: marker.startedAt, updatedAt: marker.updatedAt ?? marker.startedAt, build: marker.build }));
    return lines.join('\n');
}

/**
 * 启动时读「导入中」标记生成日志，不删：标记的去留归重新导入的提示管，没有重新导入成功之前每次启动都会再报一次。
 */
export function readImportMarkerReport(storage?: Pick<Storage, 'getItem'>): TaskTraceReport | null {
    let text: string | null = null;
    try { text = (storage ?? localStorage).getItem(IMPORT_IN_PROGRESS_KEY); } catch { return null; }
    if (!text) return null;
    let marker: ImportProgressMarker | null = null;
    try { const parsed = JSON.parse(text); if (parsed && typeof parsed === 'object') marker = parsed; } catch { /* 用下面的兜底句 */ }
    const failed = !!marker?.error;
    return {
        key: IMPORT_IN_PROGRESS_KEY, source: '备份恢复',
        title: failed ? '上次备份恢复失败' : '上次备份恢复未完成',
        advice: '数据可能仅恢复了一部分，请重新导入同一备份文件。如果再次失败，请复制下方技术详情中的日志并发送给开发者。',
        detail: marker ? describeImportMarker(marker) : '诊断信息无法读取。',
    };
}

/**
 * 恢复时跳过的损坏素材、因为这一版应用太旧没有恢复的自定义 App，以及媒体包里与本机对不上的角色和用户数：恢复写完库立刻刷新页面，先存在这里，重启后弹一次提示再清掉。
 * `sullyos_notice_` 前缀的键各用户空间共用（见 userSpaces.ts 的 isSharedSpaceKey）：迁入为新用户后
 * 当前空间换成了新用户，按空间存的键在那边读不到。
 */
export const RESTORE_DAMAGED_ASSETS_KEY = 'sullyos_notice_restore_damaged_assets_v1';
const DAMAGED_ASSETS_KEPT = 200;

/** 媒体包里有图片、本机没有对应记录的角色数，和不在本机的用户数。角色只在本机有的用户里数。 */
export interface UnmatchedMedia { characters: number; users: number }

export interface RestoreDamagedAssets {
    /** 实际跳过的份数；items 最多留前 200 份，免得撑爆 localStorage */
    total: number;
    items: BackupMissingAsset[];
    /** 要求更新版本应用、没有恢复的自定义 App 名字 */
    outdatedApps?: string[];
    unmatched?: UnmatchedMedia;
    /** 地址与本机不同、密钥没有填回的设置类别 */
    unfilledSecrets?: string[];
}

export function saveRestoreDamagedAssets(items: readonly BackupMissingAsset[], storage: Pick<Storage, 'setItem'> = localStorage, outdatedApps: readonly string[] = [], unmatched?: UnmatchedMedia, unfilledSecrets: readonly string[] = []): void {
    const notMatched = !!unmatched && (unmatched.characters > 0 || unmatched.users > 0);
    if (!items.length && !outdatedApps.length && !notMatched && !unfilledSecrets.length) return;
    try {
        storage.setItem(RESTORE_DAMAGED_ASSETS_KEY, JSON.stringify({
            total: items.length, items: items.slice(0, DAMAGED_ASSETS_KEPT),
            ...(outdatedApps.length ? { outdatedApps: outdatedApps.slice(0, DAMAGED_ASSETS_KEPT) } : {}),
            ...(notMatched ? { unmatched } : {}),
            ...(unfilledSecrets.length ? { unfilledSecrets: [...unfilledSecrets] } : {}),
        } satisfies RestoreDamagedAssets));
    } catch { /* 存不下就不提示，恢复本身不受影响 */ }
}

export function readRestoreDamagedAssets(storage: Pick<Storage, 'getItem'> = localStorage): RestoreDamagedAssets | null {
    try {
        const parsed = JSON.parse(storage.getItem(RESTORE_DAMAGED_ASSETS_KEY) || 'null');
        if (!parsed || !Array.isArray(parsed.items)) return null;
        const apps: string[] = Array.isArray(parsed.outdatedApps) ? parsed.outdatedApps.filter((name: unknown) => typeof name === 'string') : [];
        const items = parsed.items.filter((item: any) => item && typeof item.id === 'string')
            .map((item: any): BackupMissingAsset => ({ id: item.id, locations: [], reason: 'damaged',
                ...((item.kind === 'audio' || item.kind === 'attachment') && { kind: item.kind }), ...(item.kept === true && { kept: true }) }));
        const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
        const unmatched = { characters: count(parsed.unmatched?.characters), users: count(parsed.unmatched?.users) };
        const notMatched = unmatched.characters > 0 || unmatched.users > 0;
        const unfilledSecrets: string[] = Array.isArray(parsed.unfilledSecrets) ? parsed.unfilledSecrets.filter((name: unknown) => typeof name === 'string') : [];
        return items.length || apps.length || notMatched || unfilledSecrets.length ? {
            total: Math.max(Number(parsed.total) || 0, items.length), items,
            ...(apps.length ? { outdatedApps: apps } : {}), ...(notMatched ? { unmatched } : {}), ...(unfilledSecrets.length ? { unfilledSecrets } : {}),
        } : null;
    } catch {
        return null;
    }
}

export function clearRestoreDamagedAssets(storage: Pick<Storage, 'removeItem'> = localStorage): void {
    try { storage.removeItem(RESTORE_DAMAGED_ASSETS_KEY); } catch { /* ignore */ }
}
