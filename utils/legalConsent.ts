/**
 * 首次启动确认页：判定这台设备要不要先确认，以及确认结果的存取。见 docs/legal-consent.md。
 */

/** 当前《用户协议》《隐私政策》的版本。只随确认记录存下来，版本变了不会要求重新确认。 */
export const LEGAL_VERSION = '2026-12-24';

/**
 * 确认记录。`sullyos_notice_` 前缀让它各用户空间共用；它描述的是这台设备，
 * 不进备份（userSpaceBackup.ts 的 privateLocalExcluded 排除）。
 */
export const LEGAL_CONSENT_KEY = 'sullyos_notice_legal_consent_v1';

/** 反馈、举报和协议正文里统一使用的联系邮箱与运营方署名。 */
export const LEGAL_CONTACT_EMAIL = 'legal@yukine.cc';
export const LEGAL_OPERATOR = '糯米机开发组';

/**
 * 「用过这台设备」的信号：启动免责弹窗的已读标记。
 * 它只在用户亲手点「我已知悉，继续使用」时写入（components/PhoneShell.tsx），启动流程不会自动写；
 * 免责弹窗不点就用不了应用，所以这一版之前真正用过的人都有它。
 * 判定在 appEntry 模块顶层、应用挂载之前同步执行，免责弹窗此时还没机会出现。
 */
const PRIOR_USE_KEY = 'sullyos_disclaimer_accepted';

export interface LegalConsentRecord {
    version: string;
    acceptedAt: number;
    /** 这一版之前就在用、静默记为已确认的设备。 */
    legacy: boolean;
}

const LEGAL_DOC_IDS = ['privacy', 'terms', 'privacy-en', 'terms-en', 'crisis', 'crisis-en'] as const;
/** 带 -en 的是英文译本，供阅读，确认页同意的仍是中文原文。crisis 是求助提示的功能说明，不需要用户同意。 */
export type LegalDocId = typeof LEGAL_DOC_IDS[number];

/** 网页版 `?legal=<上面的名字>` 直接打开对应正文。 */
export function legalDocFromSearch(search: string): LegalDocId | null {
    const doc = new URLSearchParams(search).get('legal');
    return LEGAL_DOC_IDS.find(id => id === doc) ?? null;
}

function defaultStorage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

function isRecord(value: unknown): value is LegalConsentRecord {
    return !!value && typeof (value as LegalConsentRecord).acceptedAt === 'number';
}

function write(storage: Storage | null, legacy: boolean, now: number): boolean {
    const record: LegalConsentRecord = { version: LEGAL_VERSION, acceptedAt: now, legacy };
    try {
        storage!.setItem(LEGAL_CONSENT_KEY, JSON.stringify(record));
        return true;
    } catch {
        return false;
    }
}

/**
 * 这次启动要不要显示确认页。有使用痕迹、还没有确认记录的设备在这里静默记为已确认。
 * 读不了本地存储时返回 true：多显示一次确认页，好过因为读不到就跳过。
 */
export function needsLegalConsent(storage: Storage | null = defaultStorage(), now = Date.now()): boolean {
    let priorUse: boolean;
    try {
        const raw = storage!.getItem(LEGAL_CONSENT_KEY);
        if (raw !== null && isRecord(JSON.parse(raw))) return false;
        priorUse = storage!.getItem(PRIOR_USE_KEY) !== null;
    } catch {
        return true;
    }
    if (!priorUse) return true;
    // 写不进去也不拦老用户：使用痕迹已经读到了，下次启动会再记一次。
    write(storage, true, now);
    return false;
}

/** 用户点了「同意并继续」。写不进去时返回 false，调用方照常放行本次页面会话。 */
export function acceptLegalConsent(storage: Storage | null = defaultStorage(), now = Date.now()): boolean {
    return write(storage, false, now);
}
