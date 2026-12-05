/**
 * 自动备份的设置、状态和纯逻辑（iOS 安装包）。设计见 docs/auto-backup.md。
 *
 * 只放能直接测的部分：设置的默认值与收敛、到点判断、文件名、保留份数挑选、设置弹窗只弹一次。
 * 真正跑备份、碰原生文件的在 utils/autoBackup.ts。
 *
 * 状态存在一个 localStorage 键里，属于设备状态：各用户空间共用（自动备份本来就打包全部用户），
 * 不进备份——恢复到另一台设备时，那边的「上次备份」和文件夹里的文件对不上。
 */

export const AUTO_BACKUP_KEY = 'sullyos_auto_backup_v1';
/** Documents 下放自动备份的文件夹，「文件」App 里看到的就是这个名字。 */
export const AUTO_BACKUP_FOLDER = '自动备份';

const DAY_MS = 24 * 60 * 60 * 1000;

export const AUTO_BACKUP_INTERVALS = [1, 3, 7] as const;
export type AutoBackupIntervalDays = typeof AUTO_BACKUP_INTERVALS[number];
export const AUTO_BACKUP_INTERVAL_LABELS: Record<AutoBackupIntervalDays, '每天' | '每 3 天' | '每周'> = { 1: '每天', 3: '每 3 天', 7: '每周' };

export const AUTO_BACKUP_MIN_KEEP = 1;
export const AUTO_BACKUP_MAX_KEEP = 10;
export const AUTO_BACKUP_DEFAULT_KEEP = 3;

/** 没成功过时的可用空间下限；成功过就按上次大小的 1.2 倍，取两者大的那个。 */
export const AUTO_BACKUP_MIN_FREE_BYTES = 200 * 1024 * 1024;
/** 自动触发失败、中断或空间不足后，隔这么久才再试，免得每次回到前台都重跑一遍整份备份。「立即备份」不受限。 */
export const AUTO_BACKUP_RETRY_COOLDOWN_MS = 60 * 60 * 1000;

export type AutoBackupResult = '成功' | '失败' | '空间不足' | '中断';

export interface AutoBackupSettings {
    enabled: boolean;
    intervalDays: AutoBackupIntervalDays;
    keep: number;
}

export interface AutoBackupState extends AutoBackupSettings {
    /** 上次成功的时间（ms），0 = 没成功过 */
    lastSuccessAt: number;
    /** 上次成功写出的文件大小（字节） */
    lastSize: number;
    lastResult?: AutoBackupResult;
    lastAttemptAt: number;
    /** 正在跑的那次的开始时间；正常结束会清掉，留着说明上次跑到一半 App 被关掉了 */
    runningSince?: number;
    /** iOS 包的自动备份设置弹窗看过没有 */
    setupDialogSeen: boolean;
}

export const clampKeep = (n: unknown): number => {
    const v = Math.round(Number(n));
    if (!Number.isFinite(v)) return AUTO_BACKUP_DEFAULT_KEEP;
    return Math.min(AUTO_BACKUP_MAX_KEEP, Math.max(AUTO_BACKUP_MIN_KEEP, v));
};

const normalizeInterval = (n: unknown): AutoBackupIntervalDays =>
    (AUTO_BACKUP_INTERVALS as readonly number[]).includes(Number(n)) ? Number(n) as AutoBackupIntervalDays : 1;

const RESULTS: readonly AutoBackupResult[] = ['成功', '失败', '空间不足', '中断'];

export function normalizeAutoBackupState(raw: unknown): AutoBackupState {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
    return {
        enabled: r.enabled !== false,
        intervalDays: normalizeInterval(r.intervalDays),
        keep: clampKeep(r.keep ?? AUTO_BACKUP_DEFAULT_KEEP),
        lastSuccessAt: num(r.lastSuccessAt),
        lastSize: num(r.lastSize),
        lastResult: RESULTS.includes(r.lastResult as AutoBackupResult) ? r.lastResult as AutoBackupResult : undefined,
        lastAttemptAt: num(r.lastAttemptAt),
        runningSince: num(r.runningSince) || undefined,
        setupDialogSeen: r.setupDialogSeen === true,
    };
}

export function readAutoBackupState(): AutoBackupState {
    let raw: unknown;
    try { raw = JSON.parse(localStorage.getItem(AUTO_BACKUP_KEY) || 'null'); } catch { raw = null; }
    return normalizeAutoBackupState(raw);
}

