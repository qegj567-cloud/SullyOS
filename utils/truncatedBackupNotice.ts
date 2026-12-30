// iOS / Safari 16.4、16.5 的系统压缩会让备份缺少结尾且不报错（docs/backup-pipeline.md「平台事实」）。
// 现在导出已不经过系统压缩，但以前在这类系统上导出的备份仍可能是坏的，提示一次请用户重新导出。
import { getBackupReminderState } from './backupReminder';

/** 设备状态，不进备份（utils/userSpaceBackup.ts 的 privateLocalExcluded）。 */
export const TRUNCATED_BACKUP_NOTICE_KEY = 'sullyos_notice_truncated_backup_v1';

const isIPhoneOrIPad = (ua: string) => /iPhone|iPad|iPod/.test(ua);

/** 此系统的压缩接口有没有这个缺陷。iPad 上的 Safari 默认自称 Mac，与 Mac 一样看 Safari 版本。 */
export function hasTruncatingCompression(ua: string): boolean {
    if (isIPhoneOrIPad(ua)) return /\bOS 16_[45](?!\d)/.test(ua);
    return /Macintosh/.test(ua) && /Version\/16\.[45](?!\d).*Safari\//.test(ua);
}

/** 文案里的系统名称。 */
export const truncatingSystemName = (ua: string): string => isIPhoneOrIPad(ua) ? 'iOS' : 'Safari';

/** 点过任意一个按钮，或确认不需要提示之后调用。 */
export function markTruncatedBackupNoticeSeen(): void {
    try { localStorage.setItem(TRUNCATED_BACKUP_NOTICE_KEY, '1'); }
    catch (error) { console.warn('[backup] 备份提示的已读状态未能保存', error); }
}

/**
 * 启动时判断一次。这时还没备份过的不提示并直接记为已读：之后的备份都由修好的版本导出，不必再问。
 */
export function shouldShowTruncatedBackupNotice(ua: string = navigator.userAgent): boolean {
    if (!hasTruncatingCompression(ua) || localStorage.getItem(TRUNCATED_BACKUP_NOTICE_KEY)) return false;
    if (getBackupReminderState().lastBackupAt > 0) return true;
    markTruncatedBackupNoticeSeen();
    return false;
}
