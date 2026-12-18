/**
 * 备份偏好：控制「整包备份里带哪些东西」。
 *
 * 文件导出（手动导出和 iOS 自动备份）经过 OSContext 的 exportSystem，由它读取这份偏好。
 * 个人 GitHub / WebDAV 云备份是自己换机用的，始终携带后台连接和 API 密钥，不受这两个开关影响。
 *
 * 存在设备级的共享设置里（见 userSpaces 的 sharedKeys），切换用户空间不会变。
 */
export interface BackupPreferences {
    /**
     * 文件导出带不带主动消息 2.0 的后端连接（Worker 地址、共享密钥、主密钥、用户 id）。
     * 带上后，拿到备份的人能连上那台 Worker、解开里面的密文，所以默认不带。
     */
    includeBackendConnection: boolean;
    /**
     * 文件导出带不带 API 密钥、密码、令牌这类凭据（登记在 utils/backupSecrets.ts）。
     * 默认带，老用户导出的内容不变；关掉后导出文件里这些字段留空，恢复时本机已有的保留。
     */
    includeApiKeys: boolean;
}

export const BACKUP_PREFERENCES_KEY = 'os_backup_preferences_v1';

export function readBackupPreferences(): BackupPreferences {
    let stored: any = null;
    try { stored = JSON.parse(localStorage.getItem(BACKUP_PREFERENCES_KEY) || 'null'); } catch { /* 损坏按默认值处理 */ }
    return {
        // 只认严格的 true：这一项决定钥匙会不会被打包带走，宁可漏带也不能误带。
        includeBackendConnection: stored?.includeBackendConnection === true,
        // 只认严格的 false：默认带，老用户没碰过这个开关时备份内容和以前一样。
        includeApiKeys: stored?.includeApiKeys !== false,
    };
}

export function updateBackupPreferences(patch: Partial<BackupPreferences>): BackupPreferences {
    const next = { ...readBackupPreferences(), ...patch };
    localStorage.setItem(BACKUP_PREFERENCES_KEY, JSON.stringify(next));
    return next;
}

/**
 * 一次导出实际带哪些东西：调用方显式给了就用调用方的（个人云备份两样都带），
 * 没给就按用户的两个开关（手动导出、iOS 自动备份）。
 */
export function resolveBackupInclude(options: Partial<BackupPreferences>): BackupPreferences {
    const preferences = readBackupPreferences();
    return {
        includeBackendConnection: options.includeBackendConnection ?? preferences.includeBackendConnection,
        includeApiKeys: options.includeApiKeys ?? preferences.includeApiKeys,
    };
}