export function writeAutoBackupState(patch: Partial<AutoBackupState>): AutoBackupState {
    const next = normalizeAutoBackupState({ ...readAutoBackupState(), ...patch });
    try { localStorage.setItem(AUTO_BACKUP_KEY, JSON.stringify(next)); } catch { /* 存不进去本次照旧按内存里的值跑 */ }
    return next;
}

/** 到点了没有：开着，且距上次成功满一个间隔；自动触发时失败过的还要过了冷却期。 */
export function isAutoBackupDue(state: AutoBackupState, now: number): boolean {
    if (!state.enabled) return false;
    if (now - state.lastSuccessAt < state.intervalDays * DAY_MS) return false;
    if (state.lastResult && state.lastResult !== '成功' && now - state.lastAttemptAt < AUTO_BACKUP_RETRY_COOLDOWN_MS) return false;
    return true;
}

export const shouldShowAutoBackupSetup = (state: AutoBackupState): boolean => !state.setupDialogSeen;

/** 开始前要求的可用空间。 */
export const requiredFreeBytes = (state: AutoBackupState): number =>
    Math.max(Math.ceil(state.lastSize * 1.2), AUTO_BACKUP_MIN_FREE_BYTES);

const FILE_PATTERN = /^SullyOS-自动备份-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.zip$/;
const pad = (n: number) => String(n).padStart(2, '0');

/** 按本地时间起名，字典序就是时间顺序。精确到秒，同一分钟点两次「立即备份」也不撞名。 */
export function autoBackupFileName(date: Date): string {
    return `SullyOS-自动备份-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.zip`;
}

export const isAutoBackupFileName = (name: string): boolean => FILE_PATTERN.test(name);

/** 从文件名读回本地时间；不是自动备份的文件返回 null。 */
export function autoBackupFileTime(name: string): Date | null {
    const m = FILE_PATTERN.exec(name);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

/** 超出保留份数、该删的文件：只认自动备份命名的 .zip，新的留 keep 份，其余文件（含 .partial）一概不碰。 */
export function selectExpiredAutoBackups(names: readonly string[], keep: number): string[] {
    return names.filter(isAutoBackupFileName).sort().reverse().slice(clampKeep(keep));
}

/** 开始一次之前要清掉的上次残留：只认自动备份命名加 .partial 后缀的。 */
export const isStaleAutoBackupPartial = (name: string): boolean =>
    name.endsWith('.partial') && isAutoBackupFileName(name.slice(0, -'.partial'.length));

// ── 使用统计用的固定取值，全部写死在这里 ──
const KEEP_LABELS = ['1份', '2份', '3份', '4份', '5份', '6份', '7份', '8份', '9份', '10份'] as const;
const INTERVAL_EVENT_LABELS: Record<AutoBackupIntervalDays, '每天' | '每3天' | '每周'> = { 1: '每天', 3: '每3天', 7: '每周' };
export const autoBackupIntervalEventLabel = (s: AutoBackupSettings) => INTERVAL_EVENT_LABELS[normalizeInterval(s.intervalDays)];
export const autoBackupKeepEventLabel = (s: AutoBackupSettings) => KEEP_LABELS[clampKeep(s.keep) - 1];
/** 冷启动快照那一格：`关`，或者 `每天 3份` 这样的组合。 */
export const autoBackupSnapshotValue = (s: AutoBackupSettings): string =>
    s.enabled ? `${autoBackupIntervalEventLabel(s)} ${autoBackupKeepEventLabel(s)}` : '关';

/** 成功那次的大小档位。 */
export function autoBackupSizeBucket(bytes: number): '<50MB' | '50-200MB' | '200MB-1GB' | '1GB+' {
    const MB = 1024 * 1024;
    if (bytes < 50 * MB) return '<50MB';
    if (bytes < 200 * MB) return '50-200MB';
    if (bytes < 1024 * MB) return '200MB-1GB';
    return '1GB+';
}

/** 界面上的时间：`12月5日 09:30`。 */
export function formatAutoBackupTime(ms: number): string {
    const d = new Date(ms);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 存储用量面板和存储空间组件里那一行：关着、还没成功过，或上次成功的时间。 */
export function autoBackupStatusText(state: AutoBackupState): string {
    if (!state.enabled) return '自动备份已关';
    if (!state.lastSuccessAt) return '还没有自动备份';
    return `上次自动备份 ${formatAutoBackupTime(state.lastSuccessAt)}`;
}
