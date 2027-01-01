/**
 * 首次启动确认页：判定这台设备要不要先确认，以及确认结果的存取。见 docs/legal-consent.md。
 */
import { IS_IOS_PACKAGE, packageHas } from './iosPackage';

/** 当前《用户协议》《隐私政策》的版本。随确认记录存下来，版本变了不会要求重新确认。 */
export const LEGAL_VERSION = '2027-01-01';

/**
 * 最近一次重大修订：确认时的版本比它早的设备，启动后提示一次改了什么。
 * 只有新增收集类型、变更目的或影响用户权利的修订才更新这里，版本号与当次的 LEGAL_VERSION 相同；
 * 措辞调整只改 LEGAL_VERSION。iOS 安装包没有的功能在那里不列。
 */
export const LEGAL_REVISION: { version: string; changes: string[] } = {
    version: '2027-01-01',
    changes: [
        '「同行」开启镜头时发送的视频片段',
        '备份文件包含的密钥与凭据',
        '餐饮点单时发送的位置信息',
        '食品条码查询使用的第三方数据库',
        '连接 Latch 锁定手机时发送的内容',
        ...(packageHas('communityFeedback') ? ['社区反馈的发布内容与处理方式'] : []),
        ...(IS_IOS_PACKAGE ? [] : ['安卓版随行桌宠使用的系统权限']),
    ],
};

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
 * 首次写入只来自用户亲手点「我已知悉，继续使用」（components/PhoneShell.tsx）；应用挂载后 localStorage 镜像
 * 会回填以前点过的值（utils/lsMirror.ts），晚于这里的判定。免责弹窗不点就用不了应用，所以这一版之前真正用过的人都有它。
 * 判定在 appEntry 模块顶层、应用挂载之前同步执行，免责弹窗此时还没机会出现。
 */
const PRIOR_USE_KEY = 'sullyos_disclaimer_accepted';

export interface LegalConsentRecord {
    version: string;
    acceptedAt: number;
    /** 这一版之前就在用、静默记为已确认的设备。 */
    legacy: boolean;
    /** 看过的最近一次重大修订提示，没看过任何一次时没有这一项。 */
    revisionSeen?: string;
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

function write(storage: Storage | null, record: LegalConsentRecord): boolean {
    try {
        storage!.setItem(LEGAL_CONSENT_KEY, JSON.stringify(record));
        return true;
    } catch (error) {
        console.warn(`[legal] 确认记录写入失败：${LEGAL_CONSENT_KEY}`, error);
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
    write(storage, { version: LEGAL_VERSION, acceptedAt: now, legacy: true });
    return false;
}

/** 用户点了「同意并继续」。写不进去时返回 false，调用方照常放行本次页面会话。 */
export function acceptLegalConsent(storage: Storage | null = defaultStorage(), now = Date.now()): boolean {
    return write(storage, { version: LEGAL_VERSION, acceptedAt: now, legacy: false });
}

function readRecord(storage: Storage | null): LegalConsentRecord | null {
    try {
        const record: unknown = JSON.parse(storage!.getItem(LEGAL_CONSENT_KEY) ?? 'null');
        return isRecord(record) ? record : null;
    } catch {
        return null; // 读不了或记录损坏：确认页会先出现，这里不另外提示
    }
}

/** 这台设备要不要提示最近一次重大修订。静默记为已确认的老设备没看过确认页，不论记的是哪一版都提示。 */
export function isLegalRevisionUnread(storage: Storage | null = defaultStorage()): boolean {
    const record = readRecord(storage);
    if (!record) return false;
    return (record.revisionSeen ?? (record.legacy ? '' : record.version)) < LEGAL_REVISION.version;
}

/** 提示关掉后记下来。写不进去时下次启动再提示一次。 */
export function markLegalRevisionSeen(storage: Storage | null = defaultStorage()): void {
    const record = readRecord(storage);
    if (record) write(storage, { ...record, revisionSeen: LEGAL_REVISION.version });
}
